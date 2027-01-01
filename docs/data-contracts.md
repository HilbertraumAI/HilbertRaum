# Shared data contracts (the actual "transported data")

> Moved **verbatim** from `BUILD_STATE.md` §4 on 2026-07-12 — a pointer stub remains there,
> so existing "BUILD_STATE §4" citations still resolve. When a phase changes shared shapes,
> update the contracts **here** (per-phase ritual step 3, "update affected docs").

> Source of truth for cross-module/cross-phase types. Keep in sync with `apps/desktop/src/shared/`.
> Phases append/refine here so later phases know the exact shapes.

### IPC command surface (spec §9.1) — target
```ts
getAppStatus(): Promise<AppStatus>
getDriveStatus(): Promise<DriveStatus>
runBenchmark(): Promise<BenchmarkResult>
listModels(): Promise<ModelInfo[]>   // incl. display-only entries for a newer HilbertRaum (role 'unknown', #847)
selectModel(modelId: string): Promise<{ activeModelId; activeEmbeddingModelId }>
startRuntime(modelId: string): Promise<RuntimeStatus>
stopRuntime(): Promise<void>
createConversation(): Promise<Conversation>
sendChatMessage(conversationId, message, options): stream → events
askDocuments(conversationId, question): stream → events
importDocuments(paths: string[]): Promise<ImportJob>
getImportJob(jobId: string): Promise<ImportJobStatus>
listDocuments(): Promise<DocumentInfo[]>
deleteDocument(documentId: string): Promise<void>
getSettings(): Promise<AppSettings>
updateSettings(patch: RendererSettingsPatch): Promise<AppSettings>  // renderer-owned keys only (#868)
```
_Status: TypeScript types in `apps/desktop/src/shared/types.ts`; channel names in `src/shared/ipc.ts`.
Wired so far: core (Phase 1) + `listModels`/`selectModel`/`startRuntime`/`stopRuntime` (Phase 2) +
`createConversation`/`listConversations`/`listMessages`/`sendChatMessage`/`stopGeneration` (Phase 3) +
`pickDocuments`/`importDocuments`/`getImportJob`/`listDocuments`/`deleteDocument`/`reindexDocument`
(Phase 4) + `askDocuments` (Phase 6) + `runBenchmark` (Phase 7) + `getPolicy` (Phase 8) +
`getWorkspaceState`/`unlockWorkspace`/`createWorkspace`/`lockWorkspace` (Phase 9) +
`runPreflight` (Phase 13) + `getRuntimeStatus`/`exportConversation`/`getLogTail` (audit round 4 —
spec §7.6 export + §7.11 Diagnostics) + `getRuntimeInstall` (`runtime:install`, Phase 16) +
`tryGpuAgain` (`gpu:try-again`, GPU audit round) + the `runtime:notice` main→renderer event
channel (Phase 15, `EVENTS.runtimeNotice`, preload `onRuntimeNotice`) +
`deleteConversation` (`chat:deleteConversation`), `verifyModel` (`models:verify`) and
`previewDocument` (`docs:preview`) from the post-MVP UX polish rounds +
`updateConversationScope` (`chat:updateScope`, Phase 17 — replace/clear a documents
conversation's "ask selected documents" scope) +
`downloadModel`/`getDownloadJob`/`cancelDownload` (`downloads:start/get/cancel`, Phase 18 —
the in-app model downloader, async-with-polling) + `listDownloadJobs`/`dismissDownloadJob`
(`downloads:list`/`downloads:dismiss`, issue #314 — reload recovery: which downloads still need
the user, and dismissing one main-side) +
`getAuditEvents(limit?, beforeId?)`/`exportAuditLog` (`audit:list`/`audit:export`, Phase 19 —
the Diagnostics Activity panel, newest-first paging + save-dialog export) +
`searchConversations` (`chat:search`, Phase 31) + `changeWorkspacePassword`
(`workspace:changePassword`, Phase 32) +
`saveCodeBlock(messageId, content, language)` (`chat:saveCodeBlock`, issue #286 — save one
fenced code block from a persisted assistant answer as its own file; renderer-supplied bytes,
verbatim, no BOM; resolves with the path or null on cancel) +
`startDocTask`/`getDocTask`/`cancelDocTask` (`doctasks:start/get/cancel`, Phases 33–35 —
document tasks, async-with-polling; `cancelDocTask()` with no jobId cancels the active task — since
#689 only the chat busy banner sends none, the Documents row sends its task's id;
shapes `StartDocTaskRequest`/`DocTaskStatus`/`DocumentSummary` in `shared/types.ts`, and
`DocumentInfo` gained an optional `summary` from the additive `documents.summary_json` column;
Phase 34: `kind: 'translation'` takes BOTH `params.sourceLang: TranslationSourceLang` and
`params.targetLang: TranslationTargetLang` (as shipped since TG-3 — TranslateGemma has no
auto-detect and source ≠ target is enforced server-side; both are `TranslationLangCode`, the
closed 51-code WMT24++ set of `TRANSLATION_LANGUAGE_CODES` since issue #31 — the original
Phase-34 `'de'|'en'` target-only shape is history, updated in place per this file's charter;
issue #164 D-3), `resultRef.documentId` = the NEW materialized document, and `DocumentInfo`
gained an optional `origin: DocumentOrigin` from the additive `documents.origin_json` column;
Phase 35: `kind: 'compare'` takes exactly TWO distinct `documentIds` and `DocumentOrigin` is
now a discriminated union — `{ type: 'translation', translatedFrom, targetLang }` |
`{ type: 'compare', comparedFrom: [a, b] }`; Phase-34 rows persisted without `type` parse as
`'translation'`, an additive migration;
issue #58 (2026-07-17): `DocTaskStatus` gained the ADDITIVE optional `gaps?: DocTaskGaps |
null` — a DONE translation's honest completeness accounting: `{ missingPageRanges: Array<{
from, to }>, failedWindows: number }`, set only when the output is incomplete (absent =
complete; other kinds never set it); `DocumentPreview` gained the additive optional
`pageCount?: number | null` — the parser's declared source page total (PDF; null/absent for
page-less formats), feeding that accounting) +
`exportDocument` (`docs:export`, Phase 34 — save-dialog export of a text document's stored
content, the `exportConversation` pattern; resolves with the path or null on cancel) +
`importPreflight(paths, pickerToken?)` (`docs:importPreflight`, Phase 36 — read-only selection summary
driving the large-audio import confirm; `DocumentInfo` gained optional `transcriptionProgress`;
since PR #275 (#240) a live `pickDocuments` token makes main count its own vetted paths without
spending the token, while a token-less call is the raw seam, capped at `MAX_DROP_PATHS` = 512
strings before any filesystem call; since PR #283 (#274) the walk behind it is asynchronous and
`ImportPreflight` gained the additive optional `exhausted?: 'entries' | 'depth' | 'time'`
(`WalkExhausted`, declared once in `shared/types.ts`) — present only when the walk was cut by its
budget, so `fileCount` is then a lower bound; `ImportJob` (the `importDocuments` result, still
`{ jobId, documentIds }` complete at resolution) and `ImportJobStatus` (`getImportJob` /
`getActiveImportJob`) carry the same field for the import's own walk) +
`transcribeDictation(audio: Uint8Array): Promise<string>` (`dictation:transcribe`, Phase 37 —
voice dictation: 16 kHz mono WAV bytes in, plain text out; request/response, nothing persisted,
no audit; `AppStatus` gained the additive `dictationAvailable: boolean` gate). #504:
`TranscribeOptions` gained the additive `vad?: boolean` — dictation passes `true`, imports
nothing; the whisper manifest declares the Silero VAD file as its second required `files[]`
entry (the #310 multi-file shape), so `resolveModelByRole`'s `requiredPaths` carries it.
#527: `AppStatus` gained the additive-optional `transcriberMissing?: TranscriberMissing | null`
(`'model' | 'engine' | 'model-and-engine' | 'engine-unsupported'`, null while a transcriber is
selected — the `ocrState` precedent), read from `AppContext.transcriberMissing`, which is stored
with the slot; `IngestionDeps`/`ParseContext` carry it to the AudioParser, and
`documents.error_message` gained three persist-canonical English values
(`main.ingest.audioNeedsEngine`, `…audioNeedsModelAndEngine`, `…audioEngineUnsupported`,
display-map translated; `audioNeedsTranscriber` unchanged) — no schema change. Renderer
navigation gained the virtual target `models:voice` (the AI Model screen on Browse, Voice task).
#539 added `models:images` and `models:translation` (the same landing, Images / Translation task);
`NavResolution.modelsFocus` is now `ModelsFocus = 'voice' | 'images' | 'translation' | 'browse'` (renderer-only,
session state, never persisted; plain `models` still resolves to exactly `{ screen: 'models' }`). App-update
PR-8a (T8.10) added `models:browse` → `{ screen: 'models', modelsFocus: 'browse' }`: the AI Model screen on
Browse with every task, Browse models scrolled into view; the "After the update" card's "Go to AI Model"
uses it while the card names new models (`app-updates.md` §6.9) (_Was:_ the union without `'browse'`).
#530 (`architecture.md` "Engine load failures — design record"): `AppStatus` gained the
additive-optional `engineProblems?: EngineProblem[]` — `{ family: 'llama_cpp' | 'whisper_cpp',
reason: 'library-missing' | 'system-too-old' | 'files-damaged' | 'vc-runtime-missing' |
'blocked', os: 'win' | 'mac' | 'linux', name?: string, exit: string }` (`name` is a library
FILE name or a version tag such as `GLIBC_2.34`, never a path; `exit` is for Diagnostics), the chat
engine first; a SESSION verdict held in main memory (`runtime/engine-load.ts`), never persisted.
New invoke channel `recheckEngine(): Promise<EngineRecheckResult>` (`engine:recheck`, no payload,
admission-gated — refused while locked; `{ problems: EngineProblem[] }` = what is still refused
after re-starting each engine with a verdict) and the payload-free event
`EVENTS.engineProblemsChanged` (`engine:problemsChanged`, preload `onEngineProblemsChanged`) on a
new, different or cleared verdict. `runtime:notice` gained an optional second argument
`target?: 'models'` (preload `onRuntimeNotice(cb(message, target?))`): the notice's button opens
the AI Model screen instead of Diagnostics. `TranslateErrorCode` and `VisionErrorCode` gained
`'engineCannotRun'`. `documents.error_message` gained three persist-canonical English values —
`main.ingest.engineCannotRun`, `main.ingest.voiceEngineCannotRun` (exact match) and the
INTERPOLATED `main.ingest.engineLibraryMissing` (`{library}` = the file name) — display-map
translated; rows that stored the raw loader line before #530 (absolute drive path included) are
rewritten to them at every session start. Settings: a `gpuAutoDisabled` whose `gpuLastError`
classifies as a load refusal, or holds the exit code of a held engine library (#1102, `architecture.md`
"Engine load failures" §15), is cleared (with its error) at every session start. No schema change.
#532 (`architecture.md` "Engine load failures" §8): `EngineProblem` gained the additive-optional
`afterInstall?: boolean` — a `'files-damaged'` verdict about the very program this session's
engine install put on the drive (session-only, like the verdict; the UI then offers no second
reinstall, except, since #1026, when `exit` is `'not started'`: §16 there). Since #670 (§10 there) the verdict keeps it for every later `'files-damaged'` report
until it is dropped, whichever program reports (on a Kit, the `cpu/` net); since #678 (§11) a `cpu/`
net the reinstall replaced is a fresh copy too. The shape is unchanged.
App-update PR-8b (T8.8 E13, owner C29; "The AI engine after an update" below): `EngineProblem` gained the
additive-optional `pinFolder?: boolean`, a `'files-damaged'` verdict about an update's pin folder while the
current copy runs; never set together with `afterInstall`.
App-update W-70 (P3, T3.11; `docs/app-updates.md` §7.7): `AppStatus` gained the additive-optional
`activeModelUnavailable?: boolean` (absent reads as `false`): `activeModelId` names a model this version
cannot list, so the auto-start never starts it and Home shows its no-model state ("No model selected
yet", "Needs a model", "Choose a model") instead of "Getting ready…" / "Starting". "Cannot list" = no
entry of `discoverModelManifests().manifests` has the id (an id listed only as needing a newer version is
not listed), and either the id is in the walk's `unsupported` list or no file that gave no entry can be its
definition (#1062: `failed`, one text per broken file, null for a file or drive folder that could not be
read just now; a broken file that states another id does not count against it, one that names this id or
states none does); worked out once per unlocked session and model id; a non-string or empty id reads
`false`. The same session's auto-start after unlock, create or the plaintext start sends the notice `main.models.activeUnavailable` (copy deck
C09, `{model}` = the id; `runtime:notice` target `models`, "Go to AI Model") once, starts nothing, and
writes nothing: `activeModelId` stays byte for byte, no settings row, no audit event, no `update.log`
line. A manual start of such a model keeps `main.models.unknown`. Settings gained
`gpuAutoDisabledEngine` (under "Settings storage").
The engine-downloader additions are listed under the downloader below. No new channel, no schema
change.
#1079 (`architecture.md` "Engine load failures" §18): `EngineProblem.reason` gained `'processor-unsupported'`
(`family` `'whisper_cpp'`, `os` `'linux'`, no `name`, `exit` `'signal SIGILL'`): the processor has no AVX2, which
the voice engine needs. Not dropped by `recheckEngine()`; a transcription that works drops it.
#1012 (`security-model.md` "Re-hash sidecar binaries before spawn"): a `'files-damaged'` verdict can
also come from the pre-spawn check — a file the engine copy's install marker records is missing, or
(code review round 6) changed, and the program was never started. Its `exit` is then `'not started'` and it carries no `name`. Same shape,
same channels, same "Install again" offer. An engine file the check could not read just now, or (#1102)
that another program holds at the start itself (`EngineFilesUnreadableError`, no verdict), is reported
with the new key `main.engine.filesUnreadable`:
- `TranslateErrorCode` gained `'filesUnreadable'`;
- a document translation task fails with that key's text, which is now a friendly task error;
- `documents.error_message` gained the key's English text as a persist-canonical, exact-match value (an
  audio import; display-mapped), so that English value is frozen like the other row texts;
- dictation rejects with it;
- a chat start shows it as a `runtime:notice` with the `'models'` target (code review round 5: its button
  opens the AI Model screen, where the model can be started again);
- `VisionErrorCode` gained `'filesUnreadable'` (round 5; the renderer maps it to the same key, and an
  unknown code still falls back to `runtimeFailed`).

#1102, a model's own file that another program holds (`architecture.md` "Engine load failures" §17):
`TranslateErrorCode` and `VisionErrorCode` gained `'modelFileHeld'`, which the renderer maps to
`main.models.fileHeld`. A document translation task and a dictation fail with that key's text, for the task a
friendly task error. No stored row text was added: an audio import stores `main.engine.filesUnreadable` then.
#634 (`rag-design.md` §12.4 "#634 amendment"): `documents.error_message` gained three
persist-canonical English values for a search-model failure — `main.ingest.searchModelTimeout`,
`…searchModelCannotStart`, `…searchModelFailed` (exact match, display-map translated) — and a lock
or quit that cut an embed off stores the existing `main.ingest.interrupted`. Rows that stored the
embedder's raw failure before #634 ("The operation timed out.", "terminated", a start failure's
stderr tail with the weight file's absolute path) are rewritten to them at every session start. A
document question's `rag:ask` rejection carries the matching `main.chat.searchModel*` copy. No new
channel, no schema change.
**Persisted message values (app-update W-69, F-26, T2.12):** the persist-canonical English values above
are read by one parser (`shared/persisted-messages.ts`, `parsePersistedMessage`; the renderer's
`renderer/lib/displayMap.ts` reads it). A stored string is matched against each key's current English and
the key's aliases (`PERSISTED_ALIASES`, append only: an old value joins it in the change that rewords a
key, and none is ever removed; one so far, of `main.ingest.imageOcrUnavailable`, #1137). The
committed fixture `tests/fixtures/display-map/values.json` (in the golden manifest) holds every English
value each key ever had, oldest first, and marks the seven
keys release 1 acts on (`actedOn`: `main.ingest.pdfScanDetected`, `…imageNeedsOcr`, `…fileTooLarge`,
`…tooManyChunks`, `…unsupportedType`, `main.chat.defaultTitle`, `main.benchmark.warnSlowRead`), whose
history stays one value long. **The coded form:** a whole string `hr:<key>` with optional
`?<name>=<value>(&<name>=<value>)*`, the values percent-encoded as `encodeURIComponent` writes them. A
code names a key of this build's catalog with every placeholder of its English supplied: it renders that
key; any other well-formed code (an unknown key, a missing placeholder, a repeated parameter, a bad
escape) shows C02 (`common.newerVersionText`); anything else is no code. A string longer than 4,096
UTF-16 units is no persisted message and shows as it is. This build originates no code; v0.1.66 and older
show one raw. The duties are in "Workspace data: duties of every later writer" below ("Stored
messages").
Phase 38: `kind: 'ocr'` on the same doc-task channels (one PDF; the target must be
scan-detected or already OCR'd; needs the OCR engine, not the chat runtime);
`DocumentInfo` gained the DERIVED `scanDetected` flag + optional `ocr: DocumentOcrInfo`
(metadata of the additive `documents.ocr_json` column — the recognized text itself is
content and never leaves the DB); `AppStatus` gained the additive
`ocrAvailable: boolean` gate. The internal `OCR_RASTER` channels (shared/ipc.ts) bind
ONLY the hidden rasterizer window's preload, never the app bridge.
**#538 / #574 / #575 / #576 (2026-10-05; architecture.md "OCR quality amendment"):**
`documents.ocr_json` pages gained optional `confidence` (0–100, the reading's mean) and `turn`
(0/90/180/270, the clockwise turn the kept reading was made at; absent = 0). `DocumentOcrInfo`
(= `documents.ocr_meta_json`) gained `textPageCount` (pages whose reading produced text; the
open-time backfill re-derives older sidecars) and `lowConfidencePageCount` (text pages under 65;
absent when no page carries a confidence) — counts only. A PHOTO row now has an `ocr_meta_json`
(pageCount 1) with NO `ocr_json` behind it, rewritten by each import/re-index and NULLed when the
read fails. New additive column `documents.scanned_pages_json` = `{ pages: number[], pageCount }`
— a TEXT PDF's scanned pages (under 25 characters of text, painting an image), page numbers only,
written at import/re-index (NULL: none, a whole scan, or not parsed since); `DocumentInfo` gained
`scannedPages?: { count, pageCount } | null` (counts only), and the `ocr` smart view includes such
rows. `kind: 'ocr'` now also admits a PDF with `scannedPages`, and for it reads only those pages.
`OcrInstallLanguage` gained `role: 'language' | 'orientation'`; `ocr:status` lists the third pin
`osd`. The internal `RasterizePdfOptions` gained `pages` (render only these). No schema-version
change.
**Issue #188 (wave 188):** `DocumentInfo` gained the optional `storedCopy?: 'present' | 'missing'`
— whether the document's workspace copy is on disk right now, so the `⋯` menu can refuse to offer a
byte-level action that would fail after the click. It is populated ONLY by callers that hold a store
dir (`listDocuments(db, embedderId, storeDir)`; the docs IPC passes it), derived from ONE
`readdirSync` of `workspace/documents/` per call rather than a stat per row. **`undefined` means
"not evaluated", never "missing"** — `getDocument`/`createQueuedDocument` results simply do not
carry it, and every consumer must treat absence as unknown. Backed by the additive
`documents.stored_name` column (the stored copy's leaf name, RELATIVE to the store dir; NULL until
the resolver heals the row) — see architecture.md "Portable stored copies — design record".
App-update P6 (PR-6a, T6.3; `docs/app-updates.md` §3.5): `updatesImportFile` / `updatesStatus` /
`updatesCancel` / `updatesDiscardStaged` (`updates:importFile`, `updates:status`, `updates:cancel`,
`updates:discardStaged`), the update channels callable while the workspace is locked and on the start-failure
card; their shapes are in `shared/updates/import-types.ts` ("The update import" below), not `shared/types.ts`.
(`pickDocuments` + `reindexDocument` are Phase-4 additions to the `IPC` registry beyond the spec
§9.1 list — picker + re-index UX; `getPolicy` is a Phase-8 addition; the four `workspace:*` channels
are Phase-9 additions.) `createConversation` now also accepts an optional `mode`
('chat' | 'documents') and an optional `scopeDocumentIds` (Phase 17); `Conversation` carries
`scopeDocumentIds: string[] | null` (additive `conversations.scope_json` column, guarded
ALTER-TABLE migration in `db.ts`). **#138 (D-7):** since the document-organization wave it
ALSO takes `collectionId?: string` (creation anchor) and `scope?: DocumentScope` (the
composite `scope_v2_json` union — see rag-design §13; #301 P4 finding M10 adds the additive
`documentsOff?: true` flag — "Knowledge packs" below), with the companions
`setConversationScope(conversationId, scope | null)`, `setConversationCollection(conversationId,
collectionId | null)`, and `listAttachments(conversationId): Promise<DocumentInfo[]>` (the
chat's temporary attachments). **#571:** `listAttachments` also returns the chat's FAILED attachments
that were never filed (`pending_destination_json` still names the conversation; `status: 'failed'`,
no link — N4 holds), so the renderer can mark them *"(not readable yet)"*; and `resolveScope` unions
every unfiled one (failed or importing) into `RetrievalScope.documentIds`. No shape change: the same
`DocumentInfo`, the same `RetrievalScope`._

### DB schema
✅ Implemented in `src/main/services/db.ts` — all spec §8 tables created idempotently (WAL mode,
foreign keys on). `Db` type = `InstanceType<typeof DatabaseSync>`. Loaded via `createRequire`
(see Decision log). Helper: `openDatabase(path)` (tests list the tables with
`tests/helpers/db-fixtures.ts` `listTables`, #840). **#571** added one additive
partial index, `idx_documents_pending_dest ON documents(id) WHERE pending_destination_json IS NOT
NULL` (created after `ensureColumn`, like the other migrated-column indexes) — no column, no
migration. **#581** added connection-local TEMP objects, created on every open after the
migrations: the one-row `temp.corpus_generation` counter and six `corpus_generation_*` TEMP
triggers that bump it on a `documents` insert, delete or change of `status`, `title`,
`mime_type` or `lifecycle` on a row that is `indexed` before or after, and on any
`document_collections` insert, delete or re-key.
`corpusGeneration(db)` reads it (the skill-suggestion memo's key, `skills/scope-signals.ts`).
Nothing reaches the workspace file, so an older build sees no change and `SCHEMA_VERSION` stays.
**`extractor_version` (app-update G-34 (a), T2.13):** `bank_statements.extractor_version` and
`invoices.extractor_version` hold the extractor number that wrote the row (`BANK_EXTRACTOR_VERSION`
11, `INVOICE_EXTRACTOR_VERSION` 13). One SQL classifier reads it (`EXTRACTOR_VERDICT_SQL`,
`extractorVerdict`, `skills/run.ts`): `NULL` or an integer below this build's → `reextract`; equal →
`current`; anything else (a higher integer, a real, text, a blob) → `newer`, served as stored with C08 as
the last line of every answer that shows the row, and never re-extracted, replaced or deleted by an
extract or categorize path (`holdsNewerExtraction`; a document's delete and re-index still remove its
rows, and Categorize, a category question and a check still write its labels and reconciled flags:
`category_id`, `categorized_by_model`, `reconciled`, `totals_reconciled`, the Extractions duties
below). SKA-26's `!==` rule is reversed. The duties are in "Workspace data: duties of every later writer"
below ("Extractions").

### Workspace data: duties of every later writer (app-update F-27, W-64)
Release 1 (the first version sold on a Kit) is the oldest version that will ever open a workspace, and
after a "Go back" it opens one a newer version wrote. Its code cannot be changed in the field, so every
later version keeps the rules below. **Frozen at M1.** The full text, with what release 1 does, the code
it lives in and the test that pins it for each line, is
[`app-updates.md`](app-updates.md) §7.7 ("Duties of every later writer of workspace data"); the two
lists hold the same lines in the same order, and a change to one is a change to both. "The stamp" is
the database's `PRAGMA user_version`; "the data key" is the key a version-2 descriptor wraps.

**The database schema and SQLite**
- A foreign key onto one of release 1's tables never refuses a delete: `ON DELETE CASCADE` or
  `SET NULL`, or no key at all for data that must outlive release 1's delete.
- Release 1's own statements keep succeeding: below a higher stamp, its tables change only by added
  columns that are nullable or have a default, gain no `NOT NULL`, `UNIQUE`, `CHECK`, `STRICT` or
  raising trigger its writes can trip, and lose or rename no table or column of release 1's (a missing
  table or added column comes back empty; a missing column of a table's first definition, a view at one
  of its table names, or another object under one of its names fails every unlock as "Could not
  open").
- Every time in a column release 1 reads is `toISOString()` text: release 1 orders and compares stored
  times as text (chat turns, the newest extraction, the activity log's prune, the reset of work in
  progress).
- No function, collation, virtual-table module or FTS5 tokenizer release 1's SQLite lacks in a
  trigger, generated column, `CHECK`, index expression or partial index on a table release 1 reads or
  writes.
- Schema text release 1's SQLite cannot parse ships only with a higher stamp: without it release 1's
  unlock refuses the workspace (`workspace_schema_unreadable`, W-68) and its start discards a failed
  lock's working copy as damaged (#985). The stamp is raised only for a change release 1 must not open:
  this one, a file-format change, a change its own statements cannot survive.
- A database file release 1's SQLite refuses to open (header byte 19 above 2, any other SQLite-level
  format change) also carries a higher stamp.
- Whatever the stamp: the file starts with the SQLite magic and is at least 100 bytes long, its page
  size is a power of two from 512 to 65,536, and its schema format number is at most 4 (release 1
  judges these three before the stamp).
- `documents.ocr_meta_json` keeps a valid `pageCount` and `textPageCount` on every row that has
  `ocr_json`; otherwise release 1's open writes the sidecar again with its own fields only, as its OCR
  run and its re-index of a photo do.
- `schema_meta.last_writer` is at most 256 characters of printable ASCII with no space and a non-empty
  field on each side of its first `;`. Release 1 overwrites it whole at every open, so it holds no
  data of a later version and proves nothing about who wrote since. `schema_meta` keeps its columns
  and gets no trigger.

**The vault, the journal and stages**
- A new vault format is one release 1 refuses: a descriptor `version` above 2, a new `kdf.algo`
  value (in a descriptor that keeps release 1's shape: `mode`, `kdf`, `saltB64`, `verifier`, `dataKey`;
  else raise the version), a journal `version` above 1, a frame `HRAUMEN2` to `HRAUMEN9` at `.enc` or
  at a stage (then a higher descriptor version). Release 1 reads the frame of those files only, and a
  stage in a new frame locks it out of the whole workspace.
- A workspace keeps a file at `config/workspace.json`, whatever its format: with neither it nor
  `workspace/hilbertraum.sqlite.enc` (nor a stage or journal it refuses as newer), release 1 offers to
  create a new workspace in the same folders.
- Stored document and image copies stay `HRAUMEN1` while the descriptor version is 2: release 1 does
  not refuse a stored copy in another frame, it fails on that document (beside a stage in doubt it
  leaves the stage). A new stored-copy frame needs a descriptor version above 2.
- Under descriptor version 2 the key-derivation parameters stay inside what release 1 derives: its
  bounds (key length 32; scrypt `N` a power of two from 1,024 to 2^22, `r` 1 to 32, `p` 1 to 16;
  argon2id `m` 8 to 2^20 KiB, `t` 1 to 8, `p` 1 to 16; a parameter above them reads as newer) and,
  inside them, scrypt `N`·`r` below 2^21 with `N` at most 2^15 when `r` is 1 (`maxmem` 256 MiB,
  `N` below 2^(16·`r`)), argon2id `m` at least 8·`p` and a salt of at least 8 bytes. Anything else
  inside the bounds is "Could not open" at every release-1 unlock.
- No new field that matters under descriptor version 2 or journal version 1: release 1 drops a field
  it does not know when it rewrites either file.
- A stage counts only once the version-2 descriptor that wraps its data key is on the drive: under a
  version-1 descriptor release 1 deletes every stage, and with no descriptor, no `.enc` and no journal
  it deletes the database stage and its temp.
- Every stage release 1 can roll forward with no key check (one a journal lists, or one whose target
  is gone) is under the data key the descriptor wraps.
- A version-1 journal entry is the stage's full path, ends `.enc.new`, and lies inside the workspace
  folder with no link on the way; any other entry vouches for nothing (#1014).
- Never `.enc` and a waiting database stage under the same data key, whichever was written first:
  release 1 deletes such a stage when no journal lists it (#1027), and rolls a listed one over `.enc`.
- No file named `*.enc.new` in `documents/` or `images/` that is not a stage, under the data key the
  descriptor wraps, of the stored copy of that name.
- `hilbertraum.sqlite.recovery` is a plaintext SQLite copy of the workspace that only a failed lock or
  a crash leaves, and nothing else is ever stored under that name.
- A session that ended without a lock (a live write-ahead log beside `.enc`) is lost at any release-1
  start that sweeps: no promise of crash recovery on a drive release 1 may still open. So is a working
  copy beside a staged `.enc.new` when `.enc` is missing, and one that does not read as a database after
  its `-wal` is replayed.
- The working database stays in WAL mode, and no session relies on `hilbertraum.sqlite-journal`:
  release 1's unlock shreds one before it decrypts `.enc` (unless it has just rolled `.recovery`
  forward, whose journal SQLite then plays back), and a create sets one aside with the working file;
  never rely on a
  `-journal` surviving a release-1 start or unlock.

**File names in the workspace**
- No stored file in `documents/` or `images/` has a name that holds `.parse` or ends `.tmp` (release
  1's start shreds those); `repo-hygiene.test.ts` fails when a readable file type would give its stored
  copy such a name.
- The stored-copy columns name only that row's own copy: `documents.stored_name` is the bare name
  `<id><ext>[.enc]`, `stored_path` a path to that same file, `documents.id` a bare name,
  `image_sessions.stored_name` a bare name in `images/` that only that session uses. Release 1 shreds
  the file they lead to on delete when it lies in the store folder, and its encrypted re-index shreds a
  plaintext copy in the store after encrypting it. Never a shared copy in the store.
- A later version removes its own orphans: release 1 deletes only the files it knows.
- Nothing of a later version's own under a name release 1 deletes or replaces (the write temps, the
  quarantined journal, the names a create sets leftovers aside under, `zim-transient/`, the
  lost-session marker, the log files and their temps, `hilbertraum.sqlite-journal`: named in §7.7).

**Rows release 1 reads, resets and creates again**
- `documents.status` holds only release 1's seven values (`queued`, `extracting`, `chunking`,
  `embedding`, `indexed`, `failed`, `deleted`): release 1 reads any other as `failed`, and hides a
  stored `deleted` row (which it never writes) from its lists, copy and chunks kept; its search does
  not look at the status.
- No row is left `queued`, `extracting`, `chunking` or `embedding`, with `tree_status` `building` or
  `extract_status` `extracting`, or as a `started` skill run, for work a later version means to resume:
  release 1 resets them.
- A document's title keeps its file extension: release 1 picks the parser, the MIME type and the
  stored copy's name from it on every re-index.
- Chunk ids do not survive a release-1 re-index (new random ids, the tree, extraction records,
  statements and invoices gone, a set `tree_status` and `extract_status` made `stale`, the text
  possibly changed): what a later version derives from a
  document's text cascades from `chunks(id)` or `documents(id)`, or is keyed to the document and checked
  against `documents.fully_chunked`.
- A document release 1 could not have indexed (a type it has no parser for, above its size limits,
  more than 1,000 chunks) is set `failed` by any release-1 re-index, copy and old chunks kept (a chat
  still quotes them; whole-document reads and the skills leave it out).
- A row of a new kind never goes into `messages`: every row whose `kind` is not `'compaction'` is a
  chat message to release 1 (listed, searched, and sent to the model as `user` or `assistant`; any other
  role is listed as `system`); a `'compaction'` row is only the plain summary that covers every turn up
  to its `covers_through_rowid`.
- `messages` rows keep their rowids (no rebuild that drops them, no `VACUUM`): release 1 orders turns
  and anchors checkpoints by them (a `VACUUM INTO` snapshot is §7.8's question).
- What hangs off a chat's last answer does not survive a release-1 regenerate, a failed one included:
  release 1 deletes the row and may put it back with its own 17 columns, its `result_tables` and a new
  rowid; a later version keys what must survive by the message `id`, with no foreign key.
- A chat's scope narrows only through `collectionIds`, `documentIds`, `packIds`, `includeArchived` and
  `documentsOff` in `scope_v2_json`: a scope narrowed only by another field is "All documents" to
  release 1, and its next scope change drops that field.
- The built-in `library` and `temporary` collections exist, and "in no collection" does not survive a
  release-1 open: it files every unfiled `indexed` document with a `NULL` `origin_json` into the
  Library. Any other `origin_json` keeps a document out of that backfill: a later version's new kind of
  origin brings its own membership row, or the document stays in no collection in release 1.
- Every place a document is filed is a `document_collections` row: "Delete project with its
  documents" deletes every document of the project with no row for another collection.
- A new shape of stored JSON is a new column: release 1's re-index reads `ocr_json` as `pages` with a
  whole-number `pageNumber` and a text `text`; in any other shape it drops the scanned pages' text, and
  fails a PDF that is all scan as a scan. The JSON columns release 1 writes whole (named in §7.7) keep
  a later version's field only until it writes them.
- A column release 1 reads as a closed set holds only release 1's values (`documents.lifecycle`, the
  review status, decisions and link kinds, `conversations.mode`, `messages.role` and
  `truncated_cause`, `documents.tree_status` and `extract_status`, `collections.type`,
  `image_sessions`): any other reads as release 1's default, and where release 1 writes the column again
  its own value replaces it; a document kept out of release 1's answers is `archived`, and only `builtin`
  keeps a collection from being deleted.
- `runtime_events` is a short log: release 1 keeps its newest 5,000 rows by `created_at`, exports
  `message` and `metadata_json` as stored to a plaintext file, and shows an unknown type by its raw
  name; nothing a later version needs, and no content, name, path or secret, goes there.

**Stored messages**
- A code (`hr:<key>?<name>=<value>&…`) names only a key release 1 knows and gives every placeholder
  under release 1's name for it.
- Release 1's whole catalog is a frozen namespace: a key that is ever coded is never renamed, removed
  or given another meaning.
- A plural key is coded with its concrete form; release 1 shows every value as given.
- The seven messages release 1 acts on are never reworded (a new key instead):
  `main.ingest.pdfScanDetected`, `main.ingest.imageNeedsOcr`, `main.ingest.fileTooLarge`,
  `main.ingest.tooManyChunks`, `main.ingest.unsupportedType`, `main.chat.defaultTitle`,
  `main.benchmark.warnSlowRead`.
- The English a message was ever stored as stays readable: a changed value joins the alias table, and
  no alias is ever removed. Release 1 shows a later version's reworded English as it is; to have it
  translated, store the code of release 1's key.
- A key never switches between plain text and a template (a new key instead).
- A stored message or code fits in 4,096 UTF-16 units.
- Release 1 originates no code, and v0.1.66 and older show a code as it is.
- Never a failure release 1 does not know, plain or coded, whose re-index would lose something:
  release 1 offers "Try again" on every reason it cannot name.
- A failed document's reason never reads as one of release 1's old raw failures (the llama-server and
  search-model texts named in §7.7): release 1 rewrites those at every engine health check.

**Extractions (bank statements and invoices)**
- The two extractor numbers only rise (release 1: bank 11, invoice 13); a number is never used again
  for different output.
- `extractor_version` is a plain integer, never `NULL` or a lower number on rows to keep: release 1
  extracts those again, reuses an equal number, and serves anything else as stored (G-34 (a)).
- Anything that hangs off a statement or invoice needs that row stamped above release 1's number
  first.
- A user's own choice is never kept only in `category_id`, `categorized_by_model`, `reconciled` or
  `totals_reconciled`, which release 1 writes on a newer version's rows; a corrected figure release 1
  should show is in the row's own column.
- Release 1's document delete and re-index remove every statement, invoice and correction of the
  document, at any version.
- Corrections live in a table release 1 does not know, with no foreign key onto release 1's rows,
  keyed by the document and a stable row identity.
- Doubt is said only through the values release 1 knows: `text_quality` `'suspect'` and
  `'suspect-confirmed'`, `date_order_inferred` `'default'`, a `dropped_row_count` above 0.
- A document's newest row (`ORDER BY created_at DESC, id DESC`, as text) is the newer version's.
- Rows pass release 1's row schemas (dates `YYYY-MM-DD`, three-capital-letter currencies, the
  non-empty fields, integers below 2^53, at most 10,000 rows).

**Settings**
- A value under one of release 1's settings keys is one release 1 could have written, inside the
  bounds of its write gate (`updateSettings`: the context, retrieval and port ranges, the length caps);
  a new meaning or a wider range is a new key (release 1 leaves keys it does not know).
- A new field in `lastBenchmark`, `benchmarkHistory`, `modelPlacements` or `gpuProbe` lasts only until
  release 1 writes that record.
- `local_api_token` row 1 holds the key itself in release 1's form (`hr-` and at least nine more
  characters): release 1 serves such a value as the credential and replaces any other with a new key;
  keys in another form, or more than one, go in a table of the later version's own.

**Search**
- `chunks_fts` and `messages_fts` keep their names, columns, default tokenizer, their five triggers
  each (by name, with the `fts_rowid` and `new.kind` markers) and the `fts_rowid` columns.
- A changed embedding or summary recipe changes the stored model id, and new vectors go in a table of
  their own (`embeddings` has one row per chunk): release 1's vectors and `activeEmbeddingModelId`
  stay while "Go back" is offered, or release 1 offers "Re-index all". `summary_cache` is a cache
  release 1 trims (oldest rows beyond 50,000).

**Knowledge packs and skills**
- `knowledge_packs.unavailable_reason` is release 1's to overwrite at every session's reconcile; a later
  version reads `newer_format` and any value it does not know as "judge again", and keeps no meaning of
  its own only there.
- The rest of a `knowledge_packs` row (`leaf`, `recorded_path`, `size_bytes`, `unavailable_at`,
  `searchable`) is release 1's cache; `zim/` holds packs only (release 1 registers every unknown
  `*.zim` there), and a removed pack keeps `removed_at`.
- A pack release 1's tools cannot read carries a ZIM major above 6 (a known row whose file has another
  magic reads as "Different archive"); no new kind of `knowledge_packs` row.
- The outcome code `newer-format` in `messages.pack_outcomes_json` is kept for ever; release 1 drops a
  code it does not know.
- A skill for a newer version has frontmatter release 1 parses and a plain `MAJOR.MINOR.PATCH`
  `compatibility.minAppVersion` above release 1 (else it counts as unreadable); a later reconcile clears
  the `unavailable_at` release 1 set on such a row.

### Settings storage
✅ `src/main/services/settings.ts` — key/value rows; `getSettings` merges over `DEFAULT_SETTINGS`;
`updateSettings(patch)` upserts (what each key may hold is the write gate below; who may write it through IPC is `SETTINGS_WRITERS`, see the end of this section); `seedSettings` seeds on first run. Default `allowNetwork:true`
(network is PERMITTED on a fresh install so model/engine downloads work — the policy ceiling still
wins; a commercial `policy.json` can force it back off), `workspaceMode:'plaintext_dev'`,
`contextTokens:4096`. **Phase 7 added `lastBenchmark`**
(JSON `BenchmarkResult | null`, default `null`) — the persisted hardware profile lives here.
**The performance wave (2026-09-05) added `BenchmarkResult.gpuVramMb`** (the total MiB of the
SAME device `gpu` names — the BUDGET device `nextStartMemory` selects for the NEXT start (the
largest usable card by the `shared/gpu-rules.ts` rule; PR #308 audit decision 9 unified with the
PR #303 audit P5 pairing rule at the merge of the two) — null with the GPU off or auto-disabled or
on an integrated-only machine even when a device is probed, never the first device listed; optional;
absent on older results) **and `benchmarkHistory`** (`BenchmarkResult[]`, default `[]`,
one entry per computer keyed by `machineKey`, capped at `MAX_BENCHMARK_HISTORY = 8`; the write
gate keeps plain-object elements only; since the PR #303 audit an outgoing `lastBenchmark` from
another computer is backfilled into it before being replaced, the cap evicts the oldest OTHER
machine, and the two keys are always written in one `updateSettings` call, history first — see
`benchmark.md` "History per machine") **and `modelPlacements`** (`Record<modelId, ModelPlacement>`,
default `{}`: where each model's last start landed per llama.cpp's load log, stamped with
`machineKey`; object-valued, size-capped); see `benchmark.md` "History per machine" / "Your model".
**Since the PR #303 audit (H1/L8, owner decision G7) these three keys are VALIDATED, not merely
shape-checked — on WRITE and on READ**, by the pure normalizers in
[`shared/benchmark-schema.ts`](../apps/desktop/src/shared/benchmark-schema.ts)
(`normalizeBenchmarkResult` / `normalizeBenchmarkHistory` / `normalizeModelPlacement(s)`, plus
`normalizeEffectiveRead` / `normalizeSpeedBasis`; `machineKey` lives there too and
`services/performance.ts` re-exports it):

- `lastBenchmark` — a `BenchmarkResult` is valid when it is a plain object carrying EITHER a
  parseable `ranAt` OR a real `HardwareProfile` (the LEGACY profile-only blob, kept valid by G3
  with an unknown identity, `ranAt: ''` as the unknown-date sentinel — never a fabricated "now" —
  and safe defaults). `{}` and friends are rejected. Every figure is finite and `>= 0` or `null`,
  a malformed identity normalizes to the unknown one (so `machineKey` returns `null`, never half a
  key), `warnings` keeps its strings, and the optional legacy fields (`gpuVramMb`, `speedBasis`,
  `measuredModelId`, `effectiveRead`) stay ABSENT when the record has none — absence is what the
  screens render as "approximate" / "not recorded".
- `benchmarkHistory` — each element is normalized, invalid AND unkeyed entries are dropped (the
  history is addressed by machine, so an entry `machineKey` cannot key could never be matched),
  one record per key survives (newest `ranAt`), newest first, capped at `MAX_BENCHMARK_HISTORY`.
- `modelPlacements` — each record must validate (non-empty `modelId`, `'gpu' | 'cpu'` backend,
  positive whole `contextTokens`, parseable `at`; layer/buffer figures finite `>= 0` or `null`; an
  ALL-NULL reading is valid — L7 renders it as `unknown`; a self-contradicting `gpuLayers >
  totalLayers` is rejected) AND be filed under its own `modelId`. Since P5 a record may carry
  **`devices?: PlacementDevice[]`** (DR2) — the log's `device_info` rows `{ label, name, totalMb,
  freeMb, computeMb }`, validated per row (both join keys non-empty strings, figures finite or
  null; junk rows dropped, a non-array reads as `[]`, absence stays absent). Since #329 it may
  also carry **`gpuRsMb?` / `cpuRsMb?`** — the recurrent-state cache a hybrid (Gated-DeltaNet)
  model allocates beside the KV buffers (`llama_memory_recurrent: <device> RS buffer size`),
  allocated per sequence and therefore kept out of `gpuKvMb`/`cpuKvMb`. Like `devices?`, each is
  set only when the raw record has the key: absence means the recording build predates the pair
  (so its `gpuKvMb` is KV-only), while present-and-`null` means the recording build printed no
  usable `RS` figure — a dense model prints none, and `figure()` also nulls a malformed value.
- `gpuProbe` (P5) — `{ devices: GpuDevice[], probedAt, machineKey? }` via `normalizeGpuProbe`,
  behind the unchanged top-level object gate: a `devices` ARRAY is required (junk items dropped —
  a device needs a non-empty `name` and a finite `totalMb`; `id` reads as `''` and `freeMb` as
  `0` when unusable; an all-junk list is an EMPTY probe, which is a result), `probedAt` a
  parseable date or the unknown sentinel, and **`machineKey`** (M8.3, owner decision G3) — the
  computer the probe ran on, written by `probeAndPersistGpu` — a string or `null`, kept ABSENT
  when the stored probe has none: an unstamped legacy probe is never re-stamped, readers
  (`eligibleGpuProbe` in `shared/gpu-rules.ts`) treat it as eligible until a local refresh
  replaces it, and a probe stamped with another machine's key supplies nothing. Every path of
  `probeAndPersistGpu` that reaches the write persists this session's stamped answer — a probe
  that cannot run (no binary) or that threw writes `{ devices: [], probedAt, machineKey }` like an
  empty successful probe (PR #308 audit decision 6; an empty stamped result re-stamps no old
  device), each only after the admission + unlock-epoch re-check. **Installing the chat engine
  refreshes it** (issue #323, 2026-09-06): `EngineDownloadManager.onInstalled` → `registerEngineIpc`
  → `refreshGpuProbeAfterRuntimeInstall` (registerBenchmarkIpc.ts) re-runs `probeAndPersistGpu`
  (cache invalidated first; the same admission / epoch checks and push) when a `llama_cpp` install
  reaches `done` and this machine's ELIGIBLE probe lists no device — the empty stamped probe of a
  benchmark run before the binary existed, a missing probe, or a foreign-stamped one; an eligible
  probe that already lists a device is left alone, a whisper-only / failed / cancelled install
  changes nothing, and the benchmark itself is never re-run.

On WRITE, garbage is IGNORED (a `lastBenchmark` that normalizes to nothing leaves the previous
result standing — the convention every mistyped value here follows; `null` is still the explicit
clear), while the two collections store what survived. On READ the repair is IN MEMORY only: a row
written by an older build, a hand-edited DB or a half-written blob is normalized for the caller
and the stored row is left untouched, so `getSettings` keeps its no-side-effect contract. The
256 KB `MAX_SETTINGS_OBJECT_BYTES` ceiling is a **`JSON.stringify(...).length` cap** (UTF-16 code
units, not verified UTF-8 bytes) applied to the normalized value.
**The post-MVP UX round added `autoStartActiveModel`** (boolean, default `true`) **and
`checksumCache`** (`Record<path, {size, mtimeMs, sha256}>`, default `{}` — the persisted L2 of
the weight-file hash cache).
**The i18n phases (39–42) added `uiLanguage`** (`UiLanguageSetting`, default `'system'`;
architecture.md i18n record D-L2, D-L9, §3.2): `'system'` or a code of the language registry
(`UI_LANGUAGES` in `shared/i18n/languages.ts`; since the two 2026-11 UI-languages waves `en`,
`de`, `es`, `fr`, `it`, `nl`, `pl`, `tr`, `ru`, `uk`, in registry order; Ukrainian is `uk`, never
the country code `ua`). `UiLanguageSetting` is derived from the registry, so registering a
language widens the union. The write gate (`updateSettings`) stores only an `isUiLanguageSetting`
value and drops anything else. The READ path does not validate the row: a value this build does
not register (a newer build's language on a shared drive) comes back as stored, resolves like
`'system'` (`resolveUiLanguage`, in main and in the renderer), and is never rewritten by the read,
so the newer build still finds the choice. Before unlock the renderer cannot read it and uses its
per-computer localStorage mirror `hilbertraum.uiLanguage` instead (D-L3).
**The app-update wave's P3 added `gpuAutoDisabledEngine`** (W-70; `EngineBuildStamp | null`, default
`null`, main-owned): the chat engine build `gpuAutoDisabled` was set under, `{ version, backend }` copied
as written from the install marker of `runtime/llama.cpp/<os>/` (F-24's strings, compared as exact
text), or `null` when that build was unknown. The GPU failure recorder (`createGpuFailureRecorder`,
`runtime/gpu-failure.ts`) writes it before the flag in the same patch, on every set; the clears ("Try
GPU again", the #530 clear, the re-arm) write the flag first and the stamp last. At every session
start (unlock, create, the plaintext start, a healed "Check again"), after the #530 clear,
`healEngineLoadState` clears a set flag, its stamp and `gpuLastError` when the drive's own
build differs from the stamp in `version` or `backend` (`rearmGpuForOtherEngine`); a missing or
unreadable stamp, an unknown own build (no readable marker) or no engine leaves the flag. The write gate
and the read both take only a plain object whose own `version` and `backend` are non-empty strings of at
most 128 characters (`engineBuildStampOf`), and keep only those two fields; any other stored shape reads
as `null`. **Frozen for every later writer** (release 1 reads it so for life; F-27): write the stamp with
every `gpuAutoDisabled: true`, before the flag, from the marker of the engine folder that ran, or `null`
when unknown, never an older stamp beside a new flag; keep `gpuAutoDisabled` a JSON boolean and the stamp
`null` or that object (anything more goes in a new key, which release 1's clear leaves behind, so it must
never be trusted without the flag and stamp beside it); keep the marker's `version` and `backend` as F-24
has them. `activeModelId` stays a manifest id string of at most 512 characters (release 1 names it in
the unavailable-model notice).
⚠️ **Settings live INSIDE the (possibly encrypted) DB** — unreadable before unlock (Phase 9). The
unencrypted `config/workspace.json` vault descriptor is the only pre-unlock artifact;
`workspaceMode` is set to the active mode by the `WorkspaceController` at create, at a plaintext open and at every unlock, and the write gate accepts only `encrypted` or `plaintext_dev`. The renderer cannot set it (#858).
**Who writes which key (#868).** `settings:update` accepts only the keys [`SETTINGS_WRITERS`](../apps/desktop/src/shared/settings-writers.ts) marks renderer-owned (`satisfies Record<keyof AppSettings, 'renderer' | 'main'>`, so a new key fails typecheck until it has an owner). A main-owned key (`workspaceMode`, `activeModelId`, `activeEmbeddingModelId`, `lastBenchmark`, `benchmarkHistory`, `modelPlacements`, `gpuAutoDisabled`, `gpuAutoDisabledEngine`, `gpuLastError`, `gpuProbe`, `checksumCache`) is dropped with a log line and the rest of the patch is saved; a key that is no setting is dropped and only counted in that line, never named. The main process writes its keys through `updateSettings(db, …)` directly (the active ids through `models:select` / `runtime:use`). The preload's `updateSettings(patch: RendererSettingsPatch)` makes a literal patch with a main-owned key fail typecheck in the renderer too. The 19 renderer-owned keys are the 14 the screens write plus the five retrieval tuning keys, which no screen writes; the write gate bounds those: `ragTopKInitial` and `ragTopKFinal` to 1–200 and `ragMaxContextTokens` to 256–131,072, each floored to a whole number and clamped, `ragMinSimilarity` clamped to 0–1, and a non-finite value of these four is dropped with the previous value kept; `contextTokens` keeps its 2,048 floor (a non-finite value still falls back to it) and is clamped to 131,072.

### Workspace/paths
✅ `src/main/services/workspace.ts` — `resolvePaths({envRoot,fallbackRoot})` → `ResolvedPaths`
(rootPath, workspacePath, modelsPath, logsPath, configPath, dbPath, isPreparedDrive).
`ensureWorkspaceDirs`, `buildDriveStatus` (adds platform/arch/free/writable, `imagesBytes`: the size of `workspace/images/`, `0` when empty, `null` when unreadable, and `driveAppVersion`: on a prepared drive the valid `app_version` of `config/drive-release.json`, read through `updates/drive-release.ts` at every call, else `null`, Diagnostics' "Version recorded on the drive", W-16). See `docs/drive-layout.md`.

### Core IPC (Phase 1 live)
✅ `getAppStatus`, `getDriveStatus`, `getSettings`, `updateSettings` registered in
`src/main/ipc/registerCoreIpc.ts`, invoked from `initBackend()` in `main/index.ts`; app-update P7 (T7.9 part C)
adds `quitApp` (`app:quit`, behind `requireUnlocked()`: "The app's hand-off, confirmation and outcome notices"
below).

**#888 — save before the window closes** ([`security-model.md`](security-model.md) "App-shell gate &
lifecycle"): the main→renderer event `EVENTS.saveBeforeClose` (`app:saveBeforeClose`, payload
`requestId: number`), its one-way answer `IPC.saveBeforeCloseDone` (`app:saveBeforeCloseDone`, a
renderer→main `send` of `{ requestId, unsaved: boolean }`), the preload method
`onSaveBeforeClose(cb: () => Promise<SaveBeforeCloseResult>): () => void`, and the type
`SaveBeforeCloseResult = { unsaved: boolean }` (`shared/types.ts`). Main sends the event to the
closing main window once per close attempt and waits up to `CLOSE_SAVE_BOUND_MS` (8 s,
`main/close-guard.ts`), longer than the window's own bounds (the review store's 6 s inside the
bridge's `BEFORE_CLOSE_SAVE_BOUND_MS`, 6.5 s). The preload runs `cb` and sends the answer itself
once `cb` settles; a rejection, a throw or any answer but `unsaved: false` is sent as
`unsaved: true`, and main then asks the user before closing. The bridge answers `unsaved: true` too
for a registrant that throws or has not settled by its bound, unless it was registered best effort
(`registerBeforeClose(save, { bestEffort: true })`, the language pick): such a one counts only when
it answers `unsaved: true` itself. The answer is received by an `ipcMain.on` listener per request,
like `perf:mark` (not a `guardedHandle`, so outside `ipc-lock-coverage`): it accepts only the
window's own `webContents` and the current request id, and it answers while the workspace is locked
too. Renderer side: `renderer/lib/beforeClose.ts` (`registerBeforeClose`, `saveAllBeforeClose`,
`installBeforeCloseBridge`, installed from `main.tsx`); the registrants are the review store and the
Settings language pick. Nothing is persisted; no schema change.

### Models + runtime (Phase 2 live)
✅ **Manifest** schema/validator in `src/shared/manifest.ts` (`ModelManifest`, `validateManifest`,
`isRealSha256`). YAML files under `model-manifests/` (originally chat: Qwen3 4B/8B/14B Q4 + 30B-A3B
MoE + embeddings: E5 small F16 — five; 1.7B dropped, see §9). **The live catalog spans 6 role dirs**
(chat + E5 embeddings + bge-reranker + whisper transcriber + translategemma translation +
qwen2.5-vl vision, in `model-manifests/{chat,embeddings,reranker,transcriber,translation,vision}/`).
`model-policy.md` is the authoritative catalog and manifest count — this doc no longer restates a
hard total (the number drifted twice, see DOC-3/F-20).
✅ **`services/models.ts`** — `discoverModelManifests` (app-update PR-8a, F-28: the one reader every
consumer goes through, the app's own bundle first and the drive's `model-manifests/` an overlay;
`resolveManifestSources`, `resolveBundledManifestsDir`; `resolveManifestsDir` is now the dev build's
internal walk-up, no longer exported; `app-updates.md` §6.2), `discoverManifests` (F-23's one-folder reader), `sha256File`,
`verifyChecksum`, `computeInstallState`, `recommendChatModelId` (dispatching to
`recommendModelIdByRam` / `recommendModelIdByVram`; `recommendModelId` is the legacy
profile-based fallback — PR #308 §6.6), `buildModelList`, `selectModel`. The embeddings ★ (`ModelInfo.recommended`
on an embeddings card) is `pickManifestForRole(all, 'embeddings')` when it fits the machine's RAM, not a RAM ranking
(#848 review; the same pick `resolveModelByRole` composes and the Performance rows name). `manifestFilesPresent`
(#890) is `computeInstallState`'s synchronous first two steps (supported runtime/format, every declared file
exists; no hashing), behind the images pick `pickVisionManifest` (`services/vision/status.ts`).
States: `unsupported→missing→checksum_failed→installed` (+`running` overlay). `ModelInfo` shape per
`shared/types.ts`. **#932**: `ModelInfo.noChecksum?: true` marks a `checksum_failed` model whose manifest
carries a placeholder hash on any file (`hasPlaceholderHash`, decided from the manifest alone): no checksum on
record, not a damaged file. The card shows "No checksum" (`models.state.noChecksum`) and `models.noChecksum.hint`,
and offers no Download. `ModelState`, `ModelStartVerdict` and every start gate are unchanged: the model is still
refused outside developer leniency. Every manifest path (`local_path`, `mmproj.local_path`, `files[].local_path`) is
resolved against the **drive root**.
✅ **A manifest for a newer HilbertRaum (#847)** — `DiscoveryResult { manifests, unsupported, errors, failed }`:
a `role` this build does not know, or a `min_app_version` above the app (`setManifestAppVersion`, set once
at startup from `app.getVersion()` and by the sell gate from `--app-version`; unset = unknown, which is
fail-safe), routes a file to `unsupported: { manifest: UnsupportedManifest, sourceFile }[]`
(`shared/manifest.ts`: `id`, `displayName`, `role | null`, `family | null`, `sizeOnDiskGb | null`,
`minAppVersion | null`, `localPaths`), never to `manifests`, so no consumer of a `ModelManifest` can
select, start, verify or download one. One id space with `manifests`, in which a usable manifest ALWAYS keeps its
id whatever the walk order (F-847-4): a same-id newer entry is a duplicate in `errors`, not listed; among
newer entries the first in walk order wins. `min_app_version` is exactly `MAJOR.MINOR.PATCH` (anything else
is newer; a pre-release app is older than its release; `manifestNeedsNewerApp`).
`buildModelList` appends one display-only `ModelInfo` per entry, after the models: `role: 'unknown'`
(the union's one non-role member), `declaredRole?`, `needsNewerApp: true`, `state: 'unsupported'`,
`recommended: false`, no `download`, `filesPresent` (every declared file exists; existence only). The
sell gate reports each entry as a problem. Frozen for every later release to meet: the app-update plan's
Appendix B, with the release rules in [`app-updates.md`](app-updates.md) §6.11. Three of them rest on how
release 1 reads the folder (T2.7's F-23 review, T2.10): every `.yaml`/`.yml` file under `model-manifests/`
(any case, any depth) but `runtime-sources.yaml` is read as a manifest, so nothing else goes there; the
minimum lives only at the top-level `min_app_version` (another spelling or place is an unknown key, and
the file is used); and a manifest is written without a byte-order mark (release 1's `.sh` scripts read a
key on a first line that starts with one as missing).
✅ **`ModelManifest.files?: RequiredFileSpec[]`** (#310) — the ADDITIONAL required files of a
weight beyond `local_path`/`sha256` (the primary — a shard set's shard 1), each
`{ localPath, sha256, download? }`. Emitted after `local_path`/`sha256`/`download`/`mmproj` in the
YAML (key-order rule — see "Drive layout, scripts & packaging" below). `manifestFiles()` appends
these as `ManifestFile.kind: 'extra'` (the union is now `'weight' | 'mmproj' | 'extra'`;
`ChecksumLabel.file` gained `'extra'` too), so every consumer that walks `manifestFiles()`
— `computeInstallState`, the verify-bar/load-progress byte totals, the #114 prefetch list, the
re-verify cache invalidation, `verifyDriveModels`, `buildChecksumsJson` — covers the whole weight
with no further change. Validator: each member requires a drive-relative, non-repeating
`local_path` and a `sha256`; a per-file `download` is all-or-nothing with the top-level `download`;
a `local_path` matching the `-NNNNN-of-NNNNN.gguf` shard convention must be index 00001 and
`files:` must declare exactly the remaining siblings (shard-completeness rule). An empty `files:`
list is rejected. No forward-compat `format` marker yet — an older build ignores `files:` and
reports shard 1 `installed` (known limitation; #311 owns a marker decision).
✅ **`services/runtime/`** — `ModelRuntime` interface + `RuntimeManager` (single active runtime,
restart on switch) + `MockRuntime` (health ok; `chatStream` stubbed until Phase 3). Factory swap →
`LlamaRuntime` in Phase 10. `RuntimeStatus` shape per `shared/types.ts`.
**Local-api wave P1 (additive):** `RuntimeChatOptions.lane?: 'in-app' | 'external'` (omitted =
`'in-app'`) marks the admission lane; the manager wraps the factory-returned runtime in a
generation-gate decorator (`active()` hands out the decorated instance).
**#1003 (follow-ups wave 7, additive):** `RuntimeChatOptions.auxiliary?: boolean` marks a helper call inside a turn
(today only the cross-language translation, `rag/cross-language.ts`). It streams as any call and sends the same
request body, but `LadderRuntime` and `MockRuntime` do not mark the runtime warm for it, so `RuntimeStatus.warmedUp`
stays false until the turn's answer streams (the #39 hint). Omitted = `false`, the behaviour before.
**`RuntimeManager.isExternallyBusy()` is the external-admission predicate** (any in-flight
generation OR no active runtime — fail closed, covers the start window + #109 warm-up);
`isGenerating()` is the narrower any-lane read. `RuntimeManager.setExternalPreemption(hook)`
registers the local-API admission's abort hook — fired on EVERY in-app generation entry, then the
gate awaits external teardown, bounded ~5 s (D8). Gate counts are epoch-reset on every model
start/stop (leak self-heal). `ExternalGenerationBusyError` is the typed same-frame refusal an
external-lane `chatStream` pull throws while the in-app lane is active or another external stream
runs (HTTP layer maps it to 429). External-lane consumer contract: the stream generator MUST be
settled on every exit path (`finally { await gen.return() }`).
`services/local-api/admission.ts`: `LocalApiAdmission.tryAdmit(id, signal?) → Admission | 'busy' |
'locked' | 'aborted'`; `Admission = { id, signal, ready: Promise<boolean>, release() }` (queue
depth 0–1, ~30 s cap; `abortAll(reason)` = pre-emption AND teardown; invariant `ready:false ⇒
signal aborted`; holders release only AFTER the stream generator settles — releasing mid-teardown
would spuriously refuse the queued waiter at promotion).
**Local-api wave P2 (additive):** `AppSettings` gains `localApiEnabled: boolean` (default false,
D3), `localApiPort: number` (default 4980, clamped [1024, 65535] by `updateSettings`), and
`localApiTokenRequired: boolean` (default true, D4). **The access key itself never enters
AppSettings** (`getSettings` spreads every stored row to the renderer on three IPC surfaces) — it
lives in the dedicated single-row workspace-DB table `local_api_token (id=1 CHECK, token,
updated_at)`, read/written ONLY by `services/local-api/token.ts` (`getOrCreateToken` /
`rotateToken` / `maskToken` — `hr-` + 32 bytes base64url; masked form `hr-…<last4>` is all the
renderer ever sees; encrypted at rest on an encrypted workspace, unreadable pre-unlock — D7).
New audit event `local_api_toggled` (metadata `{ enabled: boolean }` ONLY — the audit-log export
writes metadata verbatim to plaintext outside the vault); `localApiEnabled` +
`localApiTokenRequired` join the `privacyKeys` settings_changed allowlist (booleans only, port
excluded).
**Local-api wave P3 — the exposed HTTP contract (what external apps code against; the
client-facing rendering of this same contract is [`local-api.md`](local-api.md) §6, which must be
updated in the same change whenever anything below moves):**
`LocalApiServer` (`services/local-api/server.ts` + `handlers.ts`) binds **127.0.0.1 AND ::1**
(O5; never 0.0.0.0; no-IPv6 machines degrade to v4-only; the two listen calls, `127.0.0.1` and
then `::1` on the same port, are pinned by `local-api-server.test.ts` "listens on 127.0.0.1 AND
::1, never 0.0.0.0; the two listeners share the port"), default port **4980** (O1).
Every response carries `Server: HilbertRaum/<version>`. Pipeline order (security contract):
Host (loopback names only; absent ⇒ 403) → OPTIONS ⇒ 403 `no_cors` (before the Origin check;
**no CORS header is ever emitted**) → Origin (`http(s)` non-loopback + literal `null` ⇒ 403;
absent/custom app schemes pass) → content-type (POST = `application/json`, charset tolerated; else
415) → Bearer auth (constant-time; when token NOT required a present Authorization is IGNORED; both
routes gated) → route.
Routes (D6 — nothing else): **GET `/v1/models`** → `{object:'list', data:[{id, object:'model',
owned_by:'hilbertraum', context_window}]}`; never consumes an admission slot; distinct probe
outcomes: 200 running · 503 `model_starting` + Retry-After · 503 `model_not_loaded`.
**POST `/v1/chat/completions`**: messages = role∈{system,user,assistant} × string content
(text-only content-parts flatten; image parts 400); capability fields (`tools`/`functions`,
`audio`/`modalities`, `n>1`, `response_format.type:'json_object'`) → 400 `unsupported_field`
naming the field; benign fields (`top_p`, penalties, `n:1`, `user`, `stream_options`) accepted
and IGNORED (v1 does not pass them through — deviation noted in the wave log);
`response_format.json_schema` → grammar-constrained decoding (`responseSchema[Name]`).
External generations run `lane:'external'`, mode balanced (thinking OFF), `max_tokens` clamped
to the launched context window. **Streaming**: role-first `chat.completion.chunk` → content
deltas → `finish_reason` chunk → `data: [DONE]`. **Non-streaming** (SDK default): one
`chat.completion` object. **`usage` is deliberately ABSENT in v1** (the SSE reader discards
token counts; documented rather than fabricated). Client disconnect aborts the generation in
both modes. Errors are OpenAI-shaped `{"error":{message,type,code}}`: 400 invalid/unsupported ·
401 `invalid_api_key` · 403 permission (`forbidden_host`/`forbidden_origin`/`no_cors`) ·
404 `unknown_route` · 413 `body_too_large` (counted bytes, 1 MB; Content-Length never trusted) ·
415 · 429 `busy` + Retry-After (derived from measured tok/s; ~5–180 s, default 30) ·
502 `runtime_unresponsive` · 503 `model_starting`/`model_not_loaded`/`workspace_locked`/
`server_stopped` (`model_starting` from the start REQUEST on, its weight check included — #599). **Pre-emption (D8)**: an in-app turn aborts the external stream → in-band
`{"error":{type:'server_error', code:'preempted_by_user'}}` frame, stream closes **without**
`[DONE]` (retry-with-backoff); teardown uses code `server_stopped` the same way: for the active request, for the one waiting in the queue, and for a request that arrives while a stop, a disable or a re-port is pending or running (#859). **A deliberate model
stop or switch (#600)** ends the active request first with the model gate's own code — `model_not_loaded`
after a stop, `model_starting` (+ Retry-After) after a switch or a stop the app follows with a start
(`stop({ startFollows })`: an engine update, the demo → real engine restart); 503 before any bytes, the
same in-band frame after, and the same 503 for a request queued behind it (`LocalApiServer.endForModelChange`,
called from the runtime's model-stop hook). Baseline
limits: headersTimeout 10 s, requestTimeout DISABLED (CPU generations exceed 300 s; watchdogs +
a 15 s SSE drain-timeout reclaim wedged slots — the runtime's CB-5 watchdogs end a wedged
sidecar with 502 `runtime_unresponsive`: no headers in 180 s, then before the first token 120 s
of silence or 10 min without prompt progress, then 30 s without text; `local-api.md` §6.7, #598), body-idle 30 s (body phase only),
maxConnections 16 per listener: one on 127.0.0.1 and one on ::1, so up to 32 at once. Lifecycle: `ctx.localApi` built in initBackend; started ONLY from the three
post-unlock seams via `maybeStartLocalApi` when policy ∧ setting permit (D3/D7) — both seams
delegate to `applyLocalApiSettings` (one gate); stopped first in `runLockTeardown` (best-effort,
pinned) + `performShutdown` (pinned); start/stop/applySettings are SERIALIZED inside the server
(a disable racing a mid-bind start acts on the settled state); `LOCAL_API_SETTINGS_KEYS`
(`shared/local-api.ts`) is the change-detection list; a failed bind lands in
`LocalApiStatus.lastError` (`'port_in_use' | 'start_failed' | null`) — the P4 card's error
surface. Abort classification uses the shared `isAbortError` + typed `isExceedContextError`
(never message regexes); a queued waiter re-resolves runtime + status after promotion (a model
switch during the wait can never stream from the stopped runtime); reclaimed/truncated streams
count as rejected, never served. `isStrictLoopbackHostname` (`shared/local-api.ts`) is the ONE
enforcement-grade loopback classifier (Host + Origin; handles WHATWG's bracketed
`URL.hostname` for IPv6).
**Policy ceiling (O3/O4 owner-ratified 2026-08-18):** `PrivacyPolicy.network.allowLocalApi`
(file key `allow_local_api`, restrict-only) — DEFAULT true / STRICT false / **STANDALONE true**
(O3: without it the feature is policy-dead on every GitHub-release install; the setting stays
default-off behind consent). There is deliberately NO `PolicyStatus` copy field: the
Settings card reads the ceiling from `policy.network.allowLocalApi` and derives its effective
state with `localApiEffectivelyEnabled(policy, setting)` — the SAME single derivation the P3
start seams use (policy ∧ setting). `prepare-drive` writes
`allow_local_api: false` explicitly on commercial drives, `true` on `--dev` drives (O4;
`buildPolicyJson` is canonical, script-drift-pinned in both provisioning scripts).
**Absent-key rule (owner decision 2026-08-18):** the key is newer than the drives in the field, so
`mergePolicyObject` treats an ABSENT `allow_local_api` as "not yet decided" and inherits the
permissive `DEFAULT_POLICY` value rather than the packaged build's STRICT base — otherwise every
pre-wave drive would have been silently policy-denied. Distinct from two neighbours that still fail
CLOSED: a value that is present but not a boolean falls back to the base, and a MALFORMED file never
reaches the merge at all (`parsePolicy` returns the base, the M-4 rule).
**Renderer surfaces (local-api wave P4).** `AppStatus.localApi?: LocalApiStatus | null` —
additive + optional (the `translationDevice` shape), read live off `ctx.localApi?.status()`;
null when no server object exists. `LocalApiStatus` = `{ running, port, tokenRequired,
requestsServed, rejectedCount, lastError, externalActive, lastPreemptedAt }` — **counts and
flags only**, nothing that could describe a caller or a prompt (D1); `externalActive` +
`lastPreemptedAt` (epoch ms of the last D8 pre-emption) exist so the Settings card raises its
concurrent-use warning only while it is TRUE, not permanently. Three IPC channels carry the
access key, and nothing else does: `localApi:getConnectionInfo` →
`LocalApiConnectionInfo { serverAddress, maskedKey }` (`hr-…abcd` — the full key never crosses
IPC), `localApi:copyKey` → boolean (Electron `clipboard` write MAIN-side + a best-effort clear
after 60 s, or at a quit before that, if the clipboard still holds it), `localApi:regenerateToken` →
`LocalApiConnectionInfo` (rotates AND calls `LocalApiServer.abortExternalRequests`, because
auth is checked once at admission — SEC-F6). All three refuse via `workspaceAdmitsWork`.
`localApiServerAddress(port)` and `MIN/MAX_LOCAL_API_PORT` live in `shared/local-api.ts` so the
card, the write gate, and the docs cannot disagree about the pasteable URL or the clamp.
✅ **IPC** `src/main/ipc/registerModelIpc.ts` — `listModels(lazyVerify?: boolean)` (#138 D-7:
the RT-3 param — `true` hashes only the active model on a cold cache. Since #382 every routine
caller passes it: the gate-into-chat path, the Performance screen and an ordinary Models-screen
visit. It is omitted — hashing the full set — only by the Models screen's explicit "Check all
model files" action), `selectModel`, `startRuntime`,
`stopRuntime`; wired in `initBackend()`. `ctx` now carries `runtime` + `manifestsDir`. Runtime stopped
on `will-quit`. Preload exposes all four. **Models screen** renders states/license/recommend/verify/
select/start-stop. Hardware profile now comes from the **persisted Phase-7 benchmark**
(`lastBenchmark?.profile ?? 'UNKNOWN'`); the old `LITE` stub is gone.

### Chat + streaming (Phase 3 live)
✅ **`services/chat.ts`** (spec §7.6) — `createConversation`, `listConversations`,
`getConversation`, `listMessages`, `appendMessage`, `deleteLastAssistantMessage`,
`maybeSetTitleFromFirstMessage`, `buildSystemPrompt` (verbatim spec §7.6 base prompt, exported as
`BASE_SYSTEM_PROMPT`), `buildChatMessages`, and the streaming orchestrator
`generateAssistantMessage(db, runtime, conversationId, { signal, onToken })`. UUID v4 ids,
ISO-8601 UTC timestamps. **Message order = `created_at ASC, rowid ASC`** (rowid breaks
equal-ms ties → stable turn order). **System prompt is built per request, NOT persisted**; the
`messages` table holds only user/assistant turns. `Conversation`/`Message` shapes per
`shared/types.ts`. `messages.citations_json` stays null until Phase 6.
`messages.pack_outcomes_json` (#301 P4, findings M6/M7) is additive and null on every
pre-P4 row and every message with no knowledge pack in scope — see "Knowledge packs"
below for the shape and the whitelist that parses it.
`messages.truncated_cause` (#498) is additive and nullable: `'context' | 'cap' | 'repeat'` next to
`messages.truncated`, surfaced as `Message.truncatedCause` (`TruncationCause`) and written
only alongside `truncated: true`. NULL on every complete reply and every pre-#498 row — a
truncated legacy row reads back as `'context'`, the flag's historical meaning — and it is
carried verbatim through the regenerate delete/restore snapshot (`DeletedMessage`).
`'repeat'` (#994, follow-ups wave 7) marks a whole-document answer the app stopped because it kept
repeating itself ([`rag-design.md`](rag-design.md) §14.10). An app older than that release reads it
as an unknown value, so as `'context'`: its tooltip then advises a larger context, a harmless
setting hint on a rare answer.
`messages.ended_early` (#600) is additive and nullable: `'model' | 'user' | 'lock'` (`EndedEarly`),
surfaced as `Message.endedEarly`: `'model'` = the user stopped or switched the chat model mid-turn
(#600), `'user'` = the chat's Stop button, `'lock'` = "Lock now" or quit (both #612). On an assistant
row the partial was cut ("Reply stopped"; stamped by `persistAssistantMessage` from the turn's abort
reason, `endedEarlyCause` in `chat/ended-early.ts` — a bare abort carries no cause — and never on a
row with `truncated` set, #742: the two flags do not share a row); on a
user row the question got no answer (`markUnansweredQuestion`, last visible row only). Its OWN column,
never a `truncated_cause` value — an older app reads an unknown cause as "raise the context size" and
ignores this column. Unknown values read back as undefined; carried verbatim through `DeletedMessage`.
✅ **Title:** new conversations are `"New chat"`; first user message sets the title (≤60 chars),
later messages don't overwrite it. Conversations list newest-updated first.
(Phase 42: the default is persist-canonical English — `t('en', 'main.chat.defaultTitle')`,
value unchanged — and display-mapped to the UI language at render, D-L4.)

### Streaming contract (LOCKED — Phase 3; one ADDITIVE channel in Phase 20)
Main → renderer over per-conversation IPC event channels keyed by the **conversation id**
(one active stream per conversation): `chat:token:<id>` (one token/event) / `chat:done:<id>`
(final assistant `Message`) / `chat:error:<id>` (error string). Helpers in `src/shared/ipc.ts`
`STREAM`. Preload exposes `onToken/onDone/onError(requestId, cb) → unsubscribe`. In addition,
`sendChatMessage(conversationId, content, options?)` resolves with the final assistant `Message`,
so callers can simply `await` it; the event channels drive incremental UI.
**Phase 20 (additive):** `chat:reasoning:<id>` (preload `onReasoning`) carries Deep-mode
thinking deltas; token events still carry ONLY answer text. Reasoning is never persisted and
never replayed (D6) — see "Answer-depth modes" below.
**Cancellation:** `ipc/registerChatIpc.ts` keeps a per-conversation `AbortController` map;
`stopGeneration(conversationId)` aborts it → `chatStream` stops on `options.signal`, the partial
reply is persisted (marked `endedEarly: 'user'`, #612; a turn with no answer yet marks its question
`'user'`), a normal `done` fires. "Lock now" and quit abort the same way with `'lock'`; a re-ask they
cut restores its predecessor, as a model stop does below (#612).
**Model stop or switch mid-turn (#600, additive — channel shape unchanged):** the runtime's
model-stop hook aborts every in-flight turn with `endedEarlyAbortReason('model')` BEFORE the sidecar is killed,
so the turn ends exactly like a Stop (`done`, partial persisted) — the partial carries
`endedEarly: 'model'`, a re-ask whose saved answer carries that marker restores its predecessor
instead (one transaction; a complete answer saved before the stop landed stays), and a turn with no
answer marks its question. A sidecar that DIES under a turn instead (crash, OS kill) rejects with
`RuntimeConnectionLostError` → `chat:error:<id>` with the friendly `main.chat.connectionLost` copy; its
partial is not persisted (the F-02 rule).
**Mid-stream runtime failure (audit 2026-07-16 F-02, additive — channel shape unchanged):** an
in-band SSE error frame from the runtime rejects the stream (`ChatStreamError`) instead of
ending it cleanly, so a partial can never persist as a complete answer; it reaches the renderer
on `chat:error:<id>` as the friendly localized `main.chat.streamError` copy (still an error
string). The structural server reason goes to the local log only — never to the renderer.
**Regenerate:** `sendChatMessage` with `options.regenerate = true` deletes the last assistant
message and re-streams from existing history (no new user turn).
**What `done` carries when a re-ask ends with no new answer (#779, additive — channel shape unchanged):**
the previous answer is restored, and `done` (and the invoke's resolved value) is that restored `Message`
— for a Stop before the first token (CB-2) and for an abort thrown before anything streamed (a Stop,
model stop, lock or quit during document search, the reranker, a knowledge-pack arm or the
categorizer). A non-abort failure restores it too but stays an error (`chat:error:<id>`, the invoke
rejects). One documented twin carries an empty `Message` instead: a Stop while the re-ask is still parked
waiting for the chat slot behind a deep-index build. Nothing was deleted then, so the previous answer
stands untouched; the renderer re-lists the conversation after the invoke resolves and does not read the
`done` payload (it never subscribes to `onDone`).
**Send again (#613, additive):** `sendChatMessage(conversationId, '', { resendMessageId })` and
`askDocuments(conversationId, '', skillInstallId, false, pinnedDocumentId, resendMessageId)` answer the
conversation's unanswered last question: the user turn with that id, which must still be the last visible
message (else `main.chat.nothingToResend`, nothing streamed or written). No user turn is appended and
nothing is deleted; `regenerate` wins when both are set. The attempt clears that question's
`ended_early` when it starts (slot held) and sets it again if it too ends early.
**Decision (documented):** `sendChatMessage` does **not** auto-start a runtime — a chat needs a
model explicitly started on the Models screen. No active runtime → handler throws; Chat screen
shows a "start a model" empty state linking to Models. (Heavy llama.cpp start in Phase 10 stays an
explicit user action; keeps the boundary clean.)
✅ **`MockRuntime.chatStream`** now emits a deterministic reply token-by-token (12 ms/token) that
echoes the last user message, honouring `options.signal` for prompt cancellation. **Chat screen**
(`renderer/screens/ChatScreen.tsx`): conversation list, streamed transcript with a live cursor,
stop, regenerate, per-message copy, and the no-runtime empty state.

### Answer-depth modes (Phase 20 live)
✅ `ChatOptions.mode` (`'fast' | 'balanced' | 'deep'` = `ChatDepthMode`) is **read** now:
per message over IPC (enum-guarded in `registerChatIpc`), sticky per conversation in the
renderer for the session (NOT persisted — no schema change). Threads
`generateAssistantMessage` → `RuntimeChatOptions.mode`; the single mapping site is
`runtime/llama.ts` `requestParamsForMode` (D4): fast = thinking off + temp 0.7 + 1024-token
cap · balanced/omitted = thinking off, server defaults · deep = thinking on + temp 0.6.
Explicit `maxTokens`/`temperature` win over mode-derived values.
✅ **Thinking switch (D5):** per-request `chat_template_kwargs: { enable_thinking }` on
`/v1/chat/completions`, ALWAYS sent explicitly (the runtime default is thinking ON for capable
templates — verified on b9585, and on the b11146 pin: `reasoning_content` deltas, no `<think>` in
content, #512). Chat sidecars spawn with **`CHAT_SERVER_ARGS` = `--jinja --reasoning-format
deepseek -lv 4 -np 1`** (the first two pin the mechanism's preconditions; `-lv 4` prints the
load log the placement parser reads; `-np 1` = one server slot, #319; chat only — the embedder,
reranker, translation and vision sidecars keep their own args). Reasoning streams as
separate `delta.reasoning_content` frames → `RuntimeChatOptions.onReasoning(delta)` →
`chat:reasoning:<id>`; the generator yields answer text only.
✅ **D6:** `stripThinkBlocks` (services/chat.ts) scrubs `<think>…</think>` (incl. an unclosed
trailing block) from persisted assistant content (chat + grounded) and from assistant turns
replayed as history. The collapsed live "Thinking…" block in the streaming bubble is the only
reasoning surface, and it disappears once the persisted reply lands.
✅ **Deep gating:** manifest `supports_thinking_mode` → `ModelManifest.supportsThinkingMode`
(optional boolean, default false) → `RuntimeStatus.supportsThinkingMode` (enriched by the
`getRuntimeStatus` handler for the running model only) → the composer offers Deep only when
true (stale Deep choices coerce to Balanced at send). `askDocuments` never passes a mode —
document answers always run balanced (deep-grounded = wave 2).
✅ **Kit bundled set (#766):** manifest `bundled_on_preconfigured_drive` →
`ModelManifest.bundledOnPreconfiguredDrive` (optional boolean, default false; a non-boolean is a
validation error). Read only by the sell gate (`assertCommercialDrive`) and, flat, by the scripts
(`fetch-models --bundled`, `verify-models --kit`, the builder's license pre-flight). The app never
reads it at runtime.
✅ **Speculative decoding (#182):** manifest `speculative_decoding` (closed enum, today only
`mtp`, chat role only) → `ModelManifest.speculativeDecoding` → `RuntimeStartOptions
.speculativeDecoding` (supplied by `startModelRuntime`, explicit `null` when absent) → the start
ladder's **rung 1a**, which spawns with `CHAT_SERVER_ARGS` + `MTP_SERVER_ARGS` = `--spec-type
draft-mtp --spec-draft-n-max 2`. The manifest names a scheme and NEVER supplies arguments (the
flag list is code-owned; extras are appended last in `buildArgs`, so a free-form field could
override `--host`). The ladder gates the rung on the budget device (`primaryUsefulDevice`) having
the weight's bytes + `MTP_VRAM_HEADROOM_MB` free, and forced-CPU rungs never carry the flags. Design record:
`architecture.md` "MTP speculative decoding".
✅ **Prompt cache (#512; replaces the #399 D5 family gate):** manifest `disable_prompt_cache`
(optional boolean, default false = cache on; chat role only; a non-boolean or another role is a
validation error) → `ModelManifest.disablePromptCache?: true` (ABSENT unless true) →
`RuntimeStartOptions.disablePromptCache` (supplied by `startModelRuntime` as an explicit boolean) →
the chat argv builder (`LlamaRuntime`), which appends exactly ONE `--cache-ram` after
`CHAT_SERVER_ARGS` and before the rung args: `0` when the field is true, else
`min(8192, floor(total RAM MiB / 8))` from `os.totalmem()` (`shared/prompt-cache-rules.ts`,
`promptCacheServerArgs`). The manifest states a fact and never supplies the flag. Chat only — the
embedder, reranker, translation and vision sidecars pass no `--cache-ram`. `RuntimeStartOptions.family`
(the #399 gate's input) is gone. An older app ignores the unknown key, i.e. keeps the cache on.
✅ **Graphics-memory cache term (PR #308 audit decision 11, 2026-09-06):** manifest
`estimated_context_cache_gib` (optional; a number ≥ 0 — wrong type or a negative value is a
validation error, never a silent default) → `ModelManifest.estimatedContextCacheGib?: number`
(ABSENT when omitted; the 0.5 GiB default is the picker's, `VRAM_DEFAULT_CONTEXT_CACHE_GIB`). It is
the per-model context-cache term of `estimateGraphicsNeedMib` (services/models.ts, §6.6 rule C):
the cache the runtime allocates at the model's recommended window under the app's launch (ubatch
2048, and — since the 2026-09-07 `-np 1` decision on issue #319 — **ONE server slot**, not b9849's
four unified ones). Carried by exactly the seven decision models (Gemma 4 12B 2.4, 26B-A4B **0.8**,
E2B 0.1, Qwen3.8 27B UD-Q4/Q5 **0.9**, Qwen3.5 9B **0.3**, 4B **0.2**), the Qwen3.5 9B UD-Q3_K_XL
sibling's 0.3 (2026-11-20: same architecture, and the f16 cache does not depend on the weight
quantization) and TranslateGemma's measured
0.75 for its sidecar's headroom gate (#473); all nine are pinned in `committed-catalog.test.ts`; the
GGUF-header estimate (BUILD_STATE §5 item 22 (e)) retires it.
Six are DERIVED from the launch config; the 26B-A4B's is MEASURED off its first hardware start
(#412, 2026-09-08 — the derived 1.5 it replaced was 2.02× the 760.00 MiB the start logged).
✅ **Host-mapped weight share (#321, owner decision 2026-09-07):** manifest
`host_mapped_weights_mib` (optional; a number ≥ 0, validated exactly like the cache term above —
wrong type or a negative value is an error, never a silent default) →
`ModelManifest.hostMappedWeightsMib?: number` (ABSENT when omitted, and `estimateGraphicsNeedMib`
then charges the whole file to the card — the conservative direction). The weights that stay
HOST-mapped even on a FULL offload — the embedding/output tables — which the estimate subtracts from
BOTH the weights term and the 15 % working share, because neither the weights nor the buffers that
share stands for are on the card (§5 item 22 (e), 2026-09-08; #321 subtracted them from the share
only, which closed 323 MiB of the E2B's 2,748 MiB over-estimate while 2,152.50 stayed). MEASURED
per model, not derived: the app has no GGUF-header parser, so each figure is read off the
`CPU_Mapped model buffer size` line of a full-offload start under `eval/results/hardware/` (a
PARTIAL offload inflates that line with the layers that did not fit — the 9B logs 545.62 MiB at
33/33 but 824.31 at 31/33). Carried by the five models started for #318 (E2B 2,152.50, 9B 545.62,
Gemma 12B 787.50, 27B UD-Q4 682.03, UD-Q5 682.03) and, since the #391 hardware round of 2026-09-08,
by the last two as well (4B 497.31 off a 33/33 start, MoE 26B 577.50 off a 31/31 one). Those seven,
plus TranslateGemma's 787.69 (#473), are pinned in `committed-catalog.test.ts`; the seven include all
five rank-3 models, so **every model rule C can ever star carries a measured figure**. They are NOT every ranked manifest: 8 of the 15 carry none
and keep the whole file as their base — the "absent" branch below is a live case, reached by the
"Your model" estimate for a model the user installs by hand, not merely a rule for future
manifests. The
GGUF-header derivation that would have covered models never started is RETIRED (the picker judges
models the user has not downloaded, so the number has to travel in the catalog); what stays open
under BUILD_STATE §5 item 22 (e) is narrower — nothing recomputes the field when a manifest's
weights change.
**How the slot count enters the term** (§6.6 point 4, measured on the pin): the KV cache — and
Gemma's sliding-window cache — is sized in CELLS from `--ctx-size` and is counted **once** whatever
the slot count is; only the **recurrent state** is per-sequence, so `-np 1` divides just that share
by four. Hence the three Gemma terms did not move at all and the four Qwen ones did. The two 27B
figures use the MTP recurrent state (both opt into `speculative_decoding`); that does not
double-count `MTP_VRAM_HEADROOM_MB`, which gates whether rung 1a is *attempted* and covers the draft
head's own weights + KV.
✅ **Processor-path rank and step-down (2026-11-20, `model-benchmarks.md` §6.7):** manifest
`recommendation_rank_cpu` (optional; a number ≥ 0 — a wrong type or a negative value is a
validation error, never a silent default, because the field moves a recommendation) →
`ModelManifest.recommendationRankCpu?: number`, and manifest `step_down_to` (optional; a
non-empty model id, trimmed; any other type or an empty string is an error; called
`cpu_step_down_to` until §6.8 made the card path follow it too) →
`ModelManifest.stepDownTo?: string`. Both are ABSENT when omitted. The rank is read only by
`recommendModelIdForProcessor` (services/models.ts), which `recommendChatModelId` reaches for
memory class `cpu`: it replaces `recommendation_rank` there (0 = selectable but never the
automatic pick on a processor; absent = the ordinary rank). `step_down_to` names the chat
model that a benchmark under `SLOW_PICK_TOKENS_PER_SECOND` on this one steps to (absent = the end
of its chain), on the processor and, since §6.8, on a card that carries card ranks; each path
follows a link only to a target it may pick. The validator does not resolve the target id. The
committed values and the chain invariants (every target exists, is ranked on the processor, needs
no more RAM than its source, and no chain loops) are pinned in `committed-catalog.test.ts` ("§6.7
processor path"). An older app ignores both keys and gives the RAM pick.
✅ **Card-path rank and measured need (2026-11-20, `model-benchmarks.md` §6.8):** manifest
`recommendation_rank_gpu` (optional; a number ≥ 0, validated like `recommendation_rank_cpu`) →
`ModelManifest.recommendationRankGpu?: number`, and manifest `projected_graphics_need_mib`
(optional; a number ≥ 0, validated the same way; 0 is a figure, not "absent") →
`ModelManifest.projectedGraphicsNeedMib?: number`. Both are ABSENT when omitted. When ANY chat
manifest carries `recommendation_rank_gpu`, `recommendModelIdByVram` ranks by it (absent = the
ordinary rank) and picks the highest-ranked model that fits the card outright, so §6.6 decision 2
does not apply to such a catalog. `projected_graphics_need_mib` is llama.cpp's own fit projection
("projected to use N MiB of device memory") read off a full-offload start under the app's launch
(the manifest's context, `-np 1`, batch and ubatch 2048, its speculative decoding). Where present,
`estimateGraphicsNeedMib` returns it plus `VRAM_FIT_MARGIN_MIB` (1,024) and the derived terms
(weights, `host_mapped_weights_mib`, `estimated_context_cache_gib`) do not enter. That moves the
picker's fit and the Performance screen's pre-start estimate for a discrete card. The sidecar gates'
`chatGraphicsShareMib` does not read it. Every value is pinned to its row of
`eval/results/hardware/i9-9900x-rtx-3090-24gb-128gb/projected-graphics-need-b12110-20261120.tsv`,
and every model the card path can pick must carry one (`committed-catalog.test.ts`). A pin bump
re-reads them. An older app ignores both keys and keeps rule C on the derived estimate.

### Document ingestion (Phase 4 live)
✅ **`services/ingestion/`** (spec §7.7). Full detail in [`docs/rag-design.md`](rag-design.md).
- **`parsers/`** — `DocumentParser` interface (`{ segments: ExtractedSegment[], mimeType }`) +
  registry (`selectParser`, `supportedExtensions`). Adapters: `TxtParser` (.txt/.text/.log),
  `MarkdownParser` (.md/.markdown/.mdown; segment per ATX heading, `sectionLabel`), `PdfParser`
  (.pdf; pdfjs-dist **legacy** build, no worker; segment per page, `pageNumber`), `DocxParser`
  (.docx; mammoth raw text; segment per paragraph), `CsvParser` (.csv/.tsv; papaparse; rows →
  `header: value` lines). Pure-JS, **lazy-imported** inside `parse()`.
  **Phase 36 additions:** `AudioParser` (.wav/.mp3/.flac/.ogg — the R-W2-verified list; packs
  whisper segments into ≤400-word `ExtractedSegment`s labeled `sectionLabel: "mm:ss–mm:ss"`),
  and `parse(filePath, ctx?)` gained an ADDITIVE optional `ParseContext`
  (`{ transcriber?, onProgress?, workDir? }`) — text parsers ignore it. `IngestionDeps` gained
  optional `transcriber` + `onTranscribeProgress(documentId, percent)` (the embedder-injection
  precedent); `isAudioPath()` + `summarizeImportPaths()` exported for the IPC layer.
- **`chunker.ts`** — `chunkSegments(segments, opts?)` → `DocumentChunk[]`. `CHUNK_DEFAULTS =
  { chunkSizeTokens: 500, chunkOverlapTokens: 80, maxChunks: 1000 }`. **Token counting is an
  approximation** (`approxTokenCount`: 1 whitespace word ≈ 1 token, a space-less-script character ≈ 1
  token, a word over 16 characters `ceil(len / 4)`). Windows step by
  `size − overlap`, overlap clamped `< size`, no chunk crosses a segment boundary (so each chunk
  has exactly one `pageNumber`/`sectionLabel`), global cap at `maxChunks`.
- **`index.ts`** — lifecycle + persistence. `createQueuedDocument`, `processDocument` (never
  throws: failures → `failed` + `error_message`), `reindexDocument`, `listDocuments`,
  `getDocument`, `deleteDocument`, `expandPathsWithSource` (the async walk the import runs, #274;
  the synchronous `expandPaths` is the tests' reference walk, #687), `documentsDir`. Statuses
  `queued→extracting→chunking→embedding→indexed` (+`failed`/`deleted`); `embedding` writes the
  vectors (Phase 5).
- **DB:** `documents` (status, `original_path`, `stored_path`, `sha256`, `mime_type`,
  `size_bytes`) + `chunks` (`chunk_index`, `text`, `source_label` = document title,
  `page_number`, `section_label`, `token_count`). `chunkCount` is computed per `listDocuments`.
- **Types:** `DocumentInfo`, `ImportJob`, `ImportJobStatus`, `IngestionStatus` (already in
  `shared/types.ts`) filled to match.

### Document storage + import model (LOCKED — Phase 4)
- **Stored copy.** Imports are **copied into `workspace/documents/<id><ext>`** (`stored_path`);
  `original_path` is also kept. `<ext>` is the extension of the document's `title`, which is the
  file name without trailing spaces, and without trailing dots when a supported extension is then
  left (#918: `report.pdf.` → `report.pdf`, "Washington, D.C." unchanged); the parser, the MIME
  type and the export names read the same title. A refused file whose extension would give its copy a
  name the start's crash sweep removes (one that starts `.parse`, or `.tmp`) keeps its copy without an
  extension, `<id>[.enc]` (#1053). Self-contained drive: re-index re-parses the stored copy; delete
  removes the stored copy + chunks + embeddings + row (never the original).
- **Async-with-polling.** `importDocuments(paths, options?: ImportOptions)` (#138 D-7: `options`
  carries `destination` — `{ kind: 'conversation', conversationId }` files a chat attachment —
  and `pickerToken`, the D1 capability below) expands the selection, inserts `queued` rows,
  returns `{ jobId, documentIds }`, then ingests **sequentially in the background**. The
  `documents` table is the per-file source of truth (survives restart); the `ImportJobStatus`
  aggregate is **in-memory** in `registerDocsIpc.ts`, read via `getImportJob(jobId)` (unknown job
  → `done:true` so pollers stop). The **Documents screen** polls `getImportJob` + `listDocuments`
  every 400 ms while a job runs. No streaming channel is used (ingestion progress is coarse).
- **Picker.** `pickDocuments('files' | 'folder')` opens the OS dialog in **main**
  (renderer has no dialog access); Windows can't mix file+dir selection, hence the mode.
  **#138 (D-7):** it returns `PickDocumentsResult` — `{ paths, token }` where `token` is the
  ONE-TIME picker capability (vuln-scan D1): `importDocuments` resolves a picker import from
  the token main-side and ignores renderer-supplied paths for that flow.
- **Mount re-attach (#141/DOC-1).** `getActiveImportJob(): Promise<ImportJobStatus | null>` —
  parameterless read of the in-flight import (at most one runs), so the Documents screen
  re-attaches its progress poll on mount (the `getReindexAllJob` recovery pattern).
- **Documents screen** (`renderer/screens/DocumentsScreen.tsx`): import files/folder, per-file
  status badge + chunk count + size, error surfacing, delete + re-index.

### Embeddings + vector search (Phase 5 live)
✅ **`services/embeddings/`** (spec §6, §7.8, §9.2). Full detail in [`docs/rag-design.md`](rag-design.md) §6.
- **`index.ts`** — `Embedder` interface (`id`, `dimensions`, `embed(texts) =>
  Promise<Float32Array[]>` — L2-normalized, one per input); `encodeVector`/`decodeVector`
  (Float32 ↔ BLOB; decode copies to a 4-byte-aligned buffer); `cosineSimilarity`; and the
  `VectorIndex` class (`search(queryVector, topK)` linear-scan cosine → `{ chunkId, score }[]`
  sorted desc, dimension-mismatched rows skipped; `searchText(query, topK)` embeds then searches).
- **`mock.ts`** — `MockEmbedder` (`createMockEmbedder`): deterministic feature-hashing vectors
  (SHA-256 tokens → signed buckets → L2-normalize), zero network. `MOCK_EMBEDDING_DIMENSIONS =
  384`, `MOCK_EMBEDDING_MODEL_ID = 'mock-embedder'`.
- **Ingestion wiring:** `processDocument`/`reindexDocument` accept `IngestionDeps
  { embedder? }`; the `embedding` step embeds all chunks in one batch and inserts `embeddings`
  rows tagged with `embedder.id`. `registerDocsIpc` passes `ctx.embedder` only (since rag-design
  §10 it no longer passes the `activeEmbeddingModelId` setting into ingestion; the
  `embeddingModelId` override no production caller set was removed by #660). **`AppContext` now
  carries `embedder`** (created in `main/index.ts`).
- **`embeddings` table** (spec §8, already existed): `chunk_id` PK, `embedding_model_id`,
  `vector_blob` (raw Float32 bytes), `dimensions`, `created_at`. No new IPC (askDocuments = Phase 6).

### RAG chat with citations (Phase 6 live)
✅ **`services/rag/index.ts`** (spec §7.6, §7.8). Full detail in [`docs/rag-design.md`](rag-design.md) §8.
- **`retrieve(db, embedder, question, settings)`** → `{ chunks: RetrievedChunk[], citations:
  Citation[] }`. Embeds the question, `VectorIndex.searchText(topKInitial)`, joins hits →
  `chunks`, drops `< minSimilarity`, **dedups by `(document_id, page_number)`** (page-less
  chunks keyed by chunk id), trims to `topKFinal` under `maxContextTokens` (chunker's
  `approxTokenCount`; top chunk always kept), assigns `[S1]…` labels **per query (not
  stored)**.
- **`buildGroundedPrompt(question, chunks, skillFence?, truncation?, analysisBlock?)`** — pure;
  builds the grounded **user turn** only: `Question:` + the optional skill fence, partial-document
  notice and analysis block (the share-safe PII pre-scan) + `Document excerpts:` (numbered
  `[Sn] File: X | Page: 4` / `| Section: Y` + quoted text, the spec §7.8 source-context format,
  fenced by `EXCERPT_BEGIN` / `EXCERPT_END` + `EXCERPT_GUARD_LINE`, #228) + trailing `Answer:`.
  The rules are not in it: `GROUNDING_RULES` ride in the **system** message
  `GROUNDED_SYSTEM_PROMPT` = `BASE_SYSTEM_PROMPT` + `GROUNDING_RULES` (RT-2, so `cache_prompt`
  reuses them across turns). `buildGroundedChatMessages` sends that system prompt (grounded-data
  mode passes `GROUNDED_DATA_SYSTEM_PROMPT`) and replaces the **last user turn** with the
  grounded prompt.
- **`generateGroundedAnswer(...)`** — streams via the runtime and persists the assistant turn
  **with `Citation[]`** (→ `citations_json`). **Empty corpus / weak retrieval → runtime NOT
  called**; persists `NO_DOCUMENT_CONTEXT_ANSWER`, no citations.
- **`ipc/registerRagIpc.ts`** — `askDocuments(conversationId, question)`; **reuses the locked
  Phase-3 streaming contract** (`chat:token/done/error:<id>`) + the **shared in-flight
  registry** (`ipc/inflight.ts`) so `stopGeneration` cancels it. Requires a running runtime
  (same error as chat). Registered in `initBackend()`.
- **Settings:** `ragTopKInitial`/`ragTopKFinal`/`ragMaxContextTokens`/`ragMinSimilarity` on
  `AppSettings` + `DEFAULT_SETTINGS` (spec §7.8 defaults), read via `ragSettingsFrom`.
- **`Citation`** gained optional `snippet` (truncated chunk text, ≤ 600). **Renderer**:
  `ChatScreen` Chat/Ask-Documents toggle (mode is per-conversation), `askDocuments` path, and
  a per-message **Sources** panel with expandable cited snippets.
- **Phase 21 (hybrid + rerank — see the §3 entry / `docs/rag-design.md` §11):** `retrieve()`
  gained a keyword pass (`rag/hybrid.ts` over the trigger-synced `chunks_fts` FTS5 table) fused
  by RRF (k=60), and an optional trailing `reranker?: Reranker | null` param (also on
  `GroundedAnswerOptions.reranker`) that reorders candidates between fusion and dedup. Absent
  reranker + no keyword hits ⇒ byte-identical to the Phase-6 pipeline. `RetrievedChunk.score`
  is stage-dependent (cosine / RRF / rerank logit); `minSimilarity` stays a PRE-rerank cosine
  floor; citations still persist NO scores. `Reranker` lives in `services/reranker/`
  (`AppContext.reranker`, availability-selected, null default). `Embedder`/`Reranker` gained
  optional **`suspend()`** — the workspace-lock teardown that allows a lazy restart (`stop()`
  stays permanent for will-quit).
- **Issue #80 (wave R80) — the per-answer actionable skill offer:** `Message` gained optional
  **`skillOffer?: SkillOffer`**, where `SkillOffer` = `SkillSuggestion` (installId + title) +
  a required **`source: 'deterministic' | 'classifier'`** provenance marker (`shared/types.ts`).
  Persisted as the additive nullable **`messages.skill_offer_json`** (STRUCTURAL only — id +
  title + provenance, never question/document text; tolerant parse — a malformed payload reads
  as "no offer"; since the #132/#135 fix it is part of the regenerate delete/restore snapshot —
  `DeletedMessage.skillOfferJson` — so the F2/CB-2 restore legs keep the offer). Written by `askDocuments` on exactly two decision classes: the deterministic
  #54 amount-aggregation offer, and the bounded single-shot D55 grammar classification
  (`services/analysis/classify.ts` — enum of gated skill ids + mandatory `none`; every fault
  degrades to NULL). Undefined on user turns, ordinary answers, and pre-migration rows — an
  older app ignores the column. The renderer's accept action re-runs the turn through the
  EXISTING regenerate path (`askDocuments(conversationId, '', installId, true)`) — no new IPC
  channel. **#138 (D-7): the full live signature is**
  `askDocuments(conversationId, question, skillInstallId?: string | null, regenerate?: boolean,
  pinnedDocumentId?: string | null)` — the 5th param (U3/ux-6) pins a documents answer to ONE
  in-scope document (the routed-run relay passes the run's target); main re-validates it
  against the resolved scope. The composer-picker `SkillSuggestion` contract itself is byte-unchanged.

### Hardware benchmark + recommendation (Phase 7 live)
✅ **`services/benchmark.ts`** (spec §7.3, §11). Full detail in [`docs/benchmark.md`](benchmark.md).
- **`detectSystem()`** (`node:os`) → `{ os, arch, cpuModel, cpuCores, ramGb, gpu }`; never
  throws (failed probe → `''`/`0`); `detectSystem` itself always reports `gpu: null` — the
  REAL probe lives in `runtime/gpu.ts` and is **injected** by the IPC layer (Phase 16:
  `RunBenchmarkDeps.gpu: { name, useful, totalMb?, budgetMb?, memoryClass?, card? }`), keeping this module
  `child_process`-free. `name` / `totalMb` are the **budget device's** (`nextStartMemory` in
  `services/performance.ts`, PR #308 audit decisions 6/9); `totalMb` is the graphics TILE's figure
  (→ `BenchmarkResult.gpuVramMb`), never the picker's input. **`budgetMb`** (P3, decision 10) is
  the picker's input: `graphicsBudgetMib(device)` = the probe's `freeMb`, else `totalMb − 1024`
  (`GRAPHICS_IDLE_ALLOWANCE_MIB`), raw MiB; absent/null → the RAM pick. `useful` and `memoryClass`
  answer different questions: `useful` = `gpuUsefulForProfile` over ALL probed devices (the hardware
  carries a usable card; the profile bump), `memoryClass` = the NEXT start's class (honours
  `gpuMode` / `gpuAutoDisabled`, names one budget device), so `{ useful: true, memoryClass: 'cpu' }`
  is a valid input — a card present, the GPU switched off.
- **`PickerMemory`** (`services/models.ts`) — `{ memoryClass, ramGb, budgetMb: number | null, card?: CardEvidence | null }`,
  the input of `recommendChatModelId(manifests, memory, speedSignal?)`: `discrete` with a positive
  `budgetMb` → **the card path, §6.6 rule C as amended by §6.8**
  (`recommendModelIdByVram(manifests, budgetMib, ramGb, role, signal, card)`): eligible(m) =
  `fitsGraphicsMemory(m, budgetMib)` — `estimateGraphicsNeedMib(m)` = the manifest's
  `projectedGraphicsNeedMib` + 1,024 where it carries one (§6.8; every model the card path can pick
  does), else the derived (unrounded weights MiB − `hostMappedWeightsMib` ?? 0) × 1.15 +
  (`estimatedContextCacheGib` ?? 0.5) × 1024 + 1,024, whose OFFLOADABLE weights carry both the base
  and the 15 % working share (§5 item 22 (e), 2026-09-08) and whose cache term is computed for the
  app's ONE server slot since #319 — AND `recommendedMinRamGb ≤ ramGb` AND not
  `landedPartlyOnCard(m, budgetMib, card)` (a stored start of the model on this card with layers
  left off, at a context no larger than `launchContextTokens` gives the next start, with at least the
  present budget free then, within `PARTIAL_EVIDENCE_TOLERANCE_MIB` = 256). With card ranks in the
  catalog (`recommendationRankGpu` replaces `recommendationRank`) the pick is the highest-ranked
  eligible model outright; without them the RAM pick stands where it is eligible (decision 2), else
  the highest-RANKED eligible model; ties by tier then size, ranked-only guard, else the RAM pick of
  the ordinary ranks (partial-offload fallback). A slow reading then moves it once inside the
  eligible pool: with card ranks along the `stepDownTo` chain first, else (or off the chain) the
  §6.5 step. `card` is `cardEvidenceFor(settings, machineKey)` at every seam: the stored
  `modelPlacements` of this machine (and unstamped ones) plus the two context settings.
  `cpu` → **§6.7 the processor path**
  (`recommendModelIdForProcessor(manifests, ramGb, signal)`: the RAM stages over a view in which
  `recommendationRankCpu` replaces `recommendationRank`, then a slow reading follows the pick's
  `stepDownTo` chain, and one off the chain is §6.5; a catalog without either field gives
  exactly the RAM pick); `unified`, or `discrete` with no budget → the RAM pick,
  byte-identical to `recommendModelIdByRam`. Both seams build it from ONE decision: `pickerMemoryFor(s)`
  (registerModelIpc → `BuildModelListOptions.memoryClass` / `.graphicsBudgetMb` / `.cardEvidence`) and
  `probeAndPersistGpu` (→ `GpuBenchmarkInput.budgetMb` / `.card`), each calling `graphicsBudgetMib` on
  `nextStartMemory`'s device. `weightsMib(m)` is the shared unrounded GB → MiB conversion the
  Performance pre-start estimate reuses (decision 8). The committed grid, thresholds and the nine
  cache terms are pinned in `committed-catalog.test.ts` ("§6.6 rule C").
- **`classifyProfile(ramGb, { tokensPerSecond?, gpuUseful? })`** — pure; spec §11.3
  thresholds + the conservative Phase-16 GPU bump (`gpuUseful` is precomputed by
  `gpuUsefulForProfile`: ≥ `USABLE_VRAM_MB`, 5120 MiB since #321, AND not integrated) + low-tok/sec downgrade; invalid
  RAM → `UNKNOWN`.
- **`measureDriveSpeed(workspacePath)`** → `{ readMbps, writeMbps, error? }`; 8 MB temp file
  written **inside the workspace**, timed write(`fsync`)+read, **always cleaned up**, failure
  → `null` + `error`. `writeMbps` is the honest probe figure; `readMbps` is **page-cached** (RAM
  speed, not the drive — audit 2026-07-16 F-35), since #108 **retired from display** and never a
  gate input; still computed + persisted for continuity. See `docs/benchmark.md`.
- **`EffectiveReadSample`** (`shared/types.ts`, issues #108/#110/#107) —
  `{ mbps, bytes, ms, source: 'model_load' | 'checksum', modelId, at }`: an honest read sample
  measured as a byproduct of real multi-GB reads (`services/read-speed.ts` session latch).
  Honesty guards (adversarial-review round 2026-08-09): sample floors ≥ 64 MB / ≥ 250 ms, plus
  ≥ 2 GiB for `model_load` (parse/KV-alloc/graph-init fixed costs must not dominate the window);
  the source ranking (`preferCandidate` — `model_load` beats `checksum`, else newest wins; except
  that since **#404** a media-bound `checksum`, one under 100 MB/s, displaces a `model_load` and
  is not displaced by one, `benchmark.md` §6.3) is ONE
  exported rule applied by the latch, by persistence, and by the latch-vs-persisted resolution
  (`effectiveReadOrPersisted`), so a fresh session's ordinary checksum sample never overwrites last
  session's model-load sample; `'download'`-labelled hashes never sample (they read bytes the app
  just wrote — page-cache-resident, the F-35 class); a start whose install-state pass really
  hashed suppresses its own load-window sample (`suppressNextModelLoadSample` — the hash warmed
  the cache), and since **#392** (2026-09-08) so does a start over a weight hashed ANYWHERE in the
  session: `recordChecksumRead` takes the hashed absolute path and `recordModelLoadRead` drops a
  sample whose file set intersects the paths remembered for this process (main-process lifetime,
  never cleared on a workspace lock — the page cache is OS-level; a process restart is the
  pre-existing boundary). The #114 prefetch skip stays on the one-shot flag only. The shape of
  `EffectiveReadSample` is unchanged — this is a recording rule, not a field.
  Persisted as **`BenchmarkResult.effectiveRead?: EffectiveReadSample | null`** —
  optional (absent on results persisted before the field existed; `null` = nothing measured
  yet) — written by `persistEffectiveRead` (registerModelIpc), which is registered as the
  read-speed OBSERVER (fires on every accepted sample, so a background download path persists
  too) and **also re-keys the slow-read warning in place** (`upsertSlowReadWarning`): the only
  automatic benchmark runs before any model exists, so the #110 warning must track the sample
  between benchmark runs — and is removed again when a fast sample lands. Since the PR #303
  audit (M2/L2/M6) the persisted sample is **identity-gated**: it is written to, and carried
  forward from, results of THIS machine only — `lastBenchmark` when its `machineKey` is this
  machine's or unknown on either side (G3: compatibility, not provenance; an unkeyed result
  never gets a fabricated key or a history entry) **and** this machine's `benchmarkHistory`
  entry, each compared separately (`services/benchmark-persistence.ts`); a foreign headline is
  never touched, and with no eligible destination the sample stays un-handled for a later retry.
  `ranAt` is unchanged by a sample-only update. Injected into `runBenchmark` via
  `RunBenchmarkDeps.effectiveRead` (identity-gated, ranking-aware carry-forward) and
  re-resolved after the run so a sample landing mid-run is folded in, never overwritten. Feeds
  the Diagnostics "Measured read speed" row (which carries the sample's own date — the card's
  "Last run" describes the benchmark, not this row), the #110 gate, and the #107 estimate.
- **`measureTokensPerSecond(runtime)`** → `SpeedReading | null` (only when a runtime is
  active; the paragraph prompt under a 64-token cap). Since #291: `{ tokensPerSecond, basis,
  tokens }` — `basis: 'timings'` is llama-server's own `predicted_per_second` (decode only,
  prefill excluded, tokens not chunks) over `tokens = predicted_n`; `basis: 'chunks'` is the
  wall-clock chunk-count fallback for a runtime without `timings` (the mock), over `tokens`
  streamed chunks. Persisted as **`BenchmarkResult.speedBasis?: { basis, tokens } | null`** —
  optional (absent on results persisted before the field existed, which were all chunk-based and
  render as approximate; `null` = nothing measured). No migration. Beside it, since issue #322
  (2026-09-06, §6.5 amendment, owner-confirmed),
  **`BenchmarkResult.speedIdentity?: SpeedSampleIdentity | null`** = `{ memoryClass, deviceName,
  contextTokens, backend }`: the NEXT-start class and budget device at benchmark time
  (`GpuBenchmarkInput.memoryClass` / `.name`), the running model's launched window
  (`ModelRuntime.contextWindow`) and its rung (`ModelRuntime.backend`) — each of the last three
  null when unknown; normalised by `normalizeSpeedIdentity` (an unknown class nulls the record;
  absence stays absent; `null` = nothing measured). `speedSignalFor(s)` →
  `sampleCountsForNextStart(identity, nextStartMemoryFor(s, machineKey(detectSystem())))` hands the picker a sample
  that carries an identity only when the next start runs on a path NO FASTER than the measured
  one (§6.5 "Sample identity"): a card measurement counts for the same card and for a processor
  start; a processor measurement counts for a processor start only; a different card and the
  mock never count; the context is recorded, not matched; a legacy sample without the field
  steers as before.
- **`buildWarnings(...)`** — spec §11.4 friendly copy. Since #110 the PRIMARY drive warning is
  the interpolated slow-read note (`effectiveReadMbps < SLOW_EFFECTIVE_READ_MBPS = 100`; no
  sample → no warning); the write-keyed slow-drive note (`< SLOW_DRIVE_MBPS = 30`) stays as the
  secondary broken-media check with unchanged copy. Warnings warn, never block. Preflight feeds
  probe figures only and binds its note by exact canonical-English match.
- **`runBenchmark(deps)`** → `BenchmarkResult` (the existing `shared/types.ts` shape):
  detection + drive + optional tokens/sec + `classifyProfile` + `recommendChatModelId` + warnings +
  the injected `effectiveRead`.
- **`ipc/registerBenchmarkIpc.ts`** — `runBenchmark()` (`benchmark:run`); runs it, persists to
  `settings.lastBenchmark` + `settings.benchmarkHistory`, returns the result, and streams
  `benchmark:progress` (`BenchmarkProgressStep`) to the requesting window (so the Performance
  screen draws a step list only for a run IT started; any other held span gets one announced
  background line instead — #438, `benchmark.md` "An automatic run's step list") — a step only when it
  succeeded (`'drive'` only on a successful probe, `'speed'` only on an obtained reading,
  `'done'` always, and `'done'` PRECEDES the persist and the occupancy release). `performance:get`
  returns the `PerformanceSnapshot` the Performance screen renders (`current`,
  **`recommendation: LiveRecommendation | null`** = `{ modelId: string | null; basis: MemoryClass }`
  — the LIVE chat pick for the next start (PR #308 audit decision 8), computed by
  `liveChatRecommendation(settings, manifests)` in registerModelIpc.ts from the same inputs the
  `listModels` handler feeds `buildModelList`: `pickerMemoryFor(s)`, `machineRamGb()`,
  `speedSignalFor(s)` (the persisted `{ tokensPerSecond, measuredModelId }` pairing, handed over
  only when its `speedIdentity` describes a path no slower than the next start's, #322; the
  handler calls the same function), `basis` = the memory class the pick was judged against; null only
  without a catalog; `current.recommendedModelId` is the historical figure and is never rewritten —,
  `currentMachine`,
  `currentGpu` — the budget device for the next start, `{ name, totalMb, useful }` or null, the same
  device `BenchmarkResult.gpu` and the `listModels` ★ go by, never `settings.gpuProbe.devices[0]` —,
  `graphicsDevice` — the device the graphics TILE names, `{ name, totalMb, useful }` or null
  (`displayDevice` over the same eligible probe): a superset of `currentGpu` — equal to it when a
  usable card exists, else the largest device that does not look integrated even when it is under
  the usable gate (the 6 GB laptop card Vulkan reports at 5,9xx MiB, #321), else the integrated
  device; null in the SAME cases as `currentGpu` (no eligible probe, no device in it, GPU switched
  off / auto-disabled), so the tile's "acceleration is off" copy stands. Whether the card is USED
  is `currentGpu`'s question, never this field's (owner decision 2026-09-07) —,
  `otherMachines`, `running` (the `benchmark` occupancy span, read directly),
  `placement: { memoryClass, ramMb, vramMb, model, recommendedContextTokens, observed,
  observedMismatch, verdict, models: ResidentModelRow[], totals: { ramAllMb, bothOnCard,
  chatAndTranslationOnCard } }` (the
  pre-start `verdict` on a discrete card is `estimateGraphicsNeedMib(manifest) ≤
  graphicsBudgetMib(device)` — the picker's fit — with `needMb` = the unrounded weights and
  `budgetMb` = the card's total; `PlacementVerdictInput` in services/performance.ts carries
  `graphicsBudgetMb`, `manifest` and the base's `gpuName` for it),
  `observed: { lastAnswer, lastModelLoad, lastChecksum }`).
  **`benchmark:moved-drive-notice`** (§5 item 22 (a), 2026-09-08) returns
  **`MovedDriveNotice | null`** = `{ kind: 'restored'; ranAt: string } | { kind: 'measuring' } |
  { kind: 'owed' }` — what the moved-drive check did for THIS unlock session, for Home's notice.
  It is **session state, not settings**: after a restore, `lastBenchmark` is this machine's and
  nothing persisted distinguishes "restored just now" from an ordinary same-machine launch, so
  the memo is keyed like SD2's `attemptMemo` (workspace DB handle + unlock epoch) and a
  lock/unlock retires it. `restored` = this computer's stored entry was put back and **nothing
  was re-measured** (`ranAt` is that result's own date); `measuring` = a `new-machine` decision
  whose background measurement is under way (Home offers NO check for it); `owed` = that
  measurement ended in anything but a run. Null on a same-machine launch, a `first-run` on a
  fresh workspace (not a moved drive), a completed check, or a locked workspace. Nothing is
  written; the getter never throws. **P5 (M8 / DR1 / DR5), merged with
  PR #308 decisions 6/9**: `currentGpu` is `{ name, totalMb, useful } | null` — the ELIGIBLE
  probe's BUDGET device for the next start (`eligibleGpuProbe`, `shared/gpu-rules.ts`, then
  `nextStartMemoryFor` in services/performance.ts: the largest usable card, `useful` = the shared
  `isUsefulDevice` verdict on it; `name` and `totalMb` always describe one device; null with no
  eligible probe, no usable device, or the GPU switched off / auto-disabled — the screen never
  falls back to the raw settings probe, and reads `getSettings` for the two GPU flags only);
  `current` gets that device folded in (name and memory together) only for the current machine
  and only when it predates `gpuVramMb`; `placement.memoryClass` and `placement.vramMb` are the
  NEXT start's (`cpu` / null when the flags force the processor, whatever the probe lists — the
  same answer `pickerMemoryFor` gives the Models ★; on Apple Silicon the class stays `unified`
  there and only `vramMb` goes null, #746, so the class never says a start uses the GPU);
  `ResidentModelRow.device` is where a row
  runs under the CURRENT configuration (`'cpu'` for chat/translation when the next start uses no
  GPU, `nextStartUsesGpu` — no
  usable card, GPU off / auto-disabled — or when the matching observed start was on the CPU
  backend, or the translation sidecar's posture is `--device none`; **Wave 8 ruling (a)**: for
  the reranker role, `'gpu'`/`'cpu'` follows its own headroom gate against the RUNTIME's
  committed chat model, never `settings.activeModelId` — see `rag/device-posture.ts`);
  **#914 (owner decision G-5 (c))**: `ResidentModelRow.onDrive: boolean` is whether every file of
  the row's model is on this drive (`manifestFilesPresent`, presence only, no hash) — false for a
  catalog model that is not downloaded and for a row with no manifest (no model, or an active
  model outside the catalog); every non-chat row still names the catalog's model for its role
  (`pickManifestForRole`; images: the pick among the vision models on the drive, else the
  catalog's) whether or not it is on the drive, and the screen shows "not installed"
  (`perf.models.notOnDrive`) in place of "not loaded". **Loaded beats `onDrive`** (#914 code
  review): a row that is `loaded` (a weight deleted while the runtime holds it open, a manifest
  removed under a running model) says "loaded now" and counts in the total, whatever `onDrive`
  says. `placement.model.sizeOnDiskGb` and the chat row's `sizeOnDiskGb` are `number | null`: null
  for a model outside the catalog (it was `0`, shown as "0.0 GB"). `placement.model.onDrive:
  boolean` (#914 code review) is computed once in `buildPlacement`: the active model's files are on
  this drive, or the chat runtime holds it right now. When it is false, "Your model" uses
  `perf.model.lineNoSize` (no size on disk), states no verdict, note or "Choose a smaller model",
  and its pill says "not installed"; the renderer reads this field, never the chat row. On a
  `discrete` card the chat/translation line (`perf.models.card`) needs both models here (on the
  drive or loaded) with a size; with the chat model here and on the card but no translation model
  here, the chat-only line `perf.models.cardChat` keeps the card figure.
  **#933**: `ResidentModelRow.fileCheck: ModelFileVerdict` (`'ok' | 'damaged' | 'unverified'`) is what
  the checksum cache already knows about the row's files (`knownFileVerdict`, services/models.ts:
  synchronous, never a hash, over `checksumCacheView`, a read-only view of the snapshot's own
  `settings.checksumCache`, so the getter never writes settings): `damaged` = a live cached digest
  differs from the manifest's; `unverified` = a placeholder hash outside developer leniency
  (`developerLeniency`); `ok` otherwise, and for a row not on the drive. Unless the row is `loaded`
  (loaded beats it), a non-`ok` row reads `perf.models.damaged` / `perf.models.noChecksum` in place of
  "not loaded", adds nothing to `totals.ramAllMb` and is not added to a card line.
  `placement.model.fileCheck?: ModelFileVerdict` is the chat row's verdict, `'ok'` while the chat
  runtime holds the model; absent reads `'ok'`. Not `'ok'` → "Your model" states no verdict, note or
  "Choose a smaller model" (its line keeps the size on disk) and its pill says what its row says. The
  images row names the first vision candidate whose files are `ok` (as `getVisionStatus` passes over a
  refused one), else the first.
  `totals.ramAllMb` is class-aware (`loadedAtOnceMb`: every row on `cpu`; processor rows + the
  observed chat spill + the live translation spill + (Wave 8 ruling (d)) a `'gpu'`-posture
  reranker row contributing 0 on `discrete`; the full sum on `unified`, compared against the
  unified budget), on every class over the rows that are `loaded`, or `onDrive` with `fileCheck: 'ok'`
  (#933), only (null when no
  such row has a size, i.e. nothing installed; 0 when every counted row runs on the card, an
  estimated chat spill not counted; a small value is an observed small spill — the screen leaves
  the line out while it would read 0.0 GB), and `totals.bothOnCard` is true when two or more of
  chat, translation and the reranker are genuinely resident on the card — chat with an observed
  GPU start and at least one layer offloaded, translation live with layers on the card, the
  reranker `'gpu'`-postured and loaded.
  **#495 follow-up:** `totals.chatAndTranslationOnCard` is chat-and-translation specifically,
  never the reranker — it gates `perf.models.cardBoth`'s pair-naming sentence so that sentence
  stays true when the contending pair `bothOnCard` reports is chat+reranker or
  translation+reranker instead of chat+translation.
  The verdict is asked for the EFFECTIVE class (the next start's, and `cpu` when the flags force
  the processor or the observed start was CPU). Two `placement` fields were added by
  the PR #303 audit P4: **`recommendedContextTokens`** (`number | null`) is the context the
  RECOMMENDED model would launch with — the live `recommendation.modelId`, the model the screen's
  CTA starts, never the id saved with the check (PR #308 decision 8 on top of #303 M5) — resolved
  main-side by the launch path's own
  `launchContextTokens` — the screen used to recompute it with `??` and showed a "0-token context"
  for a manifest stating no window, while the runtime starts such a model on
  `settings.contextTokens` (M5 residual); **`observedMismatch`**
  (`{ contextTokens, backend, at } | null`) reports a stored/latched placement that is real but
  does not describe the current configuration (a different context size, or a GPU measurement
  under a forced-CPU configuration) — the record is kept, `observed` goes `null` so the row falls
  back to the weights-only ESTIMATE the current settings would actually produce (on a discrete
  card that estimate is the picker's fit above), and the copy
  dates the earlier measurement instead of presenting it as the fit.
  The observed figures are SESSION latches only — session = the main-process lifetime (they
  survive a workspace lock/unlock, an app restart clears them) — and never fall back to a
  persisted sample, foreign or same-machine (PR #303 audit M3/G2): the answer figures are never
  persisted; the read samples persist SEPARATELY into the benchmark records (`effectiveRead` on
  `lastBenchmark` and this machine's history entry) where the Drive tile reads them with their
  own source and date. Local-API answers never pass through the chat observer and never latch.
  Registered in `initBackend()`; exposed on preload `api.runBenchmark` / `api.getPerformance` /
  `api.onBenchmarkProgress` / `api.onPerformanceChanged`.
- **`EVENTS.performanceChanged`** (`performance:changed`, PR #303 audit G6) — a PAYLOAD-FREE
  main → renderer push to every live window: "something `performance:get` reads changed, re-read
  it". Emitted by `notifyPerformanceChanged()` (`ipc/performance-notify.ts`) only AFTER a
  mutation — a benchmark run taking / releasing its span (the release push, after the persist,
  is the idle signal; a busy-refused run emits nothing), every accepted read-speed sample
  (including a ranked loser), the answer latch, a placement observation, the restore / seed /
  backfill / GPU-probe writes (every `probeAndPersistGpu` write, the empty probe of a probe that
  could not run or threw included), chat-runtime transitions (`RuntimeManager.onChange`),
  resident-sidecar transitions (`onResidencyChange` on the embedder, reranker, translation and
  vision runtimes), a model download reaching `done` (#914, after the `onModelInstalled`
  selectors; the rows read which model files are on the drive), and the snapshot's settings keys
  (`PERFORMANCE_SETTINGS_KEYS`) — and never
  from a getter. The read stays gated; the event carries nothing to gate. Preload:
  `onPerformanceChanged(cb: () => void): () => void` (returns the unsubscribe). No polling.

- **Renderer:** `DiagnosticsScreen` Run-benchmark button → RAM / CPU / OS-arch / measured read
  speed (`effectiveRead` or "not measured yet") / drive write / tokens-sec / profile /
  recommended model + warnings; re-loads `lastBenchmark` on mount. `HomeScreen` profile reflects
  the persisted value via `getAppStatus`.
- **`RuntimeStatus.unresponsive?`** (issue #599) — `true` while the RUNNING model stopped
  responding: a `/health` re-probe failed (a frozen or suspended process; the `getRuntimeStatus`
  handler re-probes at most every ~10 s, each probe bounded at 3 s), or an answer ended on the CB-5
  watchdog (`RuntimeUnresponsiveError` — sticky: a passing probe cannot clear it, only the next
  completed answer or a restart). `healthy` reads `false` meanwhile. Absent otherwise. The AI Model
  card shows "Not responding" + Restart (`restartRuntime`).
- **`RuntimeStatus.startRequested?`** (issue #599) — `true` from the moment a model start is
  requested (`startModelRuntime`, before its weight check) until it settles; `startingModelId` is set
  only once the load begins. Absent otherwise. "Is starting" keys on either
  (`shared/runtime-status.ts` `isModelStarting`): Chat's waiting screen, the `main.modelStarting`
  refusal (chat, document answers, doc tasks), the local API's `model_starting`, and the engine
  update's busy refusal.
- **`RuntimeStatus.answering?`** (issue #600) — `true` while a chat or document answer streams on
  the running model (`inFlightStreams` non-empty), added by the `getRuntimeStatus` handler; absent
  otherwise. The AI Model card shows a note then (stopping or switching ends that answer, keeping its
  text) and polls the status until it clears.
- **`RuntimeStatus.starting?`** (issue #107) — `{ elapsedMs, bytesTotal?, expectedMs? }`:
  present while `startingModelId` is (incl. the GPU-crash `forceRestart` window). The manager
  resolves `elapsedMs` (stamped with `startingModelId`, RE-stamped at queue-drain in `doStart`
  so a switch's elapsed measures THIS load, not the old model's stop) and `bytesTotal`
  (`RuntimeStartOptions.weightBytes` — the manifest's full declared file set (`manifestFiles()`:
  the weight, a vision model's mmproj, and any #310 `files:` entries) — else one
  `statSync(modelPath)`), both once per window, never per poll tick. The
  `getRuntimeStatus` handler adds only `expectedMs` (bytesTotal over the effective-read sample,
  memoized per window). `expectedMs` is an ESTIMATE — renderers present it as approximate and
  cap displayed progress below 100% (ChatScreen caps at 97%; the window also spans the #109
  warm-up tail, which the cap absorbs). Absent fields → the indeterminate line.

### Privacy & offline policy (Phase 8 live)
✅ **`services/policy.ts`** (spec §3.5/§3.6/§6). Pure + resilient; never throws.
- **Types** (in `shared/types.ts`): `PrivacyPolicy` (`network`/`workspace`/`models`),
  `NetworkPolicy`/`WorkspacePolicy`/`ModelsPolicy`, `PolicyStatus`. `DEFAULT_POLICY` lives in
  `policy.ts` (main-only).
- **`parsePolicy(contents, onWarn?, base?)`** → `PrivacyPolicy` merged over `base` (default
  `DEFAULT_POLICY`); malformed JSON → `base` + warn. The private `mergePolicyObject(base, raw)` maps
  snake_case JSON → camelCase, taking a field only when it is a real boolean.
  **`loadPolicy(configDir, onWarn?, opts?)`** → `{ policy, policyFilePresent, driveFilePresent,
  allowNetworkByDefault }` (reads optional `policy.json` + `drive.json`; with no usable
  `policy.json`, `opts.isDev: false`, a packaged build, takes `STRICT_POLICY` on a provisioned dir and
  `STANDALONE_POLICY` on an unprovisioned one). The result is cached per config dir; each warning is
  told once, to the first reader that passes `onWarn`, whichever read found it (#752).
  `policyFilePresent` (also `PolicyStatus`'s) is `true` once `policy.json` was found and read, a
  malformed one included (its parse falls back to the base), `false` when it is missing or the read
  failed: it never says the file parsed (app-update CF-29).
- **The update policy (app-update F-8, frozen; `docs/app-updates.md` §8.1).** Its own reader beside
  `loadPolicy`, never a `PrivacyPolicy` field (their missing-file answers are opposite on purpose):
  **`readUpdatePolicy(configDir)`** → `UpdatePolicy { install: 'allowed' | 'managed' | 'invalid';
  maxVersion: Semver | null; file: 'read' | 'none' | 'unreadable' }`, tokens only (no message, so
  nothing of the file reaches a log line), from disk at every call (never the F-30 cache), never
  throws, never logs. `install`: no `updates` key, or `allow_user_install` absent or `true` → `allowed`;
  `false` → `managed` (whatever `max_version` says); any other value, `null` included, a present
  `updates` that is no object, or a `max_version` that fails the strict SemVer 2.0.0 parse
  (`updates/version.ts`: at most 256 characters, ASCII, no `v`, no spaces, no leading zeros) →
  `invalid`. `maxVersion` is the parsed cap, and `null` whenever there is none or `install` is not
  `allowed`. `file`: `read`; `none` when neither `policy.json` nor `drive.json` is there (a root that
  never had one); `unreadable` when `policy.json` is missing on a prepared drive or damaged (empty,
  not JSON, top level no object, a folder, a read error, over 1,048,576 bytes, UTF-16; invalid UTF-8
  inside a string only reads as U+FFFD), with `install: 'allowed'` (G-14's exception: a damaged
  policy never blocks the signed repair; a junk value blocks). Own keys only, exact names; one leading UTF-8 byte-order mark skipped; a duplicate
  key: the last wins; a link is followed. **`updateInstallVerdict(policy, version)`** →
  `'allowed' | 'managed' | 'invalid' | 'above-max'`: `managed` and `invalid` before the version is
  known; with a cap, a version above it in SemVer 2.0.0 order (pre-releases ordered, build metadata
  ignored), or one that does not parse, is `above-max`. `updates.allow_online_check` is reserved: no
  reader reads a value of it, and nothing ORs it into `resolveNetwork`, `networkAllowedByPolicy` or
  the status line. Its callers in this build: the update import (every import, and `updates:status`),
  "Restart and update", "Go back to version {n}" (the last reads `install` only) and the sell gate.
  **Later writers** never widen the `max_version` grammar and never change the types of
  `allow_user_install` or of `updates` (release 1 would read the new form as `invalid`). Golden:
  `tests/fixtures/readers/f8-policy/`.
- **`resolveNetwork(policy, allowNetworkSetting)`** → `{ networkAllowedByPolicy, networkAllowed,
  offlineMode }` (effective = policy ∧ setting). **`buildPolicyStatus(configDir, allowNetworkSetting,
  onWarn?, opts?)`** → `PolicyStatus` (the `getPolicy()` IPC shape; `telemetryAllowed` hardcoded false).
  **`currentPolicyStatus({ paths: { configPath }, isDev, workspace: { isUnlocked() }, db }, onWarn?)`**
  → `PolicyStatus` right now: `buildPolicyStatus` over the `allowNetwork` setting, a locked workspace
  reading as off (#758). `getPolicy` returns it and the offline tripwire asks it at each remote connect.
✅ **`services/offlineGuard.ts`** — `isLoopbackHost(host)` (127.0.0.0/8, ::1, localhost exempt),
  `installOfflineNetworkGuard({ isOffline, onViolation })` (wraps `net.Socket.prototype.connect`, logs
  remote attempts on every route, Node's normalized argument array included (#751), **never blocks**,
  returns an uninstaller; always installs and asks `isOffline()` at the connect, only for a remote host,
  a throw counting as offline (#758)), `assertOfflinePosture({ readPosture, log, warn, onViolation? })`
  (startup self-check; logs the startup posture, installs the guard in ALL builds for the session, with
  `readPosture().offlineMode` as its `isOffline`). `OfflinePosture` = `{ offlineMode, networkAllowed }`,
  the two `PolicyStatus` fields it reads.
✅ **IPC** `registerCoreIpc.ts`: `getPolicy` (`policy:get`) returns `currentPolicyStatus(ctx)` (#758);
  `getAppStatus.offlineMode`/`networkAllowed` now come from the policy resolution. Preload exposes
  `api.getPolicy` + `PreloadApi`. `main/index.ts` calls `assertOfflinePosture()` in `initBackend()`
  and applies the dev/prod CSP response header in `createWindow()`.
✅ **Renderer:** `PrivacyScreen.tsx` (spec §7.10/§18.1 copy) replaces the placeholder — offline
  statement, "where your data lives" (`getDriveStatus`), live network state (turned off in Settings /
  disabled by policy / allowed; the default is allowed, #805), plaintext-dev-mode caveat, logs-local guarantee. Sidebar `offline-badge` is a
  live button (reads `getPolicy`, links to Privacy).

### Encrypted workspace (Phase 9 live)
✅ **`services/security/crypto.ts`** (spec §3.5) — pure KDF + AEAD, no I/O.
- **KDF:** `deriveKey(password, salt, params)` → 32-byte key; it derives only with `KDF_ALGOS`
  (`isKnownKdfAlgo`), the list the vault's format check (#845) reads too. `KdfParams` is per-algo
  (`argon2id: m/t/p` · `scrypt: N/r/p`); `DEFAULT_KDF = { argon2id, m=19456, t=2, p=1, keyLen=32 }`
  for NEW vaults. A legacy vault unlocks from the params its descriptor recorded (the unlock derives
  with `descriptor.kdf`, scrypt or Argon2id); `SCRYPT_KDF = { scrypt, N=32768, r=8, p=1 }` is an
  exported constant that no code reads (see the §3 KDF decision). `generateSalt()` → 16 random
  bytes. Deterministic for the same password+salt+params.
- **AEAD:** `encrypt(key, plaintext) → { iv(12), tag(16), ciphertext }` (AES-256-GCM, fresh IV),
  `decrypt(key, blob)` (throws on wrong key/tamper). `serializeBlob`/`deserializeBlob`
  (`MAGIC(8)|iv|tag|ct` on-disk frame; `MAGIC` = the family `HRAUMEN` + the frame version byte `1`).
  `classifyFrameMagic(head) → 'current' | 'newer' | 'foreign'` (#845); `deserializeBlob` and the
  streaming readers throw **`VaultNewerError`** (`{ what: 'descriptor'|'kdf'|'frame'|'journal', found }`,
  `isVaultNewerError`) for a `newer` frame, before any output is opened, and "unrecognised header" for a
  `foreign` one. `makeVerifier(key)`/`verifyKey(key, verifier)` (password
  check via a known-plaintext GCM blob — never touches the DB).
✅ **`services/workspace-vault.ts`** (spec §7.9) — the lock/unlock lifecycle.
- **Descriptor:** `VaultDescriptor { version, mode:'encrypted', kdf, saltB64, verifier, dataKey? }` at
  **`config/workspace.json`** (unencrypted; the only pre-unlock artifact). `dataKey` (v2) is the data
  key wrapped by the password-derived key; every published release writes v2 with Argon2id
  (`apps/desktop/tests/fixtures/vault-golden/PROVENANCE.md`).
  `readVaultDescriptorChecked(path) → { kind: 'absent' | 'unreadable' | 'newer' (what, found) | 'ok'
  (descriptor) }` (#845); `readVaultDescriptor` is its back-compat face (`ok` → the descriptor, else
  null; a newer descriptor still counts as "a vault exists" for `isDescriptorUnreadable`, so no create
  over it); `writeVaultDescriptor` (atomic: temp + fsync + rename). **Byte-order mark (#974):** the
  readers of `config/workspace.json`, `workspace/rekey-journal.json` (the format verdict's and the
  recovery's) and `config/working-copy-lost.json` remove one leading U+FEFF before `JSON.parse`; a
  second mark, or a file holding only the mark, still reads as unreadable. No writer writes a mark.
  `vaultPathsFrom({configPath,dbPath,logsPath?})` →
  `VaultPaths { descriptorPath, encPath = <dbPath>.enc, dbPath, logsPath? }` (`logsPath` is optional
  and additive — older callers omit it; without it the rekey does not account for the rotated log).
- **Rekey journal (on-disk, #241):** `workspace/rekey-journal.json` — `{ version: 1, staged: string[],
  remove: string[] }`, absolute paths; written atomically by `stageRekey` BEFORE any `<file>.new` is
  staged, cleared by `applyPendingRekey`/`discardPendingRekey` once every entry is accounted for
  (an unreachable entry keeps it; an unparseable or unknown-`version` file is renamed to
  `rekey-journal.json.corrupt`, never deleted; only `staged` entries ending in `.enc.new` are honoured,
  and since #1014 round 4 every string entry is read, so any other is refused and counted, never dropped
  unseen; staged paths from the scan and the journal are de-duplicated on a folded spelling).
  **What is honoured, and where (#1014):** a `staged` entry is acted on by a recovery before the
  password only when it ends `.enc.new` and lies inside the workspace folder on the disk (no folder
  between the workspace folder and the entry is a link, and the entry's folder, resolved, lies in
  the resolved workspace folder; round 3); one outside it, or (round 5) inside it by its text but
  through a link (an out-of-store copy's stage) only by the unlock, once the open database lists its stored copy
  (`documents.stored_path`, by the resolver's out-of-store rule) and the stage opens under the
  data key while the stored copy does not, and by a password change, which holds the database.
  **#1027:** after a password change whose staged database could not be moved into place, the change
  and then each lock of that session (until it lands) rewrite the journal to drop the staged
  database's entries (`pathKey` match), every other entry and `remove` as written (temp + rename,
  the same format and `version` 1; cleared when nothing is left). No journal (ENOENT) lists nothing,
  and neither does one that does not parse or names another version, which is left as it is. One that
  cannot be read just now (a hold with no read sharing, a permission, an I/O error) is not judged: the
  step counts as not done, and the next lock tries again (review F1). An unlock that leaves a staged
  database in doubt it decided to delete has the lock try this step too: an entry a failed stat left
  unjudged may still name it (review F2).
  Round 4: an entry whose containment a stat cannot answer (`lstat` on the way or either `realpath`
  failing for any reason but ENOENT) is neither acted on nor dropped: each pass keeps it in the
  journal it settles (a rollback too) and counts it, and the next pass judges it again; since
  round 6 only while its stage may still be there (a file, or a stat that cannot tell), as for a
  deferred entry, so a stage a pass swapped in anyway is not named afterwards. A
  `remove` entry is never used as a path: one named `app.1.log.enc` (either path separator)
  removes the rotated log at `<logsPath>/app.1.log.enc`. Every other entry is left as it is. A
  journal with a stage waiting for the unlock is kept until the unlock settles every stage it lists
  (swapped in, already in place, or one that does not open under the data key); a stage it may not
  judge yet (a link, a folder, a second hard link, a current stored copy, a hold, a newer build's
  frame, and, round 4, an `lstat` of either file that fails for any reason but ENOENT) keeps it.
  Round 3: after each pass the journal is rewritten (temp + rename, the same
  format) to list only the entries still waiting (a stage still staged, an out-of-store stage on
  an unreachable location, an outside stage waiting for the database), or cleared when none wait;
  it never goes on listing the staged database or an in-store stage it settled. Its `remove` is
  `["app.1.log.enc"]` while the journal asked for the rotated log and that log is still at
  `<logsPath>/app.1.log.enc` (round 6: a log another program held at the commit had its flag
  dropped, and stayed under the retired key), else `[]`. The write temp is never written through
  a link: whatever is at `rekey-journal.json.tmp` is removed first (a link by `unlink`; a folder
  there fails the write) and the temp is created anew (`wx`).
  Round 5: a roll-forward that throws (a held file stopped a swap) settles and counts first, and
  since round 6 every pass reports its count even when the settle itself throws.
  What a pass leaves as it is is counted when it has settled the journal:
  `WorkspaceController.takeJournalRefusals(): number` returns the sum since the last call, logged
  as one count-only line after the start and one after each unlock. A refused entry is counted
  once, by the pass that drops it; a folder left in place (at a write temp's name, at a stored
  copy's name) and an unjudged entry (round 4) by each pass that meets them. Round 4: the unlock's
  recovery before the password and a password change's passes add to the same sum (nothing logs
  right after a change: its count goes with the next unlock's line). Round 5: so does the unlock's
  out-of-store pass for a listed stage it leaves: one that does not open under the data key (once:
  it is dropped) and one it keeps unsettled (at each unlock). The file format is unchanged.
  `listVaultKeyCiphertexts(vaultPaths, db) → VaultKeyCiphertext[]` = `{ path, kind: 'document' |
  'image' | 'out-of-store' | 'rotated-log', action: 'rekey' | 'delete' }` is the class registry the
  stage journals. The descriptor is unchanged. **Downgrade caveat:** a build older than the #241 fix
  never reads the journal — on a pending migration it rolls only the DB + `documents/` forward and
  leaves `images/` and out-of-store twins staged (a current build finishes them); a completed
  migration is a plain v2 vault. Constants: `REKEY_JOURNAL_NAME`, `IMAGES_DIR_NAME`,
  `DOCUMENTS_DIR_NAME`, `ROTATED_ENCRYPTED_LOG_NAME` (`app.1.log.enc`, deleted at the commit).
  **Staged database in doubt (#973):** `recoverPendingRekey` leaves the whole staged set (and the
  journal) as it is when a v2 descriptor sits beside a `hilbertraum.sqlite.enc.new` that no journal
  lists and an `.enc` that is there (any stat answer but ENOENT); a journal entry lists it only by
  its full path, folded as `pathKey` folds it (review round 3: a match by the folder and file names,
  which every workspace shares, let a stale journal vouch for a foreign stage), so an entry written
  under another drive letter or mount point leaves the stage in doubt, for the unlock to authenticate.
  #1014 round 4: and only an entry the journal's containment admits lists a stage, here and for the
  #1001 stages below; one it does not admit (through a link) or cannot judge vouches for nothing.
  `unlockEncryptedVault(…, onStageInDoubt?)` resolves it
  after the data key is unwrapped: the module-private `authenticatesUnder(path, key) → boolean` (one
  GCM pass, nothing written; false when the tag fails or the file is no `HRAUMEN1` frame, cut short
  or another magic; a newer frame throws `VaultNewerError`) true → `applyPendingRekey` (outcome
  `rolled-forward`), false → the file is deleted, then `recoverPendingRekey` runs again for the rest of
  the staged set (`removed`). **#1027 (owner, 2026-11-22: G-1 refined):** true while `.enc` authenticates
  under the same key too (one more read) → the stage is deleted and `recoverPendingRekey` runs again
  (`superseded`; `StageInDoubtOutcome = 'rolled-forward' | 'removed' | 'superseded' | 'left'`); a delete that
  fails → `left`, and `applyPendingRekey` swaps in the rest with that stage in its `skip` set; a read of `.enc`
  that fails with ENOENT, EISDIR or ENOTDIR counts as "does not open" (the stage rolls forward as before), any
  other read failure throws `VaultRecoveryBlockedError` with its code, nothing written. The invariant behind it
  is the frozen constraint below (no `.enc` under a data key before the stage made under it). After a
  successful unlock whose outcome was `left` with a file still at the name, every lock of that session
  deletes it (no new state on disk; in memory only). A read that fails with ENOENT is no stage, with EISDIR or ENOTDIR (a
  folder at the name), like a delete that fails, leaves the file as it is and opens `.enc` (`left`),
  and with any other code (EBUSY, EPERM, EACCES, EIO, …) throws `VaultRecoveryBlockedError`
  (→ `vault_recovery_blocked`, nothing changed, before the `.recovery` roll-forward; since #1014
  round 5 with that code in its `code`, for the log line).
  `onStageInDoubt(outcome: StageInDoubtOutcome)` hears the outcome as soon as it is true, also when a
  later step of the unlock fails; the pass is timed as the perf mark `vault_stage_check` (`checkMs`,
  `stageBytes`). While a stage is in doubt at `init()`, a loss the start judged (#875 `startup`, #892
  `unclean`) is held in memory instead of marked; the controller marks it when the outcome is
  `removed`, `superseded` (#1027) or `left`, drops it on `rolled-forward`, and settles a hold no outcome reached at the
  next successful unlock (recorded while `.enc`'s frame IV is still the one it was judged against,
  dropped otherwise); it is never carried past that unlock, and a create clears it.
  **Staged sidecars in doubt (#1001):** the same rule per stored copy. A `documents/` or `images/`
  `*.enc.new` file (found by scan; a folder at such a name is no stage, for any recovery or the format
  verdict; a journal entry counts only when it names a file, too) that no journal lists by its folded full path, beside a stored copy
  that is there (any stat answer but ENOENT), is in doubt. `applyPendingRekey(vaultPaths, skip?)`
  takes an optional set of folded paths it leaves as they are (default: none, so `changePassword`
  and the direct callers are unchanged); `recoverPendingRekey` (the start, the unlock before the
  password, #973's R5 re-run) and #973's `rolled-forward` branch pass the sidecars in doubt, and the
  rest of the set rolls as before. After the data key is unwrapped and the staged database is
  decided, `unlockEncryptedVault(…, onStageInDoubt?, onSidecarStages?)` judges each one, cheapest first.
  Before any read, two `lstatSync` calls (a link is never followed): either file no regular file (a
  symbolic link, a junction, a folder) → `left`; the stage with `nlink > 1` or of another size than the
  stored copy → only the staged name deleted (`removed`), the stage never read. Then
  `authenticatesUnder`: true, and the stored copy itself NOT authenticating under the data key
  (a pending stage's stored copy is under the retired key; one more read), with `nlink` 1 → the stored copy renamed
  to `<stored>.tmp`, the stage renamed into place, then `<stored>.tmp` shredded (`rolledForward`; a
  failed rename of the stage renames the stored copy back, `left`; when that fails too, the stored copy
  stays at `<stored>.tmp` for the session, `setAside`, and the next start shreds it and renames the
  stage into place); true but the stored copy authenticates (it is current) → only the staged name
  deleted (`removed`); a stored copy that cannot be read, or that another name shares (`nlink > 1`) →
  `left`; false (tag fails, or no `HRAUMEN1` frame) → the stage deleted
  (`removed`); a read that fails with ENOENT → nothing; any other read failure, or a delete or swap
  that fails → the stage left as it is (`left`), never `VaultRecoveryBlockedError`, judged again at
  the next unlock. `<stored>.tmp` is a name the start's sweep shreds. `onSidecarStages(outcome: SidecarStageOutcome)` hears
  `{ rolledForward, removed, left, setAside }` (counts only) once the pass ends, also when a later step of the
  unlock fails; the pass is timed as the perf mark `vault_sidecar_stage_check` (`files`,
  `stageBytes`, `checkMs`). A stage whose stored copy is gone (ENOENT) is no doubt and is renamed
  into place at the start, as before. The loss hold reads the staged database only.
  `WorkspaceController.init()` removes a stray `.enc.new`
  and `.enc.new.tmp` when there is no descriptor file, no `.enc` and no journal (each ENOENT); the
  state stays `uninitialized`. No on-disk shape changes.
  `createImageSession(db, dir, req, cipher, beginWork?)` — the optional fifth argument is the
  document-work lease factory (`() => ctl.beginDocumentWork()`), taken before the first await.
- **File crypto + hygiene:** `encryptFile`/`decryptFile` (atomic temp+rename; `decryptFile` throws
  `FrameAuthError` when the GCM tag fails, #860 V5b), `shredFile`
  (overwrite-random + unlink, best-effort), `cleanSidecars` (shred `-wal`/`-shm`).
- **Lifecycle:** `createEncryptedVaultOnDisk(vaultPaths, password, kdf?, opts?)` seeds a new
  database, encrypts it to `.enc.new`, shreds the plaintext and its WAL/SHM, writes the descriptor (the
  commit point), then renames `.enc.new` to `.enc`, leaving the vault LOCKED (`opts.legacyV1`, tests
  only, builds a v1 descriptor); `unlockEncryptedVault(vaultPaths, password) → { db, key, descriptor }`
  (format verdict → verify → decrypt → open). It throws **`VaultNewerError`** before the password is
  checked (#845); **`WrongPasswordError`** when the verifier fails; after the password verified,
  `VaultRecoveryBlockedError` (#242), `WorkspaceNewerError` (#247; #985: also for a `.recovery` the
  probe calls `newer` that may hold the freshest data, right after the password check and before the
  staged-file check, the roll-forward or any shred), **`VaultDamagedError`** when `.enc`
  fails its GCM tag (#860 V5b) or decrypts to something SQLite calls not a database or corrupt (#208;
  its `damage`, `'failed-authentication' | 'not-a-database'`, goes to the log only),
  and `VaultOpenFailedError` when the open could not finish otherwise (#844).
  `lockEncryptedVault(vaultPaths, db, key, encryptFileImpl?, onProbeFallback?)` (checkpoint+close →
  `-wal` check, with one retry → probe → re-encrypt → shred). It refuses while the `-wal` still holds
  commits after the retry, and unless the probe reads the file as a database; once it has judged the
  file, every failure is a **`LockStoppedError`** (`reason: 'wal' | 'probe' | 'encrypt'`, `verdict:
  { walPending, probe | null }`, an encrypt failure as its `cause`), which the controller reads
  instead of probing again (#876 review round 2). **`walAwaitsCheckpoint(dbPath)`** (`services/db.ts`):
  stats `<dbPath>-wal` first (32 bytes or less never counts); true when it has a valid WAL header
  (magic `0x377f0682`/`0x377f0683`) and frames after it, or has frames but cannot be opened or read
  (a hold); a noise `-wal` is false. **`checkpointLeftoverWal(dbPath)`** → `{ outcome: 'checkpointed'
  | 'busy', log, checkpointed } | { outcome: 'damaged' | 'failed', code }`: the lock's one retry, a
  plain open (SQLite's own WAL recovery decides what the WAL holds), `PRAGMA wal_checkpoint(TRUNCATE)`
  and close; `damaged` (CORRUPT/NOTADB) means the WAL cannot be replayed into the file and no longer
  refuses the lock. `stageRekey` refuses the same pending WAL (no retry: its connection is open).
  **`probeDatabaseFile(path)`**
  (`services/db.ts`, #876) → `{ verdict: 'database' | 'damaged' | 'not-database' | 'gone' | 'unknown'
  | 'unchecked', code? } | { verdict: 'newer', found }`: the
  header through `node:fs` (#985: a schema stamp, `user_version` at offset 60 read as a signed
  big-endian 32-bit integer, above `SCHEMA_VERSION` answers `newer` with the stamp as `found`,
  before SQLite opens the file), then an `immutable=1` read-only open (no lock, no `-wal`/`-shm`; the
  `\\?\` long form on Windows) that reads the schema, the first row of every table and the last row
  of every rowid table, then the root-page header of every index through `node:fs`. It reads the
  main file alone: beside a `-wal` that holds commits its verdict is about a stale or torn file.
  `damaged` = the SQLite header, but SQLite calls the structure CORRUPT, NOTADB or (the probe's
  own reads only, review round 3) TOOBIG, or an index root is no b-tree page, or the page size or
  the schema format number (header byte 47 above 4) is one no SQLite writes; the schema is read with
  `trusted_schema` OFF; `not-database` = no SQLite header (noise, empty,
  cut short); `unknown` = the header read itself failed (a hold), never read as lost; `unchecked`
  (review round 2) = the header reads but the structure could not be read for a reason that is not
  damage (any other SQLite error, an index-root read that fails), with `code` (SQLite's result code
  and fixed description, or a Node error code). **The probe only adds a refusal or a discard for
  proven damage:** every site judges an `unchecked` file by its header, as before the probe, and
  reports it (`ProbeFallbackNote(site, code)`, `site` = `lock` | `salvage` | `recovery` | `rekey`);
  the controller keeps the notes, `takeProbeFallbacks()` returns them once, and the lock, unlock and
  password-change handlers log each ("A workspace file was judged by its SQLite header …"). The one
  verdict for the lock's guard and its #855 verdict, the startup salvage, the
  `.recovery` roll-forward and `stageRekey`. **`newer` is never discarded** (#985): the salvage
  keeps the file as `.recovery` (`preserved`, or `kept-only-copy` with `.enc` missing; no #875
  marker; with `.enc` missing no `encrypted_file_missing` notice), the unlock throws
  `WorkspaceNewerError(found)` (→ `workspace_newer`) for a `.recovery` that may hold the freshest
  data (`.enc` missing or not judged, or the copy at least as new by mtime) right after the password
  check, before the staged-file check, the roll-forward or any shred, and keeps one older than a
  present `.enc` (a spent leftover) as it is, unencrypted, with `UnlockedVault.newerRecoveryLeft`
  set (the controller's `takeNewerRecoveryLeft()` returns it once, for one content-free log line, no
  audit type; the copy stays until a later failed lock's salvage replaces it or a newer build's
  unlock shreds it as spent), the create
  refuses with the same error while a working file or `.recovery` probes `newer`, and the lock and
  `stageRekey` read it as a database.
  `sqliteJudgedDamaged(err)` (the #844 classifier) lives beside it.
  `plaintextAllowed(policy, { isDev })` gates plaintext (now **enforced**): it needs a policy that
  allows it and a dev build; the `developerMode` setting plays no part (it lives in the encrypted DB).
- **Vault format versions (#845):** `vaultFormatVerdict(vaultPaths) → { kind: 'ok' } | { kind:
  'newer', what, found }`, read-only and independent of the password. It runs first in
  `WorkspaceController.init()` (before the failed-lock salvage, the crash sweep and the rekey recovery)
  and in `unlockEncryptedVault` (before the rekey recovery, the `.recovery` roll-forward and the
  decrypt). A `newer` verdict writes, shreds and renames nothing of the vault: the workspace reports `locked`, the
  create flow is refused, and every unlock throws `VaultNewerError`, which the unlock IPC answers with
  `workspace_newer` (+ `main.workspace.newer`, no new key) and a log line naming `what` and `found`.
  While startup's verdict is `newer`, `unlock()` and `create()` re-read the disk first: once the newer
  artifact is gone (the newer copy rolled back, a backup restored), `init()` runs the salvage, sweep and
  rekey recovery it skipped, before anything is decrypted. "Numeric" below means a number, integer or not,
  or a string holding a decimal number (`"3"`): shipped builds compare `version` with `>=`, which
  JavaScript applies to both.

  | Artifact | Read as `newer` (`what`) | Not newer: as before |
  |---|---|---|
  | `config/workspace.json` | any numeric `version` above 2 (3, 2.5, `"3"`), checked before any shape check (`descriptor`); a v1/v2 descriptor whose `kdf.algo` is a string other than `scrypt`/`argon2id` (`kdf`) | unparseable, a field missing, a v2 without `dataKey`, a `version` string holding no number (`"3.0.0"`): `unreadable` ("restore a backup"); out-of-bounds KDF params: refused at derive (tamper); a `dataKey` under a version that is not a v2's (missing, null, 0, 1; no v1 ever had one): `unreadable`, so only the descriptor needs restoring |
  | `workspace/hilbertraum.sqlite.enc` and every staged file a recovery would swap in (`.enc.new`, `documents/` and `images/` `*.enc.new`, the journal's entries) | first 8 bytes `HRAUMEN` + an ASCII digit `2`–`9` (`frame`) | any other magic (`HRAUMEN` + `0`, a letter or another byte, i.e. a damaged version byte; `PAIDENC1`, written before 0.1.10; noise): "unrecognised header", the generic unlock error |
  | `workspace/rekey-journal.json` | any numeric `version` above 1 (2, 2.5), whatever the descriptor says (`journal`) | unparseable or another `version`: quarantined as `.corrupt` |
  | `logs/app.log.enc`, `logs/app.1.log.enc` | a `newer` `app.log.enc`: `logging.ts` keeps the session's log in memory and never persists or rotates over it; a `newer` `app.1.log.enc`: only the rotation onto it is skipped (the live `app.log.enc` keeps persisting, up to the 2 MB buffer cap) | a corrupt or foreign-key log: started fresh (overwritten), as before |

  **The plaintext working copy** (`workspace/hilbertraum.sqlite`, its `.recovery`) is judged by
  `probeDatabaseFile`, not by this verdict: a schema stamp above `SCHEMA_VERSION` is `newer`, kept by
  the start and refused by the unlock with `WorkspaceNewerError` (#985, see the probe above).

  **Not part of the vault:** startup's ZIM transient sweep still runs before the verdict is read
  (`main/index.ts`): it deletes the knowledge-pack reader's temporary listing files under
  `workspace/zim-transient/` (a newer build's included), which never hold workspace data.

  **Residual:** a `newer` verdict also skips startup's crash sweep, so a newer build's own crash leftovers (its
  plaintext working database and `-wal`/`-shm`, its transient decrypted copies) stay on the drive until a newer
  build starts and sweeps them. Deliberate: they may hold that build's unsaved data, and the verdict's rule is that
  nothing is written, shredded or renamed.

  `changePassword` re-reads the descriptor on disk first and refuses (nothing derived or written) when it
  is newer or no longer the one the session unlocked; the IPC answers `error` +
  `main.workspace.changeFailed` (the current password still works). **Frozen constraints for any future
  format** (builds shipped before #845 cannot be changed): they read a descriptor with `mode` other
  than `encrypted`, or without `dataKey`, as unreadable (safe), but a v3 that keeps `dataKey` as a v2
  (unsafe: it unlocks, and a password change rewrites it as v2) — so a v3 must drop or rename
  `dataKey` (or change `mode`); a field added to a v2 descriptor without a version bump is dropped by
  any build's password change; never stage `.enc.new` (or any `*.enc.new`) under a v2 descriptor
  before the commit point — every shipped build rolls a staged file forward under a v2 descriptor and
  quarantines a journal it cannot read, so a newer build's uncommitted stage would end up under a key
  that exists nowhere (from #973 on, a journal-less `.enc.new` beside an existing `.enc` is rolled
  forward only once it authenticates under the unwrapped data key, and deleted when its tag fails,
  and from #1001 on the same holds for a journal-less `documents/` or `images/` `*.enc.new` beside
  its stored copy, but the builds before them remain); `HRAUMEN1` is the only frame shipped builds read (they call any other magic an
  unrecognised header), and a later frame version is one ASCII digit `2`–`9` after `HRAUMEN` (any other byte
  there reads as damage from #845 on); **never write `.enc` under a data key before the staged database made
  under that key** (#1027): from #1027 on, an unlock deletes a staged database that authenticates when `.enc`
  authenticates under the same key too, reading `.enc` as the newer copy, so a future rekey that wrote `.enc`
  under the new key first and staged after would have its pending stage deleted.
- **`WorkspaceController`** (stateful, on `AppContext`): `init()` (startup: the #845 format verdict
  first, then plaintext opens immediately, encrypted stays locked, else uninitialized),
  `newerVaultFormat()` (what the last verdict found newer, or null; `main/index.ts` logs it at startup),
  `isNewerWorkspace()` (#247), `isRecoveryBlocked()` (#242), `getState() → WorkspaceStateInfo`,
  `requireDb()` (throws while locked), `isUnlocked()`, `unlock(password)`, `create(password, mode)`,
  `lock()` (no-op for plaintext: it returns with the database open and disarms the latch),
  `shutdown()` (the quit's lock; for plaintext a checkpoint + close),
  `changePassword(current, next, kdf?)`, `beginDocumentWork()` → release (refused with
  `VaultBusyError` during a password change), `beginLock()` / `isLocking()` / `cancelLock()` (the
  AUD-02 latch), `unlockEpoch()` (AUD-03), `encryptionKey()` and `documentCipher()` (null while
  locked or in plaintext), `takeWorkingCopyLost()` (#875, below), `discardedOnlyCopy()` (#911),
  `takeRestoredMissingEnc()` (#911,
  below), `takeStageOutcome() → 'removed' | 'superseded' | 'left' | null` (#973: the last unlock removed a staged
  `.enc.new` that does not open under the data key, or, #1027, one beside an `.enc` that opens under it
  too, or left one it could neither judge nor remove;
  returned once, for the unlock IPC's one content-free log line on its success and failure paths, no
  audit type), `takeSidecarStageOutcome() → { rolledForward, removed, left, setAside } | null` (#1001: what the
  last unlock did with the staged document and image copies in doubt, counts only, null when it found
  none; returned once, for the same IPC's one line, logged only when it removed or left any),
  `takeDatabaseSwapFailure() → { code: string | null; saved: boolean } | null` (#1027: the last password
  change committed but could not move its staged database into place; `code` is the code of the last error
  the swap pass met, and only that: not necessarily the database's own, as another file's step may have failed
  after it (code review CR1-4). `saved` says whether the change wrote `.enc` from the open database itself, else
  the next lock does. Returned once, for the change IPC's one content-free warning line, which logs it as
  `swapLastErrorCode` with words that follow `saved`). "A staged database still there" is any stat answer but
  ENOENT, after the swap and at the unlock's `left` (code review CR1-2). `takeStageOutcome()`'s `left` covers a
  staged database the unlock could not read and one it judged older than `.enc` but could not delete yet; the
  unlock IPC's line says both (code review CR1-5).
- **Working copy lost (#855, #875):** a lock that finds the working file gone or no longer a
  database (`probeDatabaseFile`: `gone`, `not-database` or `damaged`) while `.enc` is there shreds
  what is left, drops the key and finishes `locked` at the last good snapshot. From then until the
  next successful unlock, `getState()` reports `lockNotice: 'working_copy_lost'` while the state is
  `locked`. The lock also writes
  **`config/working-copy-lost.json`** = `{ "v": 1, "enc": "<base64 of the 12-byte IV of .enc>", "cause": "lock" }`
  (`cause`: `lock` | `startup` | `unclean` | `unclean-full`)
  (temp + fsync + rename, best-effort), so a lock at quit, a crash or a session end is reported at
  the next start: `init()` (encrypted branch, after the verdict, the salvage, the sweep and the
  rekey recovery) adopts a v1 marker whose `enc` equals the IV of the `.enc` there now, and removes
  one that names another (a later lock by any build re-encrypted `.enc`: stale). A marker of
  another `v`, or one that is not JSON, is neither shown nor removed; under a newer-format verdict
  none is read. The startup salvage raises the same notice when the sweep shreds a newer working
  file whose header reads but whose structure is `damaged` (no shred of ours leaves a header; a
  header-less one is a successful lock's shred survivor and raises nothing); its marker says
  `"cause": "startup"`. **An unclean end (#892):** beside live `-wal`/`-shm` (the mid-session crash
  state the sweep shreds as before) `preserveNewerPlaintext` returns `'swept-unclean'`, sweep-safe
  exactly like `'not-needed'`, when the working file or its `-wal` is newer than `.enc` and
  `probeDatabaseFile` reads the working file as `database`, `damaged` or `unchecked` (`not-database`,
  `unknown`, `gone` and any error raise nothing; since #892's code review the check reads only the
  100-byte header that the probe's first step reads, which lets through exactly those three answers,
  and notes no probe fallback). `init()` then reads the free space through the
  controller's injected `freeBytes(path)` (default `disk-space.ts` `freeBytesSync`, statfs) BEFORE
  the sweep, and records the loss AFTER the sweep and the rekey recovery, only while `.enc` has a
  readable frame and still the IV it had before that recovery (a roll-forward that swapped it opens
  the staged copy of the session; an `.enc` with no readable frame names no snapshot):
  `lockNotice: 'session_not_closed'`, marker `"cause": "unclean"`; or
  `'session_not_closed_full'` / `"unclean-full"` when the free space is below the size of the working
  file plus its `-wal`, both read before the sweep (the session's lock needed room for its checkpoint
  and its encrypt; a null answer, or any error, is not full). The notice per cause: `lock`, `startup`
  → `working_copy_lost`. The reader
  maps a cause this build writes (`lock`, `startup`, `unclean`, `unclean-full`) 1:1 and **any other
  (a later build's, or none) to `unclean`**, never to `lock`. Known limits: every marker write
  (temp + rename, the same for all four causes since #875) replaces whatever file is there, a marker
  of another `v` included, although reading and removing leave such a marker alone; and
  `unclean-full` is measured once, at the start that sweeps, so it stays `_full` until the unlock
  even if space is freed before a later start (its copy speaks in the past for that reason); and a
  session run on a computer whose clock is behind the one that last locked the drive leaves a
  working file and `-wal` older than `.enc`, so its loss is not reported (the salvage's mtime rule,
  which treats such a file as derived data); and `unclean-full` measures the room, not why the session
  ended: a pulled drive or a power cut on a drive short of that room is reported as `unclean-full` too. A
  successful unlock consumes it: the
  flag clears, this build's marker is
  removed, and `takeWorkingCopyLost() → { cause, lostAt: <marker mtime ISO> | null } | null` returns
  it once, for the unlock IPC to log ("The changes since the last saved state were lost …") and
  audit (`workspace_working_copy_lost`, metadata `{ cause, lostAt }`, `cause` = `lock` | `startup` |
  `unclean` | `unclean-full` | `recovery`). `recovery` is a loss the unlock itself makes: `unlockEncryptedVault` shreds a
  `.recovery` newer than `.enc` whose structure is `damaged` (`UnlockedVault.recoveryDiscarded`),
  recorded with no `lostAt` (the event's own time is when); that copy is shredded only once the
  unlock has succeeded, so a failed unlock keeps the evidence and the next one records it (except with `.enc` missing,
  #911, where the right password shreds it at once: no unlock could succeed) (review
  round 2; an older damaged copy is a spent leftover: shredded, nothing recorded). `create()` removes
  a v1 marker a wiped vault left (with no vault, startup never reads one) and clears the record in
  memory; the commercial sell gate refuses a drive that carries it (`noUserData`, #893). Older builds ignore the file; the descriptor is untouched.
- **Encrypted file missing (#911):** the one state in which the start keeps plaintext instead of
  sweeping it: the descriptor is encrypted, a working file is there, **no encrypted snapshot of any
  kind exists** (a stat of `.enc` says ENOENT, and no `.enc.new` is staged) and the #845 verdict
  found nothing newer. `preserveNewerPlaintext` then replays the `-wal` into the main file
  (`checkpointLeftoverWal`), probes the file and moves a
  `database` (or `unchecked`, judged by its header) to `<db>.recovery`: outcome `'kept-only-copy'`,
  sweep-safe like `'preserved'`. A copy whose structure is `damaged`, a shred survivor or a file
  gone meanwhile is `'not-needed'` (swept; no notice), except that a `damaged` one is
  `'discarded-only-copy'`: swept the same way, and `discardedOnlyCopy()` is true for that start, for
  `main/index.ts`'s content-free log line. The sidecars are left to the sweep that
  follows every path that does not block (named after the working file, they never pair with the
  `.recovery`). `'failed'` (blocked, every file kept, as
  #242): a stat of `.enc` that fails other than ENOENT, a `-wal` that still holds commits after the
  replay, a probe that cannot read the file, a rename that cannot land. The `.recovery` contract is
  unchanged and now also carries this state: no start sweeps it, and the unlock rolls it forward
  over a missing `.enc` (every build since 0.1.47). **No marker** is written, and the marker format
  (`v`, `enc`, the `cause` set) is unchanged: the notice is derived from the disk at every start
  (descriptor encrypted, `.enc` ENOENT, a `.recovery` that starts like a database: the #892 header
  read; at `init()` and after a failed unlock only), so `getState()` reports
  `lockNotice: 'encrypted_file_missing'` while locked, across restarts and builds, until a
  successful unlock. That unlock sets `UnlockedVault.restoredMissingEnc` (the roll-forward
  encrypted over a missing `.enc`), and `takeRestoredMissingEnc() -> boolean` returns it once for
  the unlock IPC's content-free log line (no audit type). With no `.enc` and nothing rolled forward,
  `unlockEncryptedVault` throws `VaultMissingError` after the verifier (a wrong password is still
  `WrongPasswordError` and touches nothing; `keptCopyDiscarded` tells the IPC's log line whether a
  kept copy went), having shredded a `.recovery` that was spent or
  `damaged` (#875 keeps a damaged one until an unlock succeeds; with no `.enc` none can). `.enc` and
  the working file are not written. A failed unlock re-reads the notice from the disk, so it goes
  once no copy is kept. The unlock judges `.enc` once, by the start's ENOENT-only rule: a stat that fails
  otherwise, with a `.recovery` there, throws `VaultRecoveryBlockedError` and rolls nothing forward.
  **A returned `.enc`:** the start never replaces a snapshot, but the unlock
  applies the CODE-1b roll-forward rule to an `.enc` that came back after the start: the kept copy
  replaces it unless that `.enc` is newer by mtime. A newer one wins, the kept copy is shredded as a
  spent leftover, and nothing records the session it held.
✅ **IPC** `ipc/registerWorkspaceIpc.ts` — `getWorkspaceState` (`workspace:getState`) →
  `WorkspaceStateInfo`; `unlockWorkspace(password)` / `createWorkspace(password, mode)` →
  **`WorkspaceActionResult`** (`{ok:true,state}` | `{ok:false, reason:'wrong_password'|
  'vault_damaged'|'vault_missing'|'vault_descriptor_missing'|'vault_descriptor_unreadable'|'vault_open_failed'|
  'vault_recovery_blocked'|'workspace_newer'|'workspace_schema_unreadable'|
  'workspace_exists'|'plaintext_not_allowed'|'refused'|'error'|'older_than_drive', message}` — a
  wrong password / policy refusal is a normal result, not a throw; `older_than_drive` (app-update P7, T7.9
  part B) is unlock's only: the update service's older-than-drive check, made before the attempt, found a newer
  version of HilbertRaum on the drive, so no attempt was made and no `unlock` line written (its `message` is a
  main text the gate never shows: the gate reads the state again and shows the notice); `vault_damaged` (#208) is the
  password-verified-but-undecryptable-to-a-database unlock failure, deliberately distinct from
  `wrong_password`, and since #844 only what SQLite itself calls not a database or corrupt, plus
  (#860 V5b) a `.enc` that fails its GCM tag after the password verified;
  `vault_open_failed` (#844) is the unlock whose open could not finish on a database SQLite does
  not call damaged (an upgrade step or the unlock's settings write, on a full drive, an I/O
  error, a bug in a new step) — the failed open never rewrites `.enc`; free space and retry,
  or start the previous version after an update;
  `vault_missing` (#911) is the unlock whose password verified while `.enc` is missing and no
  `.recovery` copy was rolled forward over it: `.enc` and the working file not written (a spent or
  damaged `.recovery` shredded); put the file back or restore the
  workspace folder from a backup, never create a new workspace (create's table maps it to `null`:
  never sent there);
  `vault_descriptor_missing` (#807, C-S2) is the unlock refused because `.enc` is there but
  `config/workspace.json` is missing or unreadable (`VaultDescriptorMissingError`): no password can be
  checked or open it, nothing is written; put the file back or restore it from a backup, never
  create a new workspace (before, a plain error that read "Could not open the workspace.");
  `vault_descriptor_unreadable` (#955 item 1) is the unlock refused because `config/workspace.json`
  is there but cannot be read and a stat of `.enc` says ENOENT (`VaultDescriptorUnreadableError`;
  any other stat failure proves nothing and stays `error`): no password can open anything, nothing
  is written; don't delete the key file, restore both files from a backup (before, a plain error
  that read "Could not open the workspace."). The create answers it too, with the same key, for such
  a file that appeared under its create form (the gate shows it on the create form, no switch);
  `workspace_exists` (#807) is the create refused because a workspace is already on the drive
  (`WorkspaceExistsError`: an encrypted descriptor, the `.enc`, an unreadable descriptor beside an
  `.enc` or a newer build's artifact; since #954 any descriptor file, read live, so also one put back
  after the start; also the `createEncryptedVaultOnDisk` belt over an `.enc` or a descriptor file,
  at its start and right before its commit), and
  `plaintext_not_allowed` (#807) the create without a password that the policy or the build does
  not allow (`PlaintextNotAllowedError`); both used to be `refused` with the vault's English
  sentence, matched by its wording, and nothing on the disk changes (the start's steps for a vault
  that appeared after the start run at the unlock). Since #955 the state then reads `locked`: the
  gate re-reads it after `workspace_exists`
  and, when it reads `locked`, hands it to App (`onStateChange`), which shows the unlock form with the
  refusal; create's `refused` is now only
  a password under `MIN_PASSWORD_LENGTH` or not a string. A Node file error during create (an
  `EPERM … rename`) is `error` (`createFailed`), logged content-free (#807: it used to match the old
  wording and reach the gate raw);
  `vault_recovery_blocked` (#242) is the unlock refused because a held
  `.recovery` file blocks the failed-lock salvage (since #911 also a stat of `.enc` that fails
  other than ENOENT, or a `-wal` the start could not replay while `.enc` is missing; since #973 also
  a staged `.enc.new` in doubt that the unlock cannot read: a hold, or an I/O error such as EIO;
  since #1015 also a committed password change's swap, or its temps, that the rekey recovery cannot
  finish for a file error (a hold; never a folder at a temp's or a stored copy's name, which is
  left and counted, round 3; a folder at `.enc` still blocks): `VaultRecoveryBlockedError.code`
  carries that file error's code for the log line, and `WorkspaceController.recoveryBlockedCode()`
  the start's) — retry once the hold clears, nothing lost;
  `workspace_newer` (#247, PR #289) is the unlock or create refused because the database was
  written by a NEWER build — nothing written; its copy (X01, `main.workspace.newer`, app-update T2.6)
  reads "This workspace was last used with a newer version of HilbertRaum, so this version can’t open
  it. Your workspace is unchanged. To open it, install the newer version: choose Install update from a
  file… If you don’t have an update file for it, you can download one from {address}/from/{version}.";
  while that button is not on the lock screen, the screen shows a variant that does not name it
  ([`app-updates.md`](app-updates.md) §5.7 "The unlock card"; C01's below too);
  since #845 also the unlock refused because the vault format itself is a newer build's, see "Vault
  format versions";
  `workspace_schema_unreadable` (W-68, app-update T2.14) is the unlock only (create's table maps it to
  `null`) whose password verified and whose decrypted database SQLite cannot parse ("malformed database
  schema", a CORRUPT code) on a file whose stamp is not above this build's (`VaultSchemaUnreadableError`
  from `openFailure`): the decrypted copy is shredded, `.enc` and the descriptor stay byte for byte, and
  the log and audit lines are fixed words; its copy is C01 (`main.workspace.schemaUnreadable`), which
  names the newer version and the update address. The plaintext open never answers it (it opens outside
  `openFailure`). Since the 2026-11 UI languages
  wave the lock screen renders a failed unlock or create from `reason` in its own language
  (`shared/workspace-failure-keys.ts`, one table per call; architecture.md i18n record D-L3);
  every reason a call sends has a key (create's `refused` renders `main.workspace.passwordTooShort`
  with `{ min }`, #807 A2), so `message` is shown only for a reason a table maps to `null` (one the
  call never sends) or doesn't know. `MIN_PASSWORD_LENGTH` (`shared/types.ts`) is the one password floor for main, the
  gate, the change-password card and the strength meter;
  **Schema stamp (#247):** the workspace database carries `PRAGMA user_version` =
  `SCHEMA_VERSION` (`services/db.ts`; `1` since PR #289). `openDatabase` reads it before any
  PRAGMA that writes: `0` (every database written before the stamp) and any lower value run the
  additive migrations and are stamped in place; an equal value skips only the stamp write — the
  additive migrations still run on every open, so an equal-stamped file missing a newer column gets
  it; a HIGHER value throws the typed `WorkspaceNewerError` with the handle closed and the
  file byte-identical. Since app-update T2.2 every open that is not refused also writes the
  `last_writer` stamp below, so a second open on a complete schema leaves the file byte for byte only
  when that stamp already holds this build's value (a same-value upsert in WAL mode writes no frame;
  `db-user-version.test.ts`). Bump `SCHEMA_VERSION` only for a change an older build must not open.
  **The `schema_meta` table and the `last_writer` stamp (app-update F-10, T2.2):** every open creates
  `schema_meta(key TEXT PRIMARY KEY, value TEXT NOT NULL)` when it is absent (`SCHEMA_META_DDL`) and
  upserts exactly one key, `last_writer`, overwritten whole: `<app version>;<applied_through>`
  (`stampLastWriter`). `<app version>` is `app.getVersion()`, which `main/index.ts` hands
  `setStampAppVersion` before any database opens; `<applied_through>` is a token without `;`, the
  constant `LAST_WRITER_APPLIED_THROUGH`: `interim`, which release 1 ships and a later migration
  framework (P10, T10.3, after release 1) reads as "before the framework"
  ([`app-updates.md`](app-updates.md) §7.4). One transaction after the refusal check and the migrations,
  best effort: a failure is rolled back and reported as a content-free code (SQLite's code, a Node code,
  `no-app-version`, `stamp-ignored`, `stamp-in-transaction`) and never fails the open; a stamp that failed
  is retried once at the lock and at the exit lock. `openDatabaseWithStamp` also returns the value found before the
  overwrite (`previous`). `parseLastWriter` splits at the first `;` and answers `'unreadable'`, never an
  error, for anything outside the grammar (over 256 characters, not printable ASCII, a space, an empty
  field). No other key is written, no key or table it does not know is deleted, `application_id` is
  never set. Frozen: the table's shape, never a trigger on it; the writer's vectors are the golden
  fixture `tests/fixtures/schema-meta/f10-writer-vectors.json` (`db-schema-meta.test.ts`). The duties
  are in "Workspace data: duties of every later writer" above.
  Builds ≤ 0.1.59 never read the stamp, so it protects only pairs whose older build is newer
  than PR #289. **Later-writer rule (#985, frozen for every later release):** schema text an older
  SQLite cannot parse (a newer clause in an index, a trigger, a generated column, a table option)
  ships only together with a bump of `SCHEMA_VERSION`. An older build's SQLite fails every schema
  read of such a file with CORRUPT ("malformed database schema"), and from #985 on its start and
  unlock keep a working copy or `.recovery` only when the stamp says `newer`: without the bump that
  file reads as damaged and is discarded. Builds before #985 discard it either way;
  `lockWorkspace` → `WorkspaceStateInfo`, with `lockNotice: 'working_copy_lost'` when the lock
  finished at the last good snapshot because the working file was gone or no longer a database
  (#855); since #875 `getWorkspaceState` reports it too, while locked, until the next unlock, and
  since #892 also `session_not_closed` / `session_not_closed_full` for a start that swept the
  session an unclean end left (see "Working copy lost" above). Since #911 `getWorkspaceState` also
  reports `encrypted_file_missing` while a copy the start kept over a missing `.enc` waits for the
  unlock (see "Encrypted file missing" above). `changeWorkspacePassword(current, next)` (`workspace:changePassword`) →
  `WorkspaceActionResult`: `wrong_password` (a wrong or non-string current password), `refused`
  (a new password under `MIN_PASSWORD_LENGTH` or not a string, the workspace locked or a lock under
  way, or document work in progress: `VaultBusyError`, whose message is `tMain` text since #807), `error` (anything else, #845's refusals
  included: the current password still works). Registered in `initBackend()`; exposed on preload `api` +
  `PreloadApi`.
- **Types** (`shared/types.ts`): `WorkspaceStateName` (`uninitialized|locked|unlocked|start_failed`; the last, #1024,
  only from the start-failure state below, never from the controller),
  `WorkspaceStateInfo { state, mode, plaintextAllowed, encryptionRequired, lockNotice?, startFailure?,
  appVersion?, macCacheCopy?, olderThanDrive?, dataPlace?, placeQuestion? }`
  (`lockNotice`: `working_copy_lost` | `session_not_closed` | `session_not_closed_full`, #892;
  `encrypted_file_missing`, #911; `startFailure`: `BackendStartFailure`, #1024; `appVersion`, app-update
  T2.6: the running version, which `getWorkspaceState` and the lock's answer carry so the gate can fill
  X01's and C01's `{version}` before any unlock; `workspaceFailureParams` gives main and the gate the
  same `{ min, address, version? }`, and `UPDATE_ADDRESS` (`shared/update-address.ts`) is
  `https://hilbertraum.ai/updates`, which the lock screen shows with `/from/<version>`;
  `macCacheCopy?: true`, app-update T6.12 (F-21, W-58; `app-updates.md`
  §3.6 "The macOS notice's values"): a macOS copy started from the start file's cache folder with no
  drive root, decided once per start in `initBackend` (`isMacCacheCopy`, `services/workspace.ts`) and
  handed to `registerWorkspaceIpc` in its hooks beside `appVersion`; `getWorkspaceState` and the lock's
  answer carry it only until this process's workspace is first `unlocked`, by any way, and never on a
  `start_failed` state; absent otherwise (no own key), so the gate shows `UPD-MAC-CACHE-COPY` in place
  of the unlock or the create screen; `olderThanDrive?: { version }`, app-update P7, T7.9 part B
  (`app-updates.md` §5.7 "Older than the drive"): the drive holds a newer version of HilbertRaum than this one
  (`version`, the drive's), so the gate shows `UPD-OLDER-THAN-DRIVE` in place of the unlock or the create
  screen; present in the start mode that a "yes" at the start gives (`{ state: 'locked', mode: null,
  plaintextAllowed: false, encryptionRequired: true, olderThanDrive }`, nothing written) and, after a "yes" the
  update service kept later in the run, on the states the gate is shown (`getWorkspaceState`, the lock's
  answer), as `macCacheCopy` rides; never on a `start_failed` state;
  `dataPlace?: DataPlaceInfo { place: 'drive' | 'computer', startedFrom?, startedFromOtherDrive?,
  computerHoldsWorkspace? }`, #1146: where this start's data is, read once in `initBackend`
  (`services/data-place.ts`), before anything is made on the computer. `computer` = no drive root was found, the data
  is in the app-data folder. Every other field is a fact that was read; one that is left out is **not known**, and the
  sentence that needs it does not show. `getWorkspaceState` carries it on every state and the lock's answer carries it
  too; a `start_failed` state carries `{ place }` alone; it is absent in the older-than-drive start mode, which exists
  only on a prepared drive, and absent reads as a drive;
  `placeQuestion?: PlaceQuestion`, #1146: the first run's question where to keep the data, on the `uninitialized`
  state of `getWorkspaceState` alone and only when it is asked (`services/place-question.ts`; the rule:
  `drive-layout.md` "A drive the app sets up itself"). `{ kind: 'ask', folder, system: 'Windows' | 'Linux',
  holdsWorkspace, drive }`, where `drive` is `{ offered: true }`, `{ offered: false, because: 'folder',
  appFileName }` or `{ offered: false, because: 'space', freeBytes, neededBytes }`; `{ kind: 'done' }` once the drive
  is set up and the app has to be started again. With no workspace on the computer `getWorkspaceState` waits for
  these facts, at most 5 s for what is read from the disk; in every other case it answers at once),
  `WorkspaceActionResult`.
- **The drive answer** (#1146): `setUpDrive()` (`workspace:setUpDrive`, no argument: main sets up the folder it was
  started from) → `SetUpDriveResult`: `{ ok: true, state }` with the question `done`; `{ ok: false, reason: 'changed',
  state }` when nothing was written because the facts are no longer the ones on the card, or a workspace is there;
  `{ ok: false, reason: 'not_writable' | 'other', details }`, `details` being what "Copy details for support" copies
  (version, system, step, error code, never a path).
✅ **`AppContext.db` is now a getter** over `workspace.requireDb()` (throws while locked) +
  `AppContext.workspace: WorkspaceController`. `main/index.ts` builds the controller from
  `loadPolicy(...).policy` + `isDev`, calls `init()`, and locks on `will-quit`. `registerCoreIpc`'s
  `getAppStatus` now derives `workspaceReady = workspace.isUnlocked()` and `workspaceMode` from the
  controller (reads settings only when unlocked); `getPolicy`/status default `allowNetwork=false`
  while locked (offline ceiling stays intact pre-unlock).
✅ **Renderer:** `screens/WorkspaceGate.tsx` — the pre-app create-password / unlock gate (encrypted
  vs plaintext choice when policy allows, confirm + strength hint, wrong-password error). `App.tsx`
  fetches `getWorkspaceState()` on mount and renders the gate until `unlocked`; sidebar **Lock now**
  button (encrypted only) calls `lockWorkspace`. The Settings workspace card reflects the real mode.
✅ **Start failure (#1024)** — `main/backend-start.ts` `runBackendStart(initBackend, …)`. A back-end start that throws
  (`initBackend` registers every channel at its end) logs one line, `Backend initialization failed` with
  `safeFailureForLog` (a file error's code and bare system call, never its message; `{ "error": "unreadable" }` for a
  value it cannot read, and then the failure is `{ cause: 'other', code: null }`), removes every handler the partial
  start registered (`releaseGuardedHandlers`, `ipc/guarded-handle.ts`; their count is logged when there were any; a
  channel registered before the start began, `guardedChannels`, stays), and registers the failure state
  (`ipc/registerStartFailureIpc.ts`, which takes a `StartFailureContext { trustedSenders, failure, paths, isDev,
  appVersion, updates }` and no `AppContext`; app-update P6 added `appVersion`, the running version from
  `app.getVersion()`, and `updates`, the process's one update service for a layout: `UpdateServiceGetter`, the
  `oneUpdateService` getter of `backend-start.ts` that `BackendStartDeps.updates` hands over):
  - `getWorkspaceState` → `{ state: 'start_failed', mode: null, plaintextAllowed: false, encryptionRequired: true,
    startFailure }`, with `startFailure: BackendStartFailure { cause, code }` (`services/start-failure.ts`): `cause` is
    `drive_not_writable` (`EROFS`, `EPERM`, `EACCES` from a write: `mkdir`, `rename`, `write`, `unlink`, `rmdir`,
    `copyfile`, `symlink`, or from no system call; not `open`, whose flags are not on the error and which the start
    mostly uses to read; SQLite 8 READONLY) |
    `drive_full` (`ENOSPC`, `EDQUOT`, SQLite 13 FULL) | `other` (deliberately also SQLite 14 CANTOPEN: a folder at the
    database's name, a missing folder or lock file, not proof of a read-only drive); `code` is an errno code, a Node `ERR_…` code, `SQLITE_<n>`, or null, never free text (a `code`
    property of any other shape, or longer than 40 characters, reads as null). No message, no path.
  - `getLogTail` and `writeClipboard`: "Copy details for support", the same pair Diagnostics' Copy uses
    (`ipc/log-copy.ts`), with the same #975 redaction.
  - The five update channels (app-update W-82, F-14; "The update import" below): `registerUpdatesIpc` on the narrow
    context `{ trustedSenders, paths, isDev, appVersion }` built from this one, over `fctx.updates(fctx.paths)`: the
    service the start built, or one built now, start step included, when the start threw before that. Registered
    last, in a `try` of their own, all or none: a throw there is logged (`Backend start: the update channels could not
    be registered`, `safeFailureForLog`) and leaves none of them registered, so they then answer Electron's own
    refusal like the channels below.
  - Every other `handle` channel has no handler: Electron refuses the invoke ("No handler registered for '<channel>'",
    the channel only). The renderer calls nothing else in this state (the engine-problems read takes the refusal); the
    card's update import, offered in its banner for the cause `other` only (PR-6b, T6.5), calls the update channels
    above, and reads every rejection of them, Electron's refusal included, as the generic failure.
  The gate (`WorkspaceGate.tsx`) shows the card for `start_failed`: the cause's text from `START_FAILURE_KEYS`
  (`shared/workspace-failure-keys.ts`, own-property read; an unknown cause reads as `other`), "Error code: {code}" when
  there is one, and the copy button. `index.ts` installs the offline tripwire after a failed start, always offline.
  **The update channels (W-82; as built in app-update P6, T6.3):** F-14's update channels are registered inside
  `registerStartFailureIpc` (P7's hand-off channel joins the same registrar), so a release that cannot start can
  still take the update that repairs it. Their registrar takes a narrow context built from `StartFailureContext`
  (the senders, the layout from `paths`, `isDev`, the app version), **never the full `AppContext`**: that context does
  not exist in this state, and the same registrar call serves the normal start. The `update.log` failed-start line (app-update W-14, F-11) is
  written in `runBackendStart`'s catch (`writeStartFailedLine`, best-effort, never throws, only on a prepared drive
  and only when the start had resolved its paths): `start-failed` with `version` (the app version the runner was
  handed), `cause` (`drive_not_writable` | `drive_full` | `other`; anything else reads as `other`), `err` (the gate's
  `code` when it passes the log's error-code rule; when the gate has none and the thrown value's code is libuv's
  `UNKNOWN`, `err=UNKNOWN`; else left out) and `syscall` (the thrown error's bare system call, at most 16 bytes, else
  left out). Never a message, a path or SQLite's text (`update-log.ts`, below).
  **After the back end (review M-2):** the app protocol, the menu and the window start inside `runWindowStart`
  (`main/backend-start.ts`). A throw there logs `App start failed after the back end` (`safeFailureForLog`), shows
  `dialog.showErrorBox(tMain('app.fatal.title'), tMain('gate.startFailed.other') + '\n\n' + tMain('gate.startFailed.help'))`
  (fixed text, never the error), runs the emergency lock and `app.exit(1)`: no windowless process keeps the
  single-instance lock.

### Real runtime + embedder (Phase 10 live)
✅ **`services/runtime/sidecar.ts`** — discovery + `LlamaServer` lifecycle.
- `resolveLlamaServerPath(rootPath, platform, env)` → binary path | null (`runtime/llama.cpp/<os>/`,
  `HILBERTRAUM_LLAMA_BIN` override); `llamaServerDir`/`llamaServerBinaryName`/`llamaOsDir`; `findFreePort()`;
  `defaultThreadCount()`; `LOOPBACK_HOST = '127.0.0.1'`.
- **`LlamaServer`** owns one child process: `start()` (spawn `--host 127.0.0.1 --port <random> --model
  --ctx-size --threads` + `extraArgs`, then poll `/health` with a **timeout** → throw on crash/timeout),
  `health() → HealthStatus`, `fetch(path, init)` (loopback), `stop()` (kill **and wait for exit**).
  Test seams: injectable `spawn` / `fetchImpl` / `findPort` (+ `ChildProcessLike`/`SpawnFn`/`FetchFn`).
✅ **`services/runtime/llama.ts`** — `LlamaRuntime implements ModelRuntime` (composes `LlamaServer`);
  `chatStream` → OpenAI-compatible `/v1/chat/completions` (`stream:true`, role/content, `max_tokens`/
  `temperature`), `readChatSSE(body, signal)` exported (SSE delta parser). `createLlamaRuntime(opts, deps)`.
✅ **`services/runtime/factory.ts`** — `createSelectingRuntimeFactory({ rootPath, resolveBin?,
  modelExists?, makeLlama?, makeMock?, onSelect? }) → RuntimeFactory` (real iff binary + weights present,
  per `start()`; else mock). Used by `RuntimeManager` in `main/index.ts`.
✅ **`services/embeddings/e5.ts`** — `E5Embedder implements Embedder` (id = manifest id, 384 dims,
  L2-normalized; lazy `llama-server --embedding --pooling mean` sidecar; additive `stop()`).
  `createE5Embedder(opts)`. **`Embedder` gained optional `stop?(): Promise<void>`** (mock omits it).
✅ **`services/embeddings/factory.ts`** — `createSelectedEmbedder({ rootPath, model, … }) → Embedder`
  (real `E5Embedder` iff binary + E5 weights present; else `MockEmbedder`). `EmbeddingModelInfo {
  id, modelPath, dimensions?, contextTokens? }`. The model is `resolveModelByRole('embeddings')`'s pick
  (#848): the manifest flagged `default_for_role: true` (`ModelManifest.defaultForRole`), else the first
  of the role in `discoverManifests`' walk (each folder's entry names in code-unit order, on every OS). The
  flag decides whether or not the file is present: a missing default weight composes the `MockEmbedder`,
  never another installed embeddings model. `activeEmbeddingModelId` does not choose it.
✅ **`VectorIndex`** — optional 3rd ctor arg `{ embeddingModelId? }`: a non-empty id scopes the cosine
  scan to `WHERE embedding_model_id = ?` (mismatch guard); default scans all rows. **`rag.retrieve`**
  passes `{ embeddingModelId: embedder.id }`.
✅ **`main/index.ts`** — builds the selecting runtime factory + selected embedder; `resolveEmbeddingModel`
  reads the embeddings manifest pre-unlock; `will-quit` now also calls `ctx.embedder.stop?.()`.
  **R5: live inference is manual** (binaries + GGUF not in repo); everything else is tested with a mocked
  child process / mocked loopback `fetch`.

### Drive layout, scripts & packaging (Phase 11 live)
✅ **`services/drive.ts`** — the canonical, unit-tested reference for drive prep (the scripts mirror it):
- `DRIVE_LAYOUT_DIRS` (the list itself: see
  [`drive-layout.md`](drive-layout.md); `script-drift` holds both prepare-drive scripts to it).
- `buildDriveJson(opts) → DriveJson` (the `config/drive.json` marker, spec §6 shape);
  `buildPolicyJson({dev?, kit?}) → PolicyJson` (snake_case; `allow_model_downloads: true`,
  `allow_update_checks: false`; commercial vs dev posture). `kit: true` (app-update F-8, U1 (b)) adds
  `updates: { allow_online_check: true }`, the Kit's reserved key, which only `prepare-drive -Kit` /
  `--kit` writes and only `build-commercial-drive` passes (its step 1); without `kit` the key is absent
  (not `undefined`), so a DIY or dev `policy.json` is byte for byte what it was before the key existed.
  This version reads no value of it (`services/policy.ts` above). `script-drift` holds the scripts to
  these shapes, the Kit's included; no app code writes them.
- `verifyDriveModels(root, manifests) → ModelVerifyResult[]` (status `verified|unverified_placeholder|
  mismatch|missing|unsupported`, reusing `models.ts` `verifyChecksum`/`isRealSha256`);
  `buildChecksumsJson(root, manifests) → ChecksumsJson` (generate-mode capture of present-weight hashes).
✅ **`scripts/`** (repo root, self-contained; no Node/npm needed to prep a drive):
- `prepare-drive.{ps1,sh}` — `-Target`/`--target` (required), `-DryRun`/`--dry-run`, `-Force`/`--force`,
  `-Dev`/`--dev`, `-Kit`/`--kit`. Creates the layout, copies `model-manifests/` + user docs onto the drive, writes
  `config/{drive,policy}.json`; idempotent, those two only (re)written with `--force`. At its end it writes
  `config/drive-release.json` through `scripts/lib/write-drive-release.mjs` (`node --no-warnings`, W-20) when node is on
  `PATH`, on every run (derived from the drive, unknown fields kept); no node, or a helper that fails, is one line and
  never the exit code; `--kit` leaves the record to the Kit builder. Never writes `config/kit-support.txt`.
- `verify-models.{ps1,sh}` — `-Target`/`--target`, `-Generate`/`--generate`, `-Strict`/`--strict`,
  `-Kit`/`--kit`. Flat-YAML line-parses the
  manifests, SHA-256s present weights, prints `VERIFIED/UNVERIFIED/MISMATCH/MISSING/UNSUPPORTED`,
  **exit 1 on a real-hash mismatch**; `--generate` writes `config/checksums.json`. `--strict` exits 1
  unless every manifest's files are VERIFIED; `--kit` (#766) applies that only to the models a Kit
  ships (bundled, or any file on the drive), prints `CATALOG` for the rest, and needs ≥ 1 bundled. Reads a `files:`
  list the same way (#310): the primary is unlabeled, the mmproj projector keeps its own
  `(mmproj)` label, and each `files:` entry is verified with a positional `(file N/M)` label;
  `--generate` emits one `checksums.json` entry per declared file. The `files:` block must be
  emitted AFTER `local_path`/`sha256`/`download`/`mmproj` in a manifest's YAML — a key-order rule
  the flat first-match scraper depends on (see `docs/model-policy.md` "Manifest fields").
- `setup-dev.{ps1,sh}` — `NODE_OPTIONS=--use-system-ca npm ci` (R6; lockfile-exact, issue #49) + build + test smoke.
✅ **Packaging** — `apps/desktop/electron-builder.yml` (portable Windows + mac/linux parity;
  `model-manifests/` as `extraResources`; asar; Electron ≥37). `npm run package` / `package:win`
  (root + workspace). New dev dep **`electron-builder ^26.15.2`**. Output → `apps/desktop/release/`
  (git-ignored, added to `.gitignore` alongside the existing `models/`/`*.gguf`/`/runtime/` ignores).
✅ **Docs** — `docs/user-guide.md` (non-technical §17 path) + `docs/troubleshooting.md` (§18) added;
  `docs/packaging.md` + `docs/drive-layout.md` extended (portable build, the scripts, win/mac/linux
  reconciliation). prepare-drive copies user-guide/troubleshooting + `PRIVACY.md` onto the drive.

### The drive's support log and release record (app-update P3; `docs/app-updates.md` §5.3, §8.2, §8.4, §8.5)
✅ **`services/updates/update-log.ts`** — `<root>/updates/update.log` (W-14, W-68; F-11, frozen: release
1, its start files, the apply scripts and every later version append to this one file for ever, and
support reads it before any unlock). Golden: `tests/fixtures/readers/f11-update-log/` (`vectors.json`,
`vectors-unlock.json`).
- **Frame:** `r1-app <os> <event> <key>=<value> … t=<YYYY-MM-DDTHH:MM:SSZ>`, one append of LF, the line,
  LF; bytes 0x21–0x7E with one space between tokens, at most 256 bytes without the two LFs; never a CR,
  never `d="…"`. `<os>` is `process.platform` when it matches `[a-z0-9]{1,8}`, else `unknown`; an event
  `[a-z][a-z0-9-]{0,31}`; a key `[a-z][a-z0-9_]{0,31}`; a value 1–64 bytes of `[0-9A-Za-z._+-]`; `t` is
  the writer's own key (UTC to the second, the milliseconds dropped, never rounded; omitted when it fails
  its shape). A field that fails, or a second field of one key, is dropped; an invalid event, or a line
  still over 256 bytes, is not written (skipped and counted). Release 1 parses no line and no writer token.
- **Token rules:** V SemVer 2.0.0 of at most 24 bytes (`updates/version.ts`'s parse); P
  `[0-9A-Za-z][0-9A-Za-z._+-]{0,15}` holding a digit; I `[0-9]{1,6}` (from JSON only an integer); S
  `[0-9]{1,3}(\.[0-9]{1,3}){2,3}`; E `E[A-Z0-9]{1,30}`, `ERR_[A-Z0-9_]{1,36}`, `SQLITE_[0-9]{1,5}` or
  libuv's `UNKNOWN`, at most 40 bytes; C a bare system call of at most 16 bytes; N `-?[0-9]{1,10}`; A
  `[0-9A-Za-z._-]{1,16}`. The sentinels `unknown`, `absent`, `unreadable`, `none` hold no digit, and a key
  admits only the ones its schema names.
- **The typed event table** (`UPDATE_LOG_EVENTS`, frozen; Δ-66: content-free by each event's typed
  fields). `appendUpdateLogLine(paths, event, fields)` writes only a registered event, each key of its
  schema in order with the first value its rule (or closed list) admits; an unregistered event is no
  line (`unregistered-event`, counted). `formatUpdateLogLine` is the frame alone and writes nothing.

  | Event | Keys, in order (rule; the sentinels it admits) | Written |
  |---|---|---|
  | `startup` | `version` (V; `unknown`), `llama`, `whisper`, `kiwix` (P; `absent`, `unreadable`), `release` (V; `absent`, `unreadable`), `release_format` (I), `drive_format` (I; `absent`, `unreadable`), `sqlite` (S; `unknown`) | once per start, `writeStartupLine` in `initBackend`, after logging exists and before the policy and the workspace's start (perf mark `update_log_startup`) |
  | `start-failed` | `version` (V; `unknown`), `cause` (`drive_not_writable`, `drive_full`, `other`), `err` (E), `syscall` (C) | `writeStartFailedLine`, in `runBackendStart`'s catch ("Start failure (#1024)" above) |
  | `unlock` | `result` (`ok`, `wrong_password`, `vault_damaged`, `workspace_schema_unreadable`, `vault_open_failed`, `vault_missing`, `vault_descriptor_missing`, `vault_descriptor_unreadable`, `vault_recovery_blocked`, `workspace_newer`, else `error`), `user_version` (N), `writer` (V; `none`, `unreadable`), `applied` (A), `damage` (`failed-authentication`, `not-a-database`), `what` (`database`, `descriptor`, `kdf`, `frame`, `journal`), `found` (I), `err` (E), `syscall` (C) | `writeUnlockLine`, after every unlock attempt the handler answers (`ipc/registerWorkspaceIpc.ts`, whose `updateLog` option is the startup line's drive), and at the start's plaintext open (developer builds only) |
  | `import-refused` (P6) | `code` (the 27 codes an import answers: `UPD-NOT-AVAILABLE`, `UPD-NOT-A-DRIVE`, `UPD-POLICY-MANAGED`, `UPD-POLICY-INVALID`, `UPD-IN-PROGRESS`, `UPD-DRIVE-READ-ONLY`, `UPD-DRIVE-FULL`, `UPD-TOO-NEW`, `UPD-FILE-DAMAGED`, `UPD-NOT-GENUINE`, `UPD-UNKNOWN-SIGNER`, `UPD-FOR-NEWER-HILBERTRAUM`, `UPD-NOT-AN-UPDATE`, `UPD-WRONG-CHANNEL`, `UPD-NEEDS-IN-BETWEEN`, `UPD-SAME-OR-OLDER`, `UPD-ABOVE-MAX-VERSION`, `UPD-CANT-CHECK-LINUX-FLOOR`, `UPD-OS-TOO-OLD`, `UPD-DOWNLOAD-INCOMPLETE`, `UPD-NO-HELPER`, `UPD-PATH-TOO-LONG`, `UPD-FILE-TOO-BIG-FOR-DRIVE`, `UPD-CANT-READ-FILE`, `UPD-CANT-WRITE-DRIVE`, `UPD-OLD-FILE`, and P7's `UPD-SYNCED-FOLDER`, the import's refusal by the app's synced-folder check), `version` (V; `unknown`), `stale_drive_version` (`yes`, `no`), `err` (E), `syscall` (C), `link` (`updates`, `staging`, `version`, `incoming`, `probe`) | by the update service (`services/updates/service.ts`): one line for a run that read the file and ended refused, or by asking (`UPD-OLD-FILE`), and for a run a check before the file dialog refused, except while the last import line this process wrote was the same code from such a check; none for `closed`, `busy`, `expired`, a cancel before the file was read, P7's `UPD-OLDER-THAN-DRIVE`, or any answer off a prepared drive (so none for `UPD-NOT-A-DRIVE`, which stands in the closed list only) |
  | `import-staged` (P6) | `version` (V; `unknown`), `stale_drive_version` (`yes`, `no`), `files` (I: the `files[]` members staged, member 0 not counted), `old_file` (`confirmed`, `no`), `issued_in_future` (`yes`, `no`), `other_floors` (`yes`, `no`) | by the update service, once for a run that staged its update |
  | `import-cancelled` (P6) | `version` (V; `unknown`) | by the update service, once for a run the user cancelled after the file was read (`version` when the payload was accepted before the cancel) |
  | `staging-swept` (P6) | `n` (I), `reason` (`incoming`, `no-marker`, `invalid-marker`, `member-missing`, `not-a-folder`, `link`), `code` (`UPD-FILE-DAMAGED-ON-DRIVE`, with `member-missing` only) | by the start step's sweep (`services/updates/staging.ts`'s `sweptLogFields`), after its removals: one line per reason that counted an entry, in that order |
  | `staging-discarded` (P6) | `version` (V; `unknown`) | by the update service, after "Don't install this update" (`updates:discardStaged`) removed the staged update |
  | `handoff-refused` (P7) | `version` (V; `unknown`), `reason` (`read-only`, `full`, `cant-write`, `cant-read`, `policy-managed`, `policy-invalid`, `damaged`, `recheck`, `synced-folder`, `not-available`, `in-progress`, `lock-failed`, `working-copy-lost`, `not-drive-app`), `code` (the 20 codes a hand-off refuses with before the lock: `UPD-DRIVE-READ-ONLY`, `UPD-DRIVE-FULL`, `UPD-CANT-WRITE-DRIVE`, `UPD-POLICY-MANAGED`, `UPD-POLICY-INVALID`, `UPD-FILE-DAMAGED-ON-DRIVE`, the ten of `RecheckRefusal`, `UPD-SYNCED-FOLDER`, `UPD-NOT-AVAILABLE`, `UPD-IN-PROGRESS`, `UPD-NOT-DRIVE-APP`; none with `lock-failed` and `working-copy-lost`), `err` (E), `syscall` (C) | by the update service, for "Restart and update" or "Continue the update" (`updates:handoff`) refused before the lock, or by a lock that ran; `err` and `syscall` only with `read-only`, `full`, `cant-write` and `cant-read` |
  | `handoff-aborted` (P7) | `version` (V; `unknown`) | by the update service, for an answer that stops the hand-off before the lock ("Let it finish first", "Cancel the update", "Not now", a cancel) |
  | `handoff-spawned` (P7) | `version` (V; `unknown`) | by the update service, after a spawn of the update script that succeeded |
  | `handoff-started` (P7) | `version` (V; `unknown`), `ms` (I: from the spawn to the poll that found `applying/started`), `ack` (`stale`) | by the update service, when the script's start acknowledgement is found |
  | `handoff-no-ack` (P7) | `version` (V; `unknown`), `code` (`UPD-HELPER-BLOCKED`) | by the update service, when no acknowledgement came within its wait |
  | `handoff-failed` (P7) | `version` (V; `unknown`), `class` (`cwd-too-long`, `cwd-missing-or-too-long`, `blocked`, `no-shell`, `spawn-failed`, `finish-cap`, `write-failed`), `code` (`UPD-HELPER-BLOCKED`) | by the update service: a spawn that failed, by its class; the three-hand-offs cap (`finish-cap`); a write after the teardown that failed (`write-failed`) |
  | `applying-removed` (P7) | `version` (V; `unknown`), `reason` (`done`, `no-script`, `no-version`, `stuck`, `not-a-folder`) | by the update service's step (1) (at a start, or at "Continue the update"), once a finished or dead `updates/applying/` is gone |
  | `confirmed` (P7) | `version` (V; `unknown`) | by the confirmation at window up (`services/updates/confirm.ts`), only when it newly made `updates/confirmed/<version>_<os>` |
  | `unconfirmed-stale` (P7) | `version` (V; `unknown`), `reason` (`stale`, `damaged`) | by the confirmation, after it deleted a stale or damaged `updates/unconfirmed.txt` |
  | `notice` (P7) | `code` (the notice channel's 26 codes, `UPDATE_NOTICE_CODES` in `services/updates/outcome.ts`: P7's 21, then PR-8a's `UPD-APP-DAMAGED` (T8.3) and the four go-back outcomes `UPD-GO-BACK-BLOCKED`, `UPD-GO-BACK-IO-ERROR`, `UPD-GO-BACK-TIMEOUT`, `UPD-GO-BACK-SYNCED` (T7.5b), appended so each earlier code keeps its place; _Was:_ 21) | by the update service, at the first `updates:notice` `shown` of a code in a process, only when that notice holds by main's own reads (a code main cannot check, the reminders and `UPD-MAC-CACHE-COPY`, is written as reported) |
  | `reconciled` (P8) | `version` (V), `written`, `removed`, `kept`, `failed` (I), `chat` (`refreshed`, `skipped`, `unchanged`) | by the post-update hook's reconcile (`services/updates/reconcile.ts`, T8.2), one line per run: counts and words only, never a path or a file name (`app-updates.md` §6.3 "What it logs"); none when the app has no bundled manifests |
  | `release-written` (P8) | `version` (V; `none`), `seen` (V; `none`), `by` (`hook`, `go-back`), `result` (`written`, `not-written`), `replaced` (`damaged`), `reason` (`unreadable`, `not-a-file`, `not-a-folder`, `too-large`, `write-failed`, `read-back`), `err` (E), `syscall` (C) | by the app's writer of `config/drive-release.json` (`drive-release.ts`, T8.2): the hook's step (6) and "Go back" after the lock; `version` the written `app_version`, `seen` the written `highest_version_seen` (`none`: omitted, or nothing written); `replaced` only over a damaged record; `reason` only with `not-written` (§8.5 "What it logs") |
  | `reverified` (P8) | `version` (V), `apps`, `starts`, `damaged` (I), `envelope` (`verified`, `missing`, `invalid`) | by the hook's step (2a) (`post-update.ts`, T8.3): the root apps hashed, the start files of their systems at whose name an entry stands, the damaged systems (all three 0 with no check) |
  | `content-saved` (P8) | `version` (V), `saved`, `added` (I), `facts` (`written`, `not-written`), `result` (`saved`, `failed`), `err` (E), `syscall` (C) | by the hook's step (2b) (T8.3): the save of the previous content set and how `updates/after-update.txt` ended (a failed save logs the counts a saved one would) |
  | `cache-pruned` (P8) | `caches`, `partials`, `kept` (I) | by the hook's step (5b) on macOS (`mac-cache-prune.ts`, T8.6), only when an entry of this Mac's app cache was removed or kept: the older versions' folders removed, the dead partials removed, the entries whose listing, rename or removal failed |
  | `go-back` (P8) | `version` (V), `to` (V) | by the update service at a redeemed `confirm` of "Go back" (T7.5b), before the teardown and the lock: the running version (the one left) and the target |
  | `content-restored` (P8) | `version` (V), `restored`, `removed`, `kept`, `failed` (I) | by "Go back"'s restore of the previous content set after the lock (`go-back.ts`, T7.5b): `version` the target; none when the restore reads nothing (`saved.txt` names another version) |
  | `engines-pruned` (P8) | `removed`, `failed` (I) | by the hook's step (5a), the engine prune (`enginePruneStep`, `services/engine-pins.ts`, T8.5a), only when it removed or failed something: the older pin folders and work folders removed, and the entries it would have removed that were not real folders or whose removal failed (`app-updates.md` §6.6 "The prune") |
  | `drive-definitions` (P8) | `written`, `kept`, `failed` (I) | by the refresh of the drive's `model-manifests/runtime-sources.yaml` and `DRIVE-NOTICES.md` after an engine job that wrote a pin folder and ended done (`services/updates/drive-definitions.ts`, T8.4), one line per refresh, also when every count is 0 (both paths already equal the bundle's); only in a packaged build on a prepared drive (`app-updates.md` §6.5 "The yaml and the notices") |

- **`startup`'s sources:** `version` from `app.getVersion()`; the pins from the app's own bundled
  `runtime-sources.yaml` (`absent`: no file or no block; `unreadable`: a read error, text that does not
  parse or validate, a pin failing P); `release` from `readDriveRelease` (`absent`: no file or no valid
  `app_version`; `unreadable`: a read error, a damaged file, or a valid version over 24 bytes);
  `release_format` only when the record was read and its `format` passes I; `drive_format` from
  `config/drive.json`'s `drive_format_version` (`absent`: missing or not an integer; `unreadable`: no
  file, a read error, no JSON object, over 65,536 bytes, an integer failing I); `sqlite` from
  `process.versions.sqlite`. Every start-file read is one `lstat` and one open checked on its descriptor.
- **`unlock`'s fields per result:** `ok` `user_version`, `writer`, `applied`; `vault_damaged`
  `user_version`, `damage`; `workspace_schema_unreadable` `user_version`; `vault_open_failed`
  `user_version`, `writer`, `applied`, `err`; `vault_recovery_blocked` `err`; `workspace_newer`
  `user_version`, `what`, `found`; `error` `user_version`, `writer`, `applied`, `err`, `syscall`; the
  other refusals `result` alone. `user_version` is the workspace file's own, from its SQLite header after
  the decrypt and before the migrations (only under SQLite's magic), or a newer database's version;
  `writer` the `last_writer` stamp found before the overwrite, through `parseLastWriter` (`none`: no stamp,
  also one stored as a BLOB or a number; `unreadable`: it does not parse, or its version is no V), with
  its second field as `applied` when that passes A; `writer` is left out when the open never got as far
  as the stamp. `result=error` with a `writer` key means the workspace did open (inside the vault every
  failure after the stamp is another result). No line for an unlock of a workspace already open, or for
  a password that is not a string; a create writes none. The plaintext start's newer-database line has
  no `found`. A refused unlock's only write is this line. Each event's line fits 256 bytes by its actual
  fields: `startup` (longest 252 bytes, golden `s46`) and `start-failed` by their whole schema, `unlock`
  per result (all nine keys at their caps would not fit; the longest real line is 210 bytes, golden `u61`), and
  P6's import events by their whole schema (the longest, `import-refused` with every key at its cap and an 8-byte
  OS token, is 226 bytes: golden `i54` of `vectors-import.json`), and P7's ten by their whole schema too (golden
  `vectors-handoff.json`: `handoff-refused` with every key at its cap is 214 bytes, vector `h28`).
- **P7's events** (record §5.4 "The hand-off's `update.log` events", §5.7 "When a shown notice is logged"; golden
  `tests/fixtures/readers/f11-update-log/vectors-handoff.json`): one more rule, the service's, held by the cases of
  `tests/fixtures/updates/handoff/`: a `handoff-*` line is written only when the last hand-off line this process wrote
  was not the same event with the same reason, class and code; and a `notice` line once per code and process.
- **P8's events of PR-8a** (app-update PR-8a, `feat/updates-drive-content`; record §6.3, §6.9, §6.10 and §8.5
  "What it logs"; golden `tests/fixtures/readers/f11-update-log/vectors-p8.json`): the seven rows above from
  `reconciled` on, each count key rule I. `handoff-failed`'s class `write-failed` is "Go back"'s too (a write
  after the teardown that failed), and a `back` hand-off's lines carry the running version as `version`. A press
  of "Go back" refused before the lock logs `handoff-refused` with the channel's code (`UPD-NOT-DRIVE-APP`, never
  the reference code `UPD-GO-BACK-NOT-DRIVE-APP`); the three-hand-offs cap logs `handoff-failed class=finish-cap`.
- **P8's events of PR-8b** (app-update PR-8b, `feat/updates-engines`; record §6.5 "The yaml and the notices", §6.6
  "The prune"; golden `tests/fixtures/readers/f11-update-log/vectors-p8b.json`): `engines-pruned` and
  `drive-definitions`, the last two rows above, each count key rule I, with no sentinel and no version key (_Was:_
  "`engines-pruned` and `drive-definitions` are PR-8b's").
- **P6's import events** (record §4.5 "`update.log` events of the import"; golden
  `tests/fixtures/readers/f11-update-log/vectors-import.json`, 108 vectors): the service passes `unknown` itself
  for a valid version of 25 to 64 bytes, which V cannot hold; the formatter checks each key alone and writes a
  pairing as given (`link` beside `UPD-CANT-WRITE-DRIVE` only, `code` beside `member-missing` only: the service's
  duty, held by its rows); a count is passed as its decimal text and kept only when it passes I. `err` and
  `syscall` stand only beside the codes an I/O error gives (`UPD-DRIVE-READ-ONLY`, `UPD-DRIVE-FULL`,
  `UPD-FILE-TOO-BIG-FOR-DRIVE`, `UPD-CANT-READ-FILE`, `UPD-CANT-WRITE-DRIVE`). `appendUpdateLogLine` answers
  whether it wrote the line (`true` only once the append returned), so the repeated-refusal rule counts only lines
  that reached the file.
- **Data-fed keys** (a value read from a file another program or build wrote, bounded by its rule):
  `startup`'s `release` and `release_format` (`drive-release.json`) and `drive_format` (`drive.json`);
  `unlock`'s `writer` and `applied` (the stamp) and `user_version` and `found` (the header, a
  newer-format refusal); P6's `staging-discarded` `version`, and the `version` of any line about a staged update
  found at a start, from a `staged.json` under `updates/staging/` that release 1 does not verify again (a run's own
  lines carry its verified payload's version); P7's hand-off `version` before a verification has passed
  (`staged.json`'s, or for "Continue the update" `handoff.txt`'s), `applying-removed`'s `version` (`handoff.txt`'s)
  and `unconfirmed-stale`'s `version` (the file's first field); P8's `release-written` `version` (the `app_version`
  written, chosen from the drive root's app names or the record's own, or "Go back"'s target) and `seen` (the
  record's `highest_version_seen` when that is the higher), and `go-back`'s `to` and `content-restored`'s `version`
  ("Go back"'s target, the one version the apps under `updates/previous/` carry). The word-shaped rules: P (`Steuer_2026.xlsx` passes it) and C (`peter`) are fed
  only from their own source (the bundled yaml's pins, an error's `syscall`); V (`1.0.0-peter`) and E
  (`EMMA`) admit a word in their own shapes; A is word-shaped outright. `applied` is the one data-fed key
  whose rule is neither numeric nor a closed list (release 1's exception to CF-41): release 1 writes
  `interim`, and a later applied-through token that fails A is left out of release 1's lines for good.
  Only someone holding the workspace key writes the stamp.
- **Writing:** only on a prepared drive (`config/drive.json`); never through a link: `updates` a real
  folder at its name (made with one plain `mkdir`, checked with `folderContainment`), `update.log`
  absent or a regular file with one name, opened once (`O_RDWR|O_APPEND|O_CREAT`, plus `O_NOFOLLOW` and
  `O_NONBLOCK` on POSIX) and checked again on its descriptor (the same file, still one name). A skip or
  a failure is swallowed and counted and logged in `app.log` as `Update log: line skipped` with
  `{ event, reason, code, syscall, skipped }`, never a path; nothing throws to the caller (the reasons and
  that text are not part of F-11). An error is logged only by its code and bare system call, never a
  message, nor `causeFailure`'s `sqlite` or `kind`. **Cap:** after an app append over 65,536 bytes, and
  only while `updates/applying/` is proven absent, the app keeps the newest 32,768 bytes from the byte
  after the first LF in them, copied as bytes (never decoded) through `update.log.tmp` (any old one is
  removed by its name first) and a rename; a failed trim is tried again at the next append. Start files
  and apply scripts only append; readers accept any size. No quit line and no line for the
  unavailable-model notice.
- **Later events** (as P6's five and P7's ten were; CF-41): registered in `UPDATE_LOG_EVENTS`, in this module, as
  data, each key with one token rule or a closed list (an `UPD-*` code as the closed list of table B.9); a data-fed
  key is named in the module's header; a new token rule is numeric-shaped or a closed list, and a golden
  change. A later app writes its own writer token.

✅ **`services/updates/drive-release.ts`** — `readDriveRelease(rootPath) → DriveReleaseRead`, the
`config/drive-release.json` read contract (W-20; F-13, frozen; golden
`tests/fixtures/readers/f13-drive-release/`). Sync, never throws, logs nothing, no cache:
- `{ kind: 'absent' }` (no file: ENOENT, ENOTDIR); `{ kind: 'unreadable', code }` (there, but the read
  failed just now: the errno token only, no constraint for that read, nothing kept; a link swapped in
  at the open on POSIX ends here, `ELOOP`); `{ kind: 'damaged', fault }` with `not-a-file` (anything but
  a regular file at the name, by `lstat` and again on the open descriptor: a folder, a pipe, a link or
  junction, never followed or opened), `empty` (0 bytes), `too-large` (over 1,048,576 bytes, never
  opened; exactly that size is read), `not-json`, `not-an-object`; `{ kind: 'record', appVersion, format,
  highestVersionSeen }`, each `absent`, `invalid` or `valid` with its value. A `config/` that is itself a
  link is followed.
- One leading UTF-8 byte-order mark is removed (a second, or one after any other byte, is not JSON);
  decoded leniently (non-UTF-8 bytes in an unknown field do no harm, in `app_version` they make it
  invalid); own fields only (a field under an own `__proto__` key is none); a duplicate key: the last
  counts; keys compared byte for byte. `app_version` and `highest_version_seen`: valid only as SemVer
  2.0.0, ASCII, at most 64 bytes, never trimmed (`null` included, anything else is `invalid`, which counts
  as absent). `format`: a safe integer ≥ 1 (`1.0` reads as 1).
- Only `app_version` reaches a decision (`driveAppVersion(read)`: its valid value, else `null`, no
  constraint); `format` and `highest_version_seen` are returned for the log only, so a record with
  `format` 2 or 99 has its `app_version` read as usual. In this build the readers are the startup line,
  Diagnostics' "Version recorded on the drive" (`DriveStatus.driveAppVersion`) and the sell gate; since
  app-update P6 and P7 the update service (the import's and the hand-off's version rule, "Copy update
  details for support"); and since PR-8a the post-update hook (whether its per-drive part is done,
  `docs/app-updates.md` §6.9), "Go back"'s record check before the lock and the app's own writers'
  read-back (below) (_Was:_ "the startup line, Diagnostics' … and the sell gate").
- `rootArtifactOf` / `rootApps` / `chooseAppVersion` (frozen with F-18's root-glob half in P6, CF-33): which
  app per system is at a root and its version, each system's name compared as its own start file finds it: a
  `win32` name after an ASCII fold of the glob's fixed parts (`hilbertraum-1.4.0-PORTABLE.EXE` carries `1.4.0`;
  the version segment taken as written), a `darwin` or `linux` name byte for byte; the star matches any
  characters, line ends included; a version only when the whole segment is one (never by prefix or substring); a
  folder `*.app` (not starting with a dot) is a macOS app of no known version; a file named `*.app`, a folder
  named like an app file and a link are no app (record §4.4 "The root globs release 1 reads"; golden
  `f13-drive-release/vectors.json`). The import's version rule reads `rootApps` (record §2.5).
✅ **The app's own writes of the record** (app-update PR-8a, T8.2 `7278d518`; `docs/app-updates.md` §8.5
"P8's in-app writes"; golden `tests/fixtures/readers/f13-drive-release/writes-p8.json`) —
`drive-release.ts`'s `writeDriveReleaseAfterUpdate` (the post-update hook's step (6): `format` 1,
`app_version` by `chooseAppVersion`, `systems` by `rootSystems`, `files` by the helper's rule below, then the
existing record's other own fields in `JSON.parse`'s order with `highest_version_seen` raised where it stands,
or last; a damaged record is replaced, `replaced=damaged`; a record that is not a regular file, one the reader
cannot read just now and a `config/` that is not a real folder are not written) and `writeDriveReleaseForGoBack`
("Go back"'s write after the lock: only over a record whose `app_version` is valid and other than the target,
`app_version` set to the target and every other field kept; nothing written for no record, a damaged one or an
invalid `app_version`; a record that cannot be read now or a `config/` that is not a real folder ends the
hand-off). Both write the helper's byte form under the same 1 MiB cap, never through a link, and log
`release-written` (the update.log table above). A dev build never writes.
✅ **`scripts/lib/write-drive-release.mjs`** — the builders' writer of the record (the app's own writes
are the entry above; T8.Da, _Was:_ "the one writer of the record"), run by `prepare-drive` and
the Kit builder as `node --no-warnings` (node 22.18 or later), only lines starting `drive-release.json`
shown. Writes UTF-8 without a byte-order mark, LF, two-space indent: its own fields first (`format: 1`,
`app_version`, `systems`, `files`), then every other field of an existing record in `JSON.parse`'s
own-key order (`highest_version_seen` and an own `__proto__` included; the helper never writes
`highest_version_seen`); never over 1,048,576 bytes. `app_version` for a writer that did not place the
apps: the one version when every root app carries it, otherwise an existing valid value a root app
carries by exact name (a root `*.app` never carries one), otherwise left out. `systems`: the systems with
an app at the root, sorted. `files`: path + lower-case SHA-256 of the root apps, the four start files and
every regular file under `runtime/` (links never followed, `runtime/` itself included; `._*` and
`.DS_Store` skipped; nothing from `config/`, `models/`, `docs/`, `logs/`, `workspace/`, `updates/`), paths
sorted by UTF-16 code units. A damaged existing record is replaced and its unknown fields are lost. A
reader module that cannot load ends it with one line (`drive-release.json: the reader could not be loaded
(<code>); nothing written`) and exit 1; a record that cannot be read back as written exits 1 with its own
line. **Frozen for every later writer:** the same byte form and the 1 MiB cap; an older builder's helper
may rewrite `format`, `app_version`, `systems` and `files` in release 1's shape at any time (with `format`
back to 1), so a later shape takes new field names, `format` stays informational and a breaking layout
takes a new file name; a later writer's own fields survive a round trip through an IEEE double parser
(integers beyond ±(2^53 − 1) and wide values go in strings; no duplicate keys; no meaning in key order,
number spelling or whitespace), since release 1's helper rewrites them through `JSON.parse` /
`JSON.stringify`.
✅ **`services/updates/kit-support.ts`** — `config/kit-support.txt`, a Kit's support end (W-17, G-13 (b);
F-13's other half, frozen). The file holds one month `YYYY-MM` (four ASCII digits, a hyphen, `01`–`12`).
Only the Kit builder writes it, once per Kit (`scripts/lib/write-kit-support.mjs`: the month and one LF,
8 bytes, ASCII, no byte-order mark, created exclusively, never through or over a link or an existing
file); `prepare-drive`, the app and every later version never write, rewrite or delete it.
`readKitSupport(rootPath)` (sync, never throws, no cache, logs nothing) accepts a regular file (a link
of any kind, a folder or a pipe at the name is `damaged`, never followed or opened; a `config/` that is
a link is followed) of at most 64 bytes: one leading UTF-8 byte-order mark or none, the month, then
nothing, one LF or one CR LF. Anything else is `damaged` (`not-a-file`, `empty`, `too-large`,
`not-a-month`), a failed read `unreadable` with its errno token, no file (ENOENT, ENOTDIR) `absent`;
otherwise `month`. It checks the form only: whether the month is past is the support computation's
(P6). `formatKitSupport(month)` gives the builder's bytes, the only ones the sell gate accepts.

### The update trust core: envelope, payload, version rule, embedded keys (app-update P4; `docs/app-updates.md` §2)
✅ **`services/updates/{envelope,payload,version,member-name,keys,bundle-check}.ts`** — what decides
whether an update file is genuine, current and applicable (W-1, W-2, W-3, W-63, W-75; F-1–F-4 and F-18's
member names, frozen: release 1 applies them to every update file for ever). The record's §2 is the
exact rule; this entry is the shape P5 and P6 build on. Verdicts are typed (`shared/updates/types.ts`): a
reference code of record §5.8 with its parameters, never copy and never an address; record §2.10 lists
every code, the stage that gives it, its parameters and the four flags. Goldens:
`tests/fixtures/updates/vectors/` (`spec/`, `negative/`, `positive/`; record §10.7). Main reads the
embedded set for the startup line (`log.info('Update keys', { count, valid })` in `index.ts`: a count and
a flag, never a key or an id) and, since P6's first half, hands its keys to the update service, whose
reader calls the verifier and the payload check (`services/updates/bundle.ts`, "The update import"
below).

- **The payload** (record §2.4), read from the verified bytes with the envelope's JSON rules (strict
  UTF-8, no byte-order mark, one object, own keys only, the last of a duplicate key, unknown keys
  ignored). A payload that does not read is `UPD-TOO-NEW` (a known key signed it).

  | Field | What release 1 reads | Absent or anything else |
  |---|---|---|
  | `format` | the number 1 (`=== 1` after `JSON.parse`, so `1.0` passes) | `UPD-TOO-NEW` |
  | `product` | exactly `"hilbertraum"` | `UPD-NOT-AN-UPDATE` |
  | `kind` | exactly `"release"` | `UPD-FOR-NEWER-HILBERTRAUM` |
  | `channel` | exactly `"stable"` | `UPD-WRONG-CHANNEL` |
  | `version` | SemVer 2.0.0 of at most 64 bytes (`isReleaseVersion`, F-13's bound) | `UPD-TOO-NEW` |
  | `min_upgrade_from` | optional; a version as `version` is; above the running version → `UPD-NEEDS-IN-BETWEEN` | present but no such version (`null` included): `UPD-TOO-NEW` |
  | `requires` | optional object; only its own keys `win32`, `darwin`, `linux`, each a floor: components of 1–9 ASCII digits joined by single dots, at most 64 bytes | no object: `UPD-TOO-NEW`; a `linux` floor outside the grammar `UPD-CANT-CHECK-LINUX-FLOOR`, a `win32` or `darwin` one `UPD-TOO-NEW`, on every system; this system below its floor `UPD-OS-TOO-OLD` (on Linux, an unreadable glibc with a `linux` floor named: `UPD-CANT-CHECK-LINUX-FLOOR`) |
  | `issued` | optional; exactly `YYYY-MM-DDTHH:MM:SSZ`, a real UTC time from 2000 to 9999 | never a refusal: no date shown and no clock notice |
  | `summary` | optional object: a UI language code → 1 to 400 code points without a lone surrogate | ignored |
  | `files` | an array of 0 to 4,096 objects | `UPD-TOO-NEW` |
  | `files[].name` | the member-name rule (`isMemberName`, record §4.4); no two names equal after folding `A`–`Z` | `UPD-TOO-NEW` |
  | `files[].size` | a safe integer from 0 to 8,589,934,591 (`-0` is carried as 0) | `UPD-TOO-NEW` |
  | `files[].sha256` | 64 hex characters in either case, carried lower-cased | `UPD-TOO-NEW` |
  | `files[].group` | optional; a string of at least one character | `UPD-TOO-NEW` (`null` and `""` included) |
  | `files[].install_as` | anything; carried as `installAs` when it is a string, else null | never a refusal |
  | `files[].role` | never read | — |
  | every other field (the engine fields included) | ignored | — |

- **The check order** (record §4.5), the first failure deciding: the reading, `format`, `product`, `kind`,
  `channel`, `version`, `min_upgrade_from`, the version rule (`UPD-SAME-OR-OLDER`), the policy's cap
  (`UPD-ABOVE-MAX-VERSION`), `requires` (the `linux`, `win32` and `darwin` forms in that order, then this
  system's floor), `issued`, `files`. An accepted payload carries `version`, `issued`, the `summary`
  shown, `files` in payload order and the flags `otherSystemFloors`, `issuedInFuture`, `oldFile` and
  `staleDriveVersion`; every refusal carries `staleDriveVersion` too, false for one before the version
  rule, and P6 logs it (record §2.10).
- **`keys.json` and the embedded form** (record §2.7): `apps/desktop/src/main/services/updates/keys.json`
  is one object whose `key_set` string is the marker `hilbertraum-key-set-1:` followed by zero or more
  Ed25519 public keys joined by `,`, each its 44-byte DER SubjectPublicKeyInfo in standard base64 with
  padding (60 characters); other fields are ignored. A key's id is the lower-case hex SHA-256 of its 44
  bytes, the `keyid` the release tools write. The committed set is the empty one until the owner's key
  ceremony. The app embeds `key_set` through the bundler's JSON import, as one plain string literal in
  the main bundle, where the release guard finds it; no other file under `src/` spells the marker with
  its colon. Only `keys.ts` imports `keys.json`; the release guard and the repository rule read it as a
  file (`readKeysFile`), and the release tools (P5) and the walk are to call the same function.
- **The functions P5 and P6 call** (pure; none throws):
  - `verifyEnvelope(bytes, keys, runningVersion)` (`envelope.ts`) → `{ verified: true, payload }` (the
    payload bytes as signed, a `Buffer` of their own) or `{ verified: false, refusal }` (record §2.3).
    `keys` is `parseKeySet`'s `.keys` (in main, `embeddedKeySet.keys` from `keys.ts`), never the whole
    read result: a `keys` that is no array refuses as `UPD-NOT-AVAILABLE`.
  - `parseKeySet(keySet)` (`envelope.ts`) → `{ valid: true, keys }` (each `{ id, key }`, `key` a
    `KeyObject`) or `{ valid: false, fault }` (`not-a-string`, `marker`, `too-many`, `not-base64`,
    `not-ed25519-spki`, `weak-key`, `unloadable`, `repeated`); the one place a key's id is computed, so
    P5's signer writes that id as `keyid`.
  - `checkPayload(verified, input)` (`payload.ts`) → `{ accepted: true, payload }` or
    `{ accepted: false, refusal, staleDriveVersion }`. `input` (`PayloadInput`): `runningVersion` (a
    parsed version), `driveAppVersion`, `rootApps` (or null when the root could not be listed),
    `maxVersion` (`readUpdatePolicy`'s), `now` (milliseconds), `uiLanguage` (one of the ten codes), and
    by system `os` with `osVersion` (`process.getSystemVersion()` on Windows and macOS, null on Linux)
    and `glibc` (`glibcVersionRuntime` on Linux, or null; null elsewhere). That `verified` came from
    `verifyEnvelope` is the caller's duty.
  - `readPayloadFiles(verified)` (`payload.ts`) → the `files[]` read as `checkPayload` reads them, with
    no other check, or null when the payload or any entry does not read (the support details then say
    `not checked`, record §5.9).
  - `checkVersionRule(version, running, driveAppVersion, rootApps)` (`version.ts`) → accepted or
    `UPD-SAME-OR-OLDER`, both with `staleDriveVersion` (record §2.5); `checkPayload` calls it in its
    order.
  - `isMemberName(name)` (`member-name.ts`) → whether a name keeps table A.3's rule (record §4.4), with
    `foldMemberName` and `hasFoldedDuplicate` for the `A`–`Z` fold and uniqueness; P5's writer and P6's
    staging import them, never copy them.
  - `checkBundleKeys(files, committedKeysJson)` (`bundle-check.ts`) → `{ ok: true, path, keyCount }` or
    `{ ok: false, failure }` with its `reason` (`committed-unreadable`, `marker-not-found`,
    `marker-repeated`, `marker-not-in-code`, `marker-not-quoted`, `embedded-unreadable`, `keys-differ`
    with both id lists); `files` are the main bundle's files under `out/main`, each its path and bytes.
  - `readKeysFile(bytes)` (`bundle-check.ts`) → `{ valid: true, value, keys }` or `{ valid: false, fault }`
    (`not-json-object` or a `parseKeySet` fault): `keys.json` as the file readers read it, never an empty
    set for a file that does not read.
- **Type stripping** (the release tools, `.mjs`): `envelope.ts`, `payload.ts`, `version.ts`,
  `member-name.ts`, `bundle-check.ts` and `drive-release.ts` load in plain Node through its own type
  stripping, with `scripts/lib/ts-sibling-imports.mjs`'s `registerTsSiblingImports()` (P3's precedent,
  `scripts/lib/write-drive-release.mjs`). So they use extension-less relative value imports of their
  siblings and `import type` freely; no `@shared` alias, no JSON import, no `electron` import, only
  TypeScript that stripping can erase (no `enum`, no `namespace`, no parameter property); `envelope.ts`
  takes the key set as an argument and never imports `keys.ts`; host values are arguments, never read
  inside them. `member-name.ts` imports nothing and `version.ts` no value, so both also load without the
  hook. Each module has a load row in its test file. P6's reader, `bundle.ts`, keeps the same rule (siblings,
  `import type` and `node:*` only; its load row in `updates-bundle.test.ts`), for release 1's import-reader
  snapshot (W-53).

### The update import: channels, reader, staging, build date (app-update P6, PR-6a; `docs/app-updates.md` §3.5, §4, §5.10, §8.4)
✅ **`ipc/registerUpdatesIpc.ts` over `services/updates/service.ts`** — the update channels callable while the
workspace is locked, also in a start that failed (W-4, W-82; F-14's PR-6a list, the one PR-6b adds and P7's two,
seven in all, frozen: the channels, what each does to the drive and the codes it answers; golden
`tests/fixtures/updates/import/f14-locked-channels.json`, `pr6a`, then `pr6b`, then `pr7b`; P7's two channels are
the next entry's). The
argument and answer shapes are this build's own contract between its main process and its renderer
(`shared/updates/import-types.ts`, types only), which ship together. Record §3.5 is the exact rule; this entry is
the shape.
- **Registration:** `registerUpdatesIpc(uctx, service)`, `uctx: UpdatesIpcContext { trustedSenders, paths:
  ResolvedPaths | null, isDev, appVersion }`, never `AppContext`, so a channel cannot reach `workspace/` or the
  database; `service` is `UpdateChannels`, `Pick<UpdateService, 'importFile' | 'status' | 'cancel' | 'discardStaged' |
  'supportDetails' | 'handoff' | 'notice'>` (P7 added the last two), so the registrar cannot reach the audit sink,
  the hand-off's quit or its questions. Each channel goes through `guardedHandleFor({ trustedSenders })` (#252)
  and calls no `requireUnlocked()`; `registerUpdatesIpc` stands in `ipc-lock-coverage.test.ts`'s
  `COVERED_ELSEWHERE`, its own rows in `updates-ipc.test.ts`. `initBackend` calls it right after the `Update keys`
  line on the process's one service (`oneUpdateService` in `backend-start.ts`, from `updateServiceDepsFor` in
  `main/update-service-deps.ts`), and `registerStartFailureIpc` calls it again ("Start failure (#1024)" above). A
  service method that rejects reaches the renderer as `UpdateChannelError` with an empty message; `app.log` gets
  `Update channel: a call failed` with `{ channel, code }` (an errno-shaped code or null), never the message.
- **Preload** (`window.api`): `updatesImportFile(argument?)`, `updatesStatus()`, `updatesCancel()`,
  `updatesDiscardStaged(argument)`, `updatesSupportDetails(argument?)` (PR-6b, T6.10a), and P7's
  `updatesHandoff(argument)` and `updatesNotice(argument)` (the next entry), each handing its argument on untouched.
  `window.api.platform` is the one member that is a value and no call: `process.platform`, read by the update texts for
  the start file's paragraph on Linux (`app-updates.md` §5.7 "The start file on Linux"; owner 2026-12-29).

  | Channel | Argument | Answer |
  |---|---|---|
  | `updates:importFile` | `ImportFileArgument`: none, or `{ confirmToken: string }`; only an own `confirmToken` is read, any other value opens main's file dialog (one file, the `hrupdate` filter and "All files", no default folder); no argument carries a path | `ImportFileAnswer`, one per call when its run ends: `{ kind: 'staged', update, notices }`; `{ kind: 'confirm', token, update, notice, notices }` (`notice` the old-file question `UPD-OLD-FILE`, `token` one-time, minted in main); `{ kind: 'refused', refusal: ImportRefusal }`; `{ kind: 'cancelled' \| 'closed' \| 'busy' \| 'expired' }`. `update` is `ImportUpdateFacts { version, issued \| null, summary \| null }`, `notices` the warnings `UPD-ISSUED-IN-FUTURE` and `UPD-OTHER-SYSTEM-FLOOR` with their parameters |
  | `updates:status` | none (any is ignored) | `UpdatesStatus { runningVersion, available, import, buildDate, drive, handoff }`: `import` is `ImportRunStatus` (`{ state: 'idle' \| 'checking' \| 'choosing' }`, `{ state: 'copying', done, total, update, notices }` or `{ state: 'committing', update, notices }`), `buildDate` the build date or null, `handoff` P7's `HandoffRunStatus` (next entry), `drive` `{ kind: 'none' }` off a prepared drive, else `{ kind: 'prepared', updatesFolder: 'real' \| 'not-real', policy: { install: 'allowed' \| 'managed' \| 'invalid', maxVersion, file: 'read' \| 'none' \| 'unreadable' }, inProgress, staged: { version } \| null, notice, sweeping, supportEnd, offer, updated, outcome, lastAttempt, olderThanDrive }`, `notice` the sweep's `UPD-FILE-DAMAGED-ON-DRIVE` or null, `supportEnd` `{ state: 'month', month }` or `{ state: 'absent' \| 'unreadable' }`; P7's five drive fields are the next entry's |
  | `updates:cancel` | none | `CancelAnswer { kind: 'stopping' \| 'committing' \| 'idle' }`; every answer spends a live confirmation token |
  | `updates:discardStaged` | `DiscardStagedArgument { version: string }`: an own string, compared byte for byte with the staged version, never a path | `DiscardStagedAnswer`: `{ kind: 'not-staged' \| 'busy' }`, `{ kind: 'discarded', version }`, or `{ kind: 'refused', refusal }` with `UPD-NOT-A-DRIVE`, `UPD-IN-PROGRESS`, `UPD-CANT-WRITE-DRIVE` or P7's `UPD-OLDER-THAN-DRIVE` |
  | `updates:supportDetails` (PR-6b) | `SupportDetailsArgument`: none, or `{ reference?: string }`; only an own data property `reference` equal byte for byte to one of `SUPPORT_REFERENCE_CODES` (`shared/updates/support-reference.ts`) is copied, anything else gives `none`; no argument carries a path | `SupportDetailsAnswer { kind: 'details', text }`, never a refusal: record §5.9's block (ASCII, every line ending in LF), built in main by `services/updates/support-details.ts`; one block at a time, its drive read at most once per 250 ms; its probe of `updates/` counts as a run while it goes (an import or a discard answers `busy`; `status`'s `import` stays `idle`) |

- **The codes** (`import-types.ts`): `ImportRefusal` is P4's `UpdateRefusal` (`shared/updates/types.ts`,
  unchanged) or one of P6's twelve, `ImportOnlyRefusal`: `UPD-DOWNLOAD-INCOMPLETE`, `UPD-NO-HELPER`,
  `UPD-PATH-TOO-LONG`, `UPD-DRIVE-READ-ONLY`, `UPD-FILE-TOO-BIG-FOR-DRIVE`, `UPD-CANT-READ-FILE`,
  `UPD-CANT-WRITE-DRIVE`, `UPD-IN-PROGRESS`, `UPD-POLICY-MANAGED` and `UPD-POLICY-INVALID` with no parameters;
  `UPD-DRIVE-FULL { requiredBytes, freeBytes }`, integers from 0 to 2^53 − 1, both null after an `ENOSPC`;
  `UPD-NOT-A-DRIVE { runningVersion }`; and P7's two, `UPD-SYNCED-FOLDER` with no parameters and
  `UPD-OLDER-THAN-DRIVE { version, runningVersion }` (the newer version the drive holds and the running one; the
  import, the discard and the hand-off refuse by it and write no line). The sweep's notice `UPD-FILE-DAMAGED-ON-DRIVE` has none. Every parameter
  is a number or text the reader or the service computed or the payload signed, never a path and never user text;
  the renderer turns a code into copy. The file also holds the reader's and staging's own verdict shapes
  (`ContainerEnd`, `StagingEnd`, `StagingRefused`, `SweepFacts`, `DiscardEnd`), main's alone.
- **What the four do, in brief** (record §3.5, §4.5): one run at a time, from the call to its answer, the dialog's
  time included; a second `importFile` or a discard meanwhile answers `busy`, and so does a call while the start
  step's sweep outlasts the channels' 10 s wait (`START_WAIT_MS`); every method waits for that sweep at most until
  then. A refusal known before the file is read comes before the dialog. `status`'s drive reads (`updatesFolder`,
  `policy`, `inProgress`, `supportEnd`) are taken at most once per 250 ms by a monotonic clock (`DRIVE_READS_MS`)
  and not at all while a run or a discard goes; `staged`, `notice` and `sweeping` are the service's own state. Off a
  prepared drive, or in a failure state with no layout, `status` answers `{ kind: 'none' }`, `discardStaged` refuses
  `UPD-NOT-A-DRIVE`, and `importFile` refuses `UPD-NOT-A-DRIVE` (in a build that embeds no key, `UPD-NOT-AVAILABLE`
  instead, which it checks first; a call that carries a `confirmToken` answers `expired` before either, since no token
  is ever live there), reading and writing nothing under the root (F-21).
✅ **`services/updates/bundle.ts`** — the update file's reader (F-16's reader side, frozen; golden
`tests/fixtures/updates/golden.hrupdate`, `golden-win32-only.hrupdate` and `import/cases.json`, record §10.8).
`readUpdateFile(path, options)` → `{ kind: 'checked', file }` or a `ContainerEnd` (`refused` with its
`ContainerRefusal` and the thrown error's `{ code, syscall }`, or `cancelled`; both with the facts the run's log line
takes: the accepted payload or null, `staleDriveVersion` or null). The open is asynchronous, read-only,
`O_NONBLOCK` on macOS and Linux, a regular file by `fstat` on its descriptor; member 0 is read whole (at most
4 MiB) and verified on this thread (`verifyEnvelope`, CF-47); `checkPayload` gets `verifyEnvelope`'s own result in
the same turn (CF-51); then the header walk and this system's apply script. `file.stage(...)` then runs the data
pass into the two folders the caller made, 1 MiB at a time through one reused buffer (`READ_SLICE_BYTES`), each
member hashed while written, moved on a match, and answers a `StagingEnd`. It takes every host value and the
file-system calls (`BundleFileSystem { open, rename, unlink }`) as arguments, logs nothing and never throws.
✅ **`services/updates/staging.ts` + `services/updates/last-result.ts`** — staging on the drive (F-5, frozen;
goldens `import/f5-staged.json`, `import/last-result.json`): `checkDriveBeforeDialog` (`updates/` found or made,
`updates/staging/`, `updates/applying/`, the probe `updates/.write-probe`, the 64 MiB margin `MARGIN_BYTES`),
`checkBeforeDataPass` (the Windows path length, the two staging folders, free space), `startDataPass`,
`commitStaged` (the `cleared` line through `last-result.ts`'s `clearMarkOf`, then `hilbertraum-release.dsse.json`,
`staged.txt` and, last, `staged.json`, each through its `.tmp` name), `removeStagingFolders`, the sweep's
`planSweep` and `carryOutSweep`, and `discardStaged`. Typed, stateless, never a throw, never a path in an answer;
nothing listed, read, written or removed through a link under `updates/` (record §4.5 "Links under `updates/`");
the bytes of `staged.txt` and `staged.json` and `staged.json`'s cap (`STAGED_JSON_MAX_BYTES`, 4,063,232) are record
§4.6's. `last-result.ts` reads `updates/last-result.txt` by table B.2's grammar (`readLastValidLine`,
`marksVersion`) and appends `cleared <v> <16 hex>`; P7 extends it (CF-53).
✅ **`services/updates/build-date.ts` + `apps/desktop/build-date-plugin.ts`** — the build date (W-17; F-12's input;
record §5.10). The build step writes `src/main/services/updates/build-date.json` (git-ignored):
`{"commit_date":"YYYY-MM-DDTHH:MM:SSZ"}` or `{"commit_date":null}`, one LF, ASCII, no space; `embeddedBuildDate`
is its `commit_date` when that reads as §2.4's `issued` grammar, else null; `updates:status` answers it as
`buildDate`. The release guard's `checkBundleBuildDate(files, committerDate)` (`bundle-check.ts`) → `{ ok: true, … }`
or `{ ok: false, failure }` with `check: 'build-date'` and its `reason` (`expected-unreadable`, `date-not-found`,
`date-repeated`, `date-not-in-code`, `date-not-quoted`).
✅ **`shared/updates/support.ts`** — `supportNotice(input) → SupportNotice | null` (F-12, frozen; golden
`import/f12-support-dates.json`): `SupportInput { buildDate, supportMonth, today: CalendarDate, dismissed }`, the
answer `{ code: 'UPD-AGE-REMINDER', params: { ageMonths } }`, `{ code: 'UPD-SUPPORT-ENDED', params: { supportEnd } }`
or `{ code: 'UPD-SUPPORT-ENDED-LONG-AGO', params: { supportEnd, ageMonths } }`. Pure, imports nothing, never throws;
record §8.4's table is the exact rule. Its one caller (PR-6b, T6.4b): the renderer's
`screens/updates/update-reminders.ts` (`readReminder`), for Home's notice slot and Settings → Updates alike, with
`updates:status`'s `buildDate` and support month, the local date and the dismissals kept under the `localStorage`
key `hilbertraum.updates.dismissedReminders` (_Was:_ "No caller yet (PR-6b's notices)").

### The update scripts and the start files' update rules (app-update P7, PR-7a; `docs/app-updates.md` §5.2–§5.6, §5.8)
What PR-7a writes and reads on the drive, by file. Record table B is the exact contract (B.1 names, B.2 grammars under
§5.1's G0 text rules, B.4–B.7); this entry is the shape. The app's side (the hand-off that writes `updates/applying/`,
`handoff.txt` and `finish-<n>`, the confirmation that writes `confirmed/<v>_<os>`, the notices that read
`last-result.txt`) is PR-7b's: the next entry.
✅ **`launchers/apply/apply.cmd`, `launchers/apply/apply.sh`** — the update scripts every update file carries
(replaceable, record §5.5; release 1's frozen side counts on the `R1` and `R1 (the duty)` rows only). Golden
`tests/fixtures/updates/journal-states/`, run by `tests/helpers/apply-harness.ts`.
- **Start:** `apply.cmd <pid>` / `apply.sh <pid>` (from an app's hand-off) or `… resume` (from a start file's rule 1),
  in `<root>/updates/applying/`; no path argument (the root is the script's folder's grandparent); any other argument
  list, or another folder, exits 0 having written nothing.
- **In `updates/applying/`:** `started` (empty, its first action), the lock (`apply.lock` held open by cmd's handle
  9; bash `apply.lock.d/` with `owner`: `pid`, `os`, `boot`, `lstart` lines), `journal.txt` through `journal.tmp`
  (`key value` lines in this order: `journal 1`, `version`, `mode` `forward`/`back`/`fallback`, `to`, `from-win32`,
  `from-darwin`, `from-linux`, each a version, `none` or `unknown`; CR LF from cmd, LF from bash; written once, never
  rewritten), the empty step files `step-saved`, `step-launchers`, `step-result`, then `done` before its terminal
  start and the folder's removal. The instance that takes the lock deletes every `launch-<n>` and `finish-<n>`; one
  that finds a live holder deletes only the marker its own start caused.
- **Elsewhere under `updates/`:** `unconfirmed.txt` (`<to> <token>`, forward only, before the first move, through
  `unconfirmed.tmp`), `previous/` (at most one app per system and the replaced start files), `applied/<to>.json`
  (one line, `{"format":1,"version":"<to>","from":{"win32":"…","darwin":"…","linux":"…"}}`) and
  `applied/<to>.dsse.json` (a byte copy of the staged envelope), forward only; a record that cannot be written is
  logged and the apply goes on.
- **`last-result.txt`:** the line of the run's end, `<code> <version> <token>` after an empty line, `<code>` one of
  `applied`, `went-back`, `fallback` (J5), `incomplete`, `io-error`, `synced-folder` (their ends) and `timeout` (a
  wait that ran out); none for the other aborted ends, for "nothing to resume", or without a usable own version.
  `<version>` is the apply's own; `<token>` three `%RANDOM%` / `$RANDOM` draws.
- **`update.log`:** writer `apply-<version>` (when it fits 32 bytes) or `apply`, then `<os>`, the event, its fields,
  and cmd's `d="…"` or bash's `t=<UTC>`; the events `started`, `lock-busy`, `waited`, `timeout`, `journal`, `moved`,
  `launchers`, `io-error`, `aborted`, `not-recorded`, `result`, `start`, `no-bash`, each with the fields of record
  §5.5's table; no path, file name or free text.
✅ **`launchers/Start HilbertRaum.cmd`, `Start HilbertRaum.command`, `start-hilbertraum.sh`: the update rules**
(F-7, frozen in release 1; record §5.6, table B.6). Golden `tests/fixtures/updates/start-file-cases/`, run by the same
harness; `tests/integration/launcher-frozen-text.test.ts` holds record §5.6's fenced text against the three files.
- **Reads:** `updates/applying/` and this system's script in it, `applying/launch-1`…`launch-3`;
  `updates/unconfirmed.txt` (`UV`: the first field of the first non-empty line when that line has two or more fields
  and the field is 1 to 64 of `[0-9A-Za-z.+-]`); `updates/launch-count.txt` (the count for `UV`);
  `updates/confirmed/<UV>_*` (any entry counts); the apps in `updates/previous/`. `/check` (`--check`) reads none of
  them and writes nothing.
- **Writes:** one `launch-<n>` per resume (the lowest free one); `launch-count.txt`, rewritten whole as `<n> <UV>`
  (`n` 1 to 3); at the third count, when it can fall back, `last-result.txt`'s `fallback <UV> <token>` before its two
  moves, then it deletes `unconfirmed.txt` and `launch-count.txt`; rule 2's move of an app from `previous/` to the
  root. Never `updates/` itself (every write into a missing folder fails and is ignored).
- **`update.log`:** writer `r1-launcher`, `<os>` `win32`, `darwin` or `linux`; the events `launcher-fallthrough`
  (`reason`, `code=UPD-LAUNCH-FALLTHROUGH`), `counter-skip`, `counter`, `counter-stop` (with `code=UPD-LAUNCH-CANT-START`
  or `code=UPD-LAUNCH-NOTHING-TO-RESTORE` where it prints that message), `counter-fallback`, `launcher-restore`,
  `launcher-restore-in-place`, `launcher-two-apps`, each with the fields of record §5.6's table; no line with
  `/check`, none on a plain start.
- **Printed:** table B.7's English lines (the three `UPD-LAUNCH-*` messages, rule 3's two added lines, `/check`'s
  `Update log :` block); the `.cmd` pauses after the counter's two messages, the bash files never wait.

### The app's hand-off, confirmation and outcome notices (app-update P7, PR-7b; `docs/app-updates.md` §5.3, §5.4, §5.7, §5.8)
What PR-7b's app adds to the update service and writes on the drive. Record §5.4 ("PR-7b's hand-off values") and §5.7
(table B.8, "PR-7b's offer and notice values") are the exact rules, table B.2 (§5.3) the grammars; this entry is the
shape. The types are `shared/updates/import-types.ts`'s, the channels' list the `pr7b` key of
`tests/fixtures/updates/import/f14-locked-channels.json` (F-14, final at seven channels).
✅ **`updates:handoff`** (`IPC.updatesHandoff`, `window.api.updatesHandoff`, the service's `handoff`; behind "Restart and
update" and "Continue the update"; `services/updates/handoff.ts`, `handoff-spawn.ts`, `kept-envelope.ts`). Registered
with the other update channels (no `requireUnlocked()`, `guardedHandle`, both start states).
- **Argument** `HandoffArgument`: `{ action: 'restart', version }` (the staged version), `{ action: 'continue' }`, or
  `{ action: 'confirm' \| 'abort', confirmToken }`; only own data properties are read, anything else answers `none`;
  no argument carries a path.
- **Answer** `HandoffAnswer`, one per call: `{ kind: 'none' \| 'busy' \| 'aborted' \| 'expired' \| 'quitting' }`,
  `{ kind: 'refused', refusal: HandoffRefusal, recheck }` (`recheck` true only for the verification's kind 2, shown
  under `updates.restart.recheckLead`), or `{ kind: 'confirm', token, version, mac }` (every check passed and the
  questions were answered to go on; `token` one-time, minted in main; `version` null for a `continue` that names none;
  `mac` true when the call's listing of the root holds a macOS app, or could not be read, so the restart dialog adds
  its Mac sentence). A `confirm` call with a live token answers `quitting`: the quit starts at once.
- **`HandoffRefusal`**, 23 codes: `UPD-NOT-A-DRIVE`, `UPD-NOT-AVAILABLE`, `UPD-IN-PROGRESS`, `UPD-SYNCED-FOLDER`,
  `UPD-CANT-WRITE-DRIVE`, `UPD-DRIVE-READ-ONLY`, `UPD-DRIVE-FULL`, `UPD-POLICY-MANAGED`, `UPD-POLICY-INVALID`,
  `UPD-OLDER-THAN-DRIVE` (with the import's parameters), `UPD-NOT-DRIVE-APP`, `UPD-HELPER-BLOCKED`,
  `UPD-FILE-DAMAGED-ON-DRIVE` (no parameters), and `RecheckRefusal`'s ten import codes with their parameters
  (`UPD-OS-TOO-OLD`, `UPD-CANT-CHECK-LINUX-FLOOR`, `UPD-ABOVE-MAX-VERSION`, `UPD-SAME-OR-OLDER`, `UPD-UNKNOWN-SIGNER`,
  `UPD-NEEDS-IN-BETWEEN`, `UPD-TOO-NEW`, `UPD-FOR-NEWER-HILBERTRAUM`, `UPD-WRONG-CHANNEL`, `UPD-NO-HELPER`).
- **Progress:** `UpdatesStatus.handoff` is `HandoffRunStatus`: `{ state: 'checking', done, total }` while the prepared
  update is checked again, `{ state: 'asking' }` while #935's task question or #888's unsaved question is up, else
  null; `import` stays `idle` meanwhile. `updates:cancel` stops a hand-off call at its next check point.
- **On the drive** (golden key `drive`): before the lock, only its own `update.log` lines, the write probe, the cap's
  markers and `helper-blocked` line, a damaged `updates/staging/<v>/` (removed), and a finished or dead
  `updates/applying/` (removed); after a `confirm` with a live token, the lock and the teardown, then
  `updates/applying/` with `handoff.txt`, `apply.cmd`, `apply.sh` (byte copies of the staged members `staged.json`
  lists, written from the bytes the re-hash read) and `finish-<n>`, the deletion of `applying/started` before a
  "Continue the update" spawn, the spawn of this system's script, and on a failure a `helper-blocked` line (and the
  removal of an `applying/` this hand-off created that holds no `started`). Nothing for `none`, `busy`, `expired`,
  `UPD-NOT-A-DRIVE` or `UPD-OLDER-THAN-DRIVE`.
✅ **`updates:notice`** (`IPC.updatesNotice`, `window.api.updatesNotice`, the service's `notice`; `services/updates/outcome.ts`):
the window reports a notice it shows or closes. **Argument** `NoticeArgument { event: 'shown' \| 'closed', code }`, only
own data string properties read, `code` one of `UpdateNoticeCode`'s 21 (`UPD-FILE-DAMAGED-ON-DRIVE`,
`UPD-POLICY-UNREADABLE`, the three reminders, `UPD-MAC-CACHE-COPY`, `UPD-READY`, `UPD-CONTINUE`,
`UPD-OLDER-THAN-DRIVE`, `UPD-UPDATED` and the eleven `UpdateOutcomeCode`s); **answer** `NoticeAnswer { kind: 'noted' \|
'ignored' }`, never a refusal. `shown` writes one `notice` line per code and process; `closed` of an outcome the last
`status` answer carried writes `updates/last-result.seen` (that line after G0's trimming, then LF), and `closed` of
`UPD-UPDATED` clears `drive.updated`; nothing else is written.
✅ **`app:quit`** (`IPC.quitApp`, `window.api.quitApp()`; `ipc/registerCoreIpc.ts`): no argument, no answer. Registered
on the unlocked surface only, behind `requireUnlocked()`, through the main window's guarded handler: "Quit HilbertRaum"
in an unlocked workspace's older-than-drive notice starts the app's normal quit (`app.quit()`, so the close guard saves
first). It is no F-14 channel; in place of the unlock screen the page closes its own window instead.
✅ **`UpdatesStatus.drive` on a prepared drive, P7's five fields** (record §5.7 "`updates:status`'s PR-7b fields"):
- `offer: UpdateOffer \| null`: `{ kind: 'continue', version }` while `updates/applying/` exists after step (1)
  (`version` `handoff.txt`'s usable one, or null), `{ kind: 'ready', version }` for a staged version "Restart and
  update" may be offered for, else null.
- `updated: UpdatesUpdated \| null`: `{ version, summary }` in the start that newly made `updates/confirmed/<V>_<os>`,
  until the process ends or the window reports `UPD-UPDATED` closed; `summary` (`UpdateSummaryMap`, the ten UI
  languages' texts) from the kept envelope `updates/applied/<V>.dsse.json`, verified again, or null. No file records it.
- `outcome: UpdateOutcome \| null`: the notice of the last valid `last-result.txt` line while that line is new (differs
  from `last-result.seen`), `{ code, version, params }` with `code` an `UpdateOutcomeCode` (`UPD-FALLBACK`,
  `UPD-FALLBACK-AGAIN`, `UPD-WENT-BACK`, `UPD-INCOMPLETE`, `UPD-TIMEOUT`, `UPD-IO-ERROR`, `UPD-HELPER-BLOCKED`,
  `UPD-BLOCKED`, `UPD-RESTORED`, `UPD-UNKNOWN-RESULT`, `UPD-SYNCED-FOLDER`), `params` `{ code }` for
  `UPD-UNKNOWN-RESULT` (the line's own code), `{ retry }` for `UPD-HELPER-BLOCKED`, else `{}`.
- `lastAttempt: UpdateLastAttempt \| null`: `{ code, version }` of the newest valid `last-result.txt` line that is not
  `cleared`, whatever `last-result.seen` holds ("Last update attempt").
- `olderThanDrive: { version } \| null`: the newer version a root app of this system carries; while it is set,
  `staged` and `offer` are null.
✅ **The files the app writes or deletes** (record table B.1, B.2):
- **`updates/applying/handoff.txt`**: `key value` lines, LF, through `handoff.txt.tmp`, fsync, rename; the app writes
  `pid` (decimal), `version` (the staged version), `budget` (`30`), `os` (the system token), `boot` (decimal epoch
  seconds), in that order, no host name, user name or path. "Continue the update" rewrites it with a new `pid`,
  `budget 30`, `os` and `boot`, the kept `version` line in its place and every other line kept in its order; the
  `mode` and `to` keys are later writers' (PR-8a's "Go back" writes them, the entry below).
- **`updates/applying/finish-1` … `finish-3`**: empty, one per hand-off of a version; a fourth finds no free marker and
  is refused (`handoff-failed class=finish-cap`).
- **`updates/last-result.txt`**: the app appends `helper-blocked <v> <token> os=<os> boot=<boot>` after a failed spawn,
  a missing acknowledgement or the cap (P6's `cleared <v> <token>` at a re-import stays); a valid line is
  `<code> <version> <token> [<field>…]`, the last valid line wins, nothing ever shortens the file.
- **`updates/last-result.seen`**: one line, the last valid `last-result.txt` line the app showed, then LF; written when
  that outcome notice is closed, never on render. A write that fails is not retried in that process, so on a drive
  that cannot be written the notice shows again at the next start.
- **`updates/confirmed/<v>_<os>`**: empty, made by the confirmation at window up when `updates/unconfirmed.txt` names
  the running version (`<os>` the system token); the confirmation then deletes `updates/launch-count.txt` and every
  `updates/launch-count-*.txt`, and `updates/unconfirmed.txt` once every system with a root app has its marker. A
  stale or damaged `unconfirmed.txt` (`<version> <token> [<field>…]`, only the first non-empty line counts) is deleted,
  with `launch-count.txt`, only while `updates/applying/` is absent. Nothing is read or written while
  `updates/applying/` exists, in a start whose back end failed, or by an app that is not the drive's own.
- **`updates/staging/<v>/staged.txt`** is P6's (record §4.6): one `<size> <name>` line per staged member, in
  `files[]` order, `<size>` decimal with no sign or leading zero, LF from the app; the apply checks each member's size
  against it as text and never hashes. The hand-off's verification compares its lines with `staged.json` and writes
  nothing there.

### The drive's content after an update, "Go back" and the "After the update" card (app-update P8, PR-8a; `docs/app-updates.md` §6.2–§6.4, §6.9, §6.10, §8.5)
What PR-8a's app adds (branch `feat/updates-drive-content`). Record §6.9 ("P8's post-update values") and §6.10 ("P8's
"Go back" values") are the exact rules; this entry is the shape. The update channels' additions are the `pr8a` key of
`tests/fixtures/updates/import/f14-locked-channels.json` (F-14 stays at seven channels); the types are
`shared/updates/import-types.ts`'s and, for the card, `shared/types.ts`'s.
✅ **`updates:handoff` gains `{ action: 'back' }`** ("Go back to version {n}", T7.5b): no other key (main works out the
target `<t>` itself). It answers as `restart` does (`confirm` with a token, `version` `<t>` and `mac`; `busy`, also while
the post-update hook's per-drive part runs; `refused` with a code; `none`), in §6.10's order, and the same `confirm` and
`abort` finish it. A `confirm` whose re-test of the offer's conditions fails answers `none`: the token is spent, nothing
is written, no `go-back` line. A refusal keeps the channel's codes (`HandoffRefusal` unchanged); the window shows
`UPD-NOT-DRIVE-APP` with the reference code `UPD-GO-BACK-NOT-DRIVE-APP` and `UPD-HELPER-BLOCKED` with
`UPD-GO-BACK-BLOCKED`. After a live `confirm`: the `drive-release.json` write (`by=go-back`), the content set put back,
then `updates/applying/` as for `restart`, with `handoff.txt`'s seven lines (`pid`, `version` the running version,
`budget 30`, `os`, `boot`, `mode back`, `to <t>`) and the running version's bundled `apply.cmd` and `apply.sh`.
"Continue the update" keeps `mode` and `to`. A blocked spawn after the lock shows the box "Going back couldn’t start."
(`main.dialog.goBackBlocked.*`).
✅ **`UpdatesStatus.drive` on a prepared drive, PR-8a's fields and changes:**
- `appDamaged: { systems: UpdateSystem[] } \| null` (T8.3): the systems whose root app or start file's name this
  process's hook found damaged, in the order `win32`, `darwin`, `linux`; null when none or no check. It drives the
  notice `UPD-APP-DAMAGED`.
- `goBack: { version } \| null` (T7.5b): `<t>` while "Go back to version {n}" is offered by §6.10's conditions alone
  ("not the drive's app" and "older than the drive" are refusals and do not hide it), from the offer's reads (up to
  250 ms old, as the other drive reads; the cache keys on the hook's state, so a read after the hook moved is fresh,
  T8.8a fix round 1). On a failed start it needs only a `confirmed/<running>_<s>` entry, no hook step (owner
  2026-12-20, C22).
- `offer`'s `continue` gains `mode: 'forward' \| 'back'` and `to: string \| null`: `back` when `applying/handoff.txt`'s
  `mode` line reads `back`, with its usable `to` (or null), else `forward` and null.
- `lastAttempt` gains `mode` and `to` alike: `back` for a line read as a reverse apply's, with the target it names.
- `outcome`'s `code` gains `GoBackOutcomeCode` (`UPD-GO-BACK-BLOCKED`, `UPD-GO-BACK-IO-ERROR`, `UPD-GO-BACK-TIMEOUT`,
  `UPD-GO-BACK-SYNCED`, fifteen outcome codes in all), with `params` `{ to: string \| null, retry }` for
  `UPD-GO-BACK-BLOCKED`, `{ to: string \| null }` for `UPD-GO-BACK-TIMEOUT` and `{ to: string }` for
  `UPD-GO-BACK-IO-ERROR` and `UPD-GO-BACK-SYNCED` (read only while the folder test finds the target).
✅ **`updates:notice`**: `UpdateNoticeCode` gains `UPD-APP-DAMAGED` and the four go-back outcome codes: 26 codes, each
earlier code in its place (_Was:_ 21). `SUPPORT_REFERENCE_CODES` gains six (`UPD-APP-DAMAGED` and the five
`UPD-GO-BACK-*`).
✅ **`models:afterUpdate`** (T8.10; `IPC.afterUpdate`, `window.api.afterUpdate()`; `services/updates/after-update.ts`):
registered by `registerModelIpc` on the unlocked surface (never on F-14's list), no argument. **Answer**
`AfterUpdateInfo \| null`: `{ version, newModels: AfterUpdateNewModel[], changes: AfterUpdateChange[] }`, where
`AfterUpdateNewModel` is `{ id, name, sizeBytes }` (`sizeBytes` the sum of the bundled `download` blocks' sizes) and
`AfterUpdateChange` is `{ kind: 'repointed' \| 'withdrawn' \| 'shadowed', id, name, sizeBytes }` (`sizeBytes` a number
for `repointed`, else null; a `shadowed` change's `name` is its id). Null when `updates/after-update.txt` is missing,
larger than 65,536 bytes, unreadable, inside an `updates/` that is not a real folder, or names another version. A new
or repointed model that reads `installed` by the app's own check at the call is left out; a fact already taken is not
taken again.
✅ **`EVENTS.afterUpdateChanged`** (`models:afterUpdateChanged`; preload `window.api.onAfterUpdateChanged(cb)`, which
returns an unsubscribe function): payload-free, sent by main to every live window once the hook's (2b) and (2c) have
ended; a mounted card reads `models:afterUpdate` again, and every mounted user of `useUpdateImport` reads
`updates:status` again (T8.8a fix round 1, record §6.9's card row). Not sent after a (2b) that failed or had nothing
to plan.
✅ **The files the app writes on the drive** (record §6.9, §6.10, §8.5):
- **`updates/after-update.txt`** (the hook's (2b)): ASCII, LF, one LF at the end, through `after-update.txt.tmp` and
  a rename; line 1 `version <running>`, then `new <id>`, `repointed <id> <bytes>`, `withdrawn <id>`, `shadowed <id>`
  lines in that order.
- **`updates/previous/content/`** (the hook's (2b)): `saved.txt` (`version <v>`, LF), `files/<P>` (each owned path's
  bytes from before the reconcile) and `added.txt` (one drive path per line, code-unit order); written as
  `content.new/` and renamed; "Go back" puts it back and removes `saved.txt`.
- **The reconcile** (the hook's (2c), `reconcile.ts`): the owned drive files (the mirror `model-manifests/`, the start
  files, `READ ME FIRST.txt`, `docs/user-guide.md`, `docs/troubleshooting.md`, `docs/PRIVACY.md`, `LICENSE`,
  `THIRD-PARTY-NOTICES.md`) replaced, added or removed only by the owned-hash table's rule; mode 0755 on the two POSIX
  start files, set on the work file `<P>.tmp` before the rename (record §6.2 "The execute bit", T8.8a fix round 1).
- **`config/drive-release.json`**: the app's two writes (the drive-release entry above).
- On macOS, outside the drive: the older versions' folders and dead partials in `~/Library/Caches/HilbertRaum/`
  (the hook's (5b), §6.9).

### The AI engine after an update: pin folders, the offer, the file way (app-update P8, PR-8b; `docs/app-updates.md` §6.5–§6.7, §6.11)
What PR-8b's app adds (branch `feat/updates-engines`). Record §6.5 ("P8's engine values after an update"), §6.6 ("P8's
engine-folder values", F-31) and §6.7 (F-33) are the exact rules; this entry is the shape. The types are
`shared/types.ts`'s; the offer's rule is `shared/engine-offer.ts`'s, which main's refusals and the window share.
✅ **The pin folder (F-31)**: `runtime/<family dir>/<os>@<P>/` (with `cpu/` for `llama_cpp` on `win` and `linux`)
beside release 1's `runtime/<family dir>/<os>/`; `<P>` is the family's `version` in the app's **bundled**
`runtime-sources.yaml`, used only in one of F-24's two tag shapes (`b` and 1 to 9 digits, or an optional `v` and
dot-joined parts of 1 to 9 digits; at most 64 bytes). Its two work folders, `<os>@<P>.download/` (the archives, or a
chosen file's copy as `incoming-<n>`) and `<os>@<P>.new/` (the stage), are removed when the job ends. Its markers are
F-24's (`.hilbertraum-runtime.json`, `version` `<P>`). A job writes the pin folder (pin-folder mode) when
`updates/previous/` holds an app, or cannot be read (C31), or any entry stands at `<os>@<P>`; otherwise it is release
1's own install into `<os>/`. Every program is resolved through the lookup at each start of its process: the pin folder
when complete, else `<os>/`. **The duties F-31 puts on every later version** (record §6.11 "Duties the pin folders put
on every later version"): treat `<os>@<pin>/` as shared by every version with that pin and write it as that version
would, or not at all; spell it `<os>@<pin>` with the yaml's `version` byte for byte and keep one spelling of a pin for
ever; give a build that must reach updated Kits a new `version`; give a pin of another tag shape a new family key and
a new family folder; keep nothing needed at `<os>@<x>.new` or `<os>@<x>.download`; never move, write or delete
`runtime/<family>/<os>/` while `updates/previous/` holds an app, except to finish or undo release 1's own cut swap at
F-24's four leftover names (C32), and never prune `<os>/`.
✅ **`EngineStatus` gains two fields** (T8.5a; `engine:status` now answers through `readEngineStatus`,
`services/engine-offer.ts`):
- `afterUpdate?: boolean`: the offer's first two conditions, worked out live at every read: for this system the
  post-update trigger holds (`updates/confirmed/<running>_<system>` exists, or no `updates/unconfirmed.txt` names the
  running version; no `updates/applying/`) and `updates/previous/` holds an app that was read there. Fails closed: an
  unreadable `unconfirmed.txt` or `previous/` gives false.
- `interrupted?: boolean`: this process's start removed a cut-off stage of the running pin (a `.new`, or a
  `.download` while the pin folder is not complete), and no engine job has started since; in memory only, read once
  the start's cleanup has ended.
✅ **`EngineVersionInfo.writesPinFolder?: boolean`** (T8.8 E14): true when a job for this family now writes its pin
folder; then the `cpu` net alone is never offered over a main copy whose relation is `newer` or `unknown`. Absent in
release 1's mode.
✅ **`EngineProblem.pinFolder?: boolean`** (T8.8 E13, owner C29): a `files-damaged` verdict about the pin folder
(not complete, its marker damaged or a recorded file gone) while the lookup runs `<os>/`. Its notice is
`models.engineProblem.pinTitle` (voice: `pinVoiceTitle`), the reason `filesDamagedReinstall`, then
`pinKeepsWorking`, with both reinstalls (download and the file way); "Check again" tests the pin folder's program.
Never `afterInstall`; absent otherwise.
✅ **`EngineDownloadPreview.otherSystems?: boolean`** (T8.5b): true in `engine:plan`'s preview when the drive's root
holds an app of this system and of at least one other (`rootSystems`), so the consent says the engine is installed
for this system only.
✅ **`engine:installFromFiles`** (`IPC.installEngineFromFiles`; preload `window.api.installEngineFromFiles({ families
})`; `registerEngineIpc`, T8.5b): an invoke on the unlocked surface, never on F-14's list; its argument the consent's
families (only `llama_cpp`, `whisper_cpp`, deduplicated; main works out the kind, always `update`). Main tests the
refusals, opens the system's file window, tests them again, then starts the job. **Answer** `EngineFilesAnswer`:
`{ answer: 'started', job: EngineDownloadJob }`, `{ answer: 'cancelled' }` (the window closed with no file), or
`{ answer: 'refused', word: EngineFileRefusal }` with `word` one of `locked`, `alreadyRunning`, `updateBusy`,
`notOffered`, `noSources`, `noHostBuild`, `placeholderHash`, tested in that order. No network: neither the internet
switch nor the policy gates it.
✅ **`EngineDownloadJob` gains three fields** (T8.5b): `way?: 'file'` (a file job; absent for a download);
`ignored?: string[]` (the chosen files whose size fits no needed archive, or that are not regular files: base names
only, at most 20, each its first 128 UTF-16 code units, in the file window's order); `fileEnd?: EngineFileEnd` (a
file job's end once it has one). `EngineFileEnd` is `{ reason: EngineFileEndReason, files?, missing?, why?, space? }`:
`reason` one of `wrongFiles`, `missing`, `copy`, `cancelled`, `noSpace`, `incomplete`, `install`, `filesInUse`,
`fileMissing`, `internal`, `notReplaced`; `files` the wrong files' base names (as `ignored` is cut); `missing` the
archive names still missing, in the plan's order; `why` `busy` or `locked` (for `notReplaced`); `space`
`{ neededBytes, freeBytes }` (for `noSpace`). The window picks every text from the word and its values; main never
picks one for this way. The workspace's lock drops `files` and `ignored` from main's memory (T8.8 E9), so
`engine:getJob` after a lock names none of the user's files; `missing` stays. No name is ever written to a log.
✅ **`EngineJobEnd.reason`** (main's `EngineJobEndReason`, the audit's `reason`) gains `wrongFiles`, `missing` and
`copy`, the file way's own ends.
✅ **The files the app writes on the drive** (record §6.5, §6.6):
- **The pin folder and its two work folders** (above); a job in pin-folder mode never writes, moves or deletes
  anything under `<os>/` or at F-24's four leftover names.
- **`model-manifests/runtime-sources.yaml` and `DRIVE-NOTICES.md`** (T8.4, `services/updates/drive-definitions.ts`):
  after an engine job that wrote a pin folder and ended done, in a packaged build on a prepared drive, each from the
  app's bundle by §6.3's rule for one path (written when absent, replaced when the owned-hash table lists its hash,
  kept otherwise), through `<path>.tmp`, a flush and a rename. Then one `drive-definitions` line (the `update.log`
  table above).
- **The prune** (the hook's step (5a), `enginePruneStep`): an older pin's folders of this system, never `<os>/`, the
  running pin's or `W`'s; one `engines-pruned` line when it removed or failed something.
- **The start's cleanup**: the running pin's `<os>@<P>.new/` and `<os>@<P>.download/`, at every start.

### Provisioning / asset loader (Phase 12 live)
✅ **Schema** — `shared/manifest.ts` `DownloadSpec` + optional `ModelManifest.download` (validated only
  when present; real `download.sha256` must equal a real top-level `sha256`). Optional
  `download.withdrawn?: string` (issue #196) — a dated note that the pinned upstream file is GONE;
  non-empty string or reject, and it applies to `mmproj.download` too (model-policy.md "Withdrawn
  upstream sources"). `shared/runtime-sources.ts`
  `RuntimeBuild`/`RuntimeSources` + `validateRuntimeSources` (mirror `validateManifest`). The committed
  model manifests (the original six, incl. the later 14B/30B-A3B) carry real upstream URLs + placeholder hashes.
  **(Updated since Phase 12 — see `model-policy.md` for the live catalog and its authoritative
  manifest count (this doc no longer restates a hard total — it drifted twice, see DOC-3/F-20): the
  catalog spans 6 role dirs (chat + E5 + bge-reranker + whisper transcriber + translategemma
  translation + qwen2.5-vl vision), and `runtime-sources.yaml` is pinned to the REAL
  `ggml-org/llama.cpp@b12110` release (= upstream v0.9.0; bumped from b9585 for the Qwen3.5 gate,
  then from b9849 under #512, then from b11146 under #729) with real URLs + SHA-256, plus `whisper_cpp:`/`ocr:`
  asset blocks — the original "b9196 placeholder / one CPU build per OS" text below is the Phase-12
  as-built snapshot.)** The Phase-12 snapshot: `runtime-sources.yaml` referenced
  `ggml-org/llama.cpp@b9196` as a PLACEHOLDER, one CPU build per OS.
  `models.ts` `RESERVED_MANIFEST_FILES` excludes `runtime-sources.yaml` from model discovery.
✅ **`services/assets.ts`** — the canonical, unit-tested asset logic (mirrors `drive.ts`; NO real network):
- `planModelDownloads(root, manifests, {only?, acceptLicense?}) → ModelDownloadTask[]` — only manifests
  with a `download` block; reads fs to mark `present-verified`/`present-unverified`/`download`/
  `license-blocked` (license gate ∧ `acceptLicense`)/`source-withdrawn` (#196 — `download.withdrawn`
  is set and the file would have to be fetched; decided BEFORE the license gate, and the task
  carries the note as `withdrawn`); reuses `weightPath`/`verifyChecksum`. Plans one task per
  declared file with its own `download` block — the weight, the mmproj projector, and every #310
  `files[]` entry that carries `download` (kind `'extra'`) — same job, `DownloadManager` sums their
  bytes and resumes each separately (DIST-1 unchanged).
- `selectRuntimeBuild(sources, {os, arch, backend?}) → RuntimeBuild | null` (default = first os/arch
  match = the CPU build) · `planRuntimeDownload(root, build, version) → {url, zipDest, extractTo,
  binaryPath, sha256, ...}` (escape-guarded) · `runtimeBinaryName(os)`.
- `verifyDownloadedFile(path, expected, label?, signal?) → {ok, actual, reason}` (placeholder/missing/
  mismatch are NOT a pass; an aborted `signal` rejects, #752) · `downloadToFile(url, dest, {fetchImpl?,
  onProgress?, onBodyWritten?})` (injected fetch; `onBodyWritten` after the last byte, before the flush,
  #1016) · `flushToDeviceAsync(path)` (best-effort fsync before a rename, off the main thread) ·
  `isDiskError(err)` · `failureReason(err)` (a content-free label for a failed download, never its
  message) · `formatAssetPlan(modelTasks, runtimePlan)`.
✅ **`scripts/`** (self-contained, dual `.ps1`/`.sh`, OS-native downloader; `.ps1` pure ASCII):
- `fetch-models.{ps1,sh}` — `-Target`/`--target` (req), `-Only`/`--only`, `-Bundled`/`--bundled`
  (the Kit bundled set only, exit 1 when it plans none, #766), `-AcceptLicense`/`--accept-license`,
  `-DryRun`/`--dry-run`. Per `download`-block manifest: download (resume via
  `curl -C -`/`aria2c`) → SHA-256-verify vs the manifest → mismatch deletes partial + **exit 1**;
  placeholder → *UNVERIFIED*; present+verified → skip. License gate before the first fetch.
- `fetch-runtime.{ps1,sh}` — `-Target`/`--target` (req), `-Os/-Arch/-Backend` overrides, `-DryRun`.
  Reads `runtime-sources.yaml`, picks the host build (default CPU), downloads + verifies the zip,
  `Expand-Archive`/`unzip`/`ditto` into `runtime/llama.cpp/<os>/`, `chmod +x` on mac/linux. Idempotent.
- `prepare-drive.{ps1,sh}` gained `-WithAssets`/`--with-assets` (+ forwards `-AcceptLicense`): after the
  layout, runs `fetch-models` + `fetch-runtime` so one command yields a launch-ready drive. Without the
  flag, behaviour is unchanged. Then points the user at `verify-models --generate`.
  - **Fast-setup default (2026-06):** `-WithAssets` fetches a small but complete **default set** —
    `ministral3-8b-instruct-2512-q4` (chat) + `multilingual-e5-small-q8` (embeddings) +
    `bge-reranker-v2-m3-f16` (reranker) + `whisper-small-multilingual` (transcriber), each via
    `fetch-models --only` (looped, since `--only` takes one id) — **plus both sidecar runtimes**:
    `fetch-runtime` (llama.cpp, default family) AND `fetch-runtime --family whisper_cpp`. Not all ~11
    models; the user pulls the rest (larger chat models) from the app on demand. `-AllModels`/`--all-models` restores fetch-everything
    (one `fetch-models` call, no `--only`); the runtimes are fetched either way. The default id list is
    a `$DefaultModelIds`/`DEFAULT_MODEL_IDS` constant at the top of each script (keep in sync with
    `model-manifests/`). The whisper.cpp runtime fetch tolerates **exactly one miss**: a computer the
    yaml lists no build for (since app-update T5.14 it lists Windows x64, macOS arm64 and Linux x64;
    `fetch-runtime`'s "No runtime build for os=…" with exit 2) is a note, and any other failure fails
    the run as the llama.cpp step does. The commercial build (`build-commercial-drive`) calls `fetch-models`
    directly, so it still pre-loads every model — unaffected.
✅ **In-app downloader (the provisioning plan's deferred item)** — ~~deferred~~ **shipped in Phase 18** (see the contract
  section below). **Real downloads + USB-drive launch = manual (R5).**

### In-app model downloader (Phase 18 live)
✅ **Types** (`shared/types.ts`): `DownloadJobStatus = 'queued'|'downloading'|'verifying'|'done'|
  'failed'|'cancelled'`; `DownloadJob { jobId, modelId, status, receivedBytes, totalBytes,
  unverified, error, stoppedBy? }` (`unverified` = placeholder-hash download, the model stays UNVERIFIED;
  `stoppedBy: 'networkOff'` on a `cancelled` job that switching internet access off stopped, #782);
  `ModelInfo.download?: ModelDownloadInfo { url, sizeBytes, licenseUrl, licenseApproved,
  withdrawn? }` (`withdrawn` = the manifest's #196 note; the card shows it INSTEAD of a Download
  button, and `DownloadManager.start` refuses such a manifest before any request). `sizeBytes` is
  every file the model downloads, summed from their `download` blocks (a vision model's projector
  and any `files:` entry with the weight, #768), or null when any of them declares no `size_bytes`.
✅ **`services/downloads.ts`** — `DownloadGates { policyAllows, settingAllows }`,
  `assertDownloadAllowed(gates)` (friendly, cause-specific refusals: policy vs. Settings),
  `DownloadManager({ fetchImpl?, log?, audit?, onModelInstalled? })` with `start({rootPath, manifest,
  gates, licenseAccepted?, hashStore?}) → Promise<DownloadJob>`, `get(jobId)`, `cancel(jobId)`
  (keeps the `.part`), `activeJob()` (held until the run settles, so a cancelled job stays there until
  it has, #752), and (#314) `list() → DownloadJob[]` / `dismiss(jobId)`. `start()` also refuses, before
  any job exists, a download whose bytes still to fetch exceed the drive's free space
  (`main.download.notEnoughSpace`, #768).
  **`networkSwitched(on, onStopped?)`** (#782; the same method on `EngineDownloadManager` and
  `OcrInstallManager`, all three over one `NetworkSwitch` from `downloads.ts`): internet access was
  switched off (`on` false) or back on. Off: a `queued`/`downloading` job is cancelled at once; a job in
  a local phase stops at its next network request; a start whose planning straddled the switch-off is
  refused with `main.download.networkOff` while the switch is still off (model and OCR; the engine makes
  its job before its first await). On withdraws a stop not yet due. `onStopped` runs once, for a job that
  really stopped. Wiring: `AppContext.downloadsNetworkSwitched` (registerDownloadIpc) and
  `installsNetworkSwitched` (registerEngineIpc: engine + OCR), called by `settings:update` on a real
  `allowNetwork` flip with an `onStopped` that sends `AppContext.runtimeNotice(main.download.stoppedNetworkOff,
  'models')` (index.ts assigns its notifier).
  `list()` returns snapshots of the active job (if any) plus every retained terminal job that is
  still UNRESOLVED and not dismissed, in creation order — never a verified `done`, never a
  `cancelled` one. `dismiss(jobId)` records the id (unknown ids are a no-op) so `list()` stops
  offering it; `pruneTerminalJobs()` drops a pruned job's dismissal record with it, so the set
  stays bounded by `MAX_TERMINAL_JOBS`. One live job at a time; `.part` → verify → rename;
  mismatch deletes the partial; success primes the checksum cache with the hash OF THAT FILE (a
  placeholder-hash file has its entry invalidated instead) — a multi-file model (#310 `files:`, or a
  vision mmproj) updates each file's entry independently as its own task completes. A COMPLETE `.part`
  (cancel/crash during verify, failed rename) is verified in place rather than Range-resumed —
  match renames, mismatch discards + clean restart (F-13, full-audit 2026-07-16).
✅ **`ResolvedModel.requiredPaths: string[]`** (#310, `services/resolve-model.ts`) — every file a
  sidecar-backed role's weight needs, absolute, from `manifestFiles()`; `modelPath` stays the
  primary (shard 1). `resolveSidecarSelection` (`select-sidecar-backed.ts`) reports the role
  unavailable unless EVERY path in `requiredPaths` exists (existence only, no hashing — same
  posture as before); absent/empty falls back to `[modelPath]`.
✅ **`assets.ts` seam (additive):** `DownloadDeps += { signal?, headers?, append?, onResponse? }`,
  `downloadToFile → DownloadToFileResult { status, received, contentLength }` (append only on a
  real 206); `PlanModelOptions += { hashStore? }` (present multi-GB weights are not re-hashed).
✅ **IPC** `ipc/registerDownloadIpc.ts` — `downloadModel(modelId, {licenseAccepted?})`,
  `getDownloadJob(jobId)`, `cancelDownload(jobId)`, and (#314) `listDownloadJobs() →
  DownloadJob[]` (`downloads:list`) + `dismissDownloadJob(jobId)` (`downloads:dismiss`); gates
  re-read per call (policy from disk, setting from the possibly-locked DB ⇒ off) — the last two
  are ungated like `downloads:get`/`downloads:cancel`: read-only / in-memory, no network, no DB,
  no unlock requirement. Preload exposes all five. **Renderer:**
  ModelsScreen Download button (missing/checksum_failed models with a manifest `download`
  block), gate explanations, the confirmation modal (size/license/URL + license-ack checkbox),
  progress + cancel via 1 s polling; SettingsScreen hint updated.
✅ **`shared/downloads.ts` — `isUnresolvedDownloadResult(job)`** (#314): ONE predicate for
  "this finished download is still the user's problem" — `failed`, or `done && unverified ===
  true`. `DownloadManager.list()` filters by it and ModelsScreen derives its result panel from
  it, so the two can never disagree about what survives a reload.
✅ **Job retention and scoping (#314, explicit):** jobs live in **main-process memory for the
  app-process lifetime** — up to 20 terminal jobs (`MAX_TERMINAL_JOBS`), each listed until it is
  dismissed or pruned by newer jobs, whichever comes first. They are **not workspace-scoped**
  (the manager is constructed once at app bootstrap and takes `rootPath` per call), so a
  workspace lock or switch does not clear them. A **renderer reload keeps them** — that is what
  `downloads:list` recovers, by adopting the live job, else the most recent unresolved result.
  A full **app restart loses all of it**: nothing about a job is persisted (job `error` strings
  are session-only by design). Only the resumable `.part` and an already-verified weight survive
  a restart; resuming after one still takes a manual Download click.

### Audit log (Phase 19 live)
✅ **Types** (`shared/types.ts`): `AuditEventType` (the enum in `types.ts` is the authoritative
  list — hard counts drifted before, see DOC-3/F-20; covers runtime/model/document-task/export/
  collection/skill/workspace events + the four EP-1 evidence-review literals, below);
  `AuditEvent { id, type, message, metadata: Record<string,unknown> | null, createdAt }`.
✅ **`services/audit.ts`** — `AUDIT_MAX_ROWS = 5000`, `recordEvent(db, type, message, metadata?,
  createdAt?)` (never throws; prunes on insert), `pruneAuditEvents(db, maxRows?)`,
  `listAuditEvents(db, { limit?, beforeId? })` (newest-first; unknown cursor reads from the top),
  `createAuditRecorder(getDb) → AuditRecorder` (locked-vault memory buffer, bounded 100,
  flush-in-order with original timestamps). **`AppContext.audit?: AuditRecorder`** — optional, so
  partial test contexts stay valid; every call site is `ctx.audit?.(…)`.
✅ **`services/downloads.ts` seam (additive):** `DownloadManagerDeps.audit?` (`DownloadAuditType` =
  the three `model_download_*` values) — injected by `registerDownloadIpc` in production.
✅ **Engine and OCR installs (#843, additive):** `engine_install_started | engine_install_finished |
  engine_install_failed`, recorded in `registerEngineIpc` (started once `start()` has resolved, in the
  `engine:download` handler — a job cannot settle before that, and nothing reorders the two — and the end
  from `EngineDownloadManager.onSettled`, whose listener now also gets `EngineJobEnd { reason, cause?,
  preview }`; `kind`, `versions` and `sizeBytes` come from the job's stored plan alone). Neither call can
  fail the install: an audit fault is logged and dropped. Metadata `{ jobId, kind:
  'install'|'update'|'reinstall', families, versions: { <family>: <pin> }, sizeBytes: number|null, trigger:
  'user' }`; a failure adds `reason` (`cancelled`, `networkOff`, `checksumMismatch`, `fileMissing`,
  `placeholderHash`, `download`, `incomplete`, `install`, `notReplaced`, since #986 `noSpace` (no room to
  unpack, refused before anything was touched) and `filesInUse` (the swap's rename was refused and the
  installed copy put back), and `internal` for an exception no
  step caught — the job then ends `failed` instead of staying in a live status) and, for `download`, `cause`
  (`failureReason`: `network`, `http-404`, `write`, …); for `noSpace` (#986) the two byte counts its message
  named, `neededBytes` and `freeBytes` (from the new `EngineJobEnd.space?: { neededBytes, freeBytes }`).
  `ocr_install_started | ocr_install_finished |
  ocr_install_failed` come from `services/ocr-install.ts` through the new `StartOcrInstallOptions.audit?`
  sink, which `registerEngineIpc` wires to `ctx.audit` adding the same `trigger: 'user'`: `{ jobId,
  languages, bytes, trigger }`, plus `outcome` when finished and `reason` (the `main.ocr.*` key's last
  part, `cancelled` or `networkOff`) and `cause` when not; the manager calls the sink inside a guard at both
  ends, so a failing sink never fails or blocks the install. Never `job.error` (friendly copy that can carry
  a path). A request refused before a job exists records nothing, as a model download's. A knowledge-pack
  tools install is an engine job, so it is recorded as `engine_install_*` with `families: ['kiwix_tools']`
  (the labels say "engine or tools"). An end that is still in the recorder's memory buffer (workspace
  locked) when the app quits is lost. The names are permanent: an in-app updater records the same types
  with its own `trigger`.
✅ **The engine after an update (app-update PR-8b, T8.5b; `docs/app-updates.md` §6.5 "The audit events"):** a job
  that writes a pin folder records the same three types, still with `trigger: 'user'` (every such job is confirmed
  in the consent), and adds `target: 'pinFolder'` to each of its events, either way. The file way's start is a new
  type, `engine_install_file_started` (label key `diag.audit.engine_install_file_started`; fixed English message
  `Engine install from a file started: <families>`), recorded once `start()` has resolved, with the same metadata;
  its end is `engine_install_finished` or `engine_install_failed` with `source: 'file'`. A failure's `reason` gains
  the file way's three: `wrongFiles` (a chosen file of a fitting size with another sha256), `missing` (an archive no
  chosen file was) and `copy` (a chosen file that could not be read or copied). Never a file's name, a path or what
  the user chose; a refusal before a job exists records nothing. While a pin-folder job's refresh of the drive's yaml
  and notices runs (record §6.5 "The yaml and the notices"), its `engine_install_finished` row waits for it.
✅ **The update import (app-update W-18; PR-6b, T6.10b; `docs/app-updates.md` §8.6):** `update_staged`,
  label key `diag.audit.update_staged` ("Update prepared"), once per import that commits. Message: the fixed
  English "An update was prepared on the drive". Metadata: `{ version }` only (the staged version), never a
  path, the update file's name or anything the user typed. The update service hands it to its audit hook
  (`UpdateAuditHook`, `services/updates/service.ts`) after the drive's `update.log` has its `import-staged`
  line; `services/updates/audit-hook.ts`'s `updateAuditHook(record, admitsWork)` writes it through the
  `AuditRecorder` only while `admitsWork()` answers true when the event fires: `initBackend` sets it, as its
  last statement, with `() => workspaceAdmitsWork(workspace)` (the AUD-02 predicate), and the start-failure
  state sets none. While the workspace is locked or a lock tears down, the event is dropped, never put in
  the recorder's locked-vault buffer; the `import-staged` line stays the import's record. So the Activity
  card shows "Update prepared: An update was prepared on the drive" for an import made while unlocked and
  nothing for one made from the unlock screen; the version is shown in Diagnostics' "Prepared update" row,
  not in the entry.
✅ **The hand-off's outcomes (app-update P7, PR-7b, T7.5a part A2 and T7.9 part A; `docs/app-updates.md` §8.6):**
  `update_applied`, label key `diag.audit.update_applied` ("Update installed"), message "An update was installed
  on the drive", when the start confirmation newly made `updates/confirmed/<V>_<os>` (after its `confirmed`
  line); and `update_rolled_back`, label key `diag.audit.update_rolled_back` ("Previous version restored"),
  message "An update did not start, and the previous version was used again", when the window's counted
  `closed` of `UPD-FALLBACK`, `UPD-FALLBACK-AGAIN` or `UPD-BLOCKED` wrote `updates/last-result.seen`. Metadata:
  `{ version }` only (the installed version; for `update_rolled_back` the one that did not start). The same hook
  and the same `admitsWork()` rule as `update_staged`, which answers whether it wrote: a dropped
  `update_applied` or `update_rolled_back` (the workspace locked when it fired) is kept in memory, the last one
  of each event, and handed to the hook again once at the process's first unlock or create; `update_staged`
  stays dropped.
✅ **`services/offlineGuard.ts` seam (additive):** `AssertOfflinePostureDeps.onViolation?(host)`.
✅ **IPC** `ipc/registerAuditIpc.ts` — `getAuditEvents`, `exportAuditLog` (JSON, save-dialog
  pattern). **Renderer:** Diagnostics Activity card (on-demand, type filter, paging, export).
⚠️ The privacy rule (ids/filenames/counts, never content) is a CONTRACT for every future call
  site — extend the sentinel test when adding events.

### Plug-and-play distribution (Phase 13 live)
✅ **`launchers/`** (repo templates copied to the drive root by the pipeline) — `Start
  HilbertRaum.cmd` (`%~dp0` → set `HILBERTRAUM_DRIVE_ROOT` → spawn `HilbertRaum-*-portable.exe`), `Start
  HilbertRaum.command` (macOS, exec the `.app` binary with the env exported), `start-hilbertraum.sh`
  (Linux, next to the AppImage), `READ ME FIRST.txt` (friendly first-run + SmartScreen/
  Gatekeeper "Run anyway" copy). Since app-update P7 (PR-7a) the three start files carry release 1's update rules
  before that start, and `launchers/apply/` holds the update scripts an update file carries, never copied to a drive
  by the pipeline ("The update scripts and the start files' update rules" above).
✅ **`services/preflight.ts`** — `runPreflight({ rootPath, measureSpeed? }) →
  PreflightResult { rootPath, writable, freeBytes, slowDriveWarning, problems[] }` (spec §11.4 tone;
  non-blocking). Reuses `buildDriveStatus` + `measureDriveSpeed`/`buildWarnings`. `LOW_FREE_SPACE_BYTES
  = 2 GB`. `PreflightResult` lives in `shared/types.ts`. IPC `runPreflight` (`preflight:run`) in
  `registerCoreIpc` → preload `api.runPreflight`; **HomeScreen** shows a non-blocking note.
✅ **`services/commercial-drive.ts`** — the sell gate `assertCommercialDrive(rootPath, manifests, runtimeSources?,
  whisperSources?, ocrSources?, opts?: { platforms, appVersion, families?, releaseEnvelope?, releaseKeys?,
  kitDefinitions?, kitCopies? }) → Promise<CommercialAssertion { ok, problems[], checks{ policyCommercial, networkDenied,
  kitUpdatesKey, weightsVerified, licensesApproved, noUserData, runtimeCurrent, runtimeHashed,
  optionalRuntimesConsistent, kiwixSourceBundle, ocrAssetsVerified, appSkillsPresent, userSkillsEmpty,
  licenseArtifactsPresent, platformMatrixDeclared, appArtifactsPresent, launchersPresent, releaseRecordCurrent,
  supportEndStamped, releaseEnvelopeVerified, releaseFilesMatch, readMeFirstPresent, windowsAppTimestamped,
  kitDefinitionsMatch, kitManifestsMatch, gateToolVersionMatch }, modelResults }>` (26 checks; the three T3.8 ones,
  the five T5.10 ones and the two T8.9 ones added for app updates; _Was:_ 24). **T8.9 (W-33's M2 half,
  `app-updates.md` §9.5 "As built in PR-8a"):** `kitCopies` is `KitCopies { manifests, appSkills, appVersion }`
  (each null for none: the checkout's `model-manifests/` and `app-skills/` files by drive path and bytes, and
  `apps/desktop/package.json`'s `version`, which the gate tool carries from `main/tools/kit-copies.ts`'s three `?raw`
  globs). `kitManifestsMatch`: the drive's `model-manifests/` holds exactly the carried files, each a regular file of
  the carried bytes (one line per path that is missing, different, a link or folder, or not carried; a non-empty
  folder the tool does not carry names each file in it); `gateToolVersionMatch`: the carried version equals
  `--app-version` and the signed payload's `version`; `appSkillsPresent` now means exactly the release's
  `app-skills/` by path and bytes (its line for an empty folder kept; _Was:_ "at least one app skill"). Under
  `runtimeCurrent` and `optionalRuntimesConsistent`, every entry of a family's folder whose name, its ASCII letters
  folded, starts with `win@`, `mac@` or `linux@` is refused by name (a Kit for sale has no pin folder). Never throws; every failed check adds a `problems[]` line, or depends on one that did, and `ok` is no
  problem and every check true. **T5.10 (W-33's envelope half; `app-updates.md` §9.5 "As built in P5"):**
  `releaseEnvelope` is the path of the release's `hilbertraum-release.dsse.json`, which the gate reads (a regular file,
  at most `ENVELOPE_MAX_BYTES`); `releaseKeys` is `ReleaseKeySet { keys: UpdateKey[]; valid }` (keys.ts's
  `embeddedKeySet` shape; absent = empty); `kitDefinitions` is `KitDefinitions { runtimeSources, driveNotices }`
  (`Uint8Array | null` each, the tool's copies of `model-manifests/runtime-sources.yaml` and `DRIVE-NOTICES.md`;
  `KIT_DEFINITION_FILES`). `releaseEnvelopeVerified`: the set is not empty and reads, the envelope verifies under its
  keys (`verifyEnvelope`) and its payload is a stable release (`format`, `product`, `kind`, `channel`, `files[]` by
  `readPayloadFiles`, no two root names one after the A-Z fold) of the Kit's version; `releaseFilesMatch`: each
  declared platform's app, its start file, a start file of an undeclared platform present in any letter case (after
  the A-Z fold; T5.10 review m-2) and `READ ME FIRST.txt`
  (`READ_ME_FIRST`) are found by their root name (`install_as` else `name`) byte for byte, regular files, the payload's
  sha256; `readMeFirstPresent`; `windowsAppTimestamped`: the declared Windows app's Authenticode signature carries an
  RFC 3161 timestamp per signer (`updates/authenticode.ts` `authenticodeTimestamps`, shared with `check-draft`), an
  unsigned app fails; `kitDefinitionsMatch`: the two files equal the copies byte for byte, and (T5.10 review M-2) over
  a verified envelope and a drive yaml equal to its copy, the engine families and versions that yaml declares
  (`validateRuntimeSources`' `families`) equal the signed payload's `engines`, family for family, the same set (one
  line per family that differs or is missing on either side, holding the family's name and the two versions; one line
  for a payload whose `engines` is missing or no object). A root link (neither file
  nor folder) named `hilbertraum-*` or `*.app` after an ASCII fold fails `appArtifactsPresent`. `noUserData` (#893) is a rule, not a list of names: no entry
  directly in `workspace/`, `logs/` or `updates/` (`USER_DATA_DIRS`; a file or a link, never followed, is named
  `<dir>/<name>`, a non-empty folder `<dir>/<name>/*`, an empty folder passes) and no `config/workspace.json*` or
  `config/working-copy-lost.json*` (`USER_DATA_CONFIG_FILES`, exact or `<name>.*`, any case); one sorted problem per
  entry, `user data present on a drive meant to ship empty: <path>` (for `updates/…` followed by ` — this drive was
  started: delete the updates/ folder …`). It fails closed: `workspace/`, `logs/`, `updates/`, `config/`
  or a folder directly in the first three that cannot be listed (no read or enter right), and a file where one of the
  four folders belongs, each add `user data unreadable on a drive meant to ship empty: <dir>/` or `<dir> (not a
  folder)`; only a missing path (ENOENT) passes. A link is what Node's `Dirent` calls one (a symlink, a junction; a
  cloud placeholder folder is a folder). The builders' native pre-flight states the same rule (`user data present:
  <path>`, `user data unreadable: <path>`; `script-drift.test.ts` pins both lists). **T3.8 (app-update W-33's M1
  half):** `kitUpdatesKey`: `policy.json` holds an own `updates` object with an own `allow_online_check: true` (read by a
  private reader, never fed into the network ceiling) and `readUpdatePolicy(...).install` is not `invalid` (`managed`
  passes); `releaseRecordCurrent`: `readDriveRelease` (F-13) answers `record` with a valid `app_version` equal to
  `chooseAppVersion(rootApps(root), undefined)`'s single version; `supportEndStamped`: `readKitSupport` answers `month`
  and the file's bytes equal `formatKitSupport(month)`; `runtimeHashed` (and `optionalRuntimesConsistent` for an
  optional family) also fails a file in an engine folder that the copy's map does not record, by the walk
  `installedFileKeys` records (the marker, the top-level `cpu/`, `cpu.new/`, `cpu.old/`, macOS metadata, another
  build's nested folder and a name the #729 check reported are left out; a folder that cannot be listed fails closed),
  checked only over a map that hashes every required file; `appArtifactsPresent` judges the root by `rootArtifactOf`
  and also fails an extracted `*.app` folder (a hidden one included), a name whose version segment is no version, any
  other root file named `hilbertraum-*` in any case, and a root app with no write bit (`mode & 0o222`, on Windows the
  read-only attribute). Problem order: posture, the Kit key, weights, reviews, user data, notices, engines, source
  bundle, OCR, skills, platform matrix, apps (root links among them), launchers, `READ ME FIRST.txt`, the definitions
  (the two files, then the engine families), the record, the support end, the envelope, the release files, the
  timestamp. The Kit rule (#766): a model SHIPS when it is bundled
  (`bundled_on_preconfigured_drive`) or has any file on the drive; at least one model is bundled, every shipped weight
  is VERIFIED (`weightsVerified`) and every shipped model's `license_review.status` is `approved` (`licensesApproved` —
  `--accept-license` never overrides it); a manifest with no file on the drive is the in-app catalog and is not checked.
  The runtime pins are opt-in (`runtimeCurrent` / `runtimeHashed` read each build's `.hilbertraum-runtime.json`);
  without `opts` the drive is not sellable (`platformMatrixDeclared`). The CLI `out/tools/assert-commercial-drive.mjs`
  (`--target --platforms --app-version [--release-envelope <path>] [--json]`; exit 0 sellable / 1 not / 2 usage, an
  unknown platform, a `--release-envelope` without a value or given twice included) runs it on a drive's own manifests
  and pin, with the key set (`embeddedKeySet`) and the two definitions its build embedded from its checkout (T5.10);
  its summary names the key set (`release keys: …`, the count and each id's first 8 hex digits); `--json` prints one
  `{ ok, problems, checks }` line on stdout, any log line goes to stderr (#767). The TS build plan (`planCommercialDrive`/`formatPlan`) had no caller and was removed (#770).
✅ **`scripts/build-commercial-drive.{ps1,sh}`** — self-contained dual-shell master pipeline; `-Target`/`--target`
  (req), `-AcceptLicense`, `-AppArtifact` (pre-built signed apps to copy, one per platform), `-Platforms` (default all
  three), `-KiwixSourceDir`, `-SupportEnd` (`YYYY-MM`, required unless `-VerifyOnly`, a dry run included),
  `-ReleaseEnvelope` (T5.10: the release's `hilbertraum-release.dsse.json`, handed to the gate as `--release-envelope`;
  optional to run, required for SELLABLE: without it each builder adds its own line, `no release envelope given: pass
  -ReleaseEnvelope / --release-envelope <path>`, whatever the gate tool answers (T5.10 review M-1); given, it must
  exist, checked before step 1 in every mode, exit 1; the `.sh` refuses it given twice, exit 1, review m-1),
  `-SkipPackage`, `-VerifyOnly`, `-DryRun` (each also `--kebab-case` in the .sh).
  Orchestrates prepare-drive (`-Force -Kit`) → fetch-models `--bundled` → fetch-runtime (every OS, `--commercial`) →
  [kiwix source bundle, then kiwix_tools] → (package = manual) → copy launchers+docs → verify-models `--generate` →
  [un-numbered, the last writes: `scripts/lib/write-kit-support.mjs` writes `config/kit-support.txt` (W-17: the month
  and one LF, 8 bytes, created exclusively; the same month kept, another refused), then
  `scripts/lib/write-drive-release.mjs` writes `config/drive-release.json`; both `node --no-warnings`, only their own
  lines shown, a non-zero exit stops the build] → native pre-flight (verify-models `--kit` for the weights) + the
  canonical gate above, which alone prints SELLABLE. Before step 1 it refuses, in this order: a missing `-SupportEnd`
  value (exit 2); an `-AppArtifact` that is not there and a differently named prior app at the root (exit 1); a
  missing node (exit 1); then the helper's `--check`, which checks the month itself: one that is no `YYYY-MM` or is
  before this computer's current UTC month exits 2, and a `config/kit-support.txt` that holds another month or is no
  builder stamp exits 1; it echoes the month in words. When that check exits other than 0 and 2 having shown no line
  of its own, the builder adds one fixed line, `write-kit-support.mjs failed (exit N) before step 1: …`, and exits 1
  (T3.6 B-1: a helper that dies without a line of its own, such as Node's "Cannot find module", is no silent exit 1);
  a refusal with its own line stands alone (P3 exit L-1). `-VerifyOnly` and `-DryRun`
  write neither file. The stamp's reader and format are `src/main/services/updates/kit-support.ts` (`readKitSupport`:
  `absent`, `unreadable` (errno token), `damaged` (`not-a-file`, `empty`, `too-large`, `not-a-month`) or `month`; F-13, golden
  `tests/fixtures/readers/f13-drive-release/kit-support.json`). Both `prepare-drive` twins (so step 1 too) refuse, before
  writing anything and in a dry run too, a root app (`HilbertRaum-*-portable.exe`, `-mac-arm64.app.zip`, `.AppImage`,
  any case) with no write bit (exit 1, one line per app; W-33, T3.8). The final check hands the gate `$NodeTarget`
  (one trim rule). PS uses **hashtable** splatting for named params.
✅ **Packaging/signing** — `electron-builder.yml` `win.signtoolOptions` + `mac.notarize`/
  `hardenedRuntime`/`gatekeeperAssess:false`/`entitlements: build/entitlements.mac.plist`; secrets are
  env-driven + git-ignored. The green gate does NOT sign (it never runs electron-builder).
✅ **Tests** — `tests/integration/preflight.test.ts` (ok/slow/read-only/low-space at the shipped floor/
  unmeasurable) + `tests/integration/launcher-execution.test.ts` +
  `tests/integration/commercial-drive.test.ts` (`assertCommercialDrive` passes verified-commercial, fails
  network/plaintext/placeholder-weight/user-data, …) + `script-execution.test.ts` / `script-orchestration.test.ts` (the
  builder and the gate CLI executed). **Signing + notarization + the real USB launch = manual (R5/R7).**

### Evidence Pack / Review Mode (EP-1 Phases 0–6 live — contracts, storage, snapshot engine + IPC, review UI, HTML + PDF export, freshness, selections)
The wave is CLOSED (2026-07-18); the durable design record is `architecture.md` "Evidence
Pack / Review Mode — design record (EP-1, §1–§8)" — its §-anchor legend resolves the
historical `plan §N`/`spec §N` citations below (the retired plan survives at
`git show b77295c0:docs/evidence-pack-implementation-plan.md`). This section records the
AS-BUILT shapes; P5 was renderer/i18n-only — no shared-shape changes.

✅ **`Citation` enrichment (ADDITIVE, `shared/types.ts`):** `documentId?: string | null`
  (`chunks.document_id`) + `chunkId?: string | null` (`chunks.id`), stamped at the **six**
  citation constructors that existed when this landed (enumerated deliberately — a FUTURE
  constructor must add the stamp itself, nothing enforces it globally):
  (1) relevance retrieval, (2) `retrieveWholeDocument`, (3) chunk map-reduce reps
  (`answerWholeDocFromChunks`), (4) compare-diff (`buildDiffResult`) — all `rag/index.ts`;
  (5) deep-index leaf provenance (`documentLeafProvenance`, `analysis/coverage.ts`, reached
  via `whole-doc-tree.ts`); (6) the skill-analysis projection (`chunksToCitations`,
  `skills/analysis/common.ts` — behind the bank/invoice deterministic answers persisted via
  `rag:ask`; `loadCitationChunks` now SELECTs `id`, `chunksToCitations` takes the
  `documentId`). Each site is pinned by a test. `isCitation` (`chat.ts`) validates the fields
  tolerantly: **rows persisted before EP-1 parse byte-identically** (fields absent, never
  null-filled); a mistyped value rejects that element only, exactly like the existing
  optional fields. Purpose: post-EP-1 answers pin source identity exactly; legacy answers
  resolve best-effort by title with an honest `identity: 'unresolved'` state (plan §1.2).
✅ **Tables (`db.ts` SCHEMA, idempotent `IF NOT EXISTS`):** `evidence_reviews` (head + frozen
  `answer_snapshot`/`question_snapshot` TEXT + nullable JSON snapshot columns
  `source_snapshot_json`/`coverage_snapshot_json`/`generation_snapshot_json`; FK `message_id →
  messages(id) ON DELETE CASCADE` — the `result_tables` template, so the REAL
  `deleteConversation` drops the whole chain) → `evidence_review_items` (FK → reviews CASCADE;
  `kind` 'block'|'selection', `block_key`, nullable `block_kind`
  'paragraph'|'list_item'|'heading'|'fence'|'table'|'blockquote' — **beyond spec §18.1**, added
  so the D-7 heading exemption is exact without re-segmenting; NULL = required), →
  `evidence_review_links` (FK → items CASCADE; `link_origin` 'answer_marker'|'reviewer',
  nullable `reviewer_relation`) and `evidence_exports` (FK → reviews CASCADE; D-8 metadata +
  hash only — `file_name` is the bare name, the destination path is NEVER persisted). Indexes
  on each FK column. One ACTIVE review per message = **service-enforced** (deliberately no
  UNIQUE constraint). All tables inherit encrypted-at-rest (same workspace DB). `status`
  stores ONLY `'draft'|'ready'`; **`outdated` is derived, never stored** (spec §18.4 — it can
  never erase ready; the Phase-4 engine computes it on demand — see the Phase-4 block below).
  Phase 4 added ONE additive nullable column: `evidence_reviews.freshness_ack_json` (JSON
  `{ acknowledgedAt, fingerprint }` via `ensureColumn` — the acknowledged-drift record;
  malformed → reads as never-acknowledged, the safe direction).
✅ **Types (`shared/types.ts`):** `ReviewDecision`
  ('supported'|'partly_supported'|'not_supported'|'follow_up'|'not_reviewed'|'not_applicable'),
  `EvidenceReviewStatus` ('draft'|'ready'), `AnswerBlockKind`, `EvidenceSourceSnapshot`
  (spec §18.2 **plus** `identity: 'resolved'|'unresolved'` — the plan-§1.2 honest legacy
  state; `availabilityAtCreation` is nullable and reported only for resolved identities;
  **P2 (ZIM wave #301, PR #294 review H2/M11, 2026-09-05)** added four ADDITIVE fields —
  `sourceKind: 'document' | 'archive'` (always written; absent/`'document'` = the classic
  document source), `archiveTitle`, `packId` (`knowledge_packs.id`, the pack's UUID),
  `articlePath` (archive sources only, else null) — no new storage column,
  `SCHEMA_VERSION` unchanged; an archive source is forced `identity:'unresolved'` with
  null `documentId`/`documentSha256`/`mimeType`/`availabilityAtCreation` before either
  resolver branch runs, and `packId`/`articlePath` are the source's stable locator
  carried through every export),
  `EvidenceGenerationSnapshot` (spec §18.3 but **every field optional** per plan §1.3 — absent
  renders "Unavailable", never invented; `answerEndedEarly` (#612; it replaced #600's never-released
  `answerStopped` boolean) records why the answer ended early — `EndedEarly`, a model stop, the Stop
  button or lock/quit, `null` on a complete answer — so the pack names the cause instead of "No output
  truncation was recorded"),
  `EvidenceLink`, `EvidenceReviewItem`,
  `EvidenceReadyGate`, `EvidenceReview`, `EvidenceReviewSummary`, `EvidenceReviewDetail`,
  `EvidenceExportFormat` ('html'|'pdf' — the write-side type; `EvidenceExportRecord.format`
  reads as the RAW stored string, see the service bullet), `EvidenceExportRecord`;
  IPC patch/input shapes `EvidenceReviewPatch`, `EvidenceReviewItemPatch`,
  `EvidenceSelectionInput` (UTF-16 offsets into the parent block's `textSnapshot`, exclusive
  end — spec Risk 7; boundaries must not split a surrogate pair, misaligned offsets are
  REFUSED never clamped — F-15), `EvidenceLinkInput`.
✅ **Service (`main/services/evidence-reviews.ts`):** storage CRUD + tolerant row→DTO parsing
  (the `parseCitations` idiom per JSON column; `coverage_snapshot_json` reuses chat.ts's
  now-exported `parseCoverage`). Safe defaults always point AWAY from unearned confidence:
  unknown decision → 'not_reviewed', unknown status → 'draft', unknown link origin →
  'reviewer', unknown source kind → 'whole_document_provenance', unknown identity →
  'unresolved'; malformed JSON → `[]`/null, never a throw. The one deliberate NON-default:
  `evidence_exports.format` passes through RAW on read (writes are typed 'html'|'pdf') — a
  repair-default here would point TOWARD a positive claim about what was exported, so it has
  none. Exports: `createEvidenceReview` (reads `conversation_id` from the message row — never
  trusted from the caller; throws on unknown message / existing review / a title that trims
  empty — the D-6 "never unnamed" invariant holds from birth, stored title is the trimmed
  form; ids-only messages), `getEvidenceReview`, `getEvidenceReviewForMessage`,
  `countEvidenceReviewsForConversation` (the D-2 confirm count), `updateEvidenceReview`,
  `markEvidenceReviewReady` (refuses + returns the gate while ineligible),
  `reopenEvidenceReview`, `deleteEvidenceReview`, `createEvidenceReviewItems` (batch, one
  transaction), `updateEvidenceReviewItem` (patched decisions are normalized ON WRITE — an
  unknown literal never enters storage; a note-only patch leaves the stored decision
  byte-identical), `createEvidenceSelection` (refuses out-of-range AND surrogate-splitting
  offsets — never clamps; F-15), `deleteEvidenceSelection` (selections only — block items are
  structural), `setEvidenceLink` (upsert per (item, key); refuses unknown source keys),
  `removeEvidenceLink`, `recordEvidenceExport`, `listEvidenceExports`. The pure
  `deriveReadyGate` (D-7: required = non-heading block items, NULL `blockKind` counts as
  required; 'not_applicable' counts as decided; selections never gate) lives in
  `shared/evidence-review.ts` since #839: the renderer's review store runs the same function
  for live progress (it was a byte-identical renderer copy, `computeReadyGate`, under an
  equivalence matrix; that name is still exported from `reviewSession.ts` for PR #511).
✅ **Audit literals (types only — no emitter until Phase 1):** `evidence_review_created`,
  `evidence_review_ready`, `evidence_review_deleted`, `evidence_pack_exported`. Metadata
  contract: ids/counts ONLY — never titles, notes, reviewer labels, snippets, or paths.
  (The exhaustive Diagnostics label record forced the matching `diag.audit.*` EN/DE keys to
  land now; behaviorally inert until an event exists.)
✅ **Tests:** `tests/unit/evidence-review-gate.test.ts` (D-7 matrix, the pure snapshot parsers,
  and the spec-§9.1 `isReviewEligible` rule) +
  `tests/integration/evidence-reviews.test.ts` (schema on fresh/reopened DBs via `listTables`;
  decided items, notes and the reviewer label surviving a reopen (the restart leg, moved from
  `evidence-reviews-ipc.test.ts`); a pre-P4 workspace gaining `freshness_ack_json`;
  full round-trip incl. Unicode/markdown/hostile strings; malformed-JSON tolerance; cascade
  through the REAL `deleteConversation`; service-level status derivation; citation enrichment
  pinned at sites 1–5 incl. byte-identical legacy parsing) + the EP-1 enrichment leg in
  `tests/unit/citation-snippet-boundary.test.ts` (site 6, `chunksToCitations`).

**Phase 1 — snapshot engine + IPC surface (as built):**

✅ **Shared marker source (`shared/citation-markers.ts`):** `CITE_CODE_SPLIT_RE` +
  `CITE_MARKER_RE` MOVED here from `renderer/lib/displayMap.ts` (which now imports them —
  same values, zero behavior change) + `extractCitationMarkerOffsets(text) →
  { label, index }[]` (every PROSE marker with its absolute offset, whole-text pass) and
  `extractCitationMarkers(text) → string[]` (deduplicated labels, first-appearance order).
  One regex source AND one pass shape for both the display rewrite and the evidence-review
  marker extraction (plan §6.2 + review FIX-3: the prose/code split must run over the WHOLE
  text on both sides — a code region can span block boundaries); parity is pinned against
  the real `localizeServerCopy` in `tests/unit/evidence-segment.test.ts`, incl. two
  boundary-spanning repros asserted two-sided (display literal ⇒ no marker; display
  citation ⇒ marker).
✅ **Segmenter (`main/services/evidence-pack/segment.ts`, pure):** `segmentAnswerBlocks(md) →
  AnswerBlock[] { blockKey, blockKind, ordinal, text, markers }`. Deterministic line scanner
  (NOT a markdown parser; rules documented in the module header + pinned by the zoo tests):
  fences (```/~~~, unclosed swallows to EOF), single-line ATX headings, `>`-run blockquotes,
  ≥2-pipe-line tables (kept as ONE unit), top-level list items with nested children attached,
  paragraphs; blank line ends any non-fence block; CRLF normalized. `blockKey =
  `b{ordinal}-{kind}-{sha256/12(text)}`` — stable against the SNAPSHOT (spec Risk 7), unique
  within an answer (ordinal keeps identical text distinct). Empty answer → zero blocks.
  Block `markers` are NOT extracted per block: ONE whole-snapshot offset pass
  (`extractCitationMarkerOffsets`) is assigned to blocks by range (FIX-3), so a block's
  markers are byte-derivable from what the chat UI renders as citation vs literal code.
✅ **Snapshot builder (`main/services/evidence-pack/snapshot.ts`):**
  `createEvidenceReviewFromMessage(db, messageId, deps { appVersion?, modelDisplayName? }) →
  EvidenceReviewDetail` — the complete draft from persisted rows ONLY (no model, no network,
  no re-retrieval; deps injected so the module stays electron-free). Source resolution:
  `Citation.documentId` pins identity (row gone ⇒ `identity:'resolved'` +
  `availabilityAtCreation:'missing'` — a deleted source is NOT "unresolved"); legacy
  citations resolve by EXACT title match only when UNIQUE (0 or >1 ⇒ `identity:'unresolved'`,
  availability null — never guessed). `kind` from `coverage.mode` (`relevance`→
  `direct_excerpt`, `tree|capped`→`whole_document_provenance`, `extract`→`structured_record`;
  since #643 `capped` + `labelledExcerpts` → `direct_excerpt`, labelled and auto-linked;
  NO stamp → `direct_excerpt` — the pre-D72 relevance fallback the renderer already uses,
  `answerMode:'unknown'` still recorded; a PRESENT-but-unrecognized mode — a workspace from
  a NEWER app, `parseCoverage` accepts any string — maps to the WEAKEST claim
  `whole_document_provenance`, no labels, ZERO auto-links, and the switch is compile-time
  exhaustive so a new `CoverageMode` member reds the build — review FIX-1). `machineLabel`
  only on direct excerpts (provenance labels are never citation markers — M2); source `key` =
  citation label (uniquified defensively). Items: one block item per segment, `block_kind`
  persisted on EVERY item, headings default `decision:'not_applicable'`. Auto-links:
  direct-excerpt answers only, marker→label, `origin:'answer_marker'`; whole-doc/extract/
  unknown-mode answers get ZERO (spec §13.3 hard rule, tested with a literal `[S1]` in a
  tree answer). Creation is ONE transaction around head + items + links (review FIX-2:
  all-or-nothing vs thrown errors AND process crash; the swallowed-rollback nesting keeps
  the original failure as the thrown error; `insertEvidenceReviewItems` is the exported
  NON-transactional core `createEvidenceReviewItems` wraps — SQLite refuses nested BEGIN);
  links still write AFTER sources+items inside the txn (`setEvidenceLink` validates keys).
  Also exports `sourceKindForMode`, `buildEvidenceSourceSnapshots`. `parseCitations` is now
  exported from `chat.ts` (the `parseCoverage` precedent — same tolerant validator).
✅ **Eligibility rule (`shared/evidence-review.ts`):** pure `isReviewEligible(message)` (spec §9.1):
  assistant ∧ (citations non-empty ∨ coverage present). **#976 (follow-ups wave 6, G-7):** the spec's third
  leg, "or the conversation is a documents conversation", is gone: a small-talk reply, the fixed no-context
  reply, a routing answer, a refusal and a "use the button" pointer carry neither field and have nothing to
  review. Nor has the deterministic coverage-extract listing: it stores a coverage since #1152, for its label,
  and `isListingCoverage` (mode `extract` with a stored `unparsedChunks`, 0 included) leaves it out. The predicate no longer takes a conversation. A
  message that already has a review keeps its entry whatever it carries: the renderer shows the action
  on `isReviewEligible(m) || reviewSummary != null`, and `ChatScreen` stores every summary the one batch
  read (`evidence:summariesForConversation`) returns, and runs that read once for a documents conversation
  even when none of its answers has sources. No main-side change: `createEvidenceReviewFromMessage` still
  checks only the role. "Persisted and not streaming" stays the caller's gate (a streaming reply has no
  row yet) — Phase 2 wires it.
✅ **IPC surface (`evidence:*` in `shared/ipc.ts`; handlers in
  `main/ipc/registerEvidenceReviewsIpc.ts`, wired in `main/index.ts`; preload methods of the
  same names on `window.api` — 13 shipped in Phase 1, `evidence:countForConversation` added
  in Phase 2 for the D-2 delete confirm, `evidence:export` added in Phase 3 with its
  pipeline, `evidence:acknowledgeFreshness` + `evidence:sourceContext` added in Phase 4,
  `evidence:summariesForConversation` + `evidence:bulkAction` added by the AUD-12/AUD-13
  remediation as the BATCH forms of two surfaces that previously fanned out per message /
  per item; #840 removed `evidence:getForMessage` and `evidence:delete`, which no screen
  called, so 17 remain):**
  | preload method | channel | shape |
  |---|---|---|
  | `createEvidenceReview(messageId)` | `evidence:create` | → `EvidenceReviewDetail`; IDEMPOTENT (existing review returned, audit only on real creation); throws localized `invalidRequest` on a malformed id, ids-only errors on unknown/non-assistant message |
  | `getEvidenceReview(reviewId)` | `evidence:get` | → `EvidenceReviewDetail \| null` |
  | `getEvidenceReviewSummariesForConversation(conversationId)` | `evidence:summariesForConversation` | → `EvidenceReviewSummary[]` — **AUD-12**: the chat transcript's whole chip state in ONE round trip, keyed by `messageId` renderer-side. Each element is a review's head + its gate (the `EvidenceReviewSummary` shape; main's per-message `getEvidenceReviewForMessage` builds the same shape, and its one product caller is `evidence:create`'s idempotency check) with the derived `outdated` overlay. Service side it is TWO statements for any conversation length — one indexed head read on `conversation_id`, one join for the item rows the gates derive from. `[]` for an unknown/malformed id |
  | `updateEvidenceReview(reviewId, patch)` | `evidence:update` | → `EvidenceReview \| null`; malformed patch fields DROPPED, never coerced |
  | `updateEvidenceReviewItem(itemId, patch)` | `evidence:updateItem` | → `EvidenceReviewItem \| null`; unknown decision literals dropped (stored decision untouched) |
  | `applyEvidenceReviewBulkAction(reviewId, action)` | `evidence:bulkAction` | → `EvidenceReviewItem[] \| null` — **AUD-13**: one of the three sanctioned conservative sweeps (`EvidenceReviewBulkAction` = `'headings_not_applicable' \| 'clear_decisions' \| 'undecided_follow_up'`) applied to the whole review in ONE transaction, returning the refreshed items. Null on an unknown id, an UNRECOGNIZED action name (never mapped onto a nearby one), and on a READY review (the same write guard the per-item patch enforces). The head activity stamp moves only when the sweep matched something. The forbidden blanket "mark all supported" has no literal in the union, so it cannot be requested |
  | `createEvidenceSelection(reviewId, input)` | `evidence:createSelection` | → `EvidenceReviewItem \| null` (null = refused offsets — never clamped) |
  | `deleteEvidenceSelection(itemId)` | `evidence:deleteSelection` | → `boolean` (blocks refuse) |
  | `setEvidenceLink(itemId, key, input)` | `evidence:setLink` | → `EvidenceReviewItem \| null`; **origin FORCED to `'reviewer'`** — only the snapshot builder mints `'answer_marker'` (a renderer payload can never fake "cited by the answer") |
  | `removeEvidenceLink(itemId, key)` | `evidence:removeLink` | → `boolean` |
  | `markEvidenceReviewReady(reviewId)` | `evidence:markReady` | → `{ review, gate } \| null` (refuses + gate says why while ineligible; an ALREADY-ready review is a NO-OP — original `completed_at` kept, no second audit event; the service returns an additional `becameReady` flag the handler audits on and STRIPS from the wire — review FIX-5) |
  | `reopenEvidenceReview(reviewId)` | `evidence:reopen` | → `EvidenceReview \| null` |
  | `refreshEvidenceReviewState(reviewId)` | `evidence:refreshState` | → `EvidenceReviewFreshness \| null` — **REAL since Phase 4** (spec §21.2): snapshot vs workspace from STORED facts only — document existence by snapshotted id, stored `documents.sha256` vs snapshot hash (**never re-hashed**), `messages.content` vs `answer_snapshot` (exact), coverage semantic-fields compare. Unresolved identities report `'unverifiable'`, NEVER `'changed'`. No model, no network, no file I/O |
  | `acknowledgeEvidenceReviewFreshness(reviewId)` | `evidence:acknowledgeFreshness` | → `EvidenceReviewFreshness \| null` — Phase 4 (spec §15.5/§28.6): persists `{acknowledgedAt, fingerprint}` into `freshness_ack_json`; the fingerprint canonicalizes the CURRENT drift so a LATER change lapses the acknowledge. NO-OP on a non-outdated review (nothing written). Writes ONLY its own column — status/completed_at/updated_at untouched (§18.4), NOT subject to the ready-state write-guard (lifecycle metadata, not a decision edit). No audit event (not a spec-§22 type) |
  | `getEvidenceSourceContext(reviewId, sourceKey)` | `evidence:sourceContext` | → `EvidenceSourceContext \| null` — Phase 4 (D-5, spec §10.2.4): the STORED extracted text (`chunks` table — never a source-file read) around one source's persisted excerpt, resolved from the review's OWN snapshot (`documentId` never crosses the wire from the renderer). Ladder: snapshotted `sourceChunkId` (verified to belong to the snapshotted document — a foreign chunk id never leaks another document's text) → stored-text containment search (`instr`) → honest `located:false`. Context = located chunk ± one neighbor, ≤1200 chars/side, surrogate-safe boundaries. Null on unknown review/key and on unresolved-identity sources |
  | `countEvidenceReviewsForConversation(conversationId)` | `evidence:countForConversation` | → `number` — Phase 2 (plan §7.6, D-2): the conversation-delete confirm names how many reviews the cascade removes. Count only, never content; malformed/unknown ids read `0` |
  | `exportEvidencePack(reviewId, options)` | `evidence:export` | → `EvidenceExportRecord \| null` — Phase 3 (plan §8.3): save dialog → deterministic HTML render → ATOMIC write (tmp sibling → fsync → sha256 of the ON-DISK bytes → rename) → `evidence_exports` row. Null on unknown/malformed id (no dialog) or user cancel; any failure UP TO the rename leaves no destination file and no row (spec §28.9). A POST-rename record failure (workspace-DB error, or the review deleted in another window while the dialog was open) UNLINKS the just-written file and REJECTS with distinct localized copy (`main.evidenceReviews.exportNotRecorded`; if even the unlink fails, `…exportFileNotRecorded` states the file exists WITHOUT a history record) — null never means "exported", and a real export is never reported as a cancel (fix round FIX-1). Works on draft AND ready reviews (the ready guard covers item mutations only — tested). `options: EvidencePackExportRequest` (= `Partial<EvidencePackOptions> & {format?}`) resolves against `EVIDENCE_PACK_OPTION_DEFAULTS` main-side; the RESOLVED option set persists to `options_json` (the format NEVER does — `evidence_exports.format` is its column). **P6 (plan §11): PDF over the SAME channel** — `format: 'pdf'` (literal only; anything else reads 'html') prints the SAME rendered HTML through the hidden-window harness AFTER the dialog; the save dialog OFFERS both filters (requested first) and the chosen extension has the final word (`packFormatForDestination`: `.pdf`⇒pdf, `.html`/`.htm`⇒html, else the request — file content, extension and recorded format always agree). A failed/killed print = a pre-rename failure: no file, no row |
  Every handler `requireUnlocked()` (`main.evidenceReviews.locked`, EN+DE; auto-enforced by
  `ipc-lock-coverage.test.ts`). **Ready-state write guard (Phase-2 review FIX-1, spec
  §18.4):** while a review is `ready`, the six ITEM-LEVEL mutations (`updateEvidenceReviewItem`,
  `applyEvidenceReviewBulkAction`, `setEvidenceLink`, `removeEvidenceLink`,
  `createEvidenceSelection`, `deleteEvidenceSelection`)
  REFUSE through their normal null/false channel — `ready` + undecided is a state the D-7 gate
  can never produce, so it must be unreachable by mutation too; reopen first. HEAD edits
  (`updateEvidenceReview`: title D-6 / reviewer label D-3 / general note) stay allowed.
  Type `EvidenceReviewFreshness` shipped in P1 as `{ reviewId, outdated }` and was widened
  ADDITIVELY in P4 (all new fields optional on the wire — see the Phase-4 block).
✅ **Audit emitters:** `evidence_review_created` (`{reviewId, messageId,
  conversationId, itemCount, sourceCount, autoLinkCount}`), `evidence_review_ready`
  (`{reviewId, requiredTotal, decidedTotal}`), and — Phase 3 — `evidence_pack_exported`
  (`{reviewId, format}` **only**: the destination path, the bare file name and the review
  title, which seeds the suggested name, are content and never audited) — ids/counts ONLY;
  review titles/labels/notes/answer text/source titles AND the export path are sentinel-swept
  through the REAL handlers in `audit-ipc.test.ts`. `evidence_review_deleted` (`{reviewId}`)
  had one emitter, the `evidence:delete` channel, which no screen called (the app has no
  review delete, B-03); #840 removed the channel, so no build emits it now. The literal and its
  `diag.audit.*` label stay, so rows an older build wrote still read.
✅ **i18n:** `main.evidenceReviews.locked` + `main.evidenceReviews.invalidRequest` (emission
  set) and persist-canonical `main.evidenceReviews.defaultTitle` ('Evidence review' — the
  fallback written to `evidence_reviews.title` when a conversation title trims empty; in
  `DISPLAY_MAP_KEYS` like `main.chat.defaultTitle`). All EN+DE.
✅ **Phase-1 tests:** `tests/unit/evidence-segment.test.ts` (markdown zoo, stable keys,
  marker parity against the real display rewrite incl. the two boundary-spanning repros
  two-sided — FIX-3) + `tests/integration/evidence-snapshot.test.ts` (per-answer-class
  builds: relevance auto-links, whole-doc/extract ZERO links, unknown-present-mode weakest
  class — FIX-1, legacy no-citation, unresolved-title, deleted-source, empty answer,
  default-title fallback, nearest-preceding question turn, determinism, end-to-end
  display-parity links, and the FIX-2 atomicity leg: an injected SQLite-trigger failure
  mid-build rolls back the three tables the build writes (head, items, links) and surfaces
  the original error) + `tests/integration/evidence-reviews-ipc.test.ts` (the full
  create→read→update→decide→select→link→ready→reopen→refresh round trip over the
  mocked-electron harness incl. a documentId-resolved source and a real selection deletion —
  the four answer classes are the builder's, pinned in `evidence-snapshot.test.ts` — payload
  guards, reviewer-origin forcing, the real freshness verdict over the wire, idempotent
  create, markReady already-ready no-op — FIX-5, **runtime tripwire + the real offline
  connect-guard asserted after every test of the file** (`tripwireRuntime` /
  `useOfflineGuard`, `tests/helpers/evidence-fixtures.ts`) — the plan §6
  no-model/no-network assertions) + new legs in `audit-ipc.test.ts` and
  `ipc-lock-coverage.test.ts`; the spec §9.1 `isReviewEligible` rule is pinned in
  `tests/unit/evidence-review-gate.test.ts`.

**Phase 3 — evidence-pack export, self-contained HTML (as built):**

✅ **Types (`shared/types.ts`):** `EvidencePackLanguage` ('en'|'de' — the pack's content
  language, chosen at export and FROZEN into the file; never re-localized later. The renderer
  maps its UI language through `packLanguageFor(uiLanguageInfo(lang))` (`shared/evidence-review.ts`,
  UI-languages owner call D-5 (b), 2026-11-11; architecture.md i18n record D-L11): the UI language when its
  registry entry has `evidencePack: true`, else `'en'`, so it is always one of these two values,
  whatever the UI language — English and German write their own; the other eight, Spanish,
  French, Italian and Russian (registered 2026-11-12) and Dutch, Polish, Turkish and Ukrainian
  (registered 2026-11-13), all `evidencePack: false`, map to `'en'`) and
  `EvidencePackOptions { language, includeReviewerNotes, includeSourceExcerpts,
  includeDocumentHashes, includeUnreviewedItems, includeTechnicalDetails }` (spec §16.2).
  Defaults live in `EVIDENCE_PACK_OPTION_DEFAULTS` (`shared/evidence-review.ts`): everything
  §16.1-mandated ON, `includeTechnicalDetails` OFF. **There is NO source-path flag**: the
  review snapshot carries no file paths, so no pack can ever contain one — structurally
  stronger than the spec's "default off" (recorded in known-limitations + security-model).
  `evidencePaneMode(coverage)` MOVED from `renderer/review/EvidencePane.tsx` to
  `shared/evidence-review.ts` (re-exported from the old site; semantics unchanged) so the
  pack's coverage-honesty section reuses the ONE mapping (unknown-PRESENT modes stay
  whole-doc/WEAK). Since #1154 it has a fourth class, `beginning`: a whole-document answer whose stored
  coverage is `truncated`. The same module holds `coversOnlyBeginning`, `namesSeveralDocuments` and
  `evidenceSourceClaim` (a source's stored kind, or `document_section` for such an answer); the pack, the
  review screen and the chat's source list read these, and nothing about them is stored. `citesSeveralDocuments`
  asks the same of an answer's citations, for the label under it in the chat.
✅ **Pack model (`main/services/evidence-pack/pack-model.ts`, pure):**
  `resolveEvidencePackOptions(raw)` (untrusted-boundary resolver — literal booleans only,
  unknown keys dropped, language kept only when `isPackLanguage` ('en'/'de'), else 'en') and
  `buildEvidencePackModel(detail, options, {packId, generatedAt}) → EvidencePackModel` —
  the nine §16.1 sections normalized from the STORED review read-model only: cover, Q&A
  (frozen snapshots), review summary (fixed-order decision counts, `lastExportedAt` =
  newest PRIOR export), item-by-item (links resolve to 1-based register indexes; option
  filters honest — hidden unreviewed items are COUNTED, their register relations kept),
  evidence + source registers, coverage/limitations (creation-time facts, with two derived
  flags since #1140: `honesty.beginningOnly`, the stored coverage's `truncated`, and
  `honesty.severalDocuments`, more than one document in the evidence register, and each source's
  `claim` (#1154); + an explicit
  not-re-verified statement — the freshness engine is P4), generation (absent → null →
  "Unavailable"), integrity. `EVIDENCE_PACK_SCHEMA_VERSION = 1` stamps the pack AND the
  `evidence_exports.schema_version` column.
✅ **HTML renderer (`main/services/evidence-pack/render-html.ts`, pure):** new `escapeHtml`
  (the docx `xmlEscape` shape widened to quotes — `& < > " '`; every content string escaped
  exactly once, AFTER i18n interpolation) + `renderEvidencePackHtml(model)` — ONE fixed
  self-contained template: zero scripts, zero remote refs (no `url()`/`@import`/
  `@font-face`/`http(s)`), one embedded `<style>`, index-derived internal anchors only
  (`#src-N`, `#item-N`). **Print contract (D-1 — Phase 6 feeds THIS SAME HTML to
  `printToPDF`):** `@page { size: A4 }`, `break-inside: avoid` on item/source cards +
  warnings + table rows, semantic `h1→h2→h3` hierarchy (= the PDF bookmark tree), system
  font stack only, grayscale-readable warning blocks (border + ⚠ + text). Answer/item text
  renders as ESCAPED plain text (`white-space: pre-wrap`) — deliberately NO main-side
  markdown-to-HTML conversion (injection surface + determinism risk); the pack says so.
  Inline `[S{n}]` markers localize per pack language via the SHARED citation-marker regexes
  (DE `[Q{n}]`; code spans/fences stay literal — display parity). Timestamps render through
  `formatPackTimestamp` (`YYYY-MM-DD HH:MM UTC` — locale-independent; unparseable →
  verbatim). i18n: `packExport.*` EN+DE + reused `review.*`/`chat.sources.marker` keys.
  Determinism: same detail + options + language ⇒ byte-identical except packId/generatedAt.
✅ **Export pipeline (`main/services/evidence-pack/export.ts`):**
  `exportEvidencePackToFile(db, reviewId, rawOptions, deps {chooseDestination, renderPdf,
  newPackId?, now?})` — load → resolve format+options → mint packId+generatedAt
  (PRE-dialog — the P4 TOCTOU posture: verdict + stamps all pre-dialog) → dialog
  (injected; the electron dialog lives at the IPC layer; `chooseDestination(
  suggestedFileName, format)`) → build+render ONCE, AFTER the dialog (P6 FIX-1: the
  EFFECTIVE format is threaded into the model — `EvidencePackModel.format:
  EvidenceExportFormat`, meta gains `format` — so the cover/Integrity "Format" line
  states what the artifact IS: `packExport.meta.formatValuePdf` on PDFs, the P3
  `formatValue` on HTML; exactly ONE line branches — pinned by a byte-level swap test —
  and cancel renders nothing) → [PDF only, P6: `renderPdf(html, {packId})` — the injected
  hidden-window print, fed the render output VERBATIM; #563 dropped `sourceHtmlPath`]
  → `writePackFileAtomic(dest, content, packId)` (tmp
  sibling → fsync → hash the READ-BACK on-disk bytes → rename; accepts string OR Buffer —
  the SAME tail serves both formats; failure removes the tmp and rethrows — no half-written
  destination ever) → `recordEvidenceExport` (row only AFTER the final file exists + is
  hashed, spec §20.3; bare `file_name`, the EFFECTIVE format, resolved options into
  `options_json`). `renderPdf` is REQUIRED (a missing printer can never silently degrade a
  PDF request).
  **The transient sibling is named PER EXPORT, never from the destination alone
  (AUD-17):** `packTmpPath(dest, packId)` → `${dest}.<packId token>.tmp`, minted by the private
  `exportToken` helper: the pack id's alphanumerics, capped at a UUID's 32 hex characters;
  an id that sanitises away falls back to a random token — no content can reach a file
  name. (Until #563 it also named the PDF print source, `printSourcePath` →
  `${dest}.<packId token>.print.tmp.html`.) Two exports saving to the SAME path must share no transient at all: they used to
  share both, and the collision — documented at the time as "the loser fails cleanly" — in
  fact let one export read back, hash, and rename the OTHER review's bytes under its own
  `evidence_exports` row, while the PDF seam let a print pick up the other pack entirely.
  `writePackFileAtomic` therefore takes `packId` as a REQUIRED third argument: the
  read-back hash is only trustworthy if nothing else can write that file between the fsync
  and the read. What two same-destination exports still share is the DESTINATION itself
  (later rename wins — the user's own instruction). Since #563 the PDF print writes no file at
  all (harness block below); the AUD-16 cleanup (one retry + an ids-only `log.warn`) went with
  the file.
  Encoding (string content): UTF-8 **without** BOM (unlike md/txt/csv `bomFor` — the
  `<meta charset>` is the contract; recorded hash = on-disk bytes).
  `suggestedPackFileName(title, format)` = the review title through the shared file-name rule
  (content — which is why path/name never reach audit) + the format's extension. The rule is
  `fileNameStem(title, { fallback, keepParens?, maxCodePoints? })` (`main/services/text.ts`, #899):
  NFC first, and every space, tab, line break or no-break space becomes a plain space; letters,
  numbers, space, `_`, `-` (and `(` `)` with `keepParens`), a combining mark only inside
  a character that holds a letter or number (a vowel sign stays, and a keycap `1️⃣` keeps its
  selector, its base being a number; a stripped emoji's variation selector goes with it); format
  characters go, ZWJ and ZWNJ included; whole characters (graphemes) up to 60 code points
  (never half an astral letter, #839, nor a letter without its vowel sign; a character carrying
  more marks than the whole cap keeps only its letter, one holding more letters than the cap is
  left out); composed again (NFC) once built; no leading space or `-`, no trailing space, `-` or
  opening `(` (`_` stays at both ends); the fallback (`evidence-pack`
  here) when no letter or number is left; `_` appended to a Windows device name (`CON`, `NUL`,
  `COM1`, …). The chat transcript export (fallback `chat`) and the three document exports
  (`documentFileName` in `registerDocsIpc.ts`: the title's extension is cut only when it is one, a
  dot then 1-10 letters or digits, and the original export keeps it; fallback `document`, with
  `(` `)`; a trailing "(…)" group such as a translation's "(Deutsch)" kept whole, the name
  before it cut instead) build their suggested names through the same rule.
✅ **PDF print harness (P6, `main/services/evidence-pack/print-pdf.ts` — plan §11/D-1):**
  `printEvidencePackHtmlToPdf(html, {packId})` → PDF `Buffer`. Dedicated
  hidden `BrowserWindow` per print — `SECURE_WINDOW_WEB_PREFERENCES` spread (sandboxed),
  **no preload at all** (no IPC surface; wiring-pinned in `window-security.test.ts`),
  window-open + will-navigate/will-redirect ALL denied; holds the page in memory
  (#563: `printPages.open(html)` in `app-protocol.ts` → `{url: hilbertraum://print/<64 hex>,
  release}`; served once by the scheme handler with `EVIDENCE_PACK_CSP`, `nosniff`,
  `no-store`; at most `PRINT_MAX_PENDING` = 4 slots, a fifth print throws before any window;
  `release` in `finally`), `loadURL` (= did-finish-load) → `document.fonts.ready` →
  `printToPDF` with the FULL
  D-1 option set (verified supported by the installed Electron 43 types, and re-smoked on
  the packaged Electron 43.4.0 / Chromium 150 build — DEP-4 P4, 2026-08-18: every option
  accepted, output a valid `%PDF-1.4 … %%EOF`, and `generateTaggedPDF` produced actual
  `StructTreeRoot`/`MarkInfo` structures): `pageSize:'A4'`,
  `preferCSSPageSize` (the template's `@page` is authoritative), `printBackground`,
  `displayHeaderFooter` + empty-span `headerTemplate` (suppresses Chromium's default
  date/title header) + `footerTemplate` = escaped pack-id + `pageNumber`/`totalPages`
  (system-font stack + inline styles ONLY — a template `@font-face` fails the print),
  `generateDocumentOutline` (the h1→h2→h3 tree becomes bookmarks),
  `generateTaggedPDF` (EXPERIMENTAL per Electron — best-effort accessibility, never a
  PDF/UA claim; known-limitations.md). Teardown in `finally` on success/failure AND on
  app quit (`before-quit` hook destroys the window; a killed print rejects → the pipeline
  writes nothing); 60 s per-step timeout (rasterizer discipline); concurrent prints are
  independent (own window, no shared channels). PDF bytes are NONDETERMINISTIC
  (CreationDate/ID) — goldens stay HTML-side; PDFs are smoke-verified via pdfjs.
✅ **Renderer:** `ReviewSummaryView` actions row gains **Create evidence pack** (draft AND
  ready), opening an INLINE options panel (no nested modal): §24.3 encryption-boundary
  warning + the five §16.2 checkboxes at the shared defaults + (P6) the file-format radio
  (`review.export.format*` — HTML default, PDF opt-in; sent as `format` on the same wire
  object); the status line shows
  `review.status.lastExported` (display-only — the status ENUM is unchanged); the export
  history renders real `detail.exports` rows **including the recorded SHA-256** (truncated
  mono display + a copy-full-hash action via `copyToClipboard` — the pack's own integrity
  note and the user guide point the reader here, fix round FIX-2). Store
  (`reviewSession.ts`): `exportReviewPack(options)` DRAINS pending edits first (saves in
  passes until nothing is queued, #889 — an edit made while that save was writing is in the
  pack too; the pack renders persisted data; a failed save REFUSES, and so does an edit still
  queued when the drain's passes run out — pinned by test), then
  merges the returned record into `detail.exports` newest-first under the `openToken`
  staleness guard. Outcomes: 'exported' | 'cancelled' (native-dialog cancel — silent) | 'failed'
  (+friendly copy, rendered inline in the panel). A token change (lock/switch) landing
  AFTER a successful export still returns 'exported' (state untouched — the export is
  real; only a genuine rejection reports 'failed'; the lock case is pinned in
  `reviewSession.test.ts` › "an export that %s after the lock purge reports the truthful
  outcome and leaves the purged store empty").
✅ **Phase-3 tests:** `tests/unit/evidence-pack-model.test.ts` ×13 (option boundary, §16.1
  normalization, honesty-mapping reuse pin, option matrix) +
  `tests/unit/evidence-pack-html.test.ts` ×26 (escapeHtml, §29.4 injection suite incl.
  hostile source key/machineLabel/sha256/raw coverage mode + the structural remote-ref
  sweep over the HOSTILE render, §17.2 self-containment, D-1 print contract, EN/DE
  freezing, ordinal-stable item numbering, zone-less-timestamp verbatim, determinism) +
  `tests/integration/evidence-pack-export.test.ts` ×15 (the five §29.5 GOLDEN packs under
  `tests/fixtures/evidence-packs/` — relevance/whole-doc/partial-coverage/missing-source/
  German, normalized timestamps + pack ids, regenerate via `UPDATE_EVIDENCE_PACK_GOLDENS=1`;
  atomicity (failing write, short write and failing rename leave no file, no tmp, no row:
  `evidence-pack-export-async-fs.test.ts`); the two POST-rename record-failure paths —
  injected INSERT trigger, review deleted mid-dialog — unlink the destination and throw
  `EvidencePackRecordError`; cancel → nothing; no-BOM encoding;
  recorded-hash-matches-file-bytes; ready-review export; real offline guard across every
  test) + export legs in `evidence-reviews-ipc.test.ts` (cancel; both
  post-rename failures surface their LOCALIZED distinct copy — `exportNotRecorded` with the
  file removed, `exportFileNotRecorded` with the file kept unrecorded — with no row and no
  audit event; malformed/unknown ids → null without opening the dialog; hostile options →
  resolved defaults persisted; runtime tripwire) and `audit-ipc.test.ts` (a ready review
  exported over the wire to a path-sentinel destination; event = `{reviewId, format}`
  exactly) + `tests/renderer/ReviewExport.test.tsx` ×9 (panel
  defaults, payload shape, history merge, cancel/failure, flush-before-export ordering,
  flush-FAILURE refusal, ready-review export, hash display + full-hash copy;
  `exportEvidencePack` in the stub sets under the structural no-call tripwire).

**Phase 4 — freshness engine, Outdated lifecycle, source-in-context (as built):**

✅ **Types (`shared/types.ts`, all ADDITIVE):** `EvidenceSourceFreshnessState`
  ('unchanged'|'changed'|'missing'|'unverifiable'), `EvidenceSourceFreshness {key, state}`,
  `EvidenceFreshnessComparison` ('unchanged'|'changed'|'unverifiable'),
  `EvidenceReviewFreshness` widened with OPTIONAL `answerState`, `coverageState`,
  `sources[]`, `acknowledgedAt` (the P1 `{reviewId, outdated}` shape stays valid on the
  wire), and `EvidenceSourceContext` (the D-5 result: title, availability, `hashState`
  'match'|'mismatch'|'unknown', persisted `snippet`, `located` + bounded
  `before`/`match`/`after`, page/section).
✅ **Freshness engine (`main/services/evidence-pack/freshness.ts`):**
  `computeEvidenceReviewFreshness(db, reviewId)` — STORED-fact comparison only (spec §21.2:
  the stored `documents.sha256` is the basis; NO re-hashing, NO file I/O — pinned
  structurally by tests whose documents have no files at all). Verdicts: resolved+row+both
  hashes → unchanged/changed; resolved+row-gone → missing; unresolved identity OR absent
  hash → 'unverifiable' (**never 'changed'** — binding). `outdated` = POSITIVE drift only:
  answer text ≠ snapshot ∨ coverage semantic fields ≠ snapshot ∨ ≥1 source 'changed'.
  **Deletion does NOT flip outdated** (spec §25.2/§28.7 letter: unavailability warning, not
  an overlay; §28.6's acknowledge gate is reserved for CHANGED content). Coverage compare =
  fixed semantic projection (mode/counts/treeStatus/treeLevels/tier/truncated/
  unparsedChunks/fullyChunked, and since #643 `labelledExcerpts` when it is set) — `nodeIds` +
  unknown extras excluded (plumbing, not claims). `labelledExcerpts` canonicalizes only when
  `true`: unset it is omitted, so every coverage stored before the field existed digests to the
  same bytes and no acknowledgement lapsed (the AUD-19 pin still holds, now with the field set false).
  **That projection is a stored-data contract, and it is exhaustiveness-constrained (AUD-19).**
  Its canonical string is digested into the persisted fingerprint below, so changing *which*
  `CoverageInfo` fields it covers — or their order — lapses EVERY acknowledgement already
  stored in every workspace (signed-off reviews silently re-close the export gate). The
  projection literal therefore `satisfies Record<keyof CoverageInfo, unknown>`: a coverage
  field added to `shared/types.ts` and not listed is a COMPILE error, never a field silently
  dropped from drift detection (which would let an export proceed with no outdated banner and
  no acknowledge gate). Deliberately-excluded plumbing is listed with `undefined` — present
  for the constraint, omitted by `JSON.stringify`, so the emitted bytes are unchanged. An
  integration test pins both the exact fingerprint bytes and the field-set parity.
  `acknowledgeEvidenceReviewFreshness(db, reviewId)` writes `freshness_ack_json`
  `{acknowledgedAt, fingerprint}`; the fingerprint is the sorted canonical string of every
  non-'unchanged' fact **including the observed current value** (fix round FIX-1:
  `src:{key}=changed:{current sha}`, `answer=changed:{digest(current text)}`,
  `coverage=changed:{digest(canonical current)}`; missing/unverifiable stay state
  literals — no value exists), so ANY later drift change lapses the acknowledge — incl. a
  RE-change of an already-changed fact (sha ff→ee after acknowledging aa→ff), a second
  answer edit, changed→recovered→changed-again (no stale-ack resurrection), and a NEW
  deletion (adds a fact). Hashes only, inside the encrypted row. Also exports
  `compareStoredHashes` (the ack parser is module-private).
✅ **Read overlay (IPC boundary):** `evidence:get` + `evidence:summariesForConversation` responses
  carry the REAL computed `outdated` (the chat chip + a fresh open render truthfully);
  SERVICE-level reads and every write-path return (`update`/`markReady`/`reopen`/`create`)
  keep the constant-false overlay — the renderer's freshness UI reads the store's refresh
  result exclusively, never a write-return's flag.
✅ **Export pipeline (P4 change, spec §20.1):** `exportEvidencePackToFile` now EXECUTES the
  refresh step — computes the verdict up front, REFUSES an outdated review whose drift is
  unacknowledged (`EvidencePackOutdatedError` → localized
  `main.evidenceReviews.exportOutdated`, thrown BEFORE any dialog/file work), and INJECTS
  the verdict into `buildEvidencePackModel(detail, options, meta, freshness?)` (4th
  OPTIONAL param — the model stays pure; the goldens run the real export pipeline, so their verdicts come from the seeded workspace). Pack rendering:
  cover outdated warning + acknowledge stamp (§21.3 "prominent snapshot warning"),
  coverage-section mismatch records (`packExport.coverage.answerChangedNow`/
  `coverageChangedNow`/`sourcesChangedNow`/`sourcesMissingNow` — missing counts NEW
  deletions only) + `freshnessChecked` note (the P3 fixed `freshnessNote` is the pure
  model's no-verdict branch, reachable only by direct model/render callers such as tests; every
  exported pack carries `freshnessChecked`), per-card §15.4/§15.5 warnings, and the §16.1.7 source
  register column becomes **Availability at export** (available / changed-since-review /
  missing / cannot-verify from `EvidencePackSource.currentState`). A deleted source NEVER
  blocks export (§28.7). Model additions: `EvidencePackFreshness` + `outdated` overridden
  by the injected verdict + `EvidencePackSource.currentState` (null = no verdict, P3 shape).
✅ **Source-in-context (`main/services/evidence-pack/source-context.ts`, D-5):**
  `getEvidenceSourceContext(db, reviewId, sourceKey)` — see the IPC table row for the full
  resolution ladder + security posture. The context window is 1200 stored-text characters per
  side (`CONTEXT_WINDOW_CHARS`, module-private).
✅ **Renderer:** store (`reviewSession.ts`) gains `freshness` state +
  `refreshReviewFreshness()` (module-internal; fired automatically after every successful
  open — fire-and-forget, `openToken`-guarded; a failed check leaves the last honest state) +
  `acknowledgeReviewFreshness()`. ReviewScreen: Outdated banner (drift facts + §21.3
  options + acknowledge action / acknowledged stamp; role=status) + an ADDITIONAL
  `⚠ Outdated` chip (Draft/Ready never replaced); EvidencePane cards gain freshness badges
  (changed / NEWLY-missing / resolved-cannot-verify; unresolved keeps only its identity
  badge) + **Open source in context** (resolved sources only) → `SourceContextModal`
  (highlighted excerpt + hash-state line + stored-text note). ReviewSummaryView: at-open
  changed/missing-now counts + the §28.6 export gate (button disabled + hint + inline
  acknowledge while outdated-unacknowledged; main refuses too). MessageActions/Transcript:
  the entry chip row gains `⚠ Outdated` when the summary's computed overlay says so.
✅ **i18n:** +9 `review.outdated.*`, +3 `review.source.*` freshness badges, +11
  `review.sourceContext.*`, +4 `review.summary.sources{Changed,Missing}Now.*`,
  `review.status.outdated`, +13 `packExport.*` freshness keys,
  `main.evidenceReviews.exportOutdated` — EN+DE (DE draft register at P4 close; the
  native pass landed in P5 — design-guidelines §11.13 — and removed the draft flags).
✅ **Phase-4 tests:** `tests/integration/evidence-freshness.test.ts` ×31 (engine verdicts
  incl. unresolved-never-changed under mutation AND deletion of same-titled docs,
  hash-absent unverifiable, answer/coverage drift, reserialized-coverage false-positive
  pin, ready-not-erased; acknowledge persist/no-op/lapse-on-new-drift/malformed-record/
  lifecycle-stamps-untouched + the FIX-1 value-bearing-fingerprint legs (re-change lapse,
  second answer edit, changed→recovered→changed-again no-resurrect, canonical stored
  shape); the export gate's two other proofs live in `evidence-pack-export.test.ts`
  (refused before any dialog or print: "outdated-unacknowledged refuses BEFORE any dialog
  or print work — the P4 order holds for PDF"; the §28.6 pack recording: the
  `outdated-acknowledged` golden) + §28.7 deleted-source export + MIXED changed+deleted
  drift end-to-end incl. new-deletion-lapses-acknowledge; IPC legs for the new channels +
  real read overlay + the LOCALIZED outdated-export rejection over the wire (FIX-6: no row,
  no audit event); source-context located/mismatch/stale-chunk-id/
  foreign-chunk-id-leak-guard/missing/not-located/truncated-snippet — all
  under the REAL offline guard, with NO document files on disk anywhere) + the 6th GOLDEN
  `outdated-acknowledged` (+ regenerated 5 — freshness note + at-export column) + P4
  describe blocks in `evidence-pack-html.test.ts` ×5, `ReviewScreen.test.tsx` ×10 (refresh
  ON OPEN, banner/chip/badges, banner names newly-missing facts, acknowledge flow,
  missing-without-banner, unresolved-badge-only, resolved-cannot-verify badge,
  creation-missing keeps only its creation badge, context modal ×2), `ReviewExport.test.tsx`
  ×3 (export gate), `reviewSession.test.ts` ×5 (refresh-on-open, no-refresh-on-failed-open,
  openToken purge guard, acknowledge merge/failure), `ReviewEntryPoints.test.tsx` (Outdated
  chip joins Ready), `GermanSmoke` (outdated overlay DE). Review renderer test files
  (incl. `lockPurge.test.ts`'s review leg) stub the refresh structurally via
  `stubReviewApi` (`tests/helpers/evidenceReview.ts`).
✅ **Phase-6 tests (PDF):** `tests/unit/evidence-pack-print-pdf.test.ts` ×9, ×12 since #563,
  ×10 since the 2026-11 test audit (the served-once and two-print rows were duplicates of
  `app-protocol.test.ts` and `evidence-pack-export-concurrent.test.ts`; fake electron: the
  D-1 option literals + footer no-@font-face/escaping pins, preload-free sandboxed posture
  + deny-all navigation, teardown on success/print-failure/load-failure/
  app-quit-mid-print/step-timeout — runs everywhere incl. CI) + `evidence-pack-export.
  test.ts` P6 describe ×6, ×5 since the 2026-11 test audit (seam contract: verbatim html +
  the per-export `${dest}.<packId token>.print.tmp.html` (since #563: `{packId}` only, and
  nothing but the PDF beside the destination) + the PDF self-description line;
  extension-override both directions incl. the format line following the EFFECTIVE
  format; cancel-under-PDF ⇒ no print/no file/no row;
  killed-print ⇒ no file/no siblings/no row; outdated-refusal BEFORE dialog AND print) +
  the post-rename unlink on PDF, now the `FIX-1b (pdf)` row of the atomicity describe +
  helpers +3 new (Buffer atomic write, both format resolvers; the pre-existing
  `suggestedPackFileName` test extended for the format param) +
  `evidence-pack-html.test.ts` +1 (format-line branch: PDF wording on
  cover AND integrity, byte-level one-line-swap equivalence pin) +
  `evidence-reviews-ipc.test.ts` ×2 (dialog
  filter list both-formats/requested-first through the REAL handler + REAL harness on a
  fake BrowserWindow; audit `{reviewId, format:'pdf'}`; malformed format → html-first) +
  `ReviewExport.test.tsx` +1 (PDF sends `format:'pdf'`; the defaults test now pins the
  radio: HTML checked) + `window-security.test.ts` +1 (print window preload-free) +
  **`evidence-pack-pdf-smoke.test.ts` ×11 — REAL Electron** (spawns the installed binary
  on an esbuild bundle of the REAL harness; SKIPS where the binary/display is absent —
  CI never installs Electron — and always runs on the Windows dev box): EN+DE golden
  prints verified with pdfjs — page count, CURRENT-catalog sentinels (DE umlauts/ß),
  pack-id + `1/{totalPages}` footer, outline depth EXACTLY 3 with catalog section titles,
  `/MarkInfo Marked` (tagged) true, kill-after-load rejection with no output, and every
  Chromium request a `hilbertraum://print/<token>` page (#563), one per print, with the REAL
  offline guard silent across the run.

### Image understanding (vision) — wave #117–#124 additions (2026-08-09)

The vision DTOs live in `shared/types.ts` ("Image understanding" block); the full design is
`architecture.md` "Image understanding — design record". Contract changes from the 2026-08-09
images wave (issues #117–#124):

- **`VisionErrorCode` WIDENED (additive)** with `'timedOut'` (the per-request timeout fired —
  remedy: retry / smaller image), `'contextExceeded'` (the sidecar's 4096-token context
  overflowed — remedy: shorter question / fresh analysis), and `'emptyQuestion'` (blank
  question — an input problem, replacing the misleading `'emptyResponse'` reuse for that
  case). Skew-safe by contract: renderers MUST keep an unknown-code fallback (`AnswerThread`'s
  `ERR_KEY` lookup falls back to the `runtimeFailed` copy), so main may add codes without a
  lockstep renderer change.
- **`ImageAnalyzeRequest` persistence fields are CLAMPED main-side** (#120 item 2): `name` is
  truncated to 255 chars, `width`/`height` are coerced to finite positive integers (≤ 1e6) or
  null, and a `sessionId` that names no existing session row is treated as absent (a new
  session is created) instead of trusted for the append.
- **New IPC `images:clearSessions`** (#122): bulk "clear image history" — transactional row
  deletes (turns cascade), best-effort post-commit shreds of every stored image, preserving
  the REL-5 row-first/shred-after ordering. `requireUnlocked`-gated like its siblings.
  Resolves with the number of sessions removed. `ImageSessionSummary.sizeBytes` (already
  shipped) now backs the per-entry size + total the history UI shows.
- **`DriveStatus` WIDENED (additive)** with `imagesBytes: number | null` (#122): the on-disk
  footprint of `workspace/images/` (sum of stored file sizes, `.enc` overhead included), `0`
  when empty/absent, `null` when unreadable. Surfaced in the Diagnostics "System" card beside
  free space — runaway image-history growth threatens the lock path's re-encrypt free-space
  need, so it must be visible where storage is reported.

### Post-Phase-38 renderer bridge surfaces — backfill (2026-08-09, #138)

Coverage above effectively stopped at Phase 38 + EP-1 + the #80/#107–110/#117–124 bullets;
the surfaces below shipped without landing here. Each entry states the bridge contract
(method names + owning types in `shared/types.ts`) and points at the living design record
that carries the full story — the record stays authoritative for behavior; THIS list is the
charter-required index so a contributor consulting the declared source of truth sees the
whole renderer-visible surface.

- **Engine (llama.cpp/whisper.cpp sidecar) downloader** — `getEngineStatus(): Promise<EngineStatus>`
  (`installed`/`available`/`version`/`backend`/`missingFamilies`), `downloadEngine(request?: EngineDownloadRequest): Promise<EngineDownloadJob>`,
  `getEngineJob(jobId)`, `cancelEngineDownload(jobId)` (a UI caller since #144; `verifying`/
  `extracting` are cancellable states — F-33). `EngineDownloadJob` =
  `{ jobId, status: queued|downloading|verifying|extracting|done|failed|cancelled, receivedBytes,
  totalBytes|null, unverified, binaryPath|null, error|null }`. This doc is the living home of
  these two types (previously only `docs/packaging.md` + the frozen build-log described them);
  gating (policy ∧ setting) mirrors the model downloader (Phase 18 above).
  **#339 P8-1 additions (the `kiwix_tools` family contract; the family contract only — no IPC
  change):** `shared/runtime-sources.ts` `RuntimeSources` gains `optional?: boolean` (declarative;
  the code-side `SidecarFamilySpec.optional` in `services/assets.ts` is load-bearing — a
  user-writable drive yaml cannot promote an optional family into the default install) and
  `executables?: string[]` (base names; `[0]` is the primary binary; a family absent this key
  ships the single binary its spec names, the llama/whisper shape); `RuntimeBuild` gains
  `runtimeFiles?: string[]` (per build — non-executable files the executables need, e.g. the
  Windows ICU DLLs); `RuntimeSourcesResult` gains `families?: Partial<Record<RuntimeFamily,
  RuntimeSources>>` (a keyed map covering every family; `sources`/`whisper` stay as aliases into
  the same objects — no existing reader moves). `EngineStatus` gains `missingOptionalFamilies?:
  string[]` (additive/optional; an optional family with a host build but no binary — never folded
  into `installed` or `missingFamilies`, and never fetched by the argument-less `downloadEngine`).
  The install marker's `binaries` map (unchanged shape, `Record<string, string>`) now holds one
  entry per declared file for a multi-file family — every executable plus every `runtimeFiles`
  entry, hashed all-or-nothing. *Since #998 (`architecture.md` "In-app engine updates" §7) every
  writer records EVERY file of the copy, the declared ones first, never the marker or a nested
  `cpu`, `cpu.new` or `cpu.old`; same shape, so a reader that looks up its own keys is unaffected.*
  *Since #1012 the pre-spawn verifier reads EVERY key too (a nested net folder's keys excepted, that copy's
  own; `NESTED_NET_FOLDERS` in `assets.ts` is the one list): a key whose file differs blocks the spawn, a
  key whose file is gone is `missing` (the program or a library: `.dll`, `.so`, `.so.N`, `.dylib`) or
  `missing-other` (any other file), a key whose file cannot be read is `unreadable`, and a key that
  leaves the copy's folder (`recordedFilePath`) is refused. Only `ok`, `mismatch`, `skip-*` (and, code review round 7, the knowledge-pack tools' hashed `missing-other`) are
  cached for the session. Same shape; a marker that records the program alone checks the program alone.*
  **#1028 — how every reader reads the marker, and what every later writer keeps (2026-11-23).** One
  reading, `readRuntimeMarkerState` (`assets.ts`), for every reader in the app; the `fetch-runtime` twins
  (`$ReadInstallMarker` in the `.ps1`, `marker_readable` in the `.sh`, each a small RFC 8259 reader since review
  round 2, neither `ConvertFrom-Json` nor `sed`) mirror it and, on a doubt, say "damaged" (a needless download); they
  read at most 64 KiB, and the `.sh` reader runs under `LC_ALL=C` (final review). The marker at a copy's
  `.hilbertraum-runtime.json` is one of four things:
  - **absent** — ENOENT or ENOTDIR: a bundle placed by hand, or a drive older than the marker;
  - **unreadable** — there, but the `stat` or the read failed just now (an antivirus hold, a denied read);
  - **damaged** — there, but no marker: a non-regular file at the path; more than 1 MiB; text that is not
    JSON; JSON that is not an object; `version`, `backend`, `os` or `arch` missing or not a string; or a
    `binaries` that is not a plain object whose every value is a SHA-256 (64 hex digits, either case);
  - **a marker** — anything else. One leading UTF-8 byte-order mark is read past. **Top-level fields the
    reader does not know are ignored, whatever they hold.** `binaries: {}` is a hash-less marker.

  What each reader makes of it: the pre-spawn check walks from the program's folder to the one above
  and stops at the first marker file that is not absent — `unreadable` is its own verdict, damaged is the
  new `BinaryVerifyResult` **`marker-damaged`** (never cached; the engines refuse it as `'files-damaged'`,
  the same `EngineProblem` and "Install again" offer as #1012, so no new channel or shape; the
  knowledge-pack tools refuse it with their `files` kind). A map that records files of the copy but not
  the program asked about is `marker-damaged` as well (`fault: 'program-unrecorded'`); since app-update
  T3.12's fix round so is any non-empty map in the program's own folder without it. **At the pre-spawn
  check a read error is judged by its code** (T3.12's fix rounds): of the marker itself, `EIO` →
  `marker-damaged` (`fault: 'drive-read-failed'`) and a name the OS refuses (`ERR_INVALID_ARG_VALUE`,
  `ENAMETOOLONG`, `ELOOP`, `EINVAL`) → `marker-damaged` (`'name-refused'`), while a hold (`EBUSY`, `EPERM`,
  `EACCES`, `EAGAIN`, `EMFILE`, `ENFILE`) or an unknown code stays `unreadable`; of a recorded file, `EIO`
  counts as the file gone, by what it is (`missing` or `missing-other`), and a refused name is
  `marker-damaged`. `readRuntimeMarkerState` itself still answers `unreadable` with the code, for its
  other callers. The fault words in the log line are `program-unrecorded`, `name-refused`,
  `drive-read-failed` and `readRuntimeMarkerState`'s own. A check that throws ends as `unreadable` and
  leaves the cache; the GPU probe then answers `null`. The version
  relation, the install skip, the status, Diagnostics and the swap's "complete" check read every state but
  a marker as "no marker" (`readRuntimeMarker` → `null`: relation `unknown`, never updated). The sell gate
  fails a damaged or unreadable marker with its own line, and only an absent one lets an optional family
  count as absent. No reader writes anything new to the drive: an older build reads the same files.
  **Frozen for every later writer** (release 1 reads markers this way for life, the in-field update plan's
  F-24; what release 1 does with a marker that breaks a rule, as built, is the last item):
  - `binaries` stays a map from the file's path relative to the copy (`markerBinaryKey`: `/` separators)
    to that file's **lower-case SHA-256 in hex**, and it records every file of the copy, the program
    first. A value never becomes an object, a list or another digest;
  - (app-update F-24, Δ-61, T3.12's reviews) **every key names a regular file of the copy** (never a
    folder or another non-file); a main marker records **no file under `cpu/`, `cpu.new/` or
    `cpu.old/`**, for every family (a nested net has its own marker); the program is recorded under
    **exactly the name release 1 resolves** (lower case, `llama-server.exe` on Windows), and every
    key is spelled as the archive spells it (names are compared byte for byte, also on a file system
    that ignores case);
  - **anything new goes into a new top-level field** (an engine signature, G-28; a second digest): never
    inside `binaries`, and never a new meaning for `version`, `backend`, `os` or `arch`, which stay strings
    (`version` keeps the upstream tag shapes, F-24);
  - the file stays **under 64 KiB, or release 1's scripts re-download it** (final review: the app reads markers
    up to 1 MiB, but both `fetch-runtime` twins refuse a larger one at once, since the `.sh` reader is plain bash and
    slow on a large text; today's markers are about 5 KB for 52 files);
  - the file stays one line of UTF-8 JSON without a byte-order mark and without blanks between its tokens,
    with no `{`, `}`, `"`, `,` or `\` inside a key or a value, and **no key named `version`,
    `backend`, `os`, `arch` or `binaries` anywhere but the top level** (review round 2, L-2; code review CR-4).
    Both twins read the whole object with a JSON reader of their own and judge only the top-level fields, and
    the `.sh` skip decision takes the version and backend from that reader (CR-4), so a nested one is no
    problem for them. The `.sh` twin still finds the recorded names and hashes with `sed`, on one line at a
    time: the hash of a required file (`--commercial`) is the 64-hex value after that file's name in the
    last `"binaries":{` of the line that reaches the name before a `}` (so a nested map after the top-level
    one that records no SHA-256 for the file leaves the top-level hash found), and the recorded names (the
    #998 check that every recorded file is there) come from the last `"binaries":{…}` of the line, split at
    its commas. The builders' native pre-flight (`build-commercial-drive.{sh,ps1}`; the update plan's P3
    left it as it is) still takes the last `"version"` and `"backend"` on the line, so it may report a
    mismatch the canonical gate does not.
  - **What release 1 does with a marker that breaks one of these rules** (as built, frozen in the update plan's
    golden markers, `tests/fixtures/readers/f24-markers/`, T2.10). A marker the app reads as damaged (a value
    that is no SHA-256, a field that is no string, a file over 1 MiB) stops the engine at a start with the
    reinstall offer, and both twins fetch it again on every run. For the rest:
    - over 64 KiB (and up to 1 MiB): the app reads it; both twins fetch the engine again on every run;
    - a byte-order mark in front: every reader reads past it (the twins skip the copy as installed);
    - blanks or line breaks between tokens: every reader but one reads it; the `.sh` twin with `--commercial`
      finds no recorded hash (its lookup reads one line) and fetches the engine again on every run, while it
      skips the copy in default mode and the `.ps1` twin skips it in both;
    - a `{`, `}`, `,`, `\` or escaped `"` inside a string before or after the map: no reader changes its verdict;
    - a `,` inside a recorded name: the app and the `.ps1` twin read the name; the `.sh` twin splits it, so it
      never looks for that file. With the file there nothing changes; with the file gone the `.ps1` twin fetches
      the engine again, the app refuses the copy at its start (`missing`), and the `.sh` twin skips it as
      installed;
    - a `binaries` map nested in a later field (after the top-level one): the twins skip the copy in both modes;
      the `.sh` twin takes the recorded names from the nested map, so a file the top-level map records that is
      gone goes unnoticed by it (skipped), where the `.ps1` twin fetches the engine again and the app refuses
      the copy at its start (`missing`);
    - an empty `binaries` map, or none: tolerated at a start (a hash-less marker); the twins skip the copy, and
      fetch it again only with `--commercial`;
    - a map that does not record the program: refused at a start (`marker-damaged`); the twins skip the copy,
      and fetch it again only with `--commercial`.
    In every case the app's start check reads the top-level map. Only the damaged cases and the size cap make
    both scripts fetch the engine again on every run, and the `.sh` twin's two blind spots (a comma in a
    name, a nested map) leave a gone file to the app's start check.

  `CommercialGateOptions` (the sell-gate options object) gains
  `families?: Partial<Record<RuntimeFamily, RuntimeSources | null>>` for families beyond the two
  grandfathered positional params (`platforms`, `appVersion`); the gate's `checks` record gains
  `optionalRuntimesConsistent: boolean` (an optional family is either fully provisioned — every
  declared file present, hashed and matching — or entirely absent; never folded into
  `runtimeCurrent`/`runtimeHashed`).
  **#729 addition (no IPC change):** `SidecarFamilySpec` gains `neverInstalled?: readonly string[]` (base
  names, code-side; the llama family's `['llama-connect']`), and `RuntimeDownloadPlan` gains `excludedPaths:
  string[]` (absolute, resolved inside the extract dir). A `neverInstalled` name is removed after the flatten
  (a dangling link too), is never one of the required executables or the marker's `binaries` map, and wins over a
  yaml `executables` entry of the same name, compared without case. A yaml `runtime_files` entry naming it makes
  the install fail closed (removed, then missing), so a yaml can never bring it back. The `fetch-runtime` twins
  carry the same list (`script-drift.test.ts`) and also remove it on a re-run that finds the install current.
  `findNeverInstalledFiles(dir, bases, skipDirs)` (`assets.ts`) is the sell gate's recursive, case-insensitive
  search: `assertCommercialDrive` fails `runtimeCurrent` for a Kit that holds one anywhere under an install dir.
  **#339 P8-2 additions (the consent step; the channel is unchanged, its PAYLOAD is new):**
  `downloadEngine` takes an OPTIONAL `EngineDownloadRequest = { families?: string[] }`. Absent
  (the preload sends NO payload — pinned by `preload-engine.test.ts`) = the default install,
  required families only. `{ families: ['kiwix_tools'] }` is the ONLY way the optional family is
  ever fetched; the main handler validates the payload against the code's family names
  (`parseEngineDownloadRequest` — an unknown name, an empty list, a duplicate or a non-object
  rejects with `main.engine.badRequest`) and passes `kiwixToolsActive` from the per-family
  sidecar PID registry (P8-1 R-e), so the install is refused while a pack is being served.
  **#532 additions (the damaged-files repair; same channels, all additive/optional):**
  `EngineDownloadRequest` gains `reinstall?: boolean`: install the named families although they
  are present and current by their marker. It needs an explicit `families` list of REQUIRED
  families and a real boolean (else `main.engine.badRequest`), and main admits it only for
  families holding a `'files-damaged'` verdict this session (else `main.engine.nothingToRepair`).
  Since #678 (`architecture.md` "Engine load failures" §11) that verdict must not be `afterInstall`
  (#1026, §16 there: unless its `exit` is `'not started'`), the rule the screen already offered by, and the job replaces the builds the verdict names: the
  main build, the chat engine's `cpu/` net, or both. The request and job shapes are unchanged.
  `EngineStatus` gains `reinstallableFamilies?: string[]` (required families with a host build
  whose binary IS on the drive). `EngineDownloadJob` gains `families?: string[]` (what the job
  installs; absent on the synthetic unknown-job answer) and `reinstall?: boolean`, so a screen
  attributes progress to the surface that started the job. The chat-runtime guard
  (`chatRuntimeActive`) no longer counts a model answering on the demo runtime.
  **#516 additions (engine updates; same channels, additive/optional — `architecture.md` "In-app
  engine updates"):** `EngineStatus` gains `engineVersions?: EngineVersionInfo[]` — per family on
  the drive with a host build: `{ family, optional, installed: string|null, installedBackend:
  string|null, pinned, pinnedBackend, relation: 'current'|'older'|'newer'|'unknown', cpuNet?:
  { installed, pinned, relation } }`; `pinned` comes from the app's own `runtime-sources.yaml`,
  never the drive's (#842). `EngineDownloadRequest` gains `update?: boolean` (explicit
  REQUIRED `families`, never with `reinstall`; only `older` installs and an older `cpu/` net are
  replaced, else `main.engine.nothingToUpdate`; refused while work runs, `main.engine.updateBusy`),
  and `EngineDownloadJob` gains `update?: boolean`. **Behaviour change:** the argument-less
  `downloadEngine()` now installs MISSING required families only — it used to re-install every
  family not current by its marker. `older` compares versions only (the pin in another backend is
  `current`). `AppContext` gains the internal `ingestionActive?: () => boolean` (the docs IPC's
  `processing` set, plus the internal `articleSavesActive`). No new channel, no schema change.
  **#339 P8-4 additions (the corresponding-source bundle; declarative pin + a sell-gate check —
  no IPC, no preload):** `model-manifests/runtime-sources.yaml` gains a `source_bundle:` key
  under `kiwix_tools:` (dir + a `files:` list, `recipe_url`, optional `recipe_commit`) —
  `shared/runtime-sources.ts` types it as `RuntimeSourceFile { component, version, license, name,
  sha256, sizeBytes?, url }` and `RuntimeSourceBundle { dir, files, recipeUrl?, recipeCommit? }`,
  with `RuntimeSources.sourceBundle?: RuntimeSourceBundle`. Additive/forward-compatible: an app
  built before P8-4 ignores the unknown key. Unlike `builds[].sha256`, every `files[].sha256` MUST
  be a real digest — a placeholder cannot discharge a corresponding-source duty, so the validator
  refuses one. `CommercialAssertion`'s `checks` record gains `kiwixSourceBundle: boolean`
  (fail-closed and marker-independent: true when no `kiwix_tools` binary is on the drive OR the
  bundle is complete and hash-matching; false only with a recorded problem — a hand-placed,
  marker-less binary still triggers the check).
  `EngineStatus` gains `optionalFamilies?: EngineOptionalFamily[]` = `{ family, version,
  sizeBytes: number | null, url, license, installed }` — what the dialog states, read from the
  pinned yaml (`version`, `url`, the new per-build `size_bytes`, validated as a positive
  integer, `RuntimeBuild.sizeBytes?`) and from the CODE-side `SidecarFamilySpec.license`
  (`GPL-3.0-or-later` for kiwix_tools) — never from copy or from the drive's user-writable yaml.
  After a job that installed `kiwix_tools` completes, the main side runs ONE background
  `ZimService.reconcile` (the searchability key carries the tools fingerprint, D-Z11/D-Z15) and
  the panel learns the result through `packs:changed`; the network gate is unchanged
  (`policy.network.allowModelDownloads ∧ allowNetwork`). **P8-1 shipped no IPC channel** (the
  count stays 145) and **no preload change** — `missingOptionalFamilies` and the gate additions ride the existing
  `engineStatus` payload / the existing assert-tool call, unread by the renderer until the
  consent step (#339 P8-2).
  **#843 additions (the engine's confirmation; one new channel, additive):** `getEnginePlan(request?:
  EngineDownloadRequest): Promise<EngineDownloadPreview>` (`engine:plan`, read-only; the preload sends
  NO payload for the argument-less call, as `downloadEngine` does). The handler validates the request
  exactly like `engine:download` (`parseEngineDownloadRequest`, then `main.engine.nothingToRepair` for a
  reinstall without a damaged-files verdict) and answers from `previewEngineDownload` = the step
  selection `EngineDownloadManager.start()` runs (`planEngineSteps`), with the same bundled pins and,
  for a reinstall, the same refused builds — or throws the selection refusal `start()` would at that
  moment (`nothingToUpdate`, `alreadyInstalled`, `noHostBuild`, …). The gates, the one-job check, the
  engine-in-use refusals (`main.engine.runtimeRunning` and its twins) and the update's
  `main.engine.updateBusy` are not part of it; `start()` and the update handler check them after
  Confirm (and plan again). `EngineDownloadPreview = { kind:
  'install'|'update'|'reinstall', items: EngineDownloadPreviewItem[], totalBytes: number|null }`, with
  `EngineDownloadPreviewItem = { family, version, installed: string|null, backend, os, arch, safetyNet,
  url, sizeBytes: number|null, license, bundledLicense: string|null, licenseUrl: string|null }`.
  `license`, `bundledLicense` (per OS) and `licenseUrl` (`<repo>/blob/<version>/LICENSE`, only for a
  plain tag) come from the code-side `SidecarFamilySpec` (new optional `bundledLicenses`,
  `licenseRepo`; `license` is now set for the two required families too), `sizeBytes` from the pin's
  `size_bytes`, which every committed llama.cpp and whisper.cpp build now carries. The renderer sends
  Confirm's request unchanged to `engine:download`: main keeps no consent token.
  **#986 additions (the staged engine swap; no IPC, no preload, no schema change; `architecture.md` "In-app
  engine updates" §6):** `EngineJobEndReason` (`runtime-download.ts`) gains `noSpace` and `filesInUse`, and
  `EngineJobEnd` gains `space?: EngineSpaceShortfall = { neededBytes, freeBytes }` (set for `noSpace`); the
  job's `error` is `main.engine.notEnoughSpace` (`{needed}`, `{free}`, the model downloader's unit rules) or
  `main.engine.filesInUse` (new keys, all ten catalogs). **Behaviour change:** a cancel is honoured until the
  swap's first rename, even after the extraction (it used to finish the install, #516), and arrives too late
  after it; a failed step leaves the installed copy as it was (it used to leave none, #752). New exports:
  `assets.ts` `EngineSwapDirs { live, staging, previous }` + `engineSwapDirs(rootPath, extractTo)` (the exact
  `<live>.new` / `<live>.old` siblings, contained by `resolveWithinRoot`; refuses an install folder that is
  the drive root), `planInFolder(plan, dir)` (the plan rebased, same marker keys), `engineFolderComplete(plan,
  dir?)` (the marker parses AND every file its `binaries` map records is present; the plan's required files
  only for a marker without the map, review round 2); `InstallStep.cpuNet?` (a main build's net plan, which a
  job recovers, guards and carries whatever it installs); `runtime-download.ts` `stageEngineInstall(plan,
  stagingDir, { extract?, signal?, log? })` (extract + checks + hashes + flush + marker inside `stagingDir`;
  the app-update plan's W-30 install reuses it), `engineFolderDeletesSettled()`, `recoverEngineSwaps(rootPath,
  manifestsDir, { platform?, arch?, log?, warn? })` (called in `index.ts` before any engine is resolved,
  what it could not do through `warn`; every engine job runs the same rule on its folders before phase 1;
  never throws); `fs-retry.ts` `renameWithRetry(from, to, platform?)` + `renameMayClear(err, platform?)` +
  `RENAME_RETRY_BUDGET_MS` (12 s of waits, EPERM/EACCES/EBUSY on Windows only) + `removeRetry(platform?)`
  (`rm`'s `maxRetries`/`retryDelay` within the same budget, Windows only); phase 2 installs a family's
  `cpu/` net before its main build; `archive-size.ts`
  `extractedArchiveBytes(path, clusterBytes)` (zip central directory or tar.gz ustar headers, each file
  rounded to the unit; null for anything it cannot size, Zip64 included). `assertCommercialDrive` fails
  `runtimeCurrent` (or `optionalRuntimesConsistent`) for a leftover `<extract_to>.new` / `.old` beside a
  pinned build, and the Kit gate scripts' pre-flight says so too.
  **#998 / #999 / #1000 additions (no IPC, no preload, no schema, no copy change; `architecture.md` "In-app
  engine updates" §7):** the marker's `binaries` records every file of the copy (above). `runtime-download.ts`:
  `makeTarExtractor({ spawn?, graceMs?, goneBoundMs? })` builds the default extractor (`extractWithTar =
  makeTarExtractor()`), whose promise settles only once its tar child has exited (or 10 s after SIGKILL,
  logged); `ExtractFn` gains an optional fourth parameter `log`; `ExtractSpawn`, `TarExtractorOptions`.
  `StartEngineDownloadOptions.beforeReplace` is now awaited after every copy is staged, with the spawn gate
  held. **Behaviour change:** a job stages every step (unpacked, member-checked, hashed, flushed, marked in
  `<live>.new`) before it holds the spawn gate or calls `beforeReplace`, so a download or stage that fails or
  is cancelled never pauses anything and replaces nothing; the deletes of every copy it staged and did not swap
  in are queued in a `finally`; a stage whose archive lists a member the copy lacks fails `incomplete`
  (`main.engine.extractFailed`); the pre-swap check reads the staged marker's keys. `assets.ts`
  `flushToDeviceAsync(path)` (`FileHandle.sync()`, best-effort). `archive-size.ts` `archiveMembers(path)` (every
  non-folder member name as written, links included; null for an unreadable, Zip64 or non-ASCII listing).
  `assertCommercialDrive` fails `runtimeHashed` (or `optionalRuntimesConsistent`) for a further key a marker
  records that is missing, modified or outside its folder; a marker that records only the required files passes
  as before. `classifyLoadFailure` reads `no CPU backend found` as `files-damaged`. **Round 1:** each family is
  all or nothing up to its swaps and the job's other families still install, with the first failure as the
  job's end; a member or required file that cannot be hashed fails the stage when the archive could be listed
  (no map only for an unlisted archive); links that are not files and macOS metadata (`archive-size.ts`
  `isMacMetadataName(path)`: `._*`, `__MACOSX/`, `.DS_Store`) are never recorded nor expected; a job awaits
  `engineFolderDeletesSettled()` before its recovery, and a staged copy it does not swap in loses its marker at
  once.
  **App-update PR-8b additions** ("The AI engine after an update" above; `app-updates.md` §6.5–§6.7): the job's
  install may go into a pin folder `runtime/<family dir>/<os>@<P>/` (`runPinFolder`, with its work folders
  `<os>@<P>.download/` and `<os>@<P>.new/`); `StartEngineDownloadOptions` gains `archiveSource` (the file way's
  chosen files in place of the download) and `pinSwitch` (`PinSwitchHooks`: the switch's busy, lock and
  still-running tests, its pause and resume, and `driveDefinitions?()`, the drive's yaml and notices after a
  pin-folder job that ended done); `engine:status` answers through `readEngineStatus` (`afterUpdate`,
  `interrupted`, the pin folder's damage); both OS `tar` children get `tarChildEnv` (F-33); `listArchiveLinks`
  takes a spawn seam (`StageEngineOptions.listSpawn`). Every program is resolved through `engineLookup`
  (`engine-pins.ts`) at each child start, helpers included.
- **In-app OCR language-file install (#410)** — its own narrow installer, NOT an engine family
  (`EngineStatus`/`EngineDownloadRequest`/the `engine:*` channels are unchanged). Four channels,
  all through `registerEngineIpc`'s guarded handler, pre-unlock like the engine ones:
  `getOcrInstallStatus(): Promise<OcrInstallStatus>` (`ocr:status`), `installOcr():
  Promise<OcrInstallJob>` (`ocr:install` — takes NO payload: the preload sends none, and main
  refuses any argument with `main.ocr.badRequest` without echoing it), `getOcrInstallJob(jobId)`
  (`ocr:getJob`), `cancelOcrInstall(jobId)` (`ocr:cancel`). Types (`shared/types.ts`):
  `OcrInstallLanguage = { lang, role, sizeBytes, installed }` (role `'language' | 'orientation'`
  since #538; installed = on the drive AND matching the pinned hash); `OcrInstallStatus = {
  available, languages: OcrInstallLanguage[], totalBytes (the not-installed languages' sizes),
  sourceHost: string | null (computed in main from the pinned URLs), license (code-side
  'Apache-2.0') }`; `OcrInstallJob = { jobId, status:
  queued|downloading|verifying|activating|done|failed|cancelled, receivedBytes, totalBytes,
  outcome: OcrRefreshOutcome | null, error: string | null }` — session-only, never persisted;
  `outcome` is set on `done`, which the job reaches only after the engine slot was refreshed.
  `OcrRefreshOutcome = 'activated' | 'restartRequired' | 'unchanged' | 'startFailed'` is what
  `refreshOcrSlot` (`main/services/compose-services.ts`) did to `AppContext.ocrEngine`, which is
  now MUTABLE (read live by every consumer, including the doc-task deps). What is installed is
  pinned in code (`OCR_PINS`: `{ lang, sha256, sizeBytes }` for `deu` + `eng`, drift-tested
  against `runtime-sources.yaml`); the yaml's `ocr:` block contributes only each pinned language's
  URL — its `dest` is ignored (always `ocr/<lang>.traineddata.gz`) and a differing `sha256` is
  refused. No schema change; `main.ingest.imageNeedsOcr` (persist-canonical) is unchanged — the
  photo row's remedy is appended at display time (`displayMapKey`, `renderer/lib/displayMap.ts`).
  Record: `architecture.md` "In-app OCR install — design record".
- **Image understanding (vision)** — `imageGetStatus(): Promise<VisionStatus>`,
  `imageChooseImage()` (opaque token + name + sizeBytes; the path stays in main, D2),
  `imageReadBytes(token)`, `imageAnalyze(req: ImageAnalyzeRequest): Promise<ImageJob>`,
  `imageGetJob`/`imageCancel`, per-job streams `onImageToken`/`onImageDone`/`onImageError`,
  history `listImageSessions`/`getImageSession`/`deleteImageSession`/`clearImageSessions`.
  Types: `VisionStatus`, `ImageJob`, `ImageSessionSummary`/`ImageSessionDetail`
  (see also the #117–#124 wave section above). Record: `architecture.md` "Image
  understanding — design record". #913 (additive, skew-safe): `VisionUnavailableReason` gained
  `'damaged'` (a vision model on the drive failed its file check: a check found a file damaged, or
  its hash is a placeholder outside developer mode) and `VisionErrorCode` gained `'modelDamaged'`
  (the job's twin, when the status changed after the screen read it). No schema change.
- **Translate view (text path)** — `translateStart(req: TranslateRequest): Promise<TranslateJob>`,
  `translateCancel(jobId)`, `getActiveTranslateJob(): Promise<TranslateJob | null>` (remount
  recovery), streams `onTranslateToken`/`onTranslateDone`/`onTranslateError`. Record:
  `architecture.md` "Translation sidecar — design record" (TG waves). #913: `TranslateErrorCode`
  gained `'modelDamaged'` (the start check refused a weight a check found damaged; additive, the
  screen keeps its unknown-code fallback).
  Wave #156–#165 additions (2026-08-09): `TranslateErrorCode` gained `'tooLong'` and
  `shared/types.ts` the `TRANSLATE_MAX_TEXT_CHARS = 200_000` paste bound (#160 BE-3);
  `AppStatus` carries the additive gates `translationAvailable: boolean` (issue #40) and
  `translationDevice?: TranslationDeviceStatus` (issue #42 reopen — the Translate screen's
  device hint; recorded here per #164 D-7a, the `dictationAvailable`/`ocrAvailable` siblings'
  precedent). #473 (2026-10-12) adds the optional `TranslationDeviceStatus.cpuCause?:
  TranslationCpuCause` (`'beside-chat' | 'chat-starting' | 'too-large'`): why the headroom gate
  put a start on the processor, absent when Settings or the session latch chose it
  (`architecture.md` GPU record §9). #671 (2026-10-13) adds the optional
  `TranslationDeviceStatus.gpuBuffers?: boolean`: did the start's load log put a buffer on a
  graphics device (`PlacementParser.gpuBufferEvidence`)? `false` (every buffer under a
  processor-side label) means it ran on the processor whatever `gpuLayers` says (a start with no
  usable device, or under `--device none`, prints `49/49 layers` too); absent when there is nothing
  to judge by. Readers go through `translationRanOnProcessor` (`shared/runtime-status.ts`;
  `architecture.md` translation record, "#671 amendment"). PR #268 (#232): `AppStatus.ocrState?: OcrState`
  (`'available' | 'probing' | 'unavailable' | 'missing'`, additive-optional, same precedent) says
  WHY `ocrAvailable` is what it is — `ocrAvailable` itself now reads the engine's execution state
  (false while a packaged build's startup execution probe runs and after any worker failure), no
  longer mere engine presence; `documents.error_message` gained one persist-canonical English
  value (`main.ingest.imageOcrUnavailable`, display-map translated) — no schema change. Doc-task
  side (#157): `cancelDocTask(jobId)` with a PRESENT id is an exact-id
  targeted cancel, running OR queued (stale-safe: a settled id no-ops, except a finished deep-index
  tree, whose cancel reaches the extract pass it chained, #689); NEW
  `listActiveDocTasks(): Promise<DocTaskStatus[]>` (`doctasks:listActive`) returns running +
  queued tasks in lane order — the file-translation reload-adoption read (`getActiveDocTask`
  keeps its running-only contract for the #38 chain-adopt).
- **Skills surface** — `listSkills`/`getSkill`/`importSkill`/`deleteSkill`/`enableSkill`/
  `disableSkill`/`getSkillReconcileStatus`, suggestion `suggestSkills(conversationId, question?)`,
  Tier-2 runs `listRunnableTools(skillInstallId, conversationId): Promise<RunnableToolSet>`
  (tools + in-scope `documentIds` — resolved at FETCH time, so the renderer re-fetches after a
  scope write or attach settle, #140), `startSkillRun(req): Promise<StartSkillRunResult>`,
  `getSkillRun`/`listSkillRuns`/`cancelSkillRun(runHandle)`/`clearSkillRun(runHandle)`
  (ids/counts-only `SkillRunState`; cancel and clear require the run handle — there is no
  cancel-all). Record: `architecture.md` Skills records (§42/§44).
- **Collections CRUD** — `listCollections(): Promise<Collection[]>`, `createCollection(name)`,
  `renameCollection`, `archiveCollection`, `deleteCollection`, membership
  `addToCollection`/`removeFromCollection`, lifecycle `setDocumentLifecycle`. Types:
  `Collection`, `DocumentScope`. Record: rag-design §13 + the document-organization record.
- **Context compaction reads** — `getConversationContextUsage(conversationId): Promise<ContextUsage>`
  (`usedTokens`/`window`), `getConversationSummary(conversationId): Promise<ConversationSummaryMarker | null>`,
  events `onCompaction(conversationId, cb)` (notice kind: 'compaction' | 'analysis') and
  `onContextUsage(conversationId, cb)` (the real assembled-prompt usage, fired once per turn).
  Record: architecture.md compaction record.
- **Stream recovery** — `getActiveStream(conversationId): Promise<ActiveStreamSnapshot | null>`
  (`content`/`reasoning` accumulated so far) and `listActiveStreamConversations(): Promise<string[]>`
  — the remount re-attach pair the Chat screen polls (renderer tolerance for transient
  rejections is #148 CH-4). Record: architecture.md "Chat & streaming".
- **Bulk re-index** — `startReindexAll(documentIds)`, `getReindexAllJob(): Promise<ReindexJobStatus | null>`
  (parameterless mount recovery), `cancelReindexAll()`. Type: `ReindexJobStatus`.
- **Smaller members** (owned here so the index is complete): `exportMessageTable(messageId)`
  (result-table CSV via save dialog), `previewDocument`/`previewDocumentPage` (bounded pages: main
  clamps `limit` to 1–50 and a non-finite `offset`/`limit` to 0/50, #681),
  `exportSummary(documentId)`, `exportDocumentOriginal(documentId)` (#90 — stored original
  bytes via save dialog), `saveCodeBlock(messageId, content, language)` (#286 — one fenced
  code block from a persisted assistant answer, renderer-supplied bytes, via save dialog),
  `exportLog()`/`getLogTail()`, `getDroppedFilePath(file)` (the
  Electron-37 `webUtils.getPathForFile` bridge — drag-drop path resolution), `perfMark(event)`
  (one-way, allowlisted timing mark for opt-in measurement runs — no data channel),
  `onModelVerifyProgress(cb)` (cold-hash progress stream), `cancelModelVerify(verifyRunId):
  Promise<boolean>` (`models:cancelVerify` — #420: stop the Models screen's "Check all model
  files" pass, keyed by the run id the RENDERER minted and passed to `listModels(lazyVerify,
  verifyRunId)`; `true` when a pass was aborted, `false` when nothing was running under that id —
  a no-op, never an error. Not gated on an unlocked workspace, like `stopRuntime`: it only stops
  work already running and touches no database), `onScopeNotice(conversationId, cb)`
  (filename auto-scope one-shot), `copyToClipboard(text): Promise<boolean>` (main-process
  clipboard — the renderer's `navigator.clipboard` is denied in the packaged renderer).

### Channel-surface completion sweep (2026-08-20, docs/code audit E-1)

The #138 backfill above closed the *feature* gaps. A mechanical pass over every key in
`shared/ipc.ts` (168 channels since app-update PR-8b added `engine:installFromFiles`, "The AI engine after an update" above, counted from the `IPC` keys at `411a5cf3`, 167 before it; 162 channels since app-update P6 added the four `updates:*` channels, "The update import" above; 158 since #888 added `app:saveBeforeCloseDone`; 157 since #530 added `engine:recheck`; 156 since #410 added the four `ocr:*` install channels — 152 before it, counted from the `IPC` keys on master `4086a4cf`, so the figure had drifted past the "148" recorded here; 148 channels since #420 added `models:cancelVerify`; 147 since #340 Tier-2 added `packs:saveArticle` — the keys of its `IPC` constant (138 at the time of this
sweep, +7 `packs:*` keys added by #301 P7); the `STREAM` builders, `OCR_RASTER` and `EVENTS`
(7 since #888 added `app:saveBeforeClose`; 3 at the sweep, `packs:changed` added; #530 added `engine:problemsChanged` to `EVENTS`) are separate constants, #259) against this file then found **16** that
appeared under neither their method name nor their channel string — mostly siblings of documented
calls that arrived one at a time. Listed here so the declared source of truth is complete; each
one's behaviour stays owned by the design record named beside it.

- **`restartRuntime(): Promise<RuntimeStatus | null>`** (`runtime:restart`, #599) — start the RUNNING
  model again with the options it was started with, past `startRuntime`'s same-model no-op
  (`RuntimeManager.restartCurrent` → `forceRestart(opts, 'switch')`): its in-flight answers end as a
  switch ends them (#600). Gated on the unlocked workspace like `startRuntime`; aborts a deep-index
  build first; audits `runtime_started` ("restarted"). Null when no model runs. The AI Model card
  offers it for a model that stopped responding (design-guidelines §11.22); the app never calls it
  on its own.
- **`useModel(modelId): Promise<RuntimeStatus>`** (`runtime:use`) — the MERGED select-and-start
  action, and the one a UI caller should reach for. It persists the active chat slot, emits
  `model_selected`, and starts the runtime in one handler so the spec-§7.4 install gate and the RAM
  gate run once and the audit trail is a single event chain. The separate `selectModel` /
  `startRuntime` pair still exists; the merge exists because a first-time user could not tell which
  of two buttons led to chatting (`registerModelIpc.ts`; design-guidelines §11.10).
- **`copyToClipboard(text): Promise<boolean>`** (`clipboard:write`) — main-side clipboard write,
  resolving to whether it succeeded. Not a convenience wrapper: `navigator.clipboard` needs a
  secure context and a focused document, and is unreliable in the packaged renderer, where it
  produced a user-visible copy error (then served from `file://`; from `hilbertraum://app/` since
  #560).
- **`setConversationDefaultSkill(conversationId, installId | null): Promise<void>`**
  (`chat:setDefaultSkill`) — persists a conversation's sticky default skill; `null` clears it
  (skills plan §10.1).
- **Whole-document analysis read-backs** — `documentCoverage(documentId): Promise<DocumentCoverage
  | null>` (`analysis:coverage`) and `listAllExtractions(req: ExtractionListingRequest):
  Promise<ExtractionListing | null>` (`analysis:listAll`), the read-only "list every X" aggregation
  over precomputed structured extractions. Zero model calls; `null` for an invalid type
  (rag-design §14.4/§14.5). Since #1152 `ExtractionListing` also carries `documents` (in scope, any state), and
  its `fullyChunked` counts a document that is not indexed as not whole.
- **Image-analysis history** — `listImageSessions(): Promise<ImageSessionSummary[]>`
  (`images:listSessions`, newest first, no image bytes), `getImageSession(id):
  Promise<ImageSessionDetail | null>` (`images:getSession`, metadata + DECRYPTED bytes + all
  turns), `deleteImageSession(id): Promise<void>` (`images:deleteSession`, shreds the stored image
  and cascade-removes its turns). The already-documented `clearImageSessions()` is their bulk twin
  (architecture.md "Image understanding" record; security-model.md "Encrypted image-analysis
  history").
- **`getActiveTranslateJob(): Promise<TranslateJob | null>`** (`translate:getActive`) — the
  remount-recovery read for the Translate view: the renderer's module store dies with a full
  reload, so the active job has to be re-fetchable from main (TG-5).
- **`setCollectionArchived(id, archived): Promise<Collection>`** (`collections:setArchived`) —
  archive/unarchive a project (rag-design §13).
- **Skill import/export** — `pickSkillPackage(mode?: 'file' | 'folder'): Promise<SkillPickResult | null>`
  (`skills:pick`; `{ token, path }` since PR #275 (#240) — the path is renderer display only, the
  one-time token is what the next two redeem, the `pickDocuments` D1 shape; the picker is
  unlock-gated), `previewSkillPackage(token): Promise<SkillPreview>` (`skills:preview`, a full
  validation that writes NOTHING — the permission-summary preview, skills plan §9.2; reads through
  the token without spending it), `importSkill(token): Promise<SkillInfo>` (`skills:import`, spends
  the token; a non-token argument is refused before any filesystem call),
  `exportSkill(installId): Promise<string | null>` (`skills:export`),
  `acknowledgeSkillWarning(installId): Promise<SkillInfo>` (`skills:acknowledgeWarning`, the
  enabled-with-warning DS7 path), and `getSkillReconcileStatus(): Promise<SkillReconcileStatus>`
  (`skills:reconcileStatus`) — **counts and fixed reason codes only**, never folder names or
  human-readable lines, because those can carry a validated path (SKA-32 / §22-M1). App-update W-65
  (T2.14): `SkillReconcileStatus { errorCount, errorCodes, needsNewerAppCount? }` counts the folders
  made for a newer version (discovery code `needsNewerApp`) apart; `errorCount` and `errorCodes` no
  longer include them, and `needsNewerAppCount` is left out when it is zero (an older main sends none).
  The import's preview and install answer `needsNewerApp` (`SKILL_IMPORT_ERRORS.needsNewerApp`) for such
  a package, also one that fails only the file-type or depth check; `SkillInfo.unavailableReason?:
  'needsNewerApp'` marks an unavailable row whose folder now holds one (T2.14 round 2).
- **`EVENTS.modelVerifyProgress`** (`models:verifyProgress`) — an EVENT, not an invoke:
  `ModelVerifyProgress` pushed to the calling renderer (`event.sender`) while first-run weight
  hashing runs, so the first-run gate and the first cold Models visit show a determinate bar
  instead of an opaque spinner. First-run-only in practice — the checksum cache makes later passes
  a no-op. **#420:** `runId` is the RENDERER's id when it supplied one to `listModels` (the Models
  screen's full pass always does), which makes it the handle `models:cancelVerify` takes; otherwise
  main mints one as before. A cancelled pass still emits its terminal `done`, so the bar settles
  rather than lingering.

### MVP Definition of Done (§4 / spec §22) — checklist
| Criterion | Status |
|---|---|
| App builds on ≥1 OS | ✅ `npm run build` green (Windows) |
| Architecture supports Win/macOS/Linux | ✅ path/OS abstractions + 3 sidecar dirs + 3 builder targets |
| Local model chat works | ✅ mock now; real `LlamaRuntime` wired (live = manual, R5) |
| Local doc Q&A works | ✅ ingestion + embeddings + RAG (mock + real backends) |
| Citations work | ✅ Phase 6 (`citations_json`, source panel) |
| Manifests work | ✅ discover/validate/verify/recommend/select |
| Drive layout works | ✅ `prepare-drive` (dry-run tested); `resolvePaths` marker |
| User data local | ✅ no network in core path; loopback-only sidecars |
| Privacy docs exist | ✅ PRIVACY.md, Privacy screen, security-model |
| Setup script exists | ✅ `scripts/setup-dev.{ps1,sh}` |
| Benchmark recommendation exists | ✅ Phase 7 |
| Non-technical demo possible | ✅ documented end-to-end (user-guide.md); live run = manual (R5) |
| No cloud API | ✅ enforced (offline guard, CSP, deny-by-default policy) |
| No model weights in git | ✅ `.gitignore` (`models/`, `*.gguf`, `/runtime/`, `/apps/desktop/release/`, `/release/`; anchored so `scripts/release/` stays tracked, W-81) |
| README explains DIY | ✅ (+ user-guide + packaging + drive-layout) |
| Commercial drive layout documented | ✅ drive-layout.md + packaging.md |

**Remaining = MANUAL acceptance only (R2/R5):** producing the real portable `.exe` (Electron binary
download R2; npm-workspace dep hoisting may need a tweak) and a live USB-drive run with real weights +
sidecar binaries (not in repo). The selectors fall back to mocks when those files are absent, so dev +
CI are unaffected.


---

### Knowledge packs (ZIM wave live — rag-design §17)

**Channels (`packs:` namespace, registerZimIpc.ts; all requireUnlocked except `packs:status`):**
`packs:list` (DB-ONLY — no filesystem probe, no availability write; `KnowledgePack[]`) ·
`packs:add` (native picker + registration in ONE main-side handler — no renderer-supplied
archive path exists on this surface; returns `KnowledgePackAddResult` (#301 P5, finding L1):
`{ outcome: 'cancelled' | 'success' | 'partial' | 'failure', added: KnowledgePack[], failed:
number, failureReason: 'not-a-zim' | 'tools-missing' | 'manager' | 'path-unsupported' | 'newer-format' |
'other' | null }` — the invariants of §9.19 (c)1 in one sentence; `'newer-format'` (W-71, app-update
T2.14: a header major above 6, refused before `kiwix-manage` runs; the panel shows C05 only when the
whole add failed and its first failed file is such an archive); codes only, never a path or a tool's
stderr; a lock landing mid-add still REJECTS with the friendly locked copy. `'path-unsupported'`
(#340, owner ruling 2026-09-06, option M) is set ONLY when the platform is win32 AND the
manager's command line still held a non-ASCII character (`KiwixManageError.nonAsciiArgv`, #787:
the app found no ASCII spelling of the archive's path from its own library folder — a non-ASCII
file name, or a non-ASCII folder outside the app's own) AND the manager actually ran and exited
non-zero (`kind: 'exit'`) — a spawn/verify/timeout failure, an archive whose path holds such a
character but reached the tool in an ASCII spelling, or any other platform, still classifies as
`'manager'`) · `packs:remove`
(tombstone, file untouched) · `packs:setEnabled` · `packs:refresh` (#301 P3b, finding L7 —
schedules a background reconciliation and returns `{ started: boolean }` at once;
completion arrives via the `packs:changed` event, not the return value) · `packs:status`
(`KnowledgePackStatus = { toolsInstalled, refreshing, revision, excluded? }` — additive over the P3a
`{ toolsInstalled }` shape; `excluded?: KnowledgePackCollision[] | null` (#340, rag-design D-Z16)
is the served library's collision losers `{ packId, collidesWith }` from the service's memory —
recomputed from the registry at every reconciliation and mutation, from the resolved set at every
library build, `null` until this session computed one and after a lock; absent on an older main —
never a database read, so the channel stays lock-exempt) · `packs:getArticle` (`PackArticle | null` — plain sectioned
TEXT, never HTML, carrying the converter's superscript/subscript markers (`m^2`, `10^6`, `H_2O` — #488,
rag-design §17), which the retrieval matchers fold back out but the viewer shows as delivered; whitespace
is collapsed everywhere except inside a `<pre>` code block, whose lines keep their indentation (#627 —
so a section's text can start with spaces), and a crawled site's own footer/menu is not in it, nor are
German Wikipedia's navigation boxes (#662), sister-project links or legal-topics notice (#673); German
Wikipedia's authority data is a section of its own labelled `Normdaten` (#673); a section's text omits its
heading's own first line, and only that line (`articleSections`, #673); `PackArticle.notice: string | null` (#662) is the archive's own
license line (mwoffliner's `zim-footer`, one line, at most 1,500 characters, a cut one ending in ` …`), never a section — the
viewer shows it after the article and a saved copy ends with it as a `## License` section;
the read follows exactly ONE same-book redirect — kiwix-serve answers a ZIM
alias entry with `302 → /content/<book>/<target>` (P7 T19) — while a cross-book, chained or
contract-refused target returns `null` and the locator does not change; both requests carry
`Range: bytes=0-`, which routes the read past the upstream Windows cut-short defect and makes
`206` as much an article as `200` (#339, rag-design D-Z22); a `/raw` read that
kiwix-serve leaves incomplete anyway (the body stops short and the connection hangs) is retried —
`ARTICLE_READ_IDLE_MS` 1 s between chunks and `ARTICLE_READ_TIMEOUT_MS` 4 s per attempt,
`ARTICLE_READ_ATTEMPTS` 3 counting resumes, only on those timers, never on the caller's own abort
(P7 T19 finding 3, an upstream truncation); a stall that delivered part of the body is resumed
with `Range: bytes=<received>-` and accepted only against an exact `Content-Range`, so a partial
body never reaches a caller; `PackArticle` adds `partial: boolean`, true when `html.ts`'s converter
stopped short of the whole article — input cap, work budget or unterminated markup —
Phase 1, PR #294 review H1; the modal shows a hint line instead of presenting the partial
text as complete; a refused entry key (empty, > 2048 chars, a control character, a `.`/`..`
segment, a lone surrogate — validated inside the one encoder `client.ts`
`encodeArticlePath`, #301 P5 finding L5) → null, no request issued; URL-shaped and
empty-segment keys stay accepted) · `packs:saveArticle` (`(packId, articlePath) →
PackArticleSaveResult { documentId, title, alreadySaved, chunkCount }` — "Save to my
documents" in the article viewer, #340 Tier-2, D-Z21; `requireUnlocked`; the same locked
copy as every other pack-touching channel when a lock lands mid-save; two friendly
failures, never a half-born document — `main.zim.articleUnavailable` when the entry can no
longer be re-read main-side, `main.zim.saveFailed` when the import itself does not reach
`indexed`).

**Event `EVENTS.knowledgePacksChanged`** (`packs:changed`, #301 P3b, finding L7) — an
EVENT, not an invoke (the `EVENTS.modelVerifyProgress` shape above, but broadcast to
EVERY window via `BrowserWindow.getAllWindows()`, not just the calling one):
`KnowledgePacksChangedEvent = { epoch, revision, refreshing, reason: 'reconcile-start' |
'reconcile-end' | 'mutation' }`, emitted by `ZimService` only AFTER the producing
operation's `assert()` — a pass finishing under an old epoch announces nothing. Producers:
the reconcile (start/end) and `registerPack`/`removePack`/`setPackEnabled` (`'mutation'`).
Consumers subscribe via preload `onKnowledgePacksChanged(cb)` and ignore an event whose
`epoch` is below the last one seen.

**Shapes (shared/types.ts):** `KnowledgePack` (id = archive UUID, title, language,
zimDate, articleCount, sizeBytes, leaf, enabled, available, `unavailableReason: 'missing'
| 'identity-mismatch' | 'newer-format' | null` — additive, #301 P3b finding M5; null whenever `available`
is true; `'newer-format'` (W-71, app-update T2.14) is a known archive whose file is now in a ZIM format
above major 6, never handed to the tools; stored in `knowledge_packs.unavailable_reason` as `missing`,
`identity_mismatch` or `newer_format` (`toStoredReason` / `fromStoredReason`, `zim/packs.ts`), and a
stored value this build does not know reads as `null` until the session's reconcile overwrites it;
v0.1.66 reads `newer_format` that way too, then clears it and serves the file; addedAt; `searchable?: 'yes' | 'no' | 'unknown'` / `searchableHint?: 'yes' | 'no'
| null` — additive, #301 P4 finding M7, absent reads as `'unknown'`); `DocumentScope.packIds?:
string[]` / `RetrievalScope.packIds?` (additive — a pack-less scope serializes
byte-identically; consumed only by the ZIM retrieval arm, never by `buildScopeFilter`);
`DocumentScope.documentsOff?: true` / `RetrievalScope.noDocuments?: true` (additive, #301
P4 finding M10, owner ruling D4 — the explicit, additive "packs only" flag and its resolved
deny-all counterpart; NEVER derived from an empty selection, so a pre-P4 row and a
documents-on scope serialize byte-identically; see "Retrieval outcomes and searchability"
below); `MAX_SELECTED_PACKS = 12` (#301 P4 finding M8, owner ruling §7 — the one constant
the popover, chip, arm and outcomes all read); `KnowledgePackOutcomeStatus = 'searched' |
'skipped' | 'failed'`, `KnowledgePackOutcomeReason` (15 codes — `selection-limit`,
`removed`, `disabled`, `file-missing`, `identity-mismatch`, `not-served`, `not-searchable`,
`tools-missing`, `mode`, `search-failed`, `read-failed`, `timeout`, `deadline`,
`server-restarted`, and `newer-format`, W-71: "not searched: newer ZIM format"; kept for ever, since
release 1 and v0.1.66 drop an element whose code they do not know, `PACK_OUTCOME_REASONS`,
`chat.ts`), `KnowledgePackOutcome = { packId, title: string | null, status,
reason: KnowledgePackOutcomeReason | null, found: number, admitted: number }` (#301 P4
findings M6/M7/M8 — codes only, never a path, filename or stderr) and `Message.packOutcomes?:
KnowledgePackOutcome[]` (additive; undefined on a legacy row — the renderer says "outcome
not recorded" rather than inventing one); `Citation` additive archive fields
(`sourceKind: 'archive'`, `packId`, `archiveTitle`, `articlePath`; archive citations carry
NO documentId/chunkId). Evidence review snapshots persist the same four fields as
`sourceKind`/`archiveTitle`/`packId`/`articlePath` in `source_snapshot_json` (P2, review
H2/M11, #301): an archive citation is always `identity:'unresolved'` on write and read,
and the pack id + article path survive into the HTML/PDF evidence pack and the Markdown
transcript export even though identity is never resolved. `KnowledgePackAddResult` /
`KnowledgePackAddFailureReason` (#301 P5, finding L1 — the `packs:add` return shape above).

**Table `knowledge_packs`** (db.ts SCHEMA): id PK (ZIM UUID) · title/description/
language/zim_date/article_count/media_count/size_bytes · leaf + recorded_path
(stored-copy resolution: `<drive>/zim/<leaf>` first) · enabled 0/1 · unavailable_at
(file vanished — mark, never delete) · removed_at (tombstone so drive auto-discovery
cannot resurrect a removed pack) · added_at/updated_at · `searchable` TEXT (`'yes' | 'no'`,
NULL = unknown), `searchable_key` TEXT (the fingerprint the verdict was taken under) and
`ftindex_hint` TEXT (`'yes' | 'no'`, NULL = no tag) — three columns added #301 P4, finding
M7, all nullable via `ensureColumn`, no `SCHEMA_VERSION` bump. No FK from conversations —
a removed pack degrades to “not retrieved from” (the skills C3 rule).

**Audit:** `knowledge_pack_added` ({ packId, sizeBytes, articleCount }) ·
`knowledge_pack_removed` ({ packId }). Pack titles/filenames are CONTENT — never in
`runtime_events` (sentinel-tested in zim-ipc-session.test.ts: the T17 add-DTO legs and the save-article legs).

**Service publication (P3a):** `ZimService` (`services/zim/index.ts`) publishes one
tuple per pack revision, `{ revision, build, generation, port, libraryXmlPath }` (or,
when nothing is enabled/available, `{ revision, kind: 'empty' }` — no child, no XML).
`revision`, `build` and `generation` are monotonic counters owned by the service for
the life of the process; `generation` is ONE allocator shared by library builds and
kiwix-serve children, so a rebuild and a child spawn (including a bind-race retry or a
crash restart) never reuse a value. Library files are named `library.<build>.xml`
under the service's temp library directory. `ZimService.serverState(): { revision,
build, generation, port, alive } | null` is the read P5's request guard consumes
before and after a request; no IPC channel changed.

**Session, identity and discovery (P3b, #301, findings H4/M4/M5/L3/L4/L7 — full record:
rag-design §17 D-Z8/D-Z10/D-Z11):** every pack operation captures the unlock epoch and
re-asserts admission/epoch/cancellation after every await; lock/quit abort the registry
and clean `<workspacePath>/zim-transient/` (`library.<build>.xml` + `meta-<n>/library.xml`,
plaintext while present). A pack's identity is its header UUID (bytes 8–23), checked on
every resolve; `packs:list` is DB-only, and one serialized reconciliation (session start,
`packs:refresh`) heals paths/availability and registers unknown UUIDs WITHOUT touching
`enabled`/`removed_at` — a user's remove/disable always wins over a late pass. Serving
names follow the pinned libkiwix rule; a collision keeps the ascending-UUID winner and
excludes the loser. The citation locator stays `packId + articlePath`, resolved against
the current serving map on every read.

**Request guard (P5, #301, finding M1 / owner ruling D1(a)):** `ZimService.withServer(db,
op, request)` wraps every kiwix-serve request the ask arm and the article viewer make. It
captures the published tuple — revision, generation, port, alive — from `serverState()`
before the request and reads it again after the response; a response observed across a
change of that tuple is discarded whatever it contained, because on a reused loopback port
a body that arrived after the app's own child died cannot be told apart from another
process's. A discarded attempt is retried EXACTLY ONCE, and only while the same admitted
session still holds — `op.assert()` still passes, the operation was not cancelled — with
eligibility recomputed under the CURRENT revision, never against a list captured before the
first attempt. A second discard rejects with `StaleServerError` (an ordinary error, mapped
to P4's per-ask outcome), never `AbortError` (which is reserved for admission refusals: lock,
lock+unlock into a new session, or the ask's own cancellation — none of these retry). The
guard detects an OBSERVED LIFECYCLE CHANGE of the app's own child; it does not authenticate
the server — see "kiwix-serve — the one unauthenticated sidecar" in `security-model.md`
(residual R-9).

**Retrieval outcomes and searchability (P4, #301, findings M3/M6/M7/M8/M10 — full record:
rag-design §17 D-Z4/D-Z11/D-Z12):** documents-off scope is an explicit, additive
`DocumentScope.documentsOff` persisted by both scope owners and resolved by `resolveScope`
into `RetrievalScope.noDocuments` only when no file is attached to the chat (attachments
stay in scope); `buildScopeFilter`, the resident-vector fast path and `retrieve`'s pre-embed
skip all honour it. A pack's searchability is CONFIRMED only by a validated `/suggest`
probe (`GET /suggest?content=<name>&term=the&count=1`, `'yes'` iff the body is a JSON array
with a `kind:"pattern"` entry) run at the end of a reconciliation and, in the background, once
per completed `packs:add` batch and on `packs:setEnabled(…, true)` (`ZimService.scheduleSearchabilityProbe`,
rag-design D-Z15, #340 — a `packs:changed` `'mutation'` follows a landed verdict), under the SAME
request guard as an ask, and cached against `<file size>:<file mtime>:<kiwix-serve binary
size>:<mtime>` — a 404, a timeout, a malformed body or a response observed across a server
change never confirms "no"; a confirmed-no pack is skipped by an ask but stays readable.
Each ask allocates at most `MAX_SELECTED_PACKS = 12` packs' worth of work: up to
`MAX_EXTERNAL_CANDIDATES = 24` candidates admitted round-robin in title order after every
pack settles **on the `capped` scope** (step 4-4's default; the `gpu` profile's `all` scope and
the `cpu-hi` opt-in's `top48` lift this cap — `rag-design.md` §17 PR-B record), at most
`PACK_SEARCH_CONCURRENCY = 2` packs searched at once, under one
`EXTERNAL_RETRIEVAL_DEADLINE_MS = 20_000` ms deadline shared with the request guard's one
retry. `classifyPackSelection` (`zim/packs.ts`) classifies every selected pack id BEFORE
any eligibility filter, so a missing tools bundle or an all-unavailable selection cannot
erase the outcomes; every pack gets exactly one `KnowledgePackOutcome` per ask. The
carriage is the persisted `Message` itself — `chat:done` already sends it in full, so no
new IPC channel or preload change exists — via the additive `messages.pack_outcomes_json`
column (parsed through the tolerant whitelist `parsePackOutcomes` in `chat.ts`), which
therefore also rides `listMessages`, `getLatestMessage`, the `DeletedMessage` snapshot /
`restoreMessage`, and `exportTranscript` (a "Knowledge packs:" block after "Sources:").
`PackOutcomesNotice.tsx` renders it under any assistant turn that carries outcomes, even
with zero citations; a legacy turn that cites an archive but carries none shows an explicit
"outcome not recorded" line. A whole-document, compare or grounded-data answer produces
`skipped/mode` for every selected pack — packs are still not queried on those paths, but
the answer now says so. Since #734 the coverage-extract listing and a tool skill's template
answer do too. The D45 refusal, the W2 routing answer and a `routing` handler's button pointer
(redaction, document edit) record none (owner call, #734): they make no document claim, so their
`pack_outcomes_json` stays NULL with packs ticked.

**Manual harness env (P5, finding L8):** the real-tool smoke (`tests/manual/zim-real.test.ts`)
is gated by `HILBERTRAUM_ZIM_SMOKE`; once requested, `HILBERTRAUM_ZIM_TOOLS_DIR` /
`HILBERTRAUM_ZIM_FILE` / `HILBERTRAUM_ZIM_QUERY` are all REQUIRED (a requested-but-invalid
combination FAILS the run; unrequested is a genuine skip) and `HILBERTRAUM_ZIM_EXPECT_ARTICLE`
is optional. `HILBERTRAUM_ZIM_FIXTURES_DIR` is the separate, optional zim-html realism leg
(`tests/unit/zim-html.test.ts`). `HILBERTRAUM_KIWIX_BIN` stays as a dev-only resolver override
(`kiwix-manage` resolves as its sibling binary). See `docs/packaging.md`'s manual-harness
matrix (the `zim-real` row) for the full input table.

**Lock-channel inventory:** `ipc-lock-coverage.test.ts`'s `registerZimIpc` group gained
`packs:refresh` as a DB-touching (non-exempt) channel; `packs:status` remains the sole
exempt channel (in-memory service state only — its `excluded` field, #340, is the service's
cached list, never a query). The IPC surface was unchanged by the follow-up wave, then gained
one channel with #340 Tier-2 (`packs:saveArticle`): 147 channels. (The earlier "145" figure was one
short of the constant by the time it was recorded; 147 is counted from the `IPC` keys on this branch.)

**#340 L3-b (D-Z20):** no shape change — `makeArm` gains an optional `{ expand }` (main-side
only), the outcome union, the per-answer note, IPC and preload are unchanged.

**#340 Tier-2 (D-Z21) shapes:** `ArchiveOrigin` (`shared/types.ts`) is a new `DocumentOrigin`
member — `{ type: 'archive', packId, articlePath, archiveTitle: string | null, createdAt }`,
parsed by `parseOrigin`'s archive branch (`services/ingestion/index.ts`) alongside the legacy
and `GeneratedProvenance` shapes. `GeneratedKind` gains `'article'`; `provenanceView` maps an
`ArchiveOrigin` to `{ kind: 'article', sourceDocumentIds: [] }` — no source DOCUMENT, since the
copy was derived from a ZIM entry, not another document (staleness never fires for it).
`PackArticleSaveResult = { documentId, title, alreadySaved, chunkCount }` is `packs:saveArticle`'s
return shape (above); `chunkCount` is 0 when `alreadySaved`. A second invoke for the same
entry while the first is still importing joins that import (`alreadySaved: true`, the same
`documentId`) — the duplicate check reads the DB before the import runs, so the in-flight map is
what keeps two copies from being filed. The saved row is filed into the Library once indexed
(a user-chosen import, unlike the D3/N1 work-products that carry an origin and never get a
membership), so the default documents chat scope finds it. `ServiceContext.articleSaveActive`
(`services/context.ts`) is the in-flight probe the docs IPC delete / re-index guards consult
beside their own `processing` set and `skillRunActive`. New audit type
`'knowledge_pack_article_saved'` carries `{ packId, documentId, status: 'indexed', chunkCount }`
only — the entry path and both titles are content and never ride it. New plaintext op kind
`'article-save'` (`services/ingestion/plaintext-ops.ts`) tracks the `.parse.md` transient the
save writes before handing it to `createQueuedDocument` → `processDocument`, so a lock/quit
mid-save sweeps it like any other in-flight plaintext.

**Step 4-4 (Phase 4 PR-B, Wave 4 ruling (a)):** `AppSettings` gains `ragRerankWideScope: boolean`
(default `false`, the generic `typeof` write gate — no special-case needed, same as
`chatCompactionEnabled`/`localApiEnabled`) — the `cpu-hi` rerank hardware profile's opt-in
(`rag/rerank-profile.ts`'s `rerankScopeFor`: reranks the wider `top48` knowledge-pack candidate
pool on a machine with no usable GPU but at least `CPU_HI_MIN_THREADS` processor threads; no
effect on the `gpu` profile, which reranks `GPU_RERANK_SCOPE` regardless, or the `default`
profile). Surfaced as a `Switch` in `SettingsScreen.tsx`'s performance card beside the GPU
toggle; no new IPC channel (rides the existing `getSettings`/`updateSettings` pair). No shape
change to `ExternalCandidate`/`RetrievedChunk`/`Citation` — the scope widens WHICH chunks the
arm admits, never their fields.
