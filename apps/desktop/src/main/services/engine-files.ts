// App-update §6.5 "The file way: the window and the files" (T8.5b): the engine archives a user brings on another drive,
// matched by their bytes, never by a name. Each chosen file is opened read-only, its size read from the opened file; a
// file whose size fits an archive still needed is copied, exactly that many bytes, as `incoming-<n>` into the `.download`
// folder (§6.6) of the first still-needed archive of that size, flushed, and hashed from the drive's copy; a copy whose
// sha256 is the pin of a still-needed archive of that size is renamed into that archive's `.download` folder under its
// name, any other copy is removed and its file is a wrong file. A file whose size fits no needed archive is not copied:
// its base name goes into `ignored`, unless its size is an archive already accepted (then it is ignored unread, and not
// listed: T8.0h S5); so is a file the opened handle shows is no regular file (T8.8 E6: opened without blocking, so a
// named pipe never holds the job). The job (`runtime-download.ts` `runPinFolder`) installs from `.download/` once the
// set is whole; on any other end it removes every copy with its work folders. Nothing here writes a log line: the lists
// name the user's files, and they never reach the app's log; the lock drops them (T8.8 E9, `forgetNames`).

import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import { open, rm } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { freeBytes } from './disk-space'
import { removeRetry, renameMayClear, renameWithRetry } from './fs-retry'

/** An opened file, read or written from where the last call ended. */
export interface EngineFileHandle {
  /** The opened file's size in bytes, from the handle; null when the opened file is no regular file (T8.8 E6). */
  size(): Promise<number | null>
  /** Reads up to `length` bytes into the start of `buffer`; the bytes read (0 at the end of the file). */
  read(buffer: Buffer, length: number): Promise<number>
  /** Writes the first `length` bytes of `buffer`. */
  write(buffer: Buffer, length: number): Promise<void>
  sync(): Promise<void>
  close(): Promise<void>
}

/** The file way's own calls on the files: the composition root passes the node one, a test one that records. */
export interface EngineFileFs {
  /** Opens a file read-only. */
  openRead(path: string): Promise<EngineFileHandle>
  /** Makes a new file (never one that stands) and opens it for writing. */
  create(path: string): Promise<EngineFileHandle>
  /** Renames a copy, tried again while Windows reports a held handle (`renameWithRetry`). */
  rename(from: string, to: string): Promise<void>
  /** Removes a copy; nothing when none stands. */
  remove(path: string): Promise<void>
}

/**
 * T8.8 E6: a chosen file is opened read-only and, where the system has it, without blocking (`O_NONBLOCK`), so opening
 * a named pipe or a device never waits; what it is comes from the opened handle (`fstat`), never from the name.
 */
const READ_FLAGS = constants.O_RDONLY | (process.platform === 'win32' ? 0 : (constants.O_NONBLOCK ?? 0))

async function nodeHandle(path: string, flags: number | 'wx'): Promise<EngineFileHandle> {
  const handle = await open(path, flags)
  return {
    size: async () => {
      const stats = await handle.stat()
      return stats.isFile() ? stats.size : null
    },
    read: async (buffer, length) => (await handle.read(buffer, 0, length, null)).bytesRead,
    write: async (buffer, length) => {
      for (let done = 0; done < length; ) done += (await handle.write(buffer, done, length - done, null)).bytesWritten
    },
    sync: () => handle.sync(),
    close: () => handle.close()
  }
}

export const NODE_ENGINE_FILE_FS: EngineFileFs = {
  openRead: (path) => nodeHandle(path, READ_FLAGS),
  create: (path) => nodeHandle(path, 'wx'),
  rename: (from, to) => renameWithRetry(from, to),
  remove: (path) => rm(path, { force: true, ...removeRetry() })
}

/** One archive the job needs: where it goes once accepted (`<os>@<P>.download/<archive name>`), its pin's size and sha256. */
export interface EngineArchiveTarget {
  readonly dest: string
  readonly sizeBytes: number
  readonly sha256: string
}

/** How filling `.download/` from the chosen files ended (the record's job reasons it can reach). */
export type EngineFillResult =
  | { kind: 'ok' }
  | { kind: 'aborted' }
  | {
      kind: 'failed'
      reason: 'wrongFiles' | 'missing' | 'copy' | 'noSpace' | 'fileMissing' | 'install' | 'filesInUse'
      space?: { neededBytes: number; freeBytes: number }
    }

/** What fills a pin-folder job's `.download/` folders in place of the download (`StartEngineDownloadOptions`). */
export interface EngineArchiveSource {
  /** `targets` in the plan's order; `progress` gets the bytes copied so far. */
  fill(targets: readonly EngineArchiveTarget[], progress: (copiedBytes: number) => void, signal: AbortSignal): Promise<EngineFillResult>
}

/** The record's bounds on `files` and `ignored`: at most 20 names, each its first 128 UTF-16 code units. */
export const ENGINE_FILE_NAMES_MAX = 20
export const ENGINE_FILE_NAME_UNITS = 128

/** A chosen file's base name as the lists hold it: its first 128 UTF-16 code units, a surrogate pair never split. */
export function engineFileName(path: string): string {
  const name = basename(path)
  if (name.length <= ENGINE_FILE_NAME_UNITS) return name
  const last = name.charCodeAt(ENGINE_FILE_NAME_UNITS - 1)
  return name.slice(0, last >= 0xd800 && last <= 0xdbff ? ENGINE_FILE_NAME_UNITS - 1 : ENGINE_FILE_NAME_UNITS)
}

const CHUNK_BYTES = 1024 * 1024
const SPACE_CODES: ReadonlySet<string> = new Set(['ENOSPC', 'EDQUOT'])
const codeOf = (err: unknown): string | undefined => (err as NodeJS.ErrnoException | null)?.code

type Failed = Extract<EngineFillResult, { kind: 'failed' }>
const failedWith = (reason: Failed['reason'], space?: Failed['space']): Failed => ({ kind: 'failed', reason, ...(space ? { space } : {}) })

/** One copy's own end: accepted, a wrong file, or the fill's end. */
type CopyEnd = { kind: 'accepted'; target: EngineArchiveTarget } | { kind: 'wrong' } | { kind: 'aborted' } | Failed

/**
 * The files chosen in the file window, in its order, and what filling made of them. `halted`: a stop the fill tests at
 * every chunk beside the job's signal (the IPC's: the workspace no longer admits work).
 */
export class EngineFileSet implements EngineArchiveSource {
  private readonly wrongNames: string[] = []
  private readonly ignoredNames: string[] = []
  private missingNames: string[] = []
  private wrongCount = 0
  private forgotten = false

  constructor(
    private readonly paths: readonly string[],
    private readonly fs: EngineFileFs = NODE_ENGINE_FILE_FS,
    private readonly halted: () => boolean = () => false
  ) {}

  /** The lists the job's end carries: the wrong files and the ignored ones by base name, the archives still missing. */
  outcome(): { files: string[]; missing: string[]; ignored: string[] } {
    return { files: [...this.wrongNames], missing: [...this.missingNames], ignored: [...this.ignoredNames] }
  }

  /** T8.8 E9 (the lock): the user's file names go, those listed and any a fill still running would list. */
  forgetNames(): void {
    this.forgotten = true
    this.wrongNames.length = 0
    this.ignoredNames.length = 0
  }

  /** A chosen file's name into one of the user's lists, unless the lock dropped them. */
  private note(list: string[], path: string): void {
    if (!this.forgotten) push(list, path)
  }

  async fill(targets: readonly EngineArchiveTarget[], progress: (copiedBytes: number) => void, signal: AbortSignal): Promise<EngineFillResult> {
    const needed = [...targets]
    const accepted: EngineArchiveTarget[] = []
    const stop = (): boolean => signal.aborted || this.halted()
    let copied = 0
    for (const [index, path] of this.paths.entries()) {
      if (stop()) return { kind: 'aborted' }
      let source: EngineFileHandle
      try {
        source = await this.fs.openRead(path)
      } catch {
        return failedWith('copy')
      }
      let end: CopyEnd | null = null
      try {
        const size = await source.size()
        if (size === null) {
          // T8.8 E6: no regular file (a pipe, a device, a folder) matches no archive: ignored, unread.
          this.note(this.ignoredNames, path)
          continue
        }
        const fitting = needed.find((t) => t.sizeBytes === size)
        if (fitting === undefined) {
          // T8.0h S5: the size of an archive already accepted (and of none still needed) is ignored unread, unlisted.
          if (!accepted.some((t) => t.sizeBytes === size)) this.note(this.ignoredNames, path)
          continue
        }
        const work = join(dirname(fitting.dest), `incoming-${index + 1}`)
        end = await this.copyOne(source, size, work, needed, stop, (bytes) => progress((copied += bytes)))
      } catch {
        end = failedWith('copy')
      } finally {
        await source.close().catch(() => undefined)
      }
      if (end.kind === 'accepted') {
        needed.splice(needed.indexOf(end.target), 1)
        accepted.push(end.target)
      } else if (end.kind === 'wrong') {
        this.wrongCount++
        this.note(this.wrongNames, path)
      } else return end
    }
    this.missingNames = needed.map((t) => basename(t.dest))
    if (this.wrongCount > 0) return failedWith('wrongFiles')
    if (needed.length > 0) return failedWith('missing')
    return { kind: 'ok' }
  }

  /** Copies exactly `size` bytes of `source` to `work`, hashes the drive's copy, and accepts it or removes it. */
  private async copyOne(
    source: EngineFileHandle,
    size: number,
    work: string,
    needed: readonly EngineArchiveTarget[],
    stop: () => boolean,
    copiedMore: (bytes: number) => void
  ): Promise<CopyEnd> {
    let written = 0
    const writeFailed = async (err: unknown): Promise<Failed> => {
      if (!SPACE_CODES.has(codeOf(err) ?? '')) return failedWith('copy')
      return failedWith('noSpace', { neededBytes: size - written, freeBytes: (await freeBytes(dirname(work))) ?? 0 })
    }
    let sink: EngineFileHandle
    try {
      sink = await this.fs.create(work)
    } catch (err) {
      return writeFailed(err)
    }
    let whole = true
    try {
      const buffer = Buffer.allocUnsafe(Math.max(1, Math.min(CHUNK_BYTES, size)))
      while (written < size) {
        if (stop()) return { kind: 'aborted' }
        const read = await source.read(buffer, Math.min(buffer.length, size - written))
        if (read === 0) {
          whole = false // the file ends before the archive's size
          break
        }
        try {
          await sink.write(buffer, read)
        } catch (err) {
          return await writeFailed(err)
        }
        written += read
        copiedMore(read)
      }
      // A byte after `size_bytes`: the file is not the archive (it grew, or it was never one).
      if (whole && (await source.read(buffer, 1)) > 0) whole = false
      try {
        await sink.sync()
      } catch (err) {
        return await writeFailed(err)
      }
    } finally {
      await sink.close().catch(() => undefined)
    }
    if (!whole) return this.removed(work, { kind: 'wrong' })
    if (stop()) return { kind: 'aborted' }
    let sha256: string
    try {
      sha256 = await this.hashOf(work, stop)
    } catch (err) {
      if (stop()) return { kind: 'aborted' }
      return codeOf(err) === 'ENOENT' ? failedWith('fileMissing') : failedWith('copy')
    }
    const match = needed.find((t) => t.sizeBytes === size && t.sha256.toLowerCase() === sha256)
    if (match === undefined) return this.removed(work, { kind: 'wrong' })
    try {
      await this.fs.rename(work, match.dest)
    } catch (err) {
      return renameMayClear(err) ? failedWith('filesInUse') : failedWith('install')
    }
    return { kind: 'accepted', target: match }
  }

  /** The sha256 of the drive's copy, read back through its own handle. */
  private async hashOf(path: string, stop: () => boolean): Promise<string> {
    const handle = await this.fs.openRead(path)
    try {
      const hash = createHash('sha256')
      const buffer = Buffer.allocUnsafe(CHUNK_BYTES)
      for (;;) {
        if (stop()) throw Object.assign(new Error('stopped'), { code: 'ABORT_ERR' })
        const read = await handle.read(buffer, buffer.length)
        if (read === 0) return hash.digest('hex')
        hash.update(buffer.subarray(0, read))
      }
    } finally {
      await handle.close().catch(() => undefined)
    }
  }

  /** A copy that is no archive: removed, `then` its end; a removal refused ends the fill (`install`, or `filesInUse` for a held file). */
  private async removed(work: string, then: CopyEnd): Promise<CopyEnd> {
    try {
      await this.fs.remove(work)
    } catch (err) {
      return renameMayClear(err) ? failedWith('filesInUse') : failedWith('install')
    }
    return then
  }
}

/** Adds a chosen file's name to a list the job's end carries, within the record's bounds. */
function push(list: string[], path: string): void {
  if (list.length < ENGINE_FILE_NAMES_MAX) list.push(engineFileName(path))
}
