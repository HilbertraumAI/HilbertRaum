// The kept envelope `updates/applied/<running version>.dsse.json` (app-update W-16; docs/app-updates.md §5.9 `Start
// files`, §5.7 "`UPD-UPDATED`"; T6.10a, T7.5a part A2): the one reader both its users call, `Start files` in "Copy
// details for support" (support-details.ts) and the start confirmation's `summary` (the update service). Neither reads
// the file another way. It takes every call from the staging context handed in, imports no Electron and takes nothing
// from node:fs.
//
// The read: no key, or `applied/` no real folder, gives nothing; else last-result.ts's one checked open (`lstat`, never
// through a link, a regular file with one name, the same file on its descriptor), refused above the envelope's 4 MiB cap,
// read up to it. The verdict is kept per SHA-256 of the bytes, in the map the service holds for the process, so the same
// bytes verify once. It never throws on a read; a call that throws rejects, and its caller decides.

import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { ENVELOPE_MAX_BYTES, readJsonObject, verifyEnvelope, type UpdateKey } from './envelope'
import { readCheckedFile, readWindow } from './last-result'
import { readPayloadFiles, summaryMap } from './payload'
import { testRealFolder, type StagingContext } from './staging'
import { UI_LANGUAGE_CODES } from '../../../shared/i18n/languages'
import type { AcceptedFile } from '../../../shared/updates/types'
import type { UpdateSummaryMap } from '../../../shared/updates/import-types'

const APPLIED_FOLDER = 'applied'

/** The applied envelope's verdict, kept by the service per SHA-256 of its bytes: null when it did not verify; else the
 *  payload's own `version` (null when it has none), `readPayloadFiles`' list (null when it does not read) and, when the
 *  payload has its own `summary`, `summaryMap`'s map of it (null when no value counts); absent when it has none. */
export type KeptEnvelope = {
  readonly version: string | null
  readonly files: readonly AcceptedFile[] | null
  readonly summary?: UpdateSummaryMap | null
} | null

/** The applied envelope's verdict, verified now (`readPayloadFiles` takes this verification's own result, CF-51). */
function verdictOf(bytes: Buffer, keys: readonly UpdateKey[], runningVersion: string): KeptEnvelope {
  const verified = verifyEnvelope(bytes, keys, runningVersion)
  if (!verified.verified) return null
  const files = readPayloadFiles(verified)
  const payload = readJsonObject(verified.payload)
  const version = payload !== null && Object.hasOwn(payload, 'version') && typeof payload.version === 'string' ? payload.version : null
  if (payload === null || !Object.hasOwn(payload, 'summary')) return { version, files }
  return { version, files, summary: summaryMap(payload.summary, UI_LANGUAGE_CODES) }
}

/**
 * The kept envelope's verdict: null when no key is set, `applied/` is no real folder, the file does not read (absent,
 * a link, no regular file, a second name, over 4 MiB, a read that failed) or does not verify. The verdict of bytes seen
 * before comes from `envelopes`; a new one is put there.
 */
export async function readKeptEnvelope(
  ctx: StagingContext,
  updatesDir: string,
  runningVersion: string,
  keys: readonly UpdateKey[],
  envelopes: Map<string, KeptEnvelope>
): Promise<KeptEnvelope> {
  if (keys.length === 0) return null
  const applied = join(updatesDir, APPLIED_FOLDER)
  if ((await testRealFolder(ctx, applied)) !== 'real') return null
  const read = await readCheckedFile(join(applied, `${runningVersion}.dsse.json`), ctx.fs, ctx.platform, async (handle, size) =>
    size > ENVELOPE_MAX_BYTES ? null : (await readWindow(handle, size, 'start', ENVELOPE_MAX_BYTES)).bytes
  )
  if (read.kind !== 'read' || read.value === null) return null
  const sha = createHash('sha256').update(read.value).digest('hex')
  let kept = envelopes.get(sha)
  if (kept === undefined) {
    kept = verdictOf(read.value, keys, runningVersion)
    envelopes.set(sha, kept)
  }
  return kept
}
