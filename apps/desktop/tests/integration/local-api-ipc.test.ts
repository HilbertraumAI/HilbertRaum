import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

// Local-API wave P4 — the three access-key IPC channels + the AppStatus surface.
// What these pin: the FULL key never crosses IPC (only a mask), copying happens
// main-side and the copy outlives neither its minute nor the app's quit, rotation also aborts
// the streams the old key let in (SEC-F6), the advertised server address follows the RUNNING
// port, and every handler refuses while a lock is under way (the AUD-02 latch; the plainly
// locked vault is ipc-lock-coverage.test.ts's generic row).

const clipboardState = vi.hoisted(() => ({
  text: '',
  cleared: 0,
  writeFails: false,
  /** What a read waits for before it answers with the text of that moment. */
  answer: async (): Promise<void> => undefined
}))
const ipcState = vi.hoisted(() => ({ handlers: new Map<string, unknown>() }))
vi.mock('electron', async () => ({
  ipcMain: {
    handle: (channel: string, fn: unknown) => ipcState.handlers.set(channel, fn),
    removeHandler: (channel: string) => ipcState.handlers.delete(channel)
  },
  app: Object.assign(new (await import('node:events')).EventEmitter(), { getVersion: () => '0.0.0-test' }),
  // As Electron 44 and later answer: a promise for every read and write, `clear` alone at once.
  clipboard: {
    writeText: async (t: string) => {
      if (clipboardState.writeFails) throw new Error('clipboard unavailable')
      clipboardState.text = t
    },
    readText: async () => {
      await clipboardState.answer()
      return clipboardState.text
    },
    clear: () => {
      clipboardState.cleared++
      clipboardState.text = ''
    }
  },
  BrowserWindow: { getFocusedWindow: () => null },
  dialog: { showSaveDialog: async () => ({ canceled: true }) }
}))

import { app } from 'electron'
import { registerLocalApiIpc } from '../../src/main/ipc/registerLocalApiIpc'
import { registerCoreIpc } from '../../src/main/ipc/registerCoreIpc'
import { createAppLifecycleHandlers, performShutdown } from '../../src/main/shutdown'
import { createPlaintextOps } from '../../src/main/services/ingestion/plaintext-ops'
import { IPC } from '../../src/shared/ipc'
import { openDatabase } from '../../src/main/services/db'
import { seedSettings, updateSettings } from '../../src/main/services/settings'
import { readToken } from '../../src/main/services/local-api/token'
import type { AppContext } from '../../src/main/services/context'
import type { AppStatus, LocalApiConnectionInfo, LocalApiStatus } from '../../src/shared/types'
import { t } from '../../src/shared/i18n'
import { tempRoot } from '../helpers/db-fixtures'
import { ANY_SENDER, invoke, type IpcHandlers } from '../helpers/ipc'
import { localApiStatus } from '../helpers/status'
import { workspaceStandIn, type WorkspaceStandIn } from '../helpers/workspace-stand-in'

const handlers = ipcState.handlers as unknown as IpcHandlers

interface Harness {
  ctx: AppContext
  workspace: WorkspaceStandIn
  db: ReturnType<typeof openDatabase>
  aborted: string[]
  status: LocalApiStatus
}

function makeHarness(opts: { unlocked?: boolean; locking?: boolean; localApi?: boolean } = {}): Harness {
  const rootPath = tempRoot('localapi-ipc')
  const workspacePath = join(rootPath, 'workspace')
  const configPath = join(rootPath, 'config')
  mkdirSync(workspacePath, { recursive: true })
  mkdirSync(configPath, { recursive: true })
  const db = openDatabase(join(workspacePath, 'test.sqlite'))
  seedSettings(db)
  const aborted: string[] = []
  // Non-zero counters, so the AppStatus forward below shows them.
  const status = localApiStatus({ requestsServed: 2, rejectedCount: 1 })
  const unlocked = opts.unlocked ?? true
  const locking = opts.locking ?? false
  const workspace = workspaceStandIn({ unlocked, locking })
  const ctx = {
    trustedSenders: ANY_SENDER,
    paths: { rootPath, workspacePath, configPath },
    db,
    isDev: true,
    workspace: {
      ...workspace,
      getState: () => ({ state: unlocked ? 'unlocked' : 'locked', mode: 'plaintext_dev' })
    },
    runtime: {
      active: () => null,
      activeModelId: () => null,
      status: () => ({ running: false }),
      shutdown: () => undefined,
      stop: async () => undefined
    },
    embedder: {},
    plaintextOps: createPlaintextOps(),
    localApi:
      opts.localApi === false
        ? undefined
        : {
            status: () => status,
            abortExternalRequests: (reason: string) => aborted.push(reason),
            stop: async () => undefined
          }
  } as unknown as AppContext
  return { ctx, workspace, db, aborted, status }
}

/** The app's own quit over this context: its `will-quit` handler and teardown, in place before any key is copied, as in
 *  `index.ts`. `exits` takes what the clipboard holds at each exit of the process. */
function quittableApp(ctx: AppContext): { quit: () => void; exits: string[] } {
  const exits: string[] = []
  const log = { error: () => undefined, info: () => undefined }
  const lifecycle = createAppLifecycleHandlers({
    performShutdown: (outcome) =>
      performShutdown(ctx, {
        outcome,
        inFlightStreams: new Map(),
        streamSettled: new Map(),
        detachVaultKey: () => undefined,
        log
      }),
    emergencyLock: () => undefined,
    exit: () => void exits.push(clipboardState.text),
    createWindow: () => undefined,
    mainWindowCount: () => 0,
    platform: 'win32',
    quit: () => undefined,
    killSidecarChildren: () => undefined,
    log
  })
  app.on('will-quit', lifecycle.onWillQuit)
  return { quit: () => void app.emit('will-quit', { preventDefault: () => undefined }), exits }
}

beforeEach(() => {
  ipcState.handlers.clear()
  clipboardState.text = ''
  clipboardState.cleared = 0
  clipboardState.writeFails = false
  clipboardState.answer = async () => undefined
  app.removeAllListeners()
  vi.useRealTimers()
})

describe('local API — connection info', () => {
  it('returns the pasteable address + a MASKED key, never the full value', async () => {
    const { ctx, db } = makeHarness()
    registerLocalApiIpc(ctx)
    const info = (await invoke(handlers, IPC.localApiConnectionInfo)).result as LocalApiConnectionInfo
    expect(info.serverAddress).toBe('http://127.0.0.1:4980/v1')
    const full = readToken(db)
    expect(full).toMatch(/^hr-/)
    expect(info.maskedKey).toBe(`hr-…${full!.slice(-4)}`)
    // The whole point of the mask: the renderer payload cannot contain the credential.
    expect(JSON.stringify(info)).not.toContain(full)
  })

  it('advertises the RUNNING port, not the saved setting, when they differ', async () => {
    const { ctx, db, status } = makeHarness()
    updateSettings(db, { localApiPort: 4990 })
    status.port = 4980 // still bound on the old port until a restart
    registerLocalApiIpc(ctx)
    const info = (await invoke(handlers, IPC.localApiConnectionInfo)).result as LocalApiConnectionInfo
    expect(info.serverAddress).toBe('http://127.0.0.1:4980/v1')
  })

  it('falls back to the saved port when nothing is bound (the pre-start card)', async () => {
    const { ctx, db } = makeHarness({ localApi: false })
    updateSettings(db, { localApiPort: 4990 })
    registerLocalApiIpc(ctx)
    const info = (await invoke(handlers, IPC.localApiConnectionInfo)).result as LocalApiConnectionInfo
    expect(info.serverAddress).toBe('http://127.0.0.1:4990/v1')
  })

  it('mints NO key while the key requirement is off', async () => {
    const { ctx, db } = makeHarness()
    updateSettings(db, { localApiTokenRequired: false })
    registerLocalApiIpc(ctx)
    const info = (await invoke(handlers, IPC.localApiConnectionInfo)).result as LocalApiConnectionInfo
    expect(info.maskedKey).toBeNull()
    expect(readToken(db)).toBeNull()
  })
})

describe('local API — copy + rotate', () => {
  it('copies the FULL key main-side and clears the clipboard later if it still holds it', async () => {
    vi.useFakeTimers()
    const { ctx, db } = makeHarness()
    registerLocalApiIpc(ctx)
    expect((await invoke(handlers, IPC.localApiCopyKey)).result).toBe(true)
    const full = readToken(db)!
    expect(clipboardState.text).toBe(full)
    // PRIV-M5 / data-contracts: cleared after 60 s. Just short of it the key is still there.
    await vi.advanceTimersByTimeAsync(59_999)
    expect(clipboardState.cleared).toBe(0)
    expect(clipboardState.text).toBe(full)
    await vi.advanceTimersByTimeAsync(1)
    expect(clipboardState.cleared).toBe(1)
    expect(clipboardState.text).toBe('')
  })

  it('leaves a clipboard the user has since overwritten alone', async () => {
    vi.useFakeTimers()
    const { ctx } = makeHarness()
    registerLocalApiIpc(ctx)
    await invoke(handlers, IPC.localApiCopyKey)
    clipboardState.text = 'something the user copied afterwards'
    await vi.advanceTimersByTimeAsync(60_000)
    expect(clipboardState.cleared).toBe(0)
    expect(clipboardState.text).toBe('something the user copied afterwards')
  })

  it('a key copied again gets a whole minute of its own', async () => {
    vi.useFakeTimers()
    const { ctx, db } = makeHarness()
    registerLocalApiIpc(ctx)
    await invoke(handlers, IPC.localApiCopyKey)
    await vi.advanceTimersByTimeAsync(50_000)
    await invoke(handlers, IPC.localApiCopyKey)
    await vi.advanceTimersByTimeAsync(59_999)
    expect(clipboardState.text).toBe(readToken(db))
    await vi.advanceTimersByTimeAsync(1)
    expect(clipboardState.text).toBe('')
  })

  it('a key copied again while its last minute is being cleared stays for a minute of its own', async () => {
    vi.useFakeTimers()
    const { ctx, db } = makeHarness()
    registerLocalApiIpc(ctx)
    await invoke(handlers, IPC.localApiCopyKey)
    let answer = (): void => undefined
    clipboardState.answer = () => new Promise((resolve) => (answer = resolve))
    await vi.advanceTimersByTimeAsync(60_000) // the first minute's clear waits for the clipboard's answer
    await invoke(handlers, IPC.localApiCopyKey)
    clipboardState.answer = async () => undefined
    answer()
    await vi.advanceTimersByTimeAsync(59_999)
    expect(clipboardState.text).toBe(readToken(db))
    await vi.advanceTimersByTimeAsync(1)
    expect(clipboardState.text).toBe('')
  })

  it('answers false when the key could not be written to the clipboard', async () => {
    const { ctx } = makeHarness()
    registerLocalApiIpc(ctx)
    clipboardState.writeFails = true
    expect((await invoke(handlers, IPC.localApiCopyKey)).result).toBe(false)
  })

  it('rotation replaces the key AND aborts the streams the old key let in (SEC-F6)', async () => {
    const { ctx, db, aborted } = makeHarness()
    registerLocalApiIpc(ctx)
    await invoke(handlers, IPC.localApiConnectionInfo)
    const before = readToken(db)!
    const info = (await invoke(handlers, IPC.localApiRegenerateToken)).result as LocalApiConnectionInfo
    const after = readToken(db)!
    expect(after).not.toBe(before)
    expect(info.maskedKey).toBe(`hr-…${after.slice(-4)}`)
    // Auth is checked once at admission — without this the "apps stop working" promise
    // would be false for a stream already in flight.
    expect(aborted).toHaveLength(1)
  })
})

describe('local API — a quit within the minute of a copied key', () => {
  it.each([
    ['the workspace open', false],
    ['the workspace locked since the copy', true]
  ])('with %s: the key is off the clipboard before the app exits', async (_state, lockFirst) => {
    vi.useFakeTimers()
    const { ctx, workspace, db } = makeHarness()
    const { quit, exits } = quittableApp(ctx)
    registerLocalApiIpc(ctx)
    await invoke(handlers, IPC.localApiCopyKey)
    expect(clipboardState.text).toBe(readToken(db))
    if (lockFirst) workspace.completeLock()
    // A slow clipboard: nothing else in this teardown takes any time, so a quit that did not wait for the answer
    // would exit here with the key still on the clipboard.
    let answer = (): void => undefined
    clipboardState.answer = () => new Promise((resolve) => (answer = resolve))
    quit()
    await vi.advanceTimersByTimeAsync(900)
    answer()
    await vi.advanceTimersByTimeAsync(0)
    expect(exits).toEqual([''])
  })

  it.each([
    ['something else copied since', 1_000, 'copied by the user since'],
    ['the same key put back by the user after its minute', 60_000, 'the key']
  ])('leaves %s on the clipboard', async (_what, after, then) => {
    vi.useFakeTimers()
    const { ctx, db } = makeHarness()
    const { quit, exits } = quittableApp(ctx)
    registerLocalApiIpc(ctx)
    await invoke(handlers, IPC.localApiCopyKey)
    await vi.advanceTimersByTimeAsync(after)
    const text = then === 'the key' ? readToken(db)! : then
    clipboardState.text = text
    quit()
    await vi.advanceTimersByTimeAsync(0)
    expect(exits).toEqual([text])
  })

  it.each([
    ['never answers', () => new Promise<void>(() => undefined)],
    ['refuses', async () => Promise.reject(new Error('clipboard unavailable'))]
  ])('a clipboard that %s holds the exit for a second at most', async (_how, answer) => {
    vi.useFakeTimers()
    const { ctx } = makeHarness()
    const { quit, exits } = quittableApp(ctx)
    registerLocalApiIpc(ctx)
    await invoke(handlers, IPC.localApiCopyKey)
    clipboardState.answer = answer
    quit()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(exits).toHaveLength(1)
  })
})

describe('local API — locked workspace', () => {
  // Still unlocked, but the lock teardown has begun: the token store is about to be re-encrypted, so a bare
  // isUnlocked() here would mint, copy or rotate a key mid-lock.
  it('every key channel refuses while a lock is under way (the AUD-02 latch)', async () => {
    const { ctx, db } = makeHarness({ unlocked: true, locking: true })
    registerLocalApiIpc(ctx)
    for (const channel of [
      IPC.localApiConnectionInfo,
      IPC.localApiCopyKey,
      IPC.localApiRegenerateToken
    ]) {
      await expect(invoke(handlers, channel), channel).rejects.toThrow(t('en', 'main.settings.locked'))
    }
    expect(clipboardState.text).toBe('')
    expect(readToken(db)).toBeNull() // nothing minted
  })
})

describe('local API — AppStatus surface', () => {
  it('getAppStatus carries the live counters, and null when there is no server', async () => {
    const { ctx, status } = makeHarness()
    registerCoreIpc(ctx)
    const withServer = (await invoke(handlers, IPC.getAppStatus)).result as AppStatus
    // Forwarded as the server reports it. That the REAL status() holds counts and flags only (D1) is
    // local-api-hardening.test.ts's sentinel row.
    expect(withServer.localApi).toEqual(status)

    ipcState.handlers.clear()
    const bare = makeHarness({ localApi: false })
    registerCoreIpc(bare.ctx)
    expect(((await invoke(handlers, IPC.getAppStatus)).result as AppStatus).localApi).toBeNull()
  })
})
