import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// #1104 (app-update P11b T11.6, design.md §4): the packaged update walk drives the app through `window.api` over
// DevTools (tests/manual/update-walk.test.ts and its helpers), and it runs only on the owner's box, in WSL or on a
// runner, so a call to a preload member that does not exist (a renamed binding, or a walk row written against a name
// the preload never had) fails there, hours into a walk, and nowhere earlier. This row reads the walk's three files as
// text, collects every `window.api.<name>` they call, and checks each name against the preload's own `api` object,
// captured as preload-updates.test.ts does (the contextBridge capture trick).

const bridge = vi.hoisted(() => ({ api: undefined as unknown }))
vi.mock('electron', () => ({
  contextBridge: {
    exposeInMainWorld: (_key: string, api: unknown) => {
      bridge.api = api
    }
  },
  ipcRenderer: { invoke: vi.fn(async () => undefined), on: vi.fn(), removeListener: vi.fn() },
  webUtils: { getPathForFile: () => '' }
}))

import { DESKTOP_ROOT } from '../helpers/repo-files'

/** The walk's files that call into the app's window (the bash helper drives the same rows on macOS and Linux). */
const WALK_FILES = ['tests/manual/update-walk.test.ts', 'tests/helpers/update-walk.ts', 'tests/helpers/update-walk-bash.ts'] as const

describe('#1104: every window.api member the update walk calls is one the preload exposes', () => {
  it('names no member the preload\u{2019}s api lacks', async () => {
    await import('../../src/preload/index')
    const exposed = new Set(Object.keys(bridge.api as Record<string, unknown>))
    expect(exposed.size, 'the preload exposed its api').toBeGreaterThan(0)
    const called = WALK_FILES.flatMap((file) => {
      const text = readFileSync(join(DESKTOP_ROOT, ...file.split('/')), 'utf8')
      return [...new Set([...text.matchAll(/\bwindow\.api\.([A-Za-z_$][\w$]*)/g)].map((m) => m[1]!))].map((name) => [file, name] as const)
    })
    expect(called.length, 'the scan found the walk\u{2019}s calls').toBeGreaterThan(0)
    expect(called.filter(([, name]) => !exposed.has(name)).map(([file, name]) => `${file}: window.api.${name}`)).toEqual([])
  })
})
