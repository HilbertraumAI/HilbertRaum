import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// Preload surface of the seven update channels callable while locked (app-update T6.3, T6.10a, T7.1, T7.9; F-14;
// docs/app-updates.md §3.5 "The types"): `window.api.updatesImportFile`, `updatesStatus`, `updatesCancel`,
// `updatesDiscardStaged`, `updatesSupportDetails`, `updatesHandoff` and `updatesNotice` each invoke their own channel with
// exactly the renderer's argument, untouched. `PreloadApi` is derived from the object literal, so
// TypeScript catches neither a channel swap nor a dropped argument. The channel each binding must name is read from
// F-14's golden list (tests/fixtures/updates/import/f14-locked-channels.json), not from the shared registry, so a typo in
// `IPC` is caught here too (main's side: updates-ipc.test.ts). Same capture trick as preload-skills.test.ts.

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

const F14 = JSON.parse(
  readFileSync(join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates', 'import', 'f14-locked-channels.json'), 'utf8')
) as { pr6a: string[]; pr6b: string[]; pr7b: Array<{ channel: string; preload: string }> }

/** F-14's channel for one of the seven methods (record §3.5 "The list (PR-6a)": PR-6a's four, PR-6b's one, then PR-7b's
 *  two, the hand-off and the notice channel). T7.9 part A (a recorded changed assertion): the whole `pr7b`, where T7.1
 *  took its hand-off entry alone. */
function golden(name: string): string {
  const channel = [...F14.pr6a, ...F14.pr6b, ...F14.pr7b.map((entry) => entry.channel)].find((c) => c === `updates:${name}`)
  if (channel === undefined) throw new Error(`updates:${name} is not in F-14's list`)
  return channel
}

async function loadApi(): Promise<PreloadApi> {
  await import('../../src/preload/index')
  return bridge.api as PreloadApi
}

beforeEach(() => {
  vi.clearAllMocks()
})

const rows: Array<[keyof PreloadApi, string, unknown[]]> = [
  ['updatesImportFile', golden('importFile'), [{ confirmToken: 'a-token' }]],
  ['updatesStatus', golden('status'), []],
  ['updatesCancel', golden('cancel'), []],
  ['updatesDiscardStaged', golden('discardStaged'), [{ version: '1.2.0' }]],
  ['updatesSupportDetails', golden('supportDetails'), [{ reference: 'UPD-DRIVE-FULL' }]],
  ['updatesHandoff', golden('handoff'), [{ action: 'restart' }]],
  ['updatesNotice', golden('notice'), [{ event: 'shown', code: 'UPD-READY' }]]
]

describe('preload: the update channels callable while locked (F-14, T6.3)', () => {
  // T7.9 part A (a recorded changed assertion): each PR-7b entry names its binding, the notice channel's beside the
  // hand-off's (T7.1's row checked the hand-off entry alone).
  it('F-14\u{2019}s PR-7b list is the hand-off and the notice channel, and each entry names its binding', () => {
    expect(F14.pr7b.map((entry) => [entry.channel, entry.preload])).toEqual([
      ['updates:handoff', 'window.api.updatesHandoff'],
      ['updates:notice', 'window.api.updatesNotice']
    ])
  })

  it.each(rows)('%s invokes its own channel with exactly its argument, untouched', async (method, channel, args) => {
    const api = await loadApi()
    await (api[method] as (...a: unknown[]) => Promise<unknown>)(...args)
    expect(ipc.invoke).toHaveBeenCalledTimes(1)
    expect(ipc.invoke.mock.calls[0]).toEqual([channel, ...args])
    // By identity: the binding neither copies nor rebuilds what the renderer handed it.
    args.forEach((arg, i) => expect((ipc.invoke.mock.calls[0] as unknown[])[i + 1]).toBe(arg))
  })

  it('updatesImportFile with no argument invokes its channel with none (the call that opens main\u{2019}s file dialog)', async () => {
    const api = await loadApi()
    await api.updatesImportFile()
    expect(ipc.invoke).toHaveBeenCalledTimes(1)
    expect(ipc.invoke.mock.calls[0]).toEqual([golden('importFile'), undefined])
  })
})

describe('preload: the system the app runs on (owner 2026-12-29)', () => {
  // The update texts read it while they draw (docs/app-updates.md §5.7 "The start file on Linux"): a value, no call.
  it('platform is Node’s own name of this system, with no call to main', async () => {
    const api = await loadApi()
    expect(api.platform).toBe(process.platform)
    expect(ipc.invoke).not.toHaveBeenCalled()
  })
})

// App-update T7.9 part C (docs/app-updates.md §5.7 "The older-than-drive notice"): "Quit HilbertRaum" in an unlocked
// workspace's notice slot asks main for its normal quit on a channel of its own, with no argument. It is no channel of
// F-14's locked list, which stays seven (main registers it behind its lock guard: ipc-lock-coverage.test.ts).
//
// T7.9 part C fix round 1 (lens B T-1): the row no longer reads F-14's golden and asserts on the golden (no code could
// turn that half red). What main registers on the locked surface is pinned where code is under test:
// updates-ipc.test.ts:139 (`registerUpdatesIpc` registers exactly F-14's seven) and backend-start-failure.test.ts (the
// failure state answers on F-14's channels and nothing more). _Was:_ `locked` built from the golden, with
// `toHaveLength(7)` and `not.toContain('app:quit')`.
describe('preload: the quit of the unlocked notice slot (T7.9 part C)', () => {
  it('quitApp invokes app:quit with no argument', async () => {
    const api = await loadApi()
    await api.quitApp()
    expect(ipc.invoke).toHaveBeenCalledTimes(1)
    expect(ipc.invoke.mock.calls[0]).toEqual(['app:quit'])
  })
})
