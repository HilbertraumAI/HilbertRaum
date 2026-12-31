import { describe, it, expect, vi } from 'vitest'

// #1146: the drive answer's bridge method. Main sets up the folder it was started from, and the window can't name
// another: the method takes nothing and passes nothing on, whatever a caller hands it. Same capture trick as
// preload-ocr-install.test.ts.

const bridge = vi.hoisted(() => ({ api: undefined as unknown }))
const ipc = vi.hoisted(() => ({ invoke: vi.fn(async () => undefined), on: vi.fn(), removeListener: vi.fn() }))
vi.mock('electron', () => ({
  contextBridge: {
    exposeInMainWorld: (_key: string, api: unknown) => {
      bridge.api = api
    }
  },
  ipcRenderer: ipc,
  webUtils: { getPathForFile: () => '' }
}))

describe('preload: the drive answer (#1146)', () => {
  it('setUpDrive() reaches its one channel with no payload, also when it is handed a folder', async () => {
    await import('../../src/preload/index')
    const setUpDrive = (bridge.api as { setUpDrive: (folder?: string) => Promise<unknown> }).setUpDrive
    await setUpDrive('C:\\Users')
    expect(ipc.invoke.mock.calls).toEqual([['workspace:setUpDrive']])
  })
})
