import { open } from 'node:fs/promises'
import { basename } from 'node:path'
import { tMain } from '../i18n'
import { log } from '../logging'
import { EngineFilesUnreadableError, isEngineCannotRunError, isEngineFilesUnreadableError } from './engine-load'
import { isStartAbortError } from './sidecar'

// #1102: a model file that another program holds at the moment of a start (a virus scanner, a backup). It says nothing
// about the model or the graphics card, so a start that met one ends with `ModelFileHeldError`: nothing is persisted,
// latched or blamed, and the user reads that the file could not be read just now. The engine's own files have the same
// case, noticed another way (`EngineFilesUnreadableError`, engine-load.ts). The chat model's ladder looks for a hold
// itself (factory.ts), the voice engine after a failed run (transcriber/cli.ts), and the search, reranking, translation
// and image models through {@link startHelperModel}. Record: docs/architecture.md "Engine load failures" §17.

/**
 * Another program holds a file of the model just now. The message is the sentence the user reads: no path, no name.
 * It is an `EngineFilesUnreadableError`, whose rule every consumer already keeps: no latch, no blame, the next use reads
 * the file again. Only a place that shows a sentence asks for the difference ({@link isModelFileHeldError}).
 */
export class ModelFileHeldError extends EngineFilesUnreadableError {
  constructor() {
    super('llama-server')
    this.message = tMain('main.models.fileHeld')
    this.name = 'ModelFileHeldError'
  }
}

export function isModelFileHeldError(err: unknown): err is ModelFileHeldError {
  return err instanceof ModelFileHeldError
}

/**
 * Is this the error code of a read that another program's hold refused? Only `EBUSY`: Windows' sharing violation and its
 * locked byte range, which end when the other program lets go. A denied permission (`EPERM`, `EACCES`), a folder in the
 * file's place (`EISDIR`) or a bad sector (`EIO`) does not end by waiting, so none of them may read as "try again".
 */
export function isHeldCode(code: string | null | undefined): boolean {
  return code === 'EBUSY'
}

/**
 * Can a model's files be read right now? Opens each and reads one byte, as the engine will. `held`: another program holds
 * one. `unreadable`: one fails in a way that does not end by waiting (missing, denied, …). Never throws.
 */
export async function readModelFiles(paths: readonly string[]): Promise<'readable' | 'held' | 'unreadable'> {
  let answer: 'readable' | 'unreadable' = 'readable'
  for (const path of paths) {
    try {
      const handle = await open(path, 'r')
      try {
        await handle.read(Buffer.alloc(1), 0, 1, 0)
      } finally {
        await handle.close().catch(() => undefined)
      }
    } catch (err) {
      if (isHeldCode((err as NodeJS.ErrnoException | null)?.code)) return 'held'
      answer = 'unreadable'
    }
  }
  return answer
}

/**
 * Did llama-server say it was not allowed to open a model file? On Windows a hold and a denied permission give this same
 * line, so it proves neither. With a file the app can read a moment later it is worth ONE more attempt, which starts
 * when the hold is over and fails again when the denial lasts. Elsewhere no hold refuses an open: there it is a denial.
 */
export function engineWasRefusedModelFile(reason: string): boolean {
  return process.platform === 'win32' && /\bfailed to open\b.*\bPermission denied\b/.test(reason)
}

/**
 * Start the server of a helper model (search, reranking, translation, images). Only when the start fails are the model's
 * `files` looked at, as the chat model's ladder does. Another program holds one: {@link ModelFileHeldError}. The engine was
 * refused a file the app can read: the hold may just have ended, so one more attempt, and its failure counts as it is. A
 * start that was aborted, and a failure of the engine's own files, pass through without a look.
 */
export async function startHelperModel(server: { start(): Promise<void> }, files: readonly string[]): Promise<void> {
  for (let again = false; ; again = true) {
    try {
      return await server.start()
    } catch (err) {
      if (isStartAbortError(err) || isEngineCannotRunError(err) || isEngineFilesUnreadableError(err)) throw err
      const state = await readModelFiles(files)
      if (state === 'held') {
        log.warn('Another program is holding a file of a model, so it did not start', { model: basename(files[0] ?? '') })
        throw new ModelFileHeldError()
      }
      const refused = state === 'readable' && engineWasRefusedModelFile(err instanceof Error ? err.message : String(err))
      if (again || !refused) throw err
    }
  }
}
