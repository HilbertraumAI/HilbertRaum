import { describe, expect, it } from 'vitest'

// The app's synced-folder check (app-update T7.1 part A; docs/app-updates.md §5.4 "PR-7b's hand-off values", the row
// "The app's synced-folder check"): main/services/updates/synced-folder.ts against T7.0g's golden
// (tests/fixtures/updates/handoff/synced-folder.json, written from the record before the module existed). Each vector
// names the root, the environment or the homes, the real paths the host would answer and the files it would read; the
// host calls are those two maps, so every Windows and POSIX vector runs on every system (the module takes the system as
// an input and uses the path rules of the system it is told). The import's refusal by the check (the golden's `import`
// cases) runs in tests/unit/updates-handoff.test.ts, on a real drive.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { isSyncedFolder, SYNC_INFO_MAX_BYTES } from '../../src/main/services/updates/synced-folder'
import { DESKTOP_ROOT } from '../helpers/repo-files'

interface WinVector {
  id: string
  root: string
  env: Record<string, string>
  realpath?: Record<string, string>
  files?: Record<string, { text: string } | { bytes: number }>
  synced: boolean
}
interface PosixVector {
  id: string
  platform: 'darwin' | 'linux'
  root: string
  home: { homedir: string; userInfo: string }
  realpath?: Record<string, string>
  synced: boolean
}
const GOLDEN = JSON.parse(readFileSync(join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates', 'handoff', 'synced-folder.json'), 'utf8')) as {
  win32: { vectors: WinVector[] }
  posix: { vectors: PosixVector[] }
  import: { cases: Array<{ id: string }> }
}

/** The host's real path: the vector's map, else the path as given (a path with no link on its way). */
const realpathOf =
  (map: Record<string, string> = {}) =>
  (path: string): string | null =>
    map[path] ?? path

/** The bounded reader's answer for a vector's file: its text's bytes, or as many bytes as it names; null: no file. */
function readerOf(files: WinVector['files'] = {}, asked: string[] = []): (path: string) => Promise<Uint8Array | null> {
  return async (path) => {
    asked.push(path)
    const file = files[path]
    if (file === undefined) return null
    return 'text' in file ? Buffer.from(file.text, 'utf8') : Buffer.alloc(Math.min(file.bytes, SYNC_INFO_MAX_BYTES + 1), 0x20)
  }
}

describe('isSyncedFolder: Windows (synced-folder.json win32)', () => {
  it.each(GOLDEN.win32.vectors.map((v) => [v.id, v] as const))('%s', async (_id, vector) => {
    const synced = await isSyncedFolder({ platform: 'win32', root: vector.root, env: vector.env, home: [], readFile: readerOf(vector.files), realpath: realpathOf(vector.realpath) })
    expect(synced).toBe(vector.synced)
  })

  it('reads only the two info.json files under drive-letter APPDATA and LOCALAPPDATA, never a network path', async () => {
    const asked: string[] = []
    const env = { APPDATA: 'C:\\Users\\user\\AppData\\Roaming', LOCALAPPDATA: '\\\\server\\profiles\\user\\AppData\\Local', OneDrive: 'C:\\Users\\user\\OneDrive' }
    await isSyncedFolder({ platform: 'win32', root: 'E:\\', env, home: [], readFile: readerOf({}, asked), realpath: realpathOf() })
    expect(asked).toEqual(['C:\\Users\\user\\AppData\\Roaming\\Dropbox\\info.json'])
  })

  it('a reader that rejects names no folder (the check never throws)', async () => {
    const synced = await isSyncedFolder({
      platform: 'win32',
      root: 'C:\\Users\\user\\Dropbox\\Kit',
      env: { LOCALAPPDATA: 'C:\\Users\\user\\AppData\\Local' },
      home: [],
      readFile: () => Promise.reject(Object.assign(new Error('held'), { code: 'EBUSY' })),
      realpath: () => null
    })
    expect(synced).toBe(false)
  })
})

describe('isSyncedFolder: macOS and Linux (synced-folder.json posix)', () => {
  it.each(GOLDEN.posix.vectors.map((v) => [v.id, v] as const))('%s', async (_id, vector) => {
    const synced = await isSyncedFolder({
      platform: vector.platform,
      root: vector.root,
      env: {},
      home: [vector.home.homedir, vector.home.userInfo],
      readFile: () => Promise.reject(new Error('the POSIX rule reads no file')),
      realpath: realpathOf(vector.realpath)
    })
    expect(synced).toBe(vector.synced)
  })

  it('a root whose real path cannot be read is not refused', async () => {
    const synced = await isSyncedFolder({
      platform: 'darwin',
      root: '/Users/user/Library/CloudStorage/Box/Kit',
      env: {},
      home: ['/Users/user'],
      readFile: () => Promise.resolve(null),
      realpath: () => null
    })
    expect(synced).toBe(false)
  })
})
