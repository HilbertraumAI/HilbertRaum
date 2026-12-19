// The "After the update" card's facts (app-update T8.10, F-32; docs/app-updates.md §6.9 "`updates/after-update.txt`,
// the card's facts" and "The \"After the update\" card" ("Its data"); §6.4 "The part"): the reader of
// `updates/after-update.txt` and the answer of `models:afterUpdate`. The post-update hook writes the file at (2b)
// (post-update.ts, T8.3); this module only reads it, at each call, through last-result.ts's checked open (a regular file
// with one name, never through a link, the same file the `lstat` saw) inside a real `updates/` folder.
//
// The reader (§6.9): at most 65,536 bytes, and a larger file means no facts; line 1 must be `version <running>`, else
// no facts; then it skips a line that does not match the grammar (a CR-LF line among them), a line whose `<id>` is not
// in the bundle's id set (its manifests and its entries for a newer HilbertRaum, §6.2), and a `repointed` line whose
// `<bytes>` is above the sum of the `download.size_bytes` of that id's bundled files; it takes a last line with no LF,
// and reads leading zeros as the same number. No facts: the channel answers null, so an x stores no dismissal (O-1).
//
// The answer (§6.9 "Its data"): names and sizes from the bundle's manifests (a `shadowed` change's name is its id); a
// new model's size is the §6.4 sum of its bundled `download` blocks (main file, mmproj, `files[]`; an unknown size
// counts 0); a `repointed` change's size the bytes its line names; and a `new` or `repointed` fact whose model reads
// `installed` by the app's own check at the call (`isInstalled`: `computeInstallState` with `skipHash`, the AI Model
// screen's rule) is left out, so the card and the screen never disagree (G-10).

import { join } from 'node:path'
import type { ModelManifest } from '../../../shared/manifest'
import type { AfterUpdateChange, AfterUpdateInfo, AfterUpdateNewModel } from '../../../shared/types'
import { discoverManifests } from '../models'
import { readCheckedFile, readWindow } from './last-result'
import { NODE_STAGING_FS, testRealFolder, UPDATES_FOLDER } from './staging'

const FACTS_FILE = 'after-update.txt'
/** The most of the file the reader takes (§6.9). */
const FACTS_MAX_BYTES = 65_536
const ID = '[a-z0-9][a-z0-9._-]{0,63}'
/** A fact line (§6.9): `new|withdrawn|shadowed <id>`, or `repointed <id> <bytes>` with 1 to 20 digits. */
const FACT_LINE = new RegExp(`^(?:(new|withdrawn|shadowed) (${ID})|repointed (${ID}) ([0-9]{1,20}))$`)

export interface AfterUpdateInput {
  /** The drive root. */
  readonly root: string
  readonly platform: NodeJS.Platform
  /** This app's version: the file's line 1 must name it. */
  readonly runningVersion: string
  /** The bundled manifests (the app's own `model-manifests/`); null: no id is in the bundle, so no fact line counts. */
  readonly bundledManifestsDir: string | null
  /** The app's own install check at the call (§6.9, G-10). */
  readonly isInstalled: (manifest: ModelManifest) => Promise<boolean>
}

/** A size of a manifest's `download` block that counts: a positive whole number, else 0. */
const sizeOf = (size: number | null | undefined): bigint =>
  typeof size === 'number' && Number.isSafeInteger(size) && size > 0 ? BigInt(size) : 0n

/** The §6.4 sum of a manifest's bundled `download` blocks: its main file, its mmproj and its `files[]` members. */
function downloadSum(manifest: ModelManifest | undefined): bigint {
  if (manifest === undefined) return 0n
  let sum = sizeOf(manifest.download?.sizeBytes) + sizeOf(manifest.mmproj?.download?.sizeBytes)
  for (const extra of manifest.files ?? []) sum += sizeOf(extra.download?.sizeBytes)
  return sum
}

/** The facts' lines as the file holds them, or null: no file, a link or anything but one regular file, a file over
 *  65,536 bytes, a read that failed, or an `updates/` that is not a real folder. */
async function readFactLines(root: string, platform: NodeJS.Platform): Promise<string[] | null> {
  const updatesDir = join(root, UPDATES_FOLDER)
  if ((await testRealFolder({ root, platform, fs: NODE_STAGING_FS }, updatesDir)) !== 'real') return null
  const read = await readCheckedFile(join(updatesDir, FACTS_FILE), NODE_STAGING_FS, platform, async (handle, size) =>
    size > FACTS_MAX_BYTES ? null : (await readWindow(handle, size, 'start', FACTS_MAX_BYTES)).bytes
  )
  if (read.kind !== 'read' || read.value === null) return null
  const lines = read.value.toString('latin1').split('\n')
  if (lines.at(-1) === '') lines.pop() // the file's one LF at the end; a last line with no LF is taken as it is
  return lines
}

/** `models:afterUpdate`'s answer (§6.9 "Its data"): null, or the facts of the running version. Never throws for a
 *  file it cannot read; an install check that throws keeps the fact. */
export async function afterUpdateAnswer(input: AfterUpdateInput): Promise<AfterUpdateInfo | null> {
  const lines = await readFactLines(input.root, input.platform)
  if (lines === null || lines[0] !== `version ${input.runningVersion}`) return null

  let bundle: ReturnType<typeof discoverManifests> | null = null
  try {
    if (input.bundledManifestsDir !== null) bundle = discoverManifests(input.bundledManifestsDir)
  } catch {
    bundle = null
  }
  const usable = new Map<string, ModelManifest>()
  for (const { manifest } of bundle?.manifests ?? []) if (!usable.has(manifest.id)) usable.set(manifest.id, manifest)
  const newer = new Map<string, string>()
  for (const { manifest } of bundle?.unsupported ?? []) {
    if (!usable.has(manifest.id) && !newer.has(manifest.id)) newer.set(manifest.id, manifest.displayName)
  }
  const nameOf = (id: string): string => usable.get(id)?.displayName ?? newer.get(id) ?? id
  const installed = async (id: string): Promise<boolean> => {
    const manifest = usable.get(id)
    if (manifest === undefined) return false
    try {
      return await input.isInstalled(manifest)
    } catch {
      return false
    }
  }

  const newModels: AfterUpdateNewModel[] = []
  const changes: AfterUpdateChange[] = []
  const seen = new Set<string>()
  for (const line of lines.slice(1)) {
    const match = FACT_LINE.exec(line)
    if (match === null) continue
    const kind = (match[1] ?? 'repointed') as 'new' | AfterUpdateChange['kind']
    const id = match[2] ?? match[3]!
    // A fact the reader already took is not taken twice (the hook writes each once; a skipped line takes nothing).
    if ((!usable.has(id) && !newer.has(id)) || seen.has(`${kind} ${id}`)) continue
    if (kind === 'new') {
      if (await installed(id)) continue
      newModels.push({ id, name: nameOf(id), sizeBytes: Number(downloadSum(usable.get(id))) })
    } else if (kind === 'repointed') {
      const bytes = BigInt(match[4]!)
      if (bytes > downloadSum(usable.get(id)) || (await installed(id))) continue
      changes.push({ kind, id, name: nameOf(id), sizeBytes: Number(bytes) })
    } else {
      changes.push({ kind, id, name: kind === 'shadowed' ? id : nameOf(id), sizeBytes: null })
    }
    seen.add(`${kind} ${id}`)
  }
  return { version: input.runningVersion, newModels, changes }
}
