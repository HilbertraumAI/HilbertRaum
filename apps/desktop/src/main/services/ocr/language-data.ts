import { open, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { constants, gunzip } from 'node:zlib'

// Do the language files hold the data text recognition reads with? tesseract.js 7.0.0 starts with the languages it could
// load and only prints that another one failed ("Failed loading language 'deu'"), so with a damaged German file beside a
// whole English one, German pages were read with English alone and nothing said so (#1137).

const unpack = promisify(gunzip)

/** Tesseract's `TESSDATA_LSTM`: the entry of the only engine the recognizer runs on (`OEM_LSTM_ONLY`). */
const LSTM_ENTRY = 17
/** Tesseract's `kMaxNumTessdataEntries`. */
const MAX_ENTRIES = 1000
/** The table lies in the file's first 200 bytes, unpacked; this is ample for it and costs one small read. */
const HEAD_BYTES = 4096

async function readHead(file: string): Promise<Buffer> {
  const handle = await open(file, 'r')
  try {
    const { buffer, bytesRead } = await handle.read(Buffer.alloc(HEAD_BYTES), 0, HEAD_BYTES, 0)
    return buffer.subarray(0, bytesRead)
  } finally {
    await handle.close()
  }
}

/**
 * False for a file that is there and holds no language data: an empty one, zeros (a copy whose data never reached the
 * drive), a web page saved under its name, data for the legacy engine alone. Judged by the table such a file starts with:
 * a `uint32` number of entries, then one `int64` offset per entry, negative for an entry that is absent.
 * `whole` unpacks all of it, so a file that is cut short is false as well; otherwise only the head is read, and such a file
 * is left to tesseract.js's own start, which fails on it (#1049). A file that can't be read is true: it says nothing.
 */
export async function holdsLanguageData(file: string, o: { whole?: boolean } = {}): Promise<boolean> {
  let data: Buffer
  try {
    data = o.whole ? await readFile(file) : await readHead(file)
  } catch {
    return true
  }
  // Like tesseract.js, which also takes a file that isn't compressed, whatever its name says.
  if (data[0] === 0x1f && data[1] === 0x8b) {
    try {
      data = await unpack(data, o.whole ? {} : { finishFlush: constants.Z_SYNC_FLUSH })
    } catch {
      return !o.whole
    }
  }
  const lstmOffset = 4 + LSTM_ENTRY * 8
  if (data.length < lstmOffset + 8) return false
  const entries = data.readUInt32LE(0)
  return entries > LSTM_ENTRY && entries <= MAX_ENTRIES && data.readBigInt64LE(lstmOffset) >= 0n
}

/** The languages in `langDir` whose files hold no data. */
export interface LanguagesWithoutData {
  /** The app's own: the recognizer must not start without them, and the app can install them again. */
  damaged: string[]
  /** Added by hand: the app has no copy of them, so the recognizer starts with the rest, as it always did. */
  leftOut: string[]
}

/** Judge `languages`, the app's own (`own`) among them by their head, any other as a whole. */
export async function languagesWithoutData(
  langDir: string,
  languages: readonly string[],
  own: readonly string[]
): Promise<LanguagesWithoutData> {
  const holds = await Promise.all(
    languages.map((lang) => holdsLanguageData(join(langDir, `${lang}.traineddata.gz`), { whole: !own.includes(lang) }))
  )
  const without = languages.filter((_lang, i) => !holds[i])
  return {
    damaged: without.filter((lang) => own.includes(lang)),
    leftOut: without.filter((lang) => !own.includes(lang))
  }
}
