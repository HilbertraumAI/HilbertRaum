import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { openDatabase, type Db } from '../../src/main/services/db'
import { tempRoot } from '../helpers/db-fixtures'
import { builderConfig, DESKTOP_ROOT, repoText } from '../helpers/repo-files'

// W-68 and W-39 (app-update plan T11.7; record sections 7.6 and 7.7): a later version's schema texts must run on release
// 1's SQLite, the floor every later workspace is opened under after a switch back. W1 scans every CREATE and ALTER text
// HEAD's open runs, on this leg's SQLite; W2 ties the floor to the Electron the build uses and says whether this leg's
// SQLite is at or below the floor, so that W1's green here is a run on the floor's features.
//
// W1 wraps node:sqlite's own `DatabaseSync.prototype.exec` and `prepare` (the class db.ts loads through
// `createRequire(process.execPath)`), restored in `finally` (T11.7 design R-6: the prototype is the worker's, so the
// wrap lives in this file alone, around one open at a time). No product seam: db.ts is called as the app calls it.

const { DatabaseSync } = createRequire(process.execPath)('node:sqlite') as typeof import('node:sqlite')

/** Runs `run` with every SQL text `exec`/`prepare` receives in this process recorded; the prototype is restored after. */
function captureStatements(run: () => void): string[] {
  const texts: string[] = []
  const restore: Array<() => void> = []
  try {
    for (const method of ['exec', 'prepare'] as const) {
      let owner: object | null = DatabaseSync.prototype
      while (owner !== null && !Object.prototype.hasOwnProperty.call(owner, method)) owner = Object.getPrototypeOf(owner) as object | null
      if (owner === null) throw new Error(`node:sqlite's DatabaseSync has no ${method}`)
      const home = owner
      const descriptor = Object.getOwnPropertyDescriptor(home, method)!
      const original = descriptor.value as (this: unknown, sql: unknown, ...rest: unknown[]) => unknown
      Object.defineProperty(home, method, {
        ...descriptor,
        value: function (this: unknown, sql: unknown, ...rest: unknown[]): unknown {
          if (typeof sql === 'string') texts.push(sql)
          return original.call(this, sql, ...rest)
        }
      })
      restore.push(() => Object.defineProperty(home, method, descriptor))
    }
    run()
  } finally {
    for (const undo of restore.reverse()) undo()
  }
  return texts
}

interface Created {
  kind: 'TABLE' | 'VIRTUAL TABLE' | 'INDEX' | 'TRIGGER' | 'VIEW'
  temp: boolean
  name: string
}

/** The CREATE statements in the recorded texts (comments and string literals blanked first, so neither counts). */
function createdBy(texts: string[]): Created[] {
  const create = /\bCREATE\s+(TEMP\s+|TEMPORARY\s+)?(?:UNIQUE\s+)?(VIRTUAL\s+)?(TABLE|INDEX|TRIGGER|VIEW)\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:(\w+)\.)?["`[]?(\w+)/gi
  return texts.flatMap((sql) =>
    [...sql.replace(/--[^\n]*/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/'(?:[^']|'')*'/g, "''").matchAll(create)].map((m) => ({
      kind: (m[2] ? `VIRTUAL ${m[3].toUpperCase()}` : m[3].toUpperCase()) as Created['kind'],
      temp: m[1] !== undefined || m[4]?.toLowerCase() === 'temp',
      name: m[5].toLowerCase()
    }))
  )
}

const isAlter = (sql: string): boolean => /^\s*ALTER\s+TABLE\b/i.test(sql)

/** The `ensureColumn(db, '<table>', '<column>', '<ddl>')` calls in db.ts's source: the ALTERs only an old file reaches. */
function ensureColumnCalls(): { literal: Array<{ table: string; column: string; ddl: string }>; other: string[] } {
  const source = repoText('apps', 'desktop', 'src', 'main', 'services', 'db.ts')
  const literal: Array<{ table: string; column: string; ddl: string }> = []
  const other: string[] = []
  for (const call of source.matchAll(/(?<!function )\bensureColumn\(([^)]*)\)/g)) {
    const m = /^\s*db\s*,\s*'(\w+)'\s*,\s*'(\w+)'\s*,\s*'([^']+)'\s*$/.exec(call[1])
    if (m) literal.push({ table: m[1], column: m[2], ddl: m[3] })
    else other.push(call[0])
  }
  return { literal, other }
}

/** v0.1.60's own open (the committed reader snapshot, W-53): a file it makes lacks every later column and trigger. */
const v0160 = (): { openDatabase(path: string): Db } =>
  createRequire(__filename)(join(__dirname, '..', 'fixtures', 'readers', 'v0.1.60', 'open-database.cjs')) as { openDatabase(path: string): Db }

interface Floor {
  release1: { sqlite: string; electron: string } | null
  candidate: { sqlite: string; electron: string }
}
const FLOOR_FILE = join(DESKTOP_ROOT, 'tests', 'fixtures', 'readers', 'w68-sqlite-floor', 'floor.json')
/** Read at collection, for W2 (b)'s skip; a missing or unreadable file is the rows' failure, not the file's. */
const FLOOR: Floor | Error = ((): Floor | Error => {
  try {
    return JSON.parse(readFileSync(FLOOR_FILE, 'utf8')) as Floor
  } catch (err) {
    return err as Error
  }
})()
const floorOf = (f: Floor): string => (f.release1 ?? f.candidate).sqlite
const versionParts = (v: string): number[] | null => {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v)
  return m ? m.slice(1).map(Number) : null
}
function compareVersions(a: number[], b: number[]): number {
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i]
  return 0
}
const HOST_SQLITE = process.versions.sqlite ?? ''
const ABOVE_FLOOR = ((): boolean => {
  if (FLOOR instanceof Error) return false
  const host = versionParts(HOST_SQLITE)
  const floor = versionParts(floorOf(FLOOR))
  return host !== null && floor !== null && compareVersions(host, floor) > 0
})()

describe("W-68: every schema text HEAD's open runs, on this leg's SQLite (T11.7)", () => {
  it("W1: HEAD's open of a fresh file and of v0.1.60's file runs only texts this SQLite takes; every ensureColumn ALTER runs on a table holding a row; every object comes from a recorded CREATE", () => {
    const root = tempRoot('sqlite-schema-floor')
    let freshObjects: Array<{ type: string; name: string; temp: boolean }> = []
    const freshTexts = captureStatements(() => {
      const db = openDatabase(join(root, 'fresh.sqlite'))
      try {
        const read = (master: string, temp: boolean): Array<{ type: string; name: string; temp: boolean }> =>
          (db.prepare(`SELECT type, name FROM ${master} ORDER BY type, name`).all() as Array<{ type: string; name: string }>).map((o) => ({ ...o, temp }))
        freshObjects = [...read('sqlite_master', false), ...read('sqlite_temp_master', true)]
      } finally {
        db.close()
      }
    })
    const old = v0160().openDatabase(join(root, 'old.sqlite'))
    old.close()
    const oldTexts = captureStatements(() => openDatabase(join(root, 'old.sqlite')).close())
    const texts = [...freshTexts, ...oldTexts]

    // (a) Every ensureColumn call is literal, and each ALTER runs on a stand-in table that holds a row (as a used
    // workspace's would: SQLite takes a NOT NULL column without a default only on an empty table). No ALTER the open ran
    // is outside the list.
    const calls = ensureColumnCalls()
    expect(calls.other, 'ensureColumn calls with a non-literal argument').toEqual([])
    expect(calls.literal.length).toBeGreaterThan(0)
    const alters = new Set(calls.literal.map((c) => `ALTER TABLE ${c.table} ADD COLUMN ${c.ddl}`))
    expect(texts.filter(isAlter).filter((sql) => !alters.has(sql))).toEqual([])
    const refused: string[] = []
    const stand = new DatabaseSync(':memory:')
    try {
      for (const c of calls.literal) {
        try {
          stand.exec(`CREATE TABLE "${c.table}"(x); INSERT INTO "${c.table}"(x) VALUES (1); ALTER TABLE ${c.table} ADD COLUMN ${c.ddl}; DROP TABLE "${c.table}"`)
        } catch (err) {
          refused.push(`${c.table}.${c.column} (${c.ddl}): ${(err as Error).message}`)
          stand.exec(`DROP TABLE IF EXISTS "${c.table}"`)
        }
      }
    } finally {
      stand.close()
    }
    expect(refused, `ALTERs SQLite ${HOST_SQLITE} refuses`).toEqual([])

    // (b) Every object of the fresh open, FTS5 shadow tables and SQLite's own aside, was made by a recorded CREATE of its
    // kind (main or TEMP): no schema comes from outside the statements the scan sees.
    const made = createdBy(freshTexts)
    const virtual = made.filter((c) => c.kind === 'VIRTUAL TABLE').map((c) => c.name)
    const shadow = (name: string): boolean => virtual.some((v) => ['config', 'content', 'data', 'docsize', 'idx'].some((s) => name === `${v}_${s}`))
    const kinds: Record<string, Array<Created['kind']>> = { table: ['TABLE', 'VIRTUAL TABLE'], index: ['INDEX'], trigger: ['TRIGGER'], view: ['VIEW'] }
    const objects = freshObjects.filter((o) => !o.name.startsWith('sqlite_') && !shadow(o.name.toLowerCase()))
    expect(objects.length).toBeGreaterThan(0)
    const unmade = objects.filter((o) => !made.some((c) => c.name === o.name.toLowerCase() && c.temp === o.temp && (kinds[o.type] ?? []).includes(c.kind)))
    expect(unmade).toEqual([])

    // (c) The scan saw the open: each kind of text db.ts runs is among the recorded ones.
    const all = createdBy(texts)
    const seen = new Set([...all.map((c) => c.kind), ...(all.some((c) => c.temp) ? ['TEMP'] : []), ...(texts.some(isAlter) ? ['ALTER'] : [])])
    expect(['TABLE', 'VIRTUAL TABLE', 'INDEX', 'TRIGGER', 'TEMP', 'ALTER'].filter((k) => !seen.has(k))).toEqual([])
  })
})

describe('W-39: the SQLite floor and this leg (T11.7; P11b ruling OQ-3)', () => {
  it("W2 (a): floor.json's candidate is the Electron electron-builder.yml builds with", () => {
    if (FLOOR instanceof Error) throw FLOOR
    expect(String(builderConfig().electronVersion)).toBe(FLOOR.candidate.electron)
    expect(versionParts(FLOOR.candidate.sqlite), FLOOR.candidate.sqlite).not.toBeNull()
  })

  const floorText = FLOOR instanceof Error ? '(floor.json unreadable)' : floorOf(FLOOR)
  it.skipIf(ABOVE_FLOOR)(
    `W2 (b): this leg's SQLite ${HOST_SQLITE} is not above the floor ${floorText}, so W1 ran on the floor's features${
      ABOVE_FLOOR ? `: skipped, ${HOST_SQLITE} is above the floor, so W1 here says nothing about the floor; a leg at the floor must run it, and no row checks that one does (OQ-3)` : ''
    }`,
    () => {
      if (FLOOR instanceof Error) throw FLOOR
      const floor = versionParts(floorOf(FLOOR))
      const host = versionParts(HOST_SQLITE)
      expect({ floor, host }, `floor ${floorOf(FLOOR)}, this leg ${HOST_SQLITE}`).toEqual({ floor: expect.any(Array), host: expect.any(Array) })
      expect(compareVersions(host!, floor!), `this leg's SQLite ${HOST_SQLITE}, the floor ${floorOf(FLOOR)}`).toBeLessThanOrEqual(0)
    }
  )
})
