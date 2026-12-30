import { closeSync, openSync, readSync } from 'node:fs'
import { constants, gunzipSync } from 'node:zlib'

// Does a language file hold the data text recognition reads with? tesseract.js 7.0.0 starts with the languages it could
// load and only prints that another one failed ("Failed loading language 'deu'"), so with a damaged German file beside a
// whole English one, German pages were read with English alone and nothing said so (#1137).

/** Tesseract's `TESSDATA_LSTM`: the entry of the only engine the recognizer runs on (`OEM_LSTM_ONLY`). */
const LSTM_ENTRY = 17
/** Tesseract's `kMaxNumTessdataEntries`. */
const MAX_ENTRIES = 1000
/** The table lies in the file's first 200 bytes, unpacked; this is ample for it and costs one small read. */
const HEAD_BYTES = 4096

function readHead(file: string): Buffer {
  const fd = openSync(file, 'r')
  try {
    const head = Buffer.alloc(HEAD_BYTES)
    return head.subarray(0, readSync(fd, head, 0, HEAD_BYTES, 0))
  } finally {
    closeSync(fd)
  }
}

/**
 * False for a file that is there and holds no language data: an empty one, zeros (a copy whose data never reached the
 * drive), a web page saved under its name, data for the legacy engine alone. Judged by the table such a file starts with:
 * a `uint32` number of entries, then one `int64` offset per entry, negative for an entry that is absent.
 * True for a file that can't be read or whose head doesn't unpack: tesseract.js's own start fails on it (#1049). Damage
 * past the head is left to that start as well.
 */
export function holdsLanguageData(file: string): boolean {
  let head: Buffer
  try {
    head = readHead(file)
    // Like tesseract.js, which also takes a file that isn't compressed, whatever its name says.
    if (head[0] === 0x1f && head[1] === 0x8b) head = gunzipSync(head, { finishFlush: constants.Z_SYNC_FLUSH })
  } catch {
    return true
  }
  const lstmOffset = 4 + LSTM_ENTRY * 8
  if (head.length < lstmOffset + 8) return false
  const entries = head.readUInt32LE(0)
  return entries > LSTM_ENTRY && entries <= MAX_ENTRIES && head.readBigInt64LE(lstmOffset) >= 0n
}
