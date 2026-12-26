import { describe, it, expect } from 'vitest'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, existsSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'

// Image-analysis history storage (image-understanding history). Mirrors the documents
// encrypted-copy contract: the image rests ENCRYPTED on disk when a cipher is supplied (no
// plaintext leak), round-trips byte-for-byte, and deleting a session SHREDS the stored image
// and CASCADE-removes its turns. Plaintext mode stores a raw copy (same as documents).

import { openDatabase, type Db } from '../../src/main/services/db'
import {
  addImageTurn,
  clearImageSessions,
  createImageSession,
  deleteImageSession,
  getImageSession,
  imagesDir,
  listImageSessions
} from '../../src/main/services/vision/history'
import { testCipher } from '../helpers/test-cipher'
import { FOLDER_LINKS, unlinkFolder } from '../helpers/folder-links'

// A recognizable image-byte pattern no real PNG header would contain — lets us assert the
// ENCRYPTED copy never leaks the plaintext bytes to disk.
const SENTINEL = new Uint8Array([0xab, 0xcd, 0xef, 0x10, 0x20, 0x30, 0x40, 0x50])

function freshWorkspace(): { db: Db; workspacePath: string } {
  const root = mkdtempSync(join(tmpdir(), 'hilbertraum-imghist-'))
  return { db: openDatabase(join(root, 'hilbertraum.sqlite')), workspacePath: root }
}

function leaks(dir: string, needle: Uint8Array): string[] {
  const want = Buffer.from(needle)
  return readdirSync(dir).filter((name) => readFileSync(join(dir, name)).includes(want))
}

describe('image history — encrypted storage', () => {
  it('stores the image ENCRYPTED (no plaintext leak) and round-trips it byte-for-byte', async () => {
    const { db, workspacePath } = freshWorkspace()
    const dir = imagesDir(workspacePath)
    const cipher = testCipher()

    const id = await createImageSession(
      db,
      dir,
      { imageBytes: SENTINEL, mimeType: 'image/png', name: 'secret.png', width: 4, height: 2 },
      cipher
    )

    // On-disk: exactly one .enc sidecar, no transient temp, no plaintext leak.
    const stored = readdirSync(dir)
    expect(stored).toHaveLength(1)
    expect(stored[0]).toMatch(/\.enc$/)
    expect(leaks(dir, SENTINEL)).toEqual([])

    // Reopening decrypts back to the original bytes.
    const detail = await getImageSession(db, dir, id, cipher)
    expect(detail).not.toBeNull()
    expect(Buffer.from(detail!.imageBytes).equals(Buffer.from(SENTINEL))).toBe(true)
    expect(detail!.title).toBe('secret.png')
    expect(detail!.mimeType).toBe('image/png')
    expect(detail!.width).toBe(4)
    expect(detail!.height).toBe(2)
  })

  it('stores a RAW copy in plaintext mode (no cipher), like documents', async () => {
    const { db, workspacePath } = freshWorkspace()
    const dir = imagesDir(workspacePath)

    const id = await createImageSession(
      db,
      dir,
      { imageBytes: SENTINEL, mimeType: 'image/jpeg', name: 'plain.jpg' },
      null
    )
    const stored = readdirSync(dir)
    expect(stored).toHaveLength(1)
    expect(stored[0]).toMatch(/\.jpg$/)

    const detail = await getImageSession(db, dir, id, null)
    expect(Buffer.from(detail!.imageBytes).equals(Buffer.from(SENTINEL))).toBe(true)
  })
})

describe('image history — turns + list', () => {
  it('appends turns (oldest first) and lists sessions newest-first with a turn count', async () => {
    const { db, workspacePath } = freshWorkspace()
    const dir = imagesDir(workspacePath)

    const a = await createImageSession(db, dir, { imageBytes: SENTINEL, mimeType: 'image/png', name: 'a.png' }, null)
    addImageTurn(db, a, 'q1', 'answer one')
    addImageTurn(db, a, 'q2', 'answer two')
    // A small gap so b's updated_at is strictly later (ISO-8601 ms resolution) — the list is
    // ordered newest-first by updated_at. A clock-advance, not a sync point (TS-1: justified
    // fixed sleep).
    await new Promise((r) => setTimeout(r, 5))
    const b = await createImageSession(db, dir, { imageBytes: SENTINEL, mimeType: 'image/png', name: 'b.png' }, null)
    addImageTurn(db, b, 'only', 'b answer')

    const list = listImageSessions(db)
    expect(list).toHaveLength(2)
    // b was updated most recently → first.
    expect(list[0].title).toBe('b.png')
    expect(list[0].turnCount).toBe(1)
    expect(list[0].firstQuestion).toBe('only')
    const aRow = list.find((s) => s.id === a)!
    expect(aRow.turnCount).toBe(2)
    expect(aRow.firstQuestion).toBe('q1')

    const detail = (await getImageSession(db, dir, a, null))!
    expect(detail.turns.map((t) => t.question)).toEqual(['q1', 'q2'])
    expect(detail.turns.map((t) => t.answer)).toEqual(['answer one', 'answer two'])
  })
})

describe('image history — delete', () => {
  it('shreds the stored image and CASCADE-removes its turns', async () => {
    const { db, workspacePath } = freshWorkspace()
    const dir = imagesDir(workspacePath)
    const cipher = testCipher()

    const id = await createImageSession(db, dir, { imageBytes: SENTINEL, mimeType: 'image/png', name: 'gone.png' }, cipher)
    addImageTurn(db, id, 'q', 'a')
    const storedName = readdirSync(dir)[0]
    expect(existsSync(join(dir, storedName))).toBe(true)

    await deleteImageSession(db, dir, id)

    // File shredded + unlinked; rows gone (turns cascade).
    expect(existsSync(join(dir, storedName))).toBe(false)
    expect(listImageSessions(db)).toHaveLength(0)
    const turns = db.prepare('SELECT COUNT(*) AS n FROM image_turns WHERE session_id = ?').get(id) as {
      n: number
    }
    expect(turns.n).toBe(0)
    // Reopening a deleted session is a clean null.
    expect(await getImageSession(db, dir, id, cipher)).toBeNull()
  })

  // T2.7 security fix round (F-3, FU-P2-6): the delete shredded `images/<stored_name>` with no check, so a row whose
  // `stored_name` holds `..` (a later version's, or one in a database the app did not make) had a file outside the store
  // shredded. Now only a bare name inside the store folder is shredded; the row goes, and a file elsewhere stays.
  it('a row whose stored_name leads out of the store: the row goes, the file it names stays (F-3)', async () => {
    const { db, workspacePath } = freshWorkspace()
    const dir = imagesDir(workspacePath)
    const id = await createImageSession(db, dir, { imageBytes: SENTINEL, mimeType: 'image/png', name: 'a.png' }, testCipher())
    const victim = join(workspacePath, 'victim.png')
    writeFileSync(victim, 'USER FILE: a photo')
    db.prepare('UPDATE image_sessions SET stored_name = ? WHERE id = ?').run(`..${sep}victim.png`, id)

    await deleteImageSession(db, dir, id)

    expect(listImageSessions(db)).toHaveLength(0)
    expect(readFileSync(victim, 'utf8')).toBe('USER FILE: a photo')
  })

  // docs/app-updates.md §7.7, "A later version removes its own orphans": as for a document's stored copy, release 1 shreds
  // the one image file a row names. Files a later version keeps beside it, and a folder with the session's id, stay.
  it.each([
    ['delete', (db: Db, dir: string, id: string) => deleteImageSession(db, dir, id)],
    ['clear', (db: Db, dir: string) => clearImageSessions(db, dir)]
  ])("files of a later version beside the stored image stay byte for byte: %s removes the row and its own image only (§7.7)", async (_label, remove) => {
    const { db, workspacePath } = freshWorkspace()
    const dir = imagesDir(workspacePath)
    const id = await createImageSession(db, dir, { imageBytes: SENTINEL, mimeType: 'image/png', name: 'a.png' }, testCipher())
    const [image] = readdirSync(dir)
    const later = [`${image}.thumb`, `${id}.v2.png.enc`, `${id}.png`, `${id}.json`, join(id, 'crop-1.png')]
    mkdirSync(join(dir, id))
    for (const name of later) writeFileSync(join(dir, name), `LATER VERSION: ${name}`)

    await remove(db, dir, id)

    expect(listImageSessions(db)).toHaveLength(0)
    expect(existsSync(join(dir, image))).toBe(false)
    const kept = later.filter((name) => existsSync(join(dir, name)))
    expect(kept.map((name) => [name, readFileSync(join(dir, name), 'utf8')])).toEqual(
      later.map((name) => [name, `LATER VERSION: ${name}`])
    )
  })

  // T2.7 security re-check 1 (N-2): with `images/` itself a link to a folder elsewhere, every bare name there passed the
  // guard above (the store was compared with itself). Containment is judged from the workspace folder now, as the start's
  // sweep judges a store (T2.9 R2-3): behind a linked images folder neither a delete nor a clear shreds anything. The
  // cost, recorded: an images folder a user keeps behind a link of their own keeps a deleted image's encrypted copy.
  for (const [label, make, can] of FOLDER_LINKS) {
    it.skipIf(!can)(`the images folder ${label} to a folder elsewhere: a delete and a clear shred nothing behind it, the rows go (N-2)`, async () => {
      const { db, workspacePath } = freshWorkspace()
      const elsewhere = mkdtempSync(join(tmpdir(), 'hilbertraum-imghist-elsewhere-'))
      const dir = join(workspacePath, 'images')
      make(elsewhere, dir)
      try {
        const cipher = testCipher()
        const a = await createImageSession(db, dir, { imageBytes: SENTINEL, mimeType: 'image/png', name: 'a.png' }, cipher)
        await createImageSession(db, dir, { imageBytes: SENTINEL, mimeType: 'image/png', name: 'b.png' }, cipher)
        const before = Object.fromEntries(readdirSync(elsewhere).map((n) => [n, readFileSync(join(elsewhere, n)).toString('base64')]))
        expect(Object.keys(before)).toHaveLength(2)

        await deleteImageSession(db, dir, a)
        expect(await clearImageSessions(db, dir)).toBe(1)

        expect(listImageSessions(db)).toHaveLength(0)
        const after = Object.fromEntries(readdirSync(elsewhere).map((n) => [n, readFileSync(join(elsewhere, n)).toString('base64')]))
        expect(after).toEqual(before)
      } finally {
        unlinkFolder(dir)
      }
    })
  }

  it('REL-5: a failed row delete leaves the image intact — no undeletable ghost session', async () => {
    // The fix deletes the ROW first, then shreds. Inject a failure on the row delete and assert the
    // file was NOT already shredded (the pre-fix shred-then-delete order would leave a row whose
    // image is gone — an unopenable, self-only-healing ghost). With the reorder, a failed delete
    // means nothing was destroyed: the session stays fully openable.
    const { db, workspacePath } = freshWorkspace()
    const dir = imagesDir(workspacePath)
    const id = await createImageSession(
      db,
      dir,
      { imageBytes: SENTINEL, mimeType: 'image/png', name: 'keep.png' },
      null
    )
    const storedPath = join(dir, readdirSync(dir)[0])
    expect(existsSync(storedPath)).toBe(true)

    // Only the image_sessions DELETE throws; getRow's SELECT + BEGIN/ROLLBACK hit the real db.
    const wrapped = {
      exec: (sql: string) => db.exec(sql),
      prepare(sql: string) {
        if (sql.startsWith('DELETE FROM image_sessions')) {
          return {
            run: () => {
              throw new Error('injected: image_sessions delete failed')
            }
          }
        }
        return db.prepare(sql)
      }
    } as unknown as Db

    // deleteImageSession is async (F-12): the row delete throws synchronously, so the returned
    // promise REJECTS. REL-5 ordering is unchanged (row-delete-first), so nothing was destroyed.
    await expect(deleteImageSession(wrapped, dir, id)).rejects.toThrow(/injected/)

    // File never shredded (delete ran first and failed) → the session is still whole + openable.
    expect(existsSync(storedPath)).toBe(true)
    expect(listImageSessions(db)).toHaveLength(1)
    expect(await getImageSession(db, dir, id, null)).not.toBeNull()
  })
})

describe('image history — clear all (#122)', () => {
  it('removes every session + turn in one sweep, shreds every stored image, returns the count', async () => {
    const { db, workspacePath } = freshWorkspace()
    const dir = imagesDir(workspacePath)
    const cipher = testCipher()

    const a = await createImageSession(db, dir, { imageBytes: SENTINEL, mimeType: 'image/png', name: 'a.png' }, cipher)
    addImageTurn(db, a, 'q1', 'a1')
    const b = await createImageSession(db, dir, { imageBytes: SENTINEL, mimeType: 'image/jpeg', name: 'b.jpg' }, cipher)
    addImageTurn(db, b, 'q2', 'a2')
    addImageTurn(db, b, 'q3', 'a3')
    expect(readdirSync(dir)).toHaveLength(2)

    const removed = await clearImageSessions(db, dir)

    expect(removed).toBe(2)
    expect(listImageSessions(db)).toHaveLength(0)
    const turns = db.prepare('SELECT COUNT(*) AS n FROM image_turns').get() as { n: number }
    expect(turns.n).toBe(0) // cascade, both sessions
    expect(readdirSync(dir)).toHaveLength(0) // every stored image shredded + unlinked
  })

  // T2.7 security fix round (F-3): as the single delete above, for every row of the sweep.
  it('a row whose stored_name leads out of the store: the sweep removes every row and its own images, and leaves that file (F-3)', async () => {
    const { db, workspacePath } = freshWorkspace()
    const dir = imagesDir(workspacePath)
    const cipher = testCipher()
    const a = await createImageSession(db, dir, { imageBytes: SENTINEL, mimeType: 'image/png', name: 'a.png' }, cipher)
    await createImageSession(db, dir, { imageBytes: SENTINEL, mimeType: 'image/png', name: 'b.png' }, cipher)
    const victim = join(workspacePath, 'victim.png')
    writeFileSync(victim, 'USER FILE: a photo')
    const aStored = (db.prepare('SELECT stored_name FROM image_sessions WHERE id = ?').get(a) as { stored_name: string }).stored_name
    db.prepare('UPDATE image_sessions SET stored_name = ? WHERE id = ?').run(`..${sep}victim.png`, a)

    expect(await clearImageSessions(db, dir)).toBe(2)

    expect(listImageSessions(db)).toHaveLength(0)
    expect(readFileSync(victim, 'utf8')).toBe('USER FILE: a photo')
    expect(readdirSync(dir)).toEqual([aStored]) // b's image shredded; a's own file is no longer named by any row
  })

  it('an empty history is a clean no-op returning 0', async () => {
    const { db, workspacePath } = freshWorkspace()
    const dir = imagesDir(workspacePath)
    expect(await clearImageSessions(db, dir)).toBe(0)
    expect(readdirSync(dir)).toHaveLength(0)
  })

  it('REL-5: a failed row sweep destroys nothing — every session stays whole + openable', async () => {
    // Same ordering contract as the per-entry delete: rows first (one transaction), shreds only
    // after the commit. Inject a failure on the DELETE and assert no file was touched.
    const { db, workspacePath } = freshWorkspace()
    const dir = imagesDir(workspacePath)
    const id = await createImageSession(
      db,
      dir,
      { imageBytes: SENTINEL, mimeType: 'image/png', name: 'keep.png' },
      null
    )
    const storedPath = join(dir, readdirSync(dir)[0])

    const wrapped = {
      exec: (sql: string) => db.exec(sql),
      prepare(sql: string) {
        if (sql.startsWith('DELETE FROM image_sessions')) {
          return {
            run: () => {
              throw new Error('injected: image_sessions sweep failed')
            }
          }
        }
        return db.prepare(sql)
      }
    } as unknown as Db

    await expect(clearImageSessions(wrapped, dir)).rejects.toThrow(/injected/)

    expect(existsSync(storedPath)).toBe(true)
    expect(listImageSessions(db)).toHaveLength(1)
    expect(await getImageSession(db, dir, id, null)).not.toBeNull()
  })
})
