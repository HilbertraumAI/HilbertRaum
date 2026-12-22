import { describe, it, expect } from 'vitest'
import { createHash } from 'node:crypto'
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { open as openFile, rename, unlink } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { parse as parseYaml } from 'yaml'
import { LAST_WRITER_APPLIED_THROUGH, openDatabaseWithStamp, setStampAppVersion, type Db } from '../../src/main/services/db'
import { appendMessage, createConversation, writeCheckpoint } from '../../src/main/services/chat'
import { createQueuedDocument, setDocumentOcr } from '../../src/main/services/ingestion'
import { seedSettings, updateSettings } from '../../src/main/services/settings'
import { validateRuntimeSources } from '../../src/shared/runtime-sources'
import { freshWorkspaceDb, listTables, tempRoot } from '../helpers/db-fixtures'
import { DESKTOP_ROOT, REPO_ROOT, repoText } from '../helpers/repo-files'

// W-53 (app-update plan T2.8): an "old reader" row runs the released code itself, not today's code under another name.
// Each snapshot under tests/fixtures/readers/<tag>/ is the tag's own module, bundled from the tag's sources by
// scripts/release/snapshot-readers.mjs (provenance in `<name>.provenance.json` beside it; the bytes are locked by
// tests/fixtures/golden-fixtures.sha256). It runs on this process's Node and node:sqlite, not on the tag's Electron.
//
// v0.1.60 is the first release whose `openDatabase` reads the schema stamp: a `user_version` above its SCHEMA_VERSION
// (1) is refused as written by a newer build. So it is an old reader every later schema change must keep opening (the
// later-writer duties, app-update plan F-27, with #985's schema rule). T2.2 adds the stamped-database row.

/** The part of v0.1.60's `db.ts` the rows use (the snapshot is plain CommonJS: the type is declared here). */
interface ReaderV0160 {
  SCHEMA_VERSION: number
  openDatabase(path: string): Db
  listTables(db: Db): string[]
}

/** Loads a committed snapshot through Node's own require, so the tag's code runs as built, outside vitest's transform. */
function readerSnapshot<T>(tag: string, file: string): T {
  return createRequire(__filename)(join(__dirname, '..', 'fixtures', 'readers', tag, file)) as T
}

describe('reader snapshots: released readers open what HEAD writes (W-53)', () => {
  it("v0.1.60's openDatabase opens a database HEAD created and reads HEAD's rows", () => {
    const v0160 = readerSnapshot<ReaderV0160>('v0.1.60', 'open-database.cjs')
    // 1 at v0.1.60 (and at HEAD today, so this line does not tell the two apart: that the file is v0.1.60's own code is
    // the manifest's lock and its provenance).
    expect(v0160.SCHEMA_VERSION).toBe(1)
    // HEAD's create path for a workspace database (what WorkspaceController's create and plaintext open run).
    const { db, root } = freshWorkspaceDb('reader-snapshots')
    seedSettings(db)
    updateSettings(db, { contextTokens: 8192 })
    const headTables = listTables(db)
    db.close()

    const old = v0160.openDatabase(join(root, 'test.sqlite'))
    try {
      expect(v0160.listTables(old)).toEqual(headTables) // the old open neither drops nor adds a table
      const row = old.prepare("SELECT value_json FROM settings WHERE key = 'contextTokens'").get() as { value_json: string }
      expect(JSON.parse(row.value_json)).toBe(8192)
      expect(old.prepare('PRAGMA quick_check').get()).toEqual({ quick_check: 'ok' })
    } finally {
      old.close()
    }
  })

  // T2.8 review R-5: v0.1.60's open runs its whole schema and its column list on the file. Reading is not enough: an
  // index or column HEAD dropped and the old open put back, a changed stamp, or a rewritten row would be a release that
  // changes a newer workspace just by opening it. So the schema, the stamp and the rows must read the same through the
  // old open, and the file must not change by one byte.
  it("v0.1.60's openDatabase leaves HEAD's database as HEAD made it: same schema, stamp and rows, not one byte written", () => {
    const v0160 = readerSnapshot<ReaderV0160>('v0.1.60', 'open-database.cjs')
    const { db, root } = freshWorkspaceDb('reader-snapshots-unchanged')
    seedSettings(db)
    updateSettings(db, { contextTokens: 8192 })
    const state = (d: Db): unknown => ({
      schema: d.prepare('SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY type, name').all(),
      stamp: d.prepare('PRAGMA user_version').get(),
      settings: d.prepare('SELECT key, value_json, updated_at FROM settings ORDER BY key').all()
    })
    const made = state(db)
    db.close()
    const path = join(root, 'test.sqlite')
    const bytes = readFileSync(path)

    const old = v0160.openDatabase(path)
    try {
      expect(state(old)).toEqual(made)
      expect(old.prepare('PRAGMA quick_check').get()).toEqual({ quick_check: 'ok' })
    } finally {
      old.close()
    }
    expect(readFileSync(path).equals(bytes)).toBe(true)
  })

  // App-update T2.2 (F-10, row N9): release 1 stamps `last_writer` on every open, and no build before it ever stamps. So
  // v0.1.60's open must keep the table and leave the stamp as HEAD wrote it, and still not write one byte; HEAD's next
  // open stamps again and hands back the value the old open left.
  it("v0.1.60's openDatabase opens a stamped database: schema_meta kept, last_writer as HEAD wrote it; HEAD's next open stamps again", () => {
    const version = (JSON.parse(readFileSync(join(DESKTOP_ROOT, 'package.json'), 'utf8')) as { version: string }).version
    const headStamp = `${version};${LAST_WRITER_APPLIED_THROUGH}`
    setStampAppVersion(version)
    try {
      const v0160 = readerSnapshot<ReaderV0160>('v0.1.60', 'open-database.cjs')
      const { db, root } = freshWorkspaceDb('reader-snapshots-stamped')
      const stamp = (d: Db): unknown => d.prepare('SELECT key, value FROM schema_meta ORDER BY key').all()
      expect(stamp(db)).toEqual([{ key: 'last_writer', value: headStamp }])
      db.close()
      const path = join(root, 'test.sqlite')
      const bytes = readFileSync(path)

      const old = v0160.openDatabase(path)
      try {
        expect(v0160.listTables(old)).toContain('schema_meta')
        expect(stamp(old)).toEqual([{ key: 'last_writer', value: headStamp }])
        expect(old.prepare('PRAGMA quick_check').get()).toEqual({ quick_check: 'ok' })
      } finally {
        old.close()
      }
      expect(readFileSync(path).equals(bytes)).toBe(true)

      const next = openDatabaseWithStamp(path)
      next.db.close()
      expect(next.stamp).toEqual({ written: true, previous: headStamp })
    } finally {
      setStampAppVersion('')
    }
  })
})

// ---- T11.7 (P11b; W-53, W-62, W-64; Δ-144 B-4, Δ-146): a slot per reader release 1 freezes ----------------------------
//
// Each slot is one reader of W-53's list (and W-62's and W-64's readers): the entry the recipe bundles, the tags whose
// snapshot it holds now, and what HEAD writes for it to read. Until release 1 is tagged, release 1's readers are HEAD's,
// which HEAD's own suites run; a snapshot cut from the branch head is never used (the recipe is tag-only). Existing tags
// fill what they can now (v0.1.60 and v0.1.66's database open, v0.1.66's FTS query builder and yaml validator: rows S5
// to S7, W-64's rows c and f). At the tag, T11.14 cuts every slot's release-1 snapshot (`--checkout-packages` where the
// slot says, Δ-146), drops it in `readers/<tag>/`, and sets RELEASE_1_TAG: each release-1 row below then runs its body
// on release 1's own code. The document delete is never cut (a named limit, Δ-146): D1 and D2 in
// document-delete-every-table.test.ts run HEAD's delete, release 1's until the tag. S0, the census, is never skipped,
// so a snapshot cannot arrive or go unseen, and no slot can stay empty after the tag. The full-suite guard counts files,
// not rows: these skipped rows hide no file.

/** Release 1's tag, `v<MAJOR>.<MINOR>.<PATCH>`: null until T11.14 cuts its snapshots into `readers/<tag>/`. */
const RELEASE_1_TAG: string | null = null
const WAITS = 'waits for the release-1 tag (T11.14)'
const RECIPE = 'scripts/release/snapshot-readers.mjs'
const READERS = join(DESKTOP_ROOT, 'tests', 'fixtures', 'readers')
const UPDATES = join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates')

/** A release-1 row's body: `load(slot)` is that slot's release-1 module, `version` release 1's app version. */
type Body = (load: <T>(slot: string) => Promise<T>, version: string) => Promise<void>
interface Slot {
  name: string
  /** The plan item that freezes it. */
  w: string
  /** The module the recipe bundles, a path in the tag's tree. */
  entry: string
  /** The tags whose snapshot `readers/<tag>/<name>.cjs` holds now (the release-1 tag joins at T11.14). */
  tags: string[]
  /** What HEAD writes for it to read (the release-1 row's title). */
  reads: string
  /** The recipe's option the slot's cut needs (Δ-146): the reader imports `yaml` or `@noble/hashes`. */
  option?: '--checkout-packages'
  /** Set only with `limit`'s absence: what the release-1 row runs. */
  body?: Body
  /** Why the slot is never cut (Δ-146); then it has no body. */
  limit?: string
}

// ---- What HEAD writes, and what an old open must leave (W-64 rows c and f, record section 7.7)

interface OpenReader {
  openDatabase(path: string): Db
}
interface FtsReader {
  buildFtsMatchQuery(question: string): string | null
}

/** Release 1's FTS as section 7.7 freezes it: the ten sync triggers, the handle columns and handles, the FTS tables'
 *  text (columns and tokenizer) and what they index. */
function ftsState(d: Db): unknown {
  return {
    triggers: d.prepare("SELECT name, tbl_name, sql FROM sqlite_master WHERE type = 'trigger' ORDER BY name").all(),
    tables: d.prepare("SELECT name, sql FROM sqlite_master WHERE name IN ('chunks_fts', 'messages_fts') ORDER BY name").all(),
    columns: d
      .prepare("SELECT m.name AS tbl, p.name AS col FROM sqlite_master m, pragma_table_info(m.name) p WHERE m.name IN ('chunks', 'messages', 'chunks_fts', 'messages_fts') ORDER BY m.name, p.cid")
      .all(),
    handles: d.prepare("SELECT 'chunk' AS t, id, fts_rowid FROM chunks UNION ALL SELECT 'message', id, fts_rowid FROM messages ORDER BY t, id").all(),
    indexed: d.prepare("SELECT 'chunk' AS t, rowid, chunk_id AS id FROM chunks_fts UNION ALL SELECT 'message', rowid, message_id FROM messages_fts ORDER BY t, rowid").all()
  }
}

/**
 * Row c: HEAD writes a chunk and a conversation (a question, an answer and a compaction checkpoint, which the index
 * never holds) through its own writers and triggers. `open`'s open leaves HEAD's FTS and every byte of the file as HEAD
 * wrote them, and `fts`'s query, on that connection, finds HEAD's chunk and messages and not the checkpoint.
 */
function ftsDuty(open: OpenReader, fts: FtsReader): void {
  const { db, root } = freshWorkspaceDb('reader-snapshots-fts')
  const doc = createQueuedDocument(db, join(root, 'delivery.txt'))
  db.prepare("INSERT INTO chunks (id, document_id, chunk_index, text, source_label, created_at) VALUES ('chunk-1', ?, 0, ?, 'delivery.txt', ?)").run(
    doc.id,
    'Die Lieferung der Solarmodule kam am Dienstag.',
    new Date().toISOString()
  )
  const conversation = createConversation(db)
  const question = appendMessage(db, { conversationId: conversation.id, role: 'user', content: 'Wann kam die Lieferung?' })
  const answer = appendMessage(db, { conversationId: conversation.id, role: 'assistant', content: 'Die Lieferung kam am Dienstag.' })
  writeCheckpoint(db, { conversationId: conversation.id, summary: 'Lieferung am Dienstag besprochen.', coversThroughRowid: 2 })
  const made = ftsState(db)
  expect((made as { triggers: unknown[] }).triggers).toHaveLength(10) // what HEAD made: five sync triggers per table
  db.close()
  const path = join(root, 'test.sqlite')
  const bytes = readFileSync(path)

  const old = open.openDatabase(path)
  try {
    expect(ftsState(old)).toEqual(made)
    const match = fts.buildFtsMatchQuery('Lieferung')
    expect(old.prepare('SELECT chunk_id FROM chunks_fts WHERE chunks_fts MATCH ?').all(match)).toEqual([{ chunk_id: 'chunk-1' }])
    const found = old.prepare('SELECT message_id FROM messages_fts WHERE messages_fts MATCH ?').all(match) as Array<{ message_id: string }>
    expect(found.map((r) => r.message_id).sort()).toEqual([question.id, answer.id].sort())
  } finally {
    old.close()
  }
  expect(readFileSync(path).equals(bytes)).toBe(true)
}

/**
 * Row f: HEAD's setDocumentOcr writes a document's OCR and its sidecar. `open`'s open finds the sidecar valid (a
 * `pageCount` and a `textPageCount`), so it rewrites nothing: the sidecar and every byte of the file stay HEAD's. A
 * sidecar it did not read as valid would be rewritten at every open, by each version in turn (record section 7.7).
 */
function ocrDuty(open: OpenReader): void {
  const { db, root } = freshWorkspaceDb('reader-snapshots-ocr')
  const doc = createQueuedDocument(db, join(root, 'scan.pdf'))
  setDocumentOcr(db, doc.id, {
    pages: [
      { pageNumber: 1, text: 'Auftragsbestätigung über zwölf Solarmodule.' },
      { pageNumber: 2, text: '' }
    ],
    engineId: 'tesseract.js-7.0.0',
    languages: ['deu', 'eng']
  })
  const sidecar = (d: Db): unknown => d.prepare('SELECT id, ocr_meta_json, updated_at FROM documents ORDER BY id').all()
  const made = sidecar(db)
  db.close()
  const path = join(root, 'test.sqlite')
  const bytes = readFileSync(path)

  const old = open.openDatabase(path)
  try {
    expect(sidecar(old)).toEqual(made)
  } finally {
    old.close()
  }
  expect(readFileSync(path).equals(bytes)).toBe(true)
}

/** The v0.1.60 rows' check, for any open: HEAD's schema, stamp and rows read the same, and not one byte is written. */
function unchangedDuty(open: OpenReader): void {
  const version = (JSON.parse(readFileSync(join(DESKTOP_ROOT, 'package.json'), 'utf8')) as { version: string }).version
  setStampAppVersion(version)
  try {
    const { db, root } = freshWorkspaceDb('reader-snapshots-r1-open')
    seedSettings(db)
    updateSettings(db, { contextTokens: 8192 })
    const state = (d: Db): unknown => ({
      schema: d.prepare('SELECT type, name, tbl_name, sql FROM sqlite_master ORDER BY type, name').all(),
      stamp: d.prepare('PRAGMA user_version').get(),
      meta: d.prepare('SELECT key, value FROM schema_meta ORDER BY key').all(),
      settings: d.prepare('SELECT key, value_json, updated_at FROM settings ORDER BY key').all()
    })
    const made = state(db)
    db.close()
    const path = join(root, 'test.sqlite')
    const bytes = readFileSync(path)
    const old = open.openDatabase(path)
    try {
      expect(state(old)).toEqual(made)
      expect(old.prepare('PRAGMA quick_check').get()).toEqual({ quick_check: 'ok' })
    } finally {
      old.close()
    }
    // Compared before HEAD's next open, which stamps and so changes the file. Release 1 stamps too (F-10), but only once
    // its app version is set, which its `main/index.ts` does and a snapshot of `db.ts` alone does not: no byte changes.
    expect(readFileSync(path).equals(bytes)).toBe(true)
    const after = openDatabaseWithStamp(path)
    after.db.close()
    expect(after.stamp).toEqual({ written: true, previous: `${version};${LAST_WRITER_APPLIED_THROUGH}` })
  } finally {
    setStampAppVersion('')
  }
}

/** What W-62 asks of a yaml reader: the committed `runtime-sources.yaml`, parsed by the installed `yaml` (the tag's
 *  lock pin, 2.9.1 at v0.1.66 and at HEAD), validates, with the families HEAD's validator reads. */
function runtimeSourcesDuty(reader: { validateRuntimeSources(raw: unknown): { ok: boolean; errors: string[]; families?: object } }): void {
  const raw = parseYaml(repoText('model-manifests', 'runtime-sources.yaml')) as unknown
  // The old reader's verdict first (that HEAD reads the yaml is committed-catalog.test.ts's row).
  const old = reader.validateRuntimeSources(raw)
  expect({ ok: old.ok, errors: old.errors }).toEqual({ ok: true, errors: [] })
  const families = Object.keys(old.families ?? {}).sort()
  expect(families.length).toBeGreaterThan(0)
  expect(families).toEqual(Object.keys(validateRuntimeSources(raw).families ?? {}).sort())
}

// ---- The release-1 bodies (run at the tag; proved once against HEAD's modules, T11.7's working papers)

const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')
/** The golden update files (F-16) and what F-5 says they hold. */
const GOLDEN_KEYS = (): string[] => (JSON.parse(readFileSync(join(UPDATES, 'golden-keys.json'), 'utf8')) as { keys: string[] }).keys
const F5_GOLDEN = (): { envelope: { size: number; sha256: string }; payloadSha256: string; version: string; issued: string } =>
  (JSON.parse(readFileSync(join(UPDATES, 'import', 'f5-staged.json'), 'utf8')) as { staged: Array<{ file: string } & ReturnType<typeof F5_GOLDEN>> }).staged.find(
    (s) => s.file === 'golden.hrupdate'
  )!
/** The key-set text a build embeds (record section 2.7): the marker, then the keys. */
const KEY_SET_MARKER = 'hilbertraum-key-set-1:'

interface EnvelopeReader {
  parseKeySet(text: unknown): { valid: boolean; keys?: readonly unknown[] }
  verifyEnvelope(bytes: Uint8Array, keys: readonly unknown[], runningVersion: string): { verified: boolean; payload?: Buffer }
}
async function verifiedGolden(load: <T>(slot: string) => Promise<T>): Promise<{ verified: boolean; payload?: Buffer }> {
  const envelope = await load<EnvelopeReader>('envelope')
  const keys = envelope.parseKeySet(KEY_SET_MARKER + GOLDEN_KEYS().join(','))
  expect(keys.valid).toBe(true)
  const member0 = readFileSync(join(UPDATES, 'golden.hrupdate')).subarray(512, 512 + F5_GOLDEN().envelope.size)
  return envelope.verifyEnvelope(member0, keys.keys ?? [], '1.0.0')
}

/** The payload check's input on a named host of the import case table, as the service builds it (HEAD's helpers). */
async function hostInput(os: 'win32' | 'darwin' | 'linux'): Promise<unknown> {
  const { loadImportCases } = await import('../helpers/update-bundles')
  const { payloadInput } = await import('../helpers/update-inputs')
  return payloadInput(loadImportCases().hosts[os] as unknown as Parameters<typeof payloadInput>[0])
}

const R1_BODIES: Record<string, Body> = {
  'open-database': async (load) => {
    const open = await load<OpenReader>('open-database')
    unchangedDuty(open)
    ocrDuty(open)
  },
  'fts-query': async (load) => ftsDuty(await load<OpenReader>('open-database'), await load<FtsReader>('fts-query')),
  'runtime-sources': async (load) => runtimeSourcesDuty(await load('runtime-sources')),
  envelope: async (load) => {
    const read = await verifiedGolden(load)
    expect(read.verified).toBe(true)
    expect(sha256(read.payload ?? Buffer.alloc(0))).toBe(F5_GOLDEN().payloadSha256)
  },
  payload: async (load) => {
    const payload = await load<{ checkPayload(envelope: unknown, input: unknown): { accepted: boolean; payload?: { version: string; issued: string } } }>('payload')
    const checked = payload.checkPayload(await verifiedGolden(load), await hostInput('win32'))
    expect({ accepted: checked.accepted, version: checked.payload?.version, issued: checked.payload?.issued }).toEqual({
      accepted: true,
      version: F5_GOLDEN().version,
      issued: F5_GOLDEN().issued
    })
  },
  'version-rule': async (load) => {
    const rule = await load<{ parseSemver(text: unknown): { text: string } | null; compareSemver(a: unknown, b: unknown): number }>('version-rule')
    const golden = (JSON.parse(readFileSync(join(READERS, 'f8-policy', 'vectors.json'), 'utf8')) as { semver: { ascending: string[]; equal: Array<[string, string]> } }).semver
    const chain = golden.ascending.map((text) => rule.parseSemver(text))
    expect(chain.map((v) => v?.text)).toEqual(golden.ascending)
    for (let i = 1; i < chain.length; i++) expect(rule.compareSemver(chain[i - 1], chain[i]), golden.ascending[i]).toBe(-1)
    for (const [a, b] of golden.equal) expect(rule.compareSemver(rule.parseSemver(a), rule.parseSemver(b)), `${a} = ${b}`).toBe(0)
  },
  'import-reader': async (load) => {
    type Read = { kind: string; refusal?: { code: string }; file?: { payload: { version: string }; envelope: Buffer; close(): Promise<void> } }
    const bundle = await load<{ readUpdateFile(path: string, options: object): Promise<Read> }>('import-reader')
    const { keySet } = await import('../helpers/update-inputs')
    const fs = { open: (path: string, flags: number | string) => openFile(path, flags), rename, unlink }
    const read = async (name: string, os: 'win32' | 'darwin' | 'linux'): Promise<Read> =>
      bundle.readUpdateFile(join(UPDATES, name), { keys: keySet(GOLDEN_KEYS()), input: await hostInput(os), fs, cancelled: () => false })
    for (const os of ['win32', 'darwin', 'linux'] as const) {
      const got = await read('golden.hrupdate', os)
      await got.file?.close()
      expect({ kind: got.kind, version: got.file?.payload.version, envelope: got.file && sha256(got.file.envelope) }, os).toEqual({
        kind: 'checked',
        version: F5_GOLDEN().version,
        envelope: F5_GOLDEN().envelope.sha256
      })
    }
    const helperless = await read('golden-win32-only.hrupdate', 'linux')
    await helperless.file?.close()
    expect({ kind: helperless.kind, code: helperless.refusal?.code }).toEqual({ kind: 'refused', code: 'UPD-NO-HELPER' })
  },
  'drive-release': async (load) => {
    const reader = await load<{ readDriveRelease(root: string): unknown; driveAppVersion(read: unknown): string | null }>('drive-release')
    const golden = JSON.parse(readFileSync(join(READERS, 'f13-drive-release', 'writes-p8.json'), 'utf8')) as { vectors: Array<{ id: string; record: unknown }> }
    const written = golden.vectors.flatMap((v) => (typeof v.record === 'object' && v.record !== null ? [{ id: v.id, ...(v.record as { object: { app_version?: string }; text: string }) }] : []))
    expect(written.length).toBeGreaterThan(0)
    for (const w of written) {
      const root = tempRoot('reader-snapshots-release')
      mkdirSync(join(root, 'config'))
      writeFileSync(join(root, 'config', 'drive-release.json'), w.text)
      // A record the hook writes without `app_version` (P13: no root app carries the version) reads as no version.
      expect(reader.driveAppVersion(reader.readDriveRelease(root)), w.id).toBe(w.object.app_version ?? null)
    }
  },
  policy: async (load) => {
    const reader = await load<{ readUpdatePolicy(configDir: string): unknown }>('policy')
    const head = await import('../../src/main/services/policy')
    const kit = (JSON.parse(readFileSync(join(READERS, 'f8-policy', 'vectors.json'), 'utf8')) as { writers: { kit: object } }).writers.kit
    const config = tempRoot('reader-snapshots-policy')
    writeFileSync(join(config, 'drive.json'), '{}')
    writeFileSync(join(config, 'policy.json'), JSON.stringify({ network: { allow_model_downloads: true }, ...kit }, null, 2))
    expect(head.readUpdatePolicy(config)).toMatchObject({ file: 'read', install: 'allowed' })
    expect(reader.readUpdatePolicy(config)).toEqual(head.readUpdatePolicy(config))
  },
  'descriptor-guard': async (load) => {
    type VaultReader = { vaultPathsFrom(p: { configPath: string; dbPath: string }): object; vaultFormatVerdict(vp: object): unknown }
    const reader = await load<VaultReader>('descriptor-guard')
    const head = await import('../../src/main/services/workspace-vault')
    const root = tempRoot('reader-snapshots-vault')
    const paths = { configPath: join(root, 'config'), dbPath: join(root, 'workspace', 'hilbertraum.sqlite') }
    mkdirSync(paths.configPath)
    mkdirSync(join(root, 'workspace'))
    head.createEncryptedVaultOnDisk(head.vaultPathsFrom(paths), 'reader-snapshot-throwaway')
    expect(reader.vaultFormatVerdict(reader.vaultPathsFrom(paths))).toEqual({ kind: 'ok' })
  },
  manifests: async (load, version) => {
    type Found = { manifests: Array<{ manifest: { id: string } }>; unsupported: Array<{ manifest: { id: string; minAppVersion: string | null } }>; errors: string[] }
    const reader = await load<{ setManifestAppVersion(v: string): void; discoverManifests(dir: string): Found }>('manifests')
    const { committedManifests } = await import('../helpers/catalog')
    reader.setManifestAppVersion(version)
    let found: Found
    try {
      found = reader.discoverManifests(join(REPO_ROOT, 'model-manifests'))
    } finally {
      reader.setManifestAppVersion('')
    }
    // W-62: release 1 drops no committed manifest, except one that names a `min_app_version` (listed, not usable).
    const kept = [...found.manifests.map((m) => m.manifest.id), ...found.unsupported.filter((u) => u.manifest.minAppVersion !== null).map((u) => u.manifest.id)]
    expect({ errors: found.errors, ids: kept.sort() }).toEqual({ errors: [], ids: committedManifests().map((m) => m.id).sort() })
  },
  skills: async (load, version) => {
    type Found = { skills: Array<{ folderName: string }>; errors: string[]; needsNewerAppFolders: string[] }
    const reader = await load<{ discoverSkillsInDir(dir: string, source: string, opts: { appVersion: string }): Found }>('skills')
    const dir = join(REPO_ROOT, 'app-skills')
    const committed = readdirSync(dir).filter((name) => statSync(join(dir, name)).isDirectory())
    expect(committed.length).toBeGreaterThan(0)
    const found = reader.discoverSkillsInDir(dir, 'app', { appVersion: version })
    // W-62: release 1 reads every committed app skill, or files it as made for a newer version (W-65), never as broken.
    expect({ errors: found.errors, folders: [...found.skills.map((s) => s.folderName), ...found.needsNewerAppFolders].sort() }).toEqual({
      errors: [],
      folders: committed.sort()
    })
  },
  'engine-markers': async (load) => {
    const reader = await load<{ readRuntimeMarkerState(dir: string): unknown }>('engine-markers')
    const { writeRuntimeMarker } = await import('../../src/main/services/assets')
    const record = (JSON.parse(readFileSync(join(READERS, 'f24-markers', 'vectors.json'), 'utf8')) as { record: Parameters<typeof writeRuntimeMarker>[1] }).record
    const dir = tempRoot('reader-snapshots-marker')
    writeRuntimeMarker(dir, record) // the marker every HEAD writer writes (the in-app stage; the twins write the same record)
    expect(reader.readRuntimeMarkerState(dir)).toEqual({ kind: 'marker', marker: record })
  }
}

const SERVICES = 'apps/desktop/src/main/services'
const SLOTS: Slot[] = [
  { name: 'open-database', w: 'W-53, W-64 c and f', entry: `${SERVICES}/db.ts`, tags: ['v0.1.60', 'v0.1.66'], reads: "HEAD's workspace database, not one byte written", body: R1_BODIES['open-database'] },
  { name: 'fts-query', w: 'W-64 c', entry: `${SERVICES}/fts.ts`, tags: ['v0.1.66'], reads: "HEAD's FTS index, with its own MATCH query", body: R1_BODIES['fts-query'] },
  { name: 'runtime-sources', w: 'W-62', entry: 'apps/desktop/src/shared/runtime-sources.ts', tags: ['v0.1.66'], reads: 'the committed runtime-sources.yaml', body: R1_BODIES['runtime-sources'] },
  { name: 'envelope', w: 'W-53', entry: `${SERVICES}/updates/envelope.ts`, tags: [], reads: "the golden update file's envelope", body: R1_BODIES.envelope },
  { name: 'payload', w: 'W-53', entry: `${SERVICES}/updates/payload.ts`, tags: [], reads: "the golden update file's payload", body: R1_BODIES.payload },
  { name: 'version-rule', w: 'W-53', entry: `${SERVICES}/updates/version.ts`, tags: [], reads: "the F-8 golden's SemVer order", body: R1_BODIES['version-rule'] },
  { name: 'import-reader', w: 'W-53', entry: `${SERVICES}/updates/bundle.ts`, tags: [], reads: 'the golden update files', body: R1_BODIES['import-reader'] },
  { name: 'drive-release', w: 'W-53, F-13', entry: `${SERVICES}/updates/drive-release.ts`, tags: [], reads: "P8's drive-release.json writes", body: R1_BODIES['drive-release'] },
  { name: 'policy', w: 'W-53, F-8', entry: `${SERVICES}/policy.ts`, tags: [], reads: "the Kit's policy block", body: R1_BODIES.policy },
  {
    name: 'descriptor-guard',
    w: 'W-53, F-9',
    entry: `${SERVICES}/workspace-vault.ts`,
    tags: [],
    reads: "a vault descriptor HEAD's create writes",
    option: '--checkout-packages',
    body: R1_BODIES['descriptor-guard']
  },
  { name: 'manifests', w: 'W-62, F-23', entry: `${SERVICES}/models.ts`, tags: [], reads: 'every committed model manifest', option: '--checkout-packages', body: R1_BODIES.manifests },
  { name: 'skills', w: 'W-62, F-25', entry: `${SERVICES}/skills/registry.ts`, tags: [], reads: 'every committed app skill', option: '--checkout-packages', body: R1_BODIES.skills },
  {
    name: 'engine-markers',
    w: 'W-62, F-24',
    entry: `${SERVICES}/assets.ts`,
    tags: [],
    reads: "the engine marker HEAD's writers write",
    option: '--checkout-packages',
    body: R1_BODIES['engine-markers']
  },
  {
    name: 'document-delete',
    w: 'W-64',
    entry: `${SERVICES}/ingestion/index.ts`,
    tags: [],
    reads: 'a database HEAD made with every table populated',
    limit: 'not cut: its bundle would carry pdf.js, mammoth, jszip and papaparse (Δ-146)'
  }
]
const slotNamed = (name: string): Slot => SLOTS.find((s) => s.name === name) ?? expect.unreachable(`no slot ${name}`)
const fileOf = (slot: Slot): string => `${slot.name}.cjs`

describe('reader snapshots: a slot per reader release 1 freezes (T11.7; W-53, W-62, W-64)', () => {
  // S0. Every tag folder is a tag the slots name, and holds exactly their snapshots, each with its provenance; with
  // RELEASE_1_TAG set, every slot but a named limit holds release 1's.
  it('S0: the census: each readers/<tag>/ folder holds exactly the snapshots the slot table names, each with its provenance', () => {
    const holders = (tag: string): Slot[] => SLOTS.filter((s) => s.tags.includes(tag) || (tag === RELEASE_1_TAG && s.limit === undefined))
    const named = [...new Set([...SLOTS.flatMap((s) => s.tags), ...(RELEASE_1_TAG === null ? [] : [RELEASE_1_TAG])])].sort()
    const folders = readdirSync(READERS).filter((name) => /^v\d+\.\d+\.\d+$/.test(name)).sort()
    expect(folders).toEqual(named)
    for (const tag of folders) {
      const expected = holders(tag).flatMap((s) => [fileOf(s), `${s.name}.provenance.json`])
      expect(readdirSync(join(READERS, tag)).sort(), tag).toEqual(expected.sort())
      for (const s of holders(tag)) {
        const provenance = JSON.parse(readFileSync(join(READERS, tag, `${s.name}.provenance.json`), 'utf8')) as Record<string, string>
        const { bundle, entry, recipe, command, commit } = provenance
        expect({ bundle, entry, tag: provenance.tag, recipe, option: command.split(' ').includes('--checkout-packages') }, `${tag}/${s.name}`).toEqual({
          bundle: fileOf(s),
          entry: s.entry,
          tag,
          recipe: RECIPE,
          option: s.option !== undefined
        })
        const banner = readFileSync(join(READERS, tag, fileOf(s)), 'utf8').split('\n', 1)[0]
        expect(banner, `${tag}/${s.name}`).toBe(`// Reader snapshot ${fileOf(s)}: ${s.entry} at ${tag} (${commit}),`)
      }
    }
    // A slot runs a body at the tag, or names why it never will.
    expect(SLOTS.filter((s) => (s.body === undefined) === (s.limit === undefined)).map((s) => s.name)).toEqual([])
  })

  // S5 (W-64 row c): v0.1.66's open and its query builder run the release-1 candidate's own FTS code (its trigger block
  // and fts.ts are HEAD's but for comments: T11.7's design, finding 3). A renamed trigger, a lost style marker, other FTS
  // columns or another tokenizer would make release 1 rewrite the triggers at every switch, or miss HEAD's rows.
  it("S5: v0.1.66's open leaves HEAD's FTS triggers, handles, columns and tokenizer, and its query finds HEAD's rows, not the checkpoint (W-64 c)", () => {
    ftsDuty(readerSnapshot<OpenReader>('v0.1.66', 'open-database.cjs'), readerSnapshot<FtsReader>('v0.1.66', 'fts-query.cjs'))
  })

  // S6 (W-64 row f): v0.1.66's backfillOcrMeta and ocr-meta.ts are the candidate's but for comments (finding 3).
  it("S6: v0.1.66's open leaves the OCR sidecar HEAD's setDocumentOcr wrote, and every byte (W-64 f)", () => {
    ocrDuty(readerSnapshot<OpenReader>('v0.1.66', 'open-database.cjs'))
  })

  // S7 (the W-62 yaml slot's form): until the tag the candidate's validator is HEAD's (runtime-sources.ts and manifest.ts
  // are identical at v0.1.66), so this is v0.1.66, a release on users' drives, reading the yaml a refreshed drive gets.
  it("S7: v0.1.66's validator accepts the committed runtime-sources.yaml with the families HEAD reads (W-62)", () => {
    runtimeSourcesDuty(readerSnapshot('v0.1.66', 'runtime-sources.cjs'))
  })
})

describe("reader snapshots: release 1's own readers over what HEAD writes (T11.14 fills the slots at the tag)", () => {
  const release1 = async <T,>(name: string): Promise<T> => readerSnapshot<T>(RELEASE_1_TAG ?? expect.unreachable('no release-1 tag'), fileOf(slotNamed(name)))
  for (const slot of SLOTS) {
    const skip = slot.limit ?? (RELEASE_1_TAG === null ? WAITS : null)
    it.skipIf(skip !== null)(`release 1's ${slot.name} (${slot.w}) reads ${slot.reads}${skip === null ? '' : `: ${skip}`}`, async () => {
      await (slot.body ?? expect.unreachable(`${slot.name} has no body`))(release1, (RELEASE_1_TAG ?? '').slice(1))
    })
  }
})
