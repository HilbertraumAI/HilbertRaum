import { afterEach, describe, it, expect, vi } from 'vitest'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { stringify } from 'yaml'
import { bodyFetch, OPEN_GATES, runToEnd } from '../helpers/download-fixtures'
import { sha256, verifiedManifest, writeDriveFile } from '../helpers/manifest-fixtures'
import { tempRoot } from '../helpers/db-fixtures'
import { deferred } from '../helpers/deferred'
import { within } from '../helpers/hang-budget'
import type { FetchFn } from '../../src/main/services/assets'

// F-34 (full-audit 2026-07-16) — a WIRING pin with teeth, in the CODE-10 spirit of
// workspace-vault-durability.test.ts: it drives the REAL model downloader and asserts the
// durability-critical fs call ORDER — the completed `.part` is fsynced to the DEVICE before
// the atomic renameSync lands it under its final weight path. Without it a power cut / unplug
// right after completion (the #51 exFAT hard-unplug habit) can persist the rename + the
// (size,mtime) checksum-cache prime while trailing data blocks are lost, yielding a torn weight
// the cache reports verified. A plain vi.spyOn on the externalized node:fs builtin does NOT
// intercept the modules' internal named-import calls, so this file mocks node:fs and
// node:fs/promises with pass-through wrappers — everything still hits the real filesystem; the
// mocks only RECORD, and a row can hold or fault a flush.
// Kept in its own file so the module mocks can never leak into the behavioral downloads suite.
//
// #1016: the flush of a multi-GB weight runs on the thread pool (`FileHandle.sync()`), never as an
// `fsyncSync` on the main thread. It is awaited, so the app runs on during it: the later rows pin what
// may land in that window.

const seen = vi.hoisted(() => ({
  events: [] as string[],
  /** Runs before each real `FileHandle.sync()`. */
  flushHook: null as (() => Promise<void>) | null
}))
vi.mock('node:fs/promises', async (importOriginal) => {
  const orig = await importOriginal<typeof import('node:fs/promises')>()
  const mocked = {
    ...orig,
    open: async (...args: Parameters<typeof orig.open>) => {
      const handle = await orig.open(...args)
      const sync = handle.sync.bind(handle)
      return Object.assign(handle, {
        sync: async () => {
          await seen.flushHook?.()
          await sync()
          seen.events.push(`flushed ${String(args[0])}`)
        }
      })
    }
  }
  return { ...mocked, default: mocked }
})
vi.mock('node:fs', async (importOriginal) => {
  const orig = await importOriginal<typeof import('node:fs')>()
  const mocked = {
    ...orig,
    fsyncSync: (...args: Parameters<typeof orig.fsyncSync>) => {
      seen.events.push('fsyncSync')
      return orig.fsyncSync(...args)
    },
    createReadStream: (...args: Parameters<typeof orig.createReadStream>) => {
      seen.events.push(`hashing ${String(args[0])}`)
      return orig.createReadStream(...args)
    },
    renameSync: (...args: Parameters<typeof orig.renameSync>) => {
      seen.events.push(`renamed ${String(args[0])} to ${String(args[1])}`)
      return orig.renameSync(...args)
    }
  }
  return { ...mocked, default: mocked }
})

// Imported AFTER the mocks are registered so the service modules bind the wrapped fns.
const { DownloadManager } = await import('../../src/main/services/downloads')
const { OcrInstallManager } = await import('../../src/main/services/ocr-install')
const { EngineDownloadManager, hostRuntimeArch, hostRuntimeOs } = await import('../../src/main/services/runtime-download')
const { llamaServerBinaryName } = await import('../../src/main/services/runtime/sidecar')
const { weightPath } = await import('../../src/main/services/models')
const { tMain } = await import('../../src/main/services/i18n')

afterEach(() => {
  seen.flushHook = null
})

const BODY = 'the-language-gguf-weight-bytes'

/** Starts one model download on a fresh drive; `staged` puts the whole `.part` there first, so nothing is fetched. */
async function startModel(staged: boolean, fetchImpl: FetchFn = bodyFetch(BODY)) {
  const m = verifiedManifest(BODY)
  const root = tempRoot('dl-fsync')
  const dest = weightPath(root, m)
  const part = `${dest}.part` // on-disk contract: a kept .part resumes across versions
  if (staged) writeDriveFile(root, `${m.localPath}.part`, BODY)
  seen.events.length = 0
  const fetchSpy = vi.fn(fetchImpl)
  const mgr = new DownloadManager({ fetchImpl: fetchSpy as unknown as FetchFn })
  const start = () => mgr.start({ rootPath: root, manifest: m, gates: OPEN_GATES })
  const { jobId } = await start()
  return { mgr, jobId, start, dest, part, fetchSpy }
}

/** Holds the NEXT flush on the thread pool (one shot), as a device that is still taking the bytes does. */
function holdNextFlush(): { entered: Promise<void>; release: () => void } {
  const entered = deferred()
  const gate = deferred()
  seen.flushHook = async () => {
    seen.flushHook = null
    entered.resolve()
    await gate.promise
  }
  return { entered: entered.promise, release: () => gate.resolve() }
}

function expectFlushedBeforeRename(part: string, dest: string): void {
  // (TEETH: delete downloadToFile's flush → no flush of the `.part` precedes the rename → red).
  const flushed = seen.events.indexOf(`flushed ${part}`)
  expect(flushed).toBeGreaterThan(-1)
  expect(seen.events.indexOf(`renamed ${part} to ${dest}`)).toBeGreaterThan(flushed)
}

describe('download durability — fsync-before-rename wiring (F-34, CODE-10)', () => {
  it('fsyncs the completed .part to the device BEFORE renaming it into place', async () => {
    const { mgr, jobId, part, dest } = await startModel(false)
    expect((await runToEnd(mgr, jobId)).status).toBe('done')

    expectFlushedBeforeRename(part, dest)
  })

  // #752: a `.part` can reach the settle without passing `downloadToFile`'s flush: a stream that
  // ended on failure after the last byte, then a start. The hash reads the page cache, so it passes.
  it('fsyncs a staged complete .part the same way, with no download to do it', async () => {
    const { mgr, jobId, part, dest, fetchSpy } = await startModel(true)
    expect((await runToEnd(mgr, jobId)).status).toBe('done')
    expect(fetchSpy).not.toHaveBeenCalled()

    expectFlushedBeforeRename(part, dest)
  })

  it('a flush fault is best-effort: the download still lands', async () => {
    const fault = vi.fn(async () => {
      throw Object.assign(new Error('EIO: i/o error, fsync'), { code: 'EIO' })
    })
    seen.flushHook = fault
    const { mgr, jobId, dest } = await startModel(false)
    expect((await runToEnd(mgr, jobId)).status).toBe('done')
    expect(fault).toHaveBeenCalled() // the fault really fired
    expect(readFileSync(dest, 'utf8')).toBe(BODY)
  })
})

describe('the flush leaves the main thread free (#1016)', () => {
  it.each([
    ['a finished download', false],
    ['a staged complete .part', true]
  ])('%s: the app runs on while the device takes the bytes, and the job waits for it', async (_site, staged) => {
    const flush = holdNextFlush()
    const { mgr, jobId, part, dest } = await startModel(staged)
    // A flush on the main thread is never held: the job then runs to its end instead.
    await Promise.race([within(flush.entered, 'the flush'), runToEnd(mgr, jobId)])
    // A download is flushed before its check, a staged `.part` after it (it was flushed by nobody yet).
    const before = staged ? [`hashing ${part}`] : []
    expect(seen.events).toEqual(before)

    flush.release()
    expect((await runToEnd(mgr, jobId)).status).toBe('done')
    expect(seen.events).toEqual([
      ...before,
      `flushed ${part}`,
      ...(staged ? [] : [`hashing ${part}`]),
      `renamed ${part} to ${dest}`
    ])
  })

  // After a download the check that follows its flush stops on the same cancel; here only the rename follows.
  it('a cancel during the flush of a staged .part keeps it and renames nothing', async () => {
    const flush = holdNextFlush()
    const { mgr, jobId, part, dest } = await startModel(true)
    await within(flush.entered, 'the flush')

    mgr.cancel(jobId)
    flush.release()
    expect((await runToEnd(mgr, jobId)).status).toBe('cancelled')
    expect(existsSync(dest)).toBe(false)
    expect(readFileSync(part, 'utf8')).toBe(BODY)
  })

  // The body is complete, so the abort reaches no stream and the file is finished all the same: the job must not turn
  // from `cancelled` to `verifying` there, which nothing would ever end.
  it('a cancel that lands with the last byte stands, and keeps the .part', async () => {
    let cancel = (): void => undefined
    const lastByteFetch: FetchFn = async () => {
      let sent = false
      const stream = new ReadableStream({
        pull(controller) {
          if (!sent) controller.enqueue(new TextEncoder().encode(BODY))
          else {
            cancel()
            controller.close()
          }
          sent = true
        }
      })
      return new Response(stream, { status: 200 })
    }
    const { mgr, jobId, part, dest } = await startModel(false, lastByteFetch)
    cancel = () => mgr.cancel(jobId)
    expect((await runToEnd(mgr, jobId)).status).toBe('cancelled')
    expect(existsSync(dest)).toBe(false)
    expect(readFileSync(part, 'utf8')).toBe(BODY)
  })

  // The three managers over `downloadToFile`, each with one file to fetch on a fresh drive.
  const url = 'https://example.test/file'
  const sources = {
    llama_cpp: {
      version: 'btest',
      builds: [
        { os: hostRuntimeOs(), arch: hostRuntimeArch(), backend: 'cpu', url, sha256: sha256(BODY), extract_to: `runtime/llama.cpp/${hostRuntimeOs()}` }
      ]
    },
    ocr: { version: '4.0.0_best_int', files: [{ lang: 'deu', url, sha256: sha256(BODY), dest: 'ocr/deu.traineddata.gz' }] }
  }
  function driveWithSources(): { rootPath: string; manifestsDir: string } {
    const rootPath = tempRoot('dl-fsync')
    const manifestsDir = join(rootPath, 'model-manifests')
    mkdirSync(manifestsDir, { recursive: true })
    writeFileSync(join(manifestsDir, 'runtime-sources.yaml'), stringify(sources))
    return { rootPath, manifestsDir }
  }
  const downloaders = {
    model: () => startModel(false),
    engine: async () => {
      const mgr = new EngineDownloadManager({
        fetchImpl: bodyFetch(BODY),
        extractImpl: async (_archive, destDir) => writeFile(join(destDir, llamaServerBinaryName()), 'binary')
      })
      const drive = driveWithSources()
      const start = () => mgr.start({ ...drive, gates: OPEN_GATES })
      const { jobId } = await start()
      return { mgr, jobId, start, dest: join(drive.rootPath, 'runtime', 'llama.cpp', hostRuntimeOs(), llamaServerBinaryName()) }
    },
    OCR: async () => {
      const mgr = new OcrInstallManager({
        fetchImpl: bodyFetch(BODY),
        pins: [{ lang: 'deu', sha256: sha256(BODY), sizeBytes: BODY.length }]
      })
      const { rootPath, manifestsDir } = driveWithSources()
      const start = () =>
        mgr.start({
          rootPath,
          overlayManifestsDir: manifestsDir,
          bundledManifestsDir: null,
          gates: OPEN_GATES,
          activate: async () => 'activated'
        })
      const { jobId } = await start()
      return { mgr, jobId, start, dest: join(rootPath, 'ocr', 'deu.traineddata.gz') }
    }
  }
  // A flush can't be stopped, so its job holds the manager until it ends (#752): a second writer on that file, in a
  // start after the cancel, is what a job that left its flush behind would let in.
  it.each([
    ['model', 'main.download.alreadyRunning'],
    ['engine', 'main.engine.alreadyRunning'],
    ['OCR', 'main.ocr.alreadyRunning']
  ] as const)('the %s downloader: a cancel during the flush stands, and no other start gets in before the flush has ended', async (which, refusal) => {
    const flush = holdNextFlush()
    const { mgr, jobId, start, dest } = await downloaders[which]()
    await within(flush.entered, 'the flush')
    await expect(start(), 'a second start').rejects.toThrow(tMain(refusal))

    mgr.cancel(jobId)
    // The time a job needs that does not wait for its flush: it settles within some file operations.
    for (let i = 0; i < 200; i++) await stat('.')
    await expect(start(), 'a start after the cancel').rejects.toThrow(tMain(refusal))

    flush.release()
    expect((await runToEnd<{ status: string }>(mgr, jobId)).status).toBe('cancelled')
    expect(existsSync(dest)).toBe(false)
    const { jobId: next } = await start()
    expect((await runToEnd<{ status: string }>(mgr, next)).status).toBe('done')
    expect(existsSync(dest)).toBe(true)
  })

  // #782: switching internet access off stops the network part only. The flush comes after the last byte, so a job
  // there has everything it needs.
  it.each(['model', 'engine', 'OCR'] as const)(
    'the %s downloader finishes when internet access goes off during the flush, and nothing is told (#782)',
    async (which) => {
      const flush = holdNextFlush()
      const { mgr, jobId } = await downloaders[which]()
      await within(flush.entered, 'the flush')
      const during = mgr.get(jobId).status

      const onStopped = vi.fn()
      mgr.networkSwitched(false, onStopped)
      flush.release()
      const end = await runToEnd<{ status: string }>(mgr, jobId)
      // `verifying` during the flush: the download's own, not a later one of the engine stage (`extracting`).
      expect([during, end.status]).toEqual(['verifying', 'done'])
      expect(onStopped).not.toHaveBeenCalled()
    }
  )
})
