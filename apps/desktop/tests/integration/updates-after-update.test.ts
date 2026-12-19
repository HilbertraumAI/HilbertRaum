import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

// App-update F-32 (T8.10; docs/app-updates.md §6.9 "`updates/after-update.txt`, the card's facts", "The \"After the
// update\" card", its "Its data"): the reader of the facts file and the invoke channel `models:afterUpdate`, both
// through the channel as registerModelIpc registers it (the reader has no export of its own). The goldens are
// tests/fixtures/updates/after-update/facts-file.json (bytes -> the facts the reader takes) and channel.json (the file,
// the model files at the call -> the answer), each laid over world.json's bundle; every expected value is read from them.
// The facts the hook writes at (2b) are updates-post-update.test.ts's (facts.json); the event's broadcast is
// update-service-deps.test.ts's; the refusal while locked is ipc-lock-coverage.test.ts's (registerModelIpc's loop).

const ipcState = vi.hoisted(() => ({ handlers: new Map<string, unknown>(), version: '1.1.0' }))
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, fn: unknown) => ipcState.handlers.set(channel, fn),
    removeHandler: (channel: string) => ipcState.handlers.delete(channel)
  },
  // The running version: the facts' first line must name it (record §6.9).
  app: { getVersion: () => ipcState.version }
}))

import { registerModelIpc } from '../../src/main/ipc/registerModelIpc'
import type { AppContext } from '../../src/main/services/context'
import { createPendingModelSwitchCounter } from '../../src/main/services/rag/device-posture'
import { IPC } from '../../src/shared/ipc'
import type { AfterUpdateInfo } from '../../src/shared/types'
import { tempRoot } from '../helpers/db-fixtures'
import { ANY_SENDER, invoke, type IpcHandlers } from '../helpers/ipc'
import { bundleOnly } from '../helpers/manifest-sources'
import { DESKTOP_ROOT } from '../helpers/repo-files'
import { seededFreshDb } from '../helpers/seeded-db'
import { workspaceStandIn } from '../helpers/workspace-stand-in'

const handlers = ipcState.handlers as unknown as IpcHandlers

const golden = <T>(name: string): T =>
  JSON.parse(readFileSync(join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates', 'after-update', name), 'utf8')) as T

interface WorldGolden {
  running: string
  bundle: Record<string, { text: string }>
  models: Record<string, { repeat: string; bytes: number }>
}
/** A file's bytes as the goldens write them: a text, a text padded to a size, or hex. */
type Bytes = { text: string; padTo?: number } | { hex: string }
/** A case of the reader: `running`, when a case names one, is the running version it is read under. */
type FactsCase = { id: string; running?: string; bytes: Bytes; facts: string[] | 'none' }
interface FactsFileGolden {
  read: FactsCase[]
  crLines: FactsCase[]
}
interface ChannelGolden {
  ipcKey: string
  channel: string
  cases: Array<{
    id: string
    file: string | { text: string; padTo: number } | null
    models?: Record<string, { repeat: string; bytes: number }>
    answer: AfterUpdateInfo | null
  }>
}

const WORLD = golden<WorldGolden>('world.json')
const FACTS_FILE = golden<FactsFileGolden>('facts-file.json')
const CHANNEL = golden<ChannelGolden>('channel.json')

/** facts-file.json `padding`: the text, then lines of "x" of at most 1,000 bytes each with their LF, the last one
 *  shorter, so the file is exactly `padTo` bytes (no padding line matches the grammar). */
function padded(text: string, padTo: number): Buffer {
  let out = text
  while (out.length < padTo) {
    const left = padTo - out.length
    const line = Math.min(1_000, left)
    out += `${'x'.repeat(line - 1)}\n`
  }
  return Buffer.from(out, 'latin1')
}

const bytesOf = (bytes: Bytes): Buffer =>
  'hex' in bytes ? Buffer.from(bytes.hex, 'hex') : bytes.padTo === undefined ? Buffer.from(bytes.text, 'latin1') : padded(bytes.text, bytes.padTo)

function writeAt(base: string, rel: string, bytes: Buffer): void {
  const path = join(base, ...rel.split('/'))
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, bytes)
}

/** world.json's bundle as the app's own `model-manifests/`, a drive root with the given model files, and the facts file
 *  (none for null). The context is the one registerModelIpc reads for this channel: the workspace (unlocked), its
 *  settings (developer mode off, the checksum cache), the drive's paths and the bundle as the manifest sources. */
function drive(file: Buffer | null, models: Record<string, { repeat: string; bytes: number }>): string {
  const dir = tempRoot('after-update-channel')
  const root = join(dir, 'drive')
  const bundle = join(dir, 'resources', 'model-manifests')
  mkdirSync(root, { recursive: true })
  for (const [path, value] of Object.entries(WORLD.bundle)) writeAt(bundle, path, Buffer.from(value.text, 'utf8'))
  for (const [path, value] of Object.entries(models)) writeAt(root, path, Buffer.alloc(value.bytes, value.repeat))
  if (file !== null) writeAt(root, 'updates/after-update.txt', file)
  registerModelIpc({
    trustedSenders: ANY_SENDER,
    workspace: workspaceStandIn(),
    pendingModelSwitches: createPendingModelSwitchCounter(),
    db: seededFreshDb('after-update-channel'),
    paths: { rootPath: root, configPath: join(dir, 'no-config') },
    manifestSources: bundleOnly(bundle),
    isDev: false,
    runtime: { activeModelId: () => null }
  } as unknown as AppContext)
  return root
}

/** The channel's answer; it takes no argument. */
async function ask(): Promise<AfterUpdateInfo | null> {
  return (await invoke(handlers, CHANNEL.channel)).result as AfterUpdateInfo | null
}

/** An answer's two lists in one order (the record states none: compare them as sets). */
const asSets = (answer: AfterUpdateInfo | null): unknown =>
  answer === null
    ? null
    : {
        version: answer.version,
        newModels: [...answer.newModels].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
        changes: [...answer.changes].sort((a, b) => (`${a.kind} ${a.id}` < `${b.kind} ${b.id}` ? -1 : `${a.kind} ${a.id}` > `${b.kind} ${b.id}` ? 1 : 0))
      }

beforeEach(() => {
  ipcState.handlers.clear()
  ipcState.version = WORLD.running
})

afterEach(() => {
  ipcState.version = WORLD.running
})

describe('F-32: models:afterUpdate is registerModelIpc\u{2019}s, under its IPC key (channel.json)', () => {
  it('the key names the channel, and the module registers it', () => {
    expect(IPC[CHANNEL.ipcKey as keyof typeof IPC]).toBe(CHANNEL.channel)
    drive(null, {})
    expect(handlers.has(CHANNEL.channel)).toBe(true)
  })
})

// The reader through the channel: a world with the bundle and no model file, so no fact is left out as installed. The
// facts the reader took are the answer's `new` lines, then its changes, each list in file order: every case of the
// golden lists its `new` lines first.
describe('F-32 golden: the reader of updates/after-update.txt (after-update/facts-file.json; record §6.9)', () => {
  const factsOf = (answer: AfterUpdateInfo | null): string[] | 'none' =>
    answer === null
      ? 'none'
      : [
          ...answer.newModels.map((m) => `new ${m.id}`),
          ...answer.changes.map((c) => (c.kind === 'repointed' ? `${c.kind} ${c.id} ${String(c.sizeBytes)}` : `${c.kind} ${c.id}`))
        ]

  it.each([...FACTS_FILE.read, ...FACTS_FILE.crLines].map((c) => [c.id, c] as const))('%s', async (_id, c) => {
    ipcState.version = c.running ?? WORLD.running
    const bytes = bytesOf(c.bytes)
    if ('padTo' in c.bytes && c.bytes.padTo !== undefined) expect(bytes.length).toBe(c.bytes.padTo)
    if (c.id.startsWith('cr')) expect(bytes.includes(0x0d)).toBe(true)
    drive(bytes, {})
    expect(factsOf(await ask())).toEqual(c.facts)
  })
})

describe('F-32 golden: the answer of models:afterUpdate (after-update/channel.json; record §6.9 "Its data")', () => {
  it.each(CHANNEL.cases.map((c) => [c.id, c] as const))('%s', async (_id, c) => {
    const file = c.file === null ? null : typeof c.file === 'string' ? Buffer.from(c.file, 'latin1') : padded(c.file.text, c.file.padTo)
    drive(file, { ...WORLD.models, ...(c.models ?? {}) })
    expect(asSets(await ask())).toEqual(asSets(c.answer))
  })

  // G-10: the facts are read against the drive at the call, never kept from an earlier answer.
  it('the channel reads the drive at each call: a model downloaded after an answer is left out of the next (ch02)', async () => {
    const ch02 = CHANNEL.cases.find((c) => c.id === 'ch02-new-model-installed-since')!
    const root = drive(Buffer.from(ch02.file as string, 'latin1'), WORLD.models)
    expect((await ask())?.newModels.map((m) => m.id).sort()).toEqual(['g32-new', 'g32-vis'])
    for (const [path, value] of Object.entries(ch02.models ?? {})) writeAt(root, path, Buffer.alloc(value.bytes, value.repeat))
    expect(asSets(await ask())).toEqual(asSets(ch02.answer))
  })

  // §6.9 "Its data": "a new or repointed fact whose model reads installed … is left out"; channel.json holds the `new`
  // half (ch02). ch01's repointed line, then the model's newly pinned file downloaded at its manifest's size_bytes.
  it('a repointed fact whose model reads installed at the call is left out (ch01’s repointed line)', async () => {
    const ch01 = CHANNEL.cases.find((c) => c.id === 'ch01-facts')!
    const line = (ch01.file as string).split('\n').find((l) => l.startsWith('repointed '))!
    const id = line.split(' ')[1]!
    const manifest = Object.values(WORLD.bundle).find((m) => m.text.startsWith(`id: ${id}\n`))!.text
    const localPath = /^local_path: (.+)$/m.exec(manifest)![1]!
    const sizeBytes = Number(/^ {2}size_bytes: (\d+)$/m.exec(manifest)![1])
    const root = drive(Buffer.from(`version ${WORLD.running}\n${line}\n`, 'latin1'), WORLD.models)
    expect((await ask())?.changes).toEqual(ch01.answer!.changes.filter((c) => c.kind === 'repointed' && c.id === id))
    writeAt(root, localPath, Buffer.alloc(sizeBytes, 'x'))
    expect(await ask()).toEqual({ version: WORLD.running, newModels: [], changes: [] })
  })

  // The reader opens the file only inside a real `updates/` folder, as the hook writes it there and never through a
  // link (§6.9; §4.5's real-folder test): ch01's file behind a junction (a symlink off Windows) names no facts.
  it('ch01’s file behind a link at updates/ answers null; in a real updates/ the facts', async () => {
    const ch01 = CHANNEL.cases.find((c) => c.id === 'ch01-facts')!
    const bytes = Buffer.from(ch01.file as string, 'latin1')
    drive(bytes, WORLD.models)
    expect(asSets(await ask())).toEqual(asSets(ch01.answer))
    const root = drive(null, WORLD.models)
    const elsewhere = join(dirname(root), 'elsewhere')
    writeAt(elsewhere, 'after-update.txt', bytes)
    symlinkSync(elsewhere, join(root, 'updates'), 'junction')
    expect(await ask()).toBeNull()
  })
})
