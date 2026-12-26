import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// Preload surface of the "After the update" card's channel and event (app-update T8.10; docs/app-updates.md §6.9 "The
// \"After the update\" card", "Its data"): `window.api.afterUpdate()` invokes `models:afterUpdate` with no argument, and
// `onAfterUpdateChanged` subscribes to the payload-free `models:afterUpdateChanged`, calls back with nothing and
// unsubscribes the same handler. The names are read from tests/fixtures/updates/after-update/channel.json, not from the
// shared registry, so a typo in `IPC` or `EVENTS` is caught here too (main's side: updates-after-update.test.ts and
// update-service-deps.test.ts). Same capture trick as preload-updates.test.ts.

const bridge = vi.hoisted(() => ({ api: undefined as unknown }))
const ipc = vi.hoisted(() => ({
  invoke: vi.fn(async () => undefined),
  on: vi.fn(),
  removeListener: vi.fn()
}))
vi.mock('electron', () => ({
  contextBridge: {
    exposeInMainWorld: (_key: string, api: unknown) => {
      bridge.api = api
    }
  },
  ipcRenderer: ipc,
  webUtils: { getPathForFile: () => '' }
}))

import type { PreloadApi } from '../../src/preload/index'
import { DESKTOP_ROOT } from '../helpers/repo-files'

const CHANNEL = JSON.parse(readFileSync(join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates', 'after-update', 'channel.json'), 'utf8')) as {
  channel: string
  changed: { event: string; payload: string }
}

async function loadApi(): Promise<PreloadApi> {
  await import('../../src/preload/index')
  return bridge.api as PreloadApi
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('preload: the "After the update" card\u{2019}s channel and event (T8.10)', () => {
  it('afterUpdate() invokes models:afterUpdate with no argument', async () => {
    const api = await loadApi()
    await api.afterUpdate()
    expect(ipc.invoke.mock.calls).toEqual([[CHANNEL.channel]])
  })

  it('onAfterUpdateChanged: the event calls back with nothing, and the unsubscribe removes the same handler', async () => {
    expect(CHANNEL.changed.payload).toBe('none')
    const api = await loadApi()
    const cb = vi.fn()
    const off = api.onAfterUpdateChanged(cb)
    expect(ipc.on.mock.calls.map(([event]) => event)).toEqual([CHANNEL.changed.event])
    const handler = ipc.on.mock.calls[0]![1] as (...args: unknown[]) => void
    handler({ sender: 'an IpcRendererEvent' }, 'anything main might send')
    expect(cb.mock.calls).toEqual([[]])
    off()
    expect(ipc.removeListener.mock.calls).toEqual([[CHANNEL.changed.event, handler]])
  })
})
