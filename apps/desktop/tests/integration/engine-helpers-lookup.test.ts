import { afterEach, describe, expect, it, vi } from 'vitest'

// App-update T8.8 E1 (F-31, record docs/app-updates.md §6.6 "The lookup": "read anew each time, never kept"; "The switch":
// "each user takes the new engine at its next start"): the helpers the app composes once — the embedder, the reranker,
// the translator and the transcriber — read their program through the lookup at each child start, as the chat factory
// does. Each is built by its own factory on an engine-world drive (a 1.1.0 drive whose `<os>/` holds release 1's
// engines), started through the app's real spawn import (a recorded child here) and the global fetch (the loopback
// server answered here). The pin folder is laid as the switch leaves it (its rename of `.new/` into `<os>@<P>/`): the
// lookup reads only the drive, so how the folder came there is the switch's own rows' (engine-pins-golden.test.ts).
// The knowledge-pack server's row is zim-service-lifecycle.test.ts's.

const spawned = vi.hoisted(() => ({
  calls: [] as Array<{ command: string; args: string[] }>,
  child: null as null | ((command: string, args: string[], options: { cwd?: unknown }) => unknown)
}))
vi.mock('node:child_process', async (importOriginal) => {
  const orig = await importOriginal<typeof import('node:child_process')>()
  const spawn = (command: string, args: string[], options: { cwd?: unknown }): unknown => {
    spawned.calls.push({ command, args })
    if (!spawned.child) throw new Error(`no child for ${command}`)
    return spawned.child(command, args, options)
  }
  const mocked = { ...orig, spawn }
  return { ...mocked, default: mocked }
})

import { EventEmitter } from 'node:events'
import { mkdirSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { initBinaryVerification } from '../../src/main/services/binary-verifier'
import { createSelectedEmbedder } from '../../src/main/services/embeddings/factory'
import { setEnginePinBundle } from '../../src/main/services/engine-pins'
import { createSelectedReranker } from '../../src/main/services/reranker/factory'
import { isEngineCannotRunError, resetEngineProblemsForTest } from '../../src/main/services/runtime/engine-load'
import { createSelectedTranscriber } from '../../src/main/services/transcriber/factory'
import { createSelectedTranslator } from '../../src/main/services/translation/factory'
import { verifierInert } from '../helpers/binary-fixtures'
import { ARCH_OK, applySet, at, dropDrive, makeDrive, RT, type Drive } from '../helpers/engine-world'

let pid = 4100
/** A started program: llama-server answers through the faked fetch; whisper-cli writes an empty transcript and exits 0. */
class ProgramChild extends EventEmitter {
  readonly pid = pid++
  readonly stdout = new EventEmitter()
  readonly stderr = new EventEmitter()
  killed = false
  kill(): boolean {
    this.killed = true
    queueMicrotask(() => this.end(0))
    return true
  }
  end(code: number): void {
    this.emit('exit', code, null)
    this.emit('close', code, null)
  }
}
spawned.child = (command, args, options) => {
  const child = new ProgramChild()
  if (basename(command).startsWith('whisper-cli')) {
    const out = args[args.indexOf('-of') + 1]!
    setImmediate(() => {
      writeFileSync(join(String(options.cwd), `${out}.json`), '{"transcription":[]}')
      child.end(0)
    })
  }
  return child
}

// The loopback server: healthy at once, two-wide vectors for the embedder, a refusal for any other request (a helper's
// own request failing is no start failure: the next start is what the rows read).
vi.stubGlobal('fetch', (async (url: string | URL) => {
  const path = new URL(String(url)).pathname
  if (path === '/health') return new Response('{}', { status: 200 })
  if (path === '/v1/embeddings') return Response.json({ data: [{ embedding: [1, 0], index: 0 }] })
  return new Response('{"error":{"message":"not served here"}}', { status: 500 })
}) as typeof fetch)

const drives: Drive[] = []
afterEach(() => {
  setEnginePinBundle(null)
  verifierInert()
  resetEngineProblemsForTest()
  spawned.calls.length = 0
  for (const d of drives.splice(0)) dropDrive(d)
})

/** A 1.1.0 drive (pins b13000 and v1.8.7) whose `<os>/` holds 1.0.0's engines, and a weight file for each helper. */
function drive(): { d: Drive; weight: string } {
  const d = makeDrive({ base: 'updated-1.1.0' }, '1.1.0')
  drives.push(d)
  setEnginePinBundle(d.bundle)
  const weight = join(d.root, 'models', 'helper.bin')
  mkdirSync(join(d.root, 'models'), { recursive: true })
  writeFileSync(weight, 'weights')
  return { d, weight }
}

/** The programs spawned so far, in order. */
const programs = (): string[] => spawned.calls.map((c) => c.command)
const LLAMA = { release1: `runtime/llama.cpp/{rt}/llama-server{exe}`, pin: `runtime/llama.cpp/{rt}@b13000/llama-server{exe}` }
const WHISPER = { release1: `runtime/whisper.cpp/{rt}/whisper-cli{exe}`, pin: `runtime/whisper.cpp/{rt}@v1.8.7/whisper-cli{exe}` }

interface Helper {
  /** One call that starts the helper's program (its outcome is not the row's). */
  use(): Promise<unknown>
  /** What the switch's pause does to the family's users (`pauseEngineUsers`); nothing for a program run per call. */
  pause(): Promise<void>
}

const helpers: Array<{ name: string; family: 'llama.cpp' | 'whisper.cpp'; make: (d: Drive, weight: string) => Helper }> = [
  {
    name: 'the embedder',
    family: 'llama.cpp',
    make: (d, weight) => {
      const e = createSelectedEmbedder({ rootPath: d.root, model: { id: 'e5', modelPath: weight, dimensions: 2 } })
      return { use: () => e.embed(['a']), pause: () => e.suspend!() }
    }
  },
  {
    name: 'the reranker',
    family: 'llama.cpp',
    make: (d, weight) => {
      const r = createSelectedReranker({ rootPath: d.root, model: { id: 'rr', modelPath: weight } })!
      return { use: () => r.rerank('q', ['a', 'b']).catch(() => null), pause: () => r.suspend!() }
    }
  },
  {
    name: 'the translator',
    family: 'llama.cpp',
    make: (d, weight) => {
      const t = createSelectedTranslator({ rootPath: d.root, model: { id: 'tg', modelPath: weight } })!
      return { use: () => t.translate({ sourceLang: 'en', targetLang: 'de', text: 'a' }).catch(() => null), pause: () => t.suspend!() }
    }
  },
  {
    name: 'the transcriber',
    family: 'whisper.cpp',
    make: (d, weight) => {
      const s = createSelectedTranscriber({ rootPath: d.root, model: { id: 'w', modelPath: weight } })!
      const workDir = join(d.root, 'work')
      mkdirSync(workDir, { recursive: true })
      return { use: () => s.transcribe(join(d.root, 'audio.wav'), { workDir }), pause: async () => undefined }
    }
  }
]

describe.skipIf(!ARCH_OK)('T8.8 E1: a helper reads its program through the lookup at each start (F-31 "read anew each time, never kept")', () => {
  it.each(helpers)('$name: the next start after the switch runs <os>@<P>/\u{2019}s program; after the folder loses its marker, <os>/\u{2019}s again', async ({ family, make }) => {
    const { d, weight } = drive()
    const paths = family === 'llama.cpp' ? LLAMA : WHISPER
    const copy = family === 'llama.cpp' ? 'llama-{rt}-b13000' : 'whisper-{rt}-v1.8.7'
    const helper = make(d, weight)

    await helper.use() // composed and first started while only <os>/ stands
    await helper.pause()
    applySet(d, { [paths.pin.slice(0, paths.pin.lastIndexOf('/'))]: { copy } }) // the switch renamed the pin folder in
    await helper.use()
    await helper.pause()
    applySet(d, { [`${paths.pin.slice(0, paths.pin.lastIndexOf('/'))}/.hilbertraum-runtime.json`]: null }) // no longer complete
    await helper.use()

    expect(programs(), 'the program each start spawned').toEqual([at(d.root, paths.release1), at(d.root, paths.pin), at(d.root, paths.release1)])
  })

  // r4 F1 (ii): on an updated drive (an app in updates/previous/, so every engine job writes the pin folder) a file of
  // `<os>/`'s copy is gone; the embedder's start is refused as damaged files and "Install again" writes `<os>@<P>/`. The
  // next import starts the new copy, with no restart: the embedder kept no path from its first start.
  it('the embedder after "Install again" on an updated drive: the damaged <os>/ copy refused once, the pin folder\u{2019}s copy started next, no restart (r4 F1 (ii))', async () => {
    const { d, weight } = drive()
    applySet(d, { [`runtime/llama.cpp/{rt}/${RT === 'win' ? 'ggml.dll' : RT === 'mac' ? 'libggml.dylib' : 'libggml.so'}`]: null })
    initBinaryVerification(false) // a packaged build: the install marker decides
    const e = createSelectedEmbedder({ rootPath: d.root, model: { id: 'e5', modelPath: weight, dimensions: 2 } })

    const refused = await e.embed(['a']).then(() => null, (err: unknown) => err)
    expect(isEngineCannotRunError(refused), 'the damaged copy is refused before it spawns').toBe(true)
    expect(spawned.calls, 'nothing of the damaged copy spawned').toEqual([])

    await e.suspend!() // the switch's pause (the job's onInstalled re-arms the latch the same way)
    applySet(d, { 'runtime/llama.cpp/{rt}@b13000': { copy: 'llama-{rt}-b13000' } })
    const vectors = await e.embed(['a'])

    expect(vectors, 'the import embeds').toHaveLength(1)
    expect(programs(), 'the reinstalled copy is the one started').toEqual([at(d.root, LLAMA.pin)])
  })
})
