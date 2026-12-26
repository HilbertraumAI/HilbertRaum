import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { SQLInputValue } from 'node:sqlite'
import type { Db } from '../../src/main/services/db'
import { deleteDocument } from '../../src/main/services/ingestion'
import { freshWorkspaceDb } from '../helpers/db-fixtures'
import { DESKTOP_ROOT } from '../helpers/repo-files'

// W-64's document delete (app-update plan T11.7; record section 7.7, first duty; Δ-146): release 1's `deleteDocument`
// must still delete a document from a database a later version made. Its bundle is never cut (it would carry pdf.js,
// mammoth, jszip and papaparse: reader-snapshots.test.ts names the limit), so the duty is proved in two halves.
//
// D1, HEAD's half: HEAD's own delete (release 1's until the tag) on a database HEAD made with every table holding a row,
// and every table with a foreign-key path to `documents` holding one on the doomed document. A table added later that
// blocks the delete, survives it, or is touched by it fails here; the seeder reads the schema, so a new table is seeded
// without a line in this file (one with a CHECK or a self-key the generic value cannot meet fails the seeding, by name).
//
// D2, the skew half: what only release 1's code would show is a later table with a plain foreign key (no ON DELETE) onto
// release 1's rows, which release 1's ordered delete never clears: under `foreign_keys = ON` its delete then fails. So
// every foreign key of a fresh database declares CASCADE or SET NULL, which SQLite runs whatever binary deletes, or is
// one of the plain keys release 1 clears itself (`readers/f27-plain-fks/plain-fks.json`, written from record §7.7).

interface ForeignKey {
  table: string
  from: string
  references: string
  to: string | null
  on_delete: string
}

const keyName = (k: { table: string; from: string; references: string; to: string | null }): string => `${k.table}.${k.from} -> ${k.references}.${k.to}`

/** The tables of `sqlite_master` (no `sqlite_*`), split into FTS5 virtual tables, their shadow tables and the rest. */
function tablesOf(db: Db): { plain: string[]; fts: string[] } {
  const rows = db.prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all() as Array<{ name: string; sql: string }>
  const fts = rows.filter((r) => /^CREATE VIRTUAL TABLE/i.test(r.sql)).map((r) => r.name)
  const shadow = (name: string): boolean => fts.some((v) => ['config', 'content', 'data', 'docsize', 'idx'].some((s) => name === `${v}_${s}`))
  return { plain: rows.map((r) => r.name).filter((n) => !fts.includes(n) && !shadow(n)), fts }
}

function foreignKeys(db: Db, table: string): ForeignKey[] {
  const rows = db.prepare('SELECT "table", "from", "to", on_delete FROM pragma_foreign_key_list(?)').all(table) as Array<{
    table: string
    from: string
    to: string | null
    on_delete: string
  }>
  return rows.map((k) => ({ table, from: k.from, references: k.table, to: k.to, on_delete: k.on_delete }))
}

type Lineage = 'doomed' | 'kept' | 'single'
interface Seeded {
  /** Per table, the rowid of each lineage's row. */
  rowids: Map<string, Map<Lineage, number>>
  /** Tables with a foreign-key path to `documents` (they hold a doomed and a kept row; the others one row). */
  onDocument: Set<string>
}

/** A value for a column the seeder must fill (NOT NULL without default, or part of the key): by its declared type. */
function seedValue(table: string, column: string, type: string, lineage: Lineage): SQLInputValue {
  const n = lineage === 'kept' ? 2 : 1
  const t = type.toUpperCase()
  if (t.includes('INT')) return n // 1 also meets local_api_token's CHECK (id = 1)
  if (t.includes('REAL') || t.includes('FLOA') || t.includes('DOUB')) return n + 0.5
  if (t.includes('BLOB')) return new Uint8Array([n, 0, 0, 0])
  return `${table}.${column}.${lineage}`
}

/**
 * Fills every plain table in foreign-key order: `documents` and each table on a path to it get a doomed and a kept row
 * (each key pointing at its own lineage's parent), every other table one row. Columns that are NOT NULL without a
 * default, or part of the key, get a value; a self-key stays NULL; the FTS tables fill through HEAD's own triggers.
 */
function seedEveryTable(db: Db, plain: string[]): Seeded {
  const keys = new Map(plain.map((t) => [t, foreignKeys(db, t).filter((k) => k.references !== t)]))
  const onDocument = new Set(['documents'])
  for (let grew = true; grew; ) {
    grew = false
    for (const t of plain) {
      if (!onDocument.has(t) && keys.get(t)!.some((k) => onDocument.has(k.references))) {
        onDocument.add(t)
        grew = true
      }
    }
  }
  const rowids = new Map<string, Map<Lineage, number>>()
  const pending = [...plain]
  while (pending.length > 0) {
    const ready = pending.filter((t) => keys.get(t)!.every((k) => rowids.has(k.references)))
    expect(ready, `no table can be seeded next among ${pending.join(', ')} (a foreign-key cycle)`).not.toEqual([])
    for (const t of ready) {
      pending.splice(pending.indexOf(t), 1)
      const columns = db.prepare('SELECT name, type, "notnull", dflt_value, pk, hidden FROM pragma_table_xinfo(?)').all(t) as Array<{
        name: string
        type: string
        notnull: number
        dflt_value: string | null
        pk: number
        hidden: number
      }>
      const selfKeys = new Set(foreignKeys(db, t).filter((k) => k.references === t).map((k) => k.from))
      const lineages: Lineage[] = onDocument.has(t) ? ['doomed', 'kept'] : ['single']
      const made = new Map<Lineage, number>()
      for (const lineage of lineages) {
        const values = new Map<string, SQLInputValue>()
        for (const c of columns) {
          if (c.hidden !== 0 || selfKeys.has(c.name)) continue
          const key = keys.get(t)!.find((k) => k.from === c.name)
          if (key) {
            const parentRow = rowids.get(key.references)!.get(onDocument.has(key.references) ? lineage : 'single')!
            const column = key.to ?? 'rowid'
            values.set(c.name, (db.prepare(`SELECT "${column}" AS v FROM "${key.references}" WHERE rowid = ?`).get(parentRow) as { v: SQLInputValue }).v)
          } else if (c.pk > 0 || (c.notnull === 1 && c.dflt_value === null)) {
            values.set(c.name, seedValue(t, c.name, c.type, lineage))
          }
        }
        const names = [...values.keys()]
        const sql = `INSERT INTO "${t}" (${names.map((n) => `"${n}"`).join(', ')}) VALUES (${names.map(() => '?').join(', ')}) RETURNING rowid AS r`
        let row: { r: number }
        try {
          row = db.prepare(sql).get(...values.values()) as { r: number }
        } catch (err) {
          throw new Error(`seeding ${t} (${lineage}) failed: ${(err as Error).message}; give the column a value in seedValue`)
        }
        made.set(lineage, Number(row.r))
      }
      rowids.set(t, made)
    }
  }
  return { rowids, onDocument }
}

const rowsOf = (db: Db, table: string): Array<Record<string, unknown>> =>
  db.prepare(`SELECT rowid AS __rowid, * FROM "${table}" ORDER BY rowid`).all() as Array<Record<string, unknown>>

/** Each FTS5 table's base table and the column that names a base row (a new FTS table needs its line here). */
const FTS_BASES: Record<string, { base: string; handle: string }> = {
  chunks_fts: { base: 'chunks', handle: 'chunk_id' },
  messages_fts: { base: 'messages', handle: 'message_id' }
}

describe("W-64's document delete: release 1's delete on what a later version writes (T11.7; record section 7.7)", () => {
  it("D1: HEAD's deleteDocument deletes a document from a database with every table populated: no error, no dangling key, no row left on it, every other row as it was", () => {
    const { db, root } = freshWorkspaceDb('document-delete-every-table')
    try {
      const { plain, fts } = tablesOf(db)
      expect(fts.filter((t) => FTS_BASES[t] === undefined)).toEqual([])
      const seeded = seedEveryTable(db, plain)
      const doomedId = (db.prepare('SELECT id FROM documents WHERE rowid = ?').get(seeded.rowids.get('documents')!.get('doomed')!) as { id: string }).id

      // Precondition: every table holds a row (the FTS tables through HEAD's triggers), every table on a path to
      // `documents` one on the doomed document, and nothing dangles before the delete.
      const empty = [...plain, ...fts].filter((t) => rowsOf(db, t).length === 0)
      expect(empty, 'tables holding no row').toEqual([])
      expect([...seeded.onDocument].filter((t) => !seeded.rowids.get(t)!.has('doomed'))).toEqual([])
      expect(seeded.onDocument.size).toBeGreaterThan(1)
      expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([])

      const before = new Map([...plain, ...fts].map((t) => [t, rowsOf(db, t)]))
      const doomedRow = (t: string, row: Record<string, unknown>): boolean => {
        if (FTS_BASES[t]) {
          const { base, handle } = FTS_BASES[t]
          const ids = (before.get(base) ?? []).filter((r) => doomedRow(base, r)).map((r) => r.id)
          return ids.includes(row[handle])
        }
        return seeded.rowids.get(t)?.get('doomed') === row.__rowid
      }

      deleteDocument(db, join(root, 'store'), doomedId)

      expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([])
      expect(db.prepare('SELECT COUNT(*) AS n FROM documents WHERE id = ?').get(doomedId)).toEqual({ n: 0 })
      for (const t of [...plain, ...fts]) {
        // No row left on the doomed document, and every other row, the kept document's included, as it was.
        expect(rowsOf(db, t), t).toEqual(before.get(t)!.filter((row) => !doomedRow(t, row)))
      }
    } finally {
      db.close()
    }
  })

  it('D2: every foreign key of a fresh database declares ON DELETE CASCADE or SET NULL, or is a plain key release 1 clears itself (plain-fks.json)', () => {
    const golden = JSON.parse(readFileSync(join(DESKTOP_ROOT, 'tests', 'fixtures', 'readers', 'f27-plain-fks', 'plain-fks.json'), 'utf8')) as {
      plain: Array<{ table: string; from: string; references: string; to: string }>
    }
    const cleared = new Set(golden.plain.map(keyName))
    const { db } = freshWorkspaceDb('document-delete-fks')
    let keys: ForeignKey[]
    try {
      keys = tablesOf(db).plain.flatMap((t) => foreignKeys(db, t))
    } finally {
      db.close()
    }
    expect(keys.length).toBeGreaterThan(0)
    const uncleared = keys.filter((k) => k.on_delete !== 'CASCADE' && k.on_delete !== 'SET NULL' && !cleared.has(keyName(k)))
    expect(uncleared.map((k) => `${keyName(k)} ON DELETE ${k.on_delete}`)).toEqual([])
  })
})
