// The post-update hook (app-update F-22 "P8 adds"; docs/app-updates.md §6.9, §6.10 "Who saves it, and when", §6.4;
// T8.3). The update service starts it right after the start confirmation, in the same run of `confirm()`, and does not
// wait for it: it never holds up the status, the unlock, a lock or a quit, and a quit may cut it between two files.
//
// What it does, once per process and only in a packaged app (`packaged`; T8.8a fix round 1, K3) (§6.9 "The order"):
// - the trigger: no entry at `updates/applying`, and an entry at `updates/confirmed/<running>_<system>` under a real
//   `updates/confirmed/` folder, whether this start made it or an earlier one did;
// - the per-drive part, unless done (config/drive-release.json reads as a record whose `app_version` is the running
//   version, byte for byte, and whose `highest_version_seen` is valid and not below it): (2a) the re-verification of the
//   root apps of the running version against the kept envelope; (2b) `updates/after-update.txt`, then the previous
//   content set, both skipped when `updates/previous/content/saved.txt` names the running version; (2c) the reconcile,
//   only after (2b) saved or was skipped; then `afterUpdateChanged`; a throw out of the part that none of its steps
//   answers ends it for this start with one content-free app.log line (K9);
// - the steps later tasks build, handed in (`steps`): (3) the engine offer, (5a) the prune, (5b) the macOS cache prune
//   (mac-cache-prune.ts, on darwin only); they run whether or not the per-drive part ran, and one that fails holds nothing;
// - (6) the record write, only when (2a) to (2c) ran in this start and (2a) found nothing damaged.
//
// Every call on the drive goes through the file-system calls handed in. What it checks and what it does not: the
// re-verification compares each root app of the running version with the size and SHA-256 its kept, verified envelope
// lists, and looks at each such system's start file with `lstat`; it is a check against accidents (a copy that swapped
// a file by size), not a defence against someone who can write the drive. The facts file and the content set are never
// written through a link at their own names; on Windows, which has no O_NOFOLLOW, a link planted between a check and
// an open is not caught.
//
// The (2b) plan and the (2c) reconcile: the content set saves the bytes the plan read (one read per file, §6.10), and
// the reconcile plans anew. A file that changes between the two is replaced by the reconcile only when its new bytes
// are ours by the owned-hash table's rule (reconcile.ts), so a file the user changed in between is kept, not saved and
// not replaced; a file that changes to other bytes the table lists is replaced without its new bytes in the set.

import { createHash } from 'node:crypto'
import { existsSync, lstatSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import {
  readDriveRelease,
  rootApps,
  rootSystems,
  START_FILE_NAMES,
  writeDriveReleaseAfterUpdate,
  type DriveSystem,
  type RootApp
} from './drive-release'
import type { UpdateKey } from './envelope'
import { readKeptEnvelope, type KeptEnvelope } from './kept-envelope'
import { readCheckedFile, readWindow } from './last-result'
import {
  bundleManifestPaths,
  OLD_START_FILE_NAMES,
  OWNED_HASHES_FILE,
  ownedPaths,
  planReconcile,
  readOwnedHashTable,
  RECONCILE_NEVER_WRITES,
  reconcileDrive,
  type ReconcileFileSystem,
  type ReconcileInput,
  type ReconcilePlan
} from './reconcile'
import { testRealFolder, type StagingContext, type StagingFileHandle } from './staging'
import type { UpdateLogEvent, UpdateLogField } from './update-log'
import { compareSemver, parseSemver } from './version'
import { discoverManifests, discoverModelManifests, weightPath } from '../models'
import { bareSyscall } from '../failure-for-log'
import { log } from '../logging'
import type { DownloadSpec, ModelManifest } from '../../../shared/manifest'
import type { AcceptedFile } from '../../../shared/updates/types'

const APPLYING_FOLDER = 'applying'
const CONFIRMED_FOLDER = 'confirmed'
const APPLIED_FOLDER = 'applied'
const PREVIOUS_FOLDER = 'previous'
const CONTENT_FOLDER = 'content'
const CONTENT_NEW_FOLDER = 'content.new'
const SAVED_FILE = 'saved.txt'
const ADDED_FILE = 'added.txt'
const FILES_FOLDER = 'files'
const FACTS_FILE = 'after-update.txt'
const MIRROR = 'model-manifests'
/** The most of `saved.txt` read: its one line is `version <v>` and a version is at most 64 bytes. */
const SAVED_MAX_BYTES = 4_096
/** One chunk of a root app's hash. */
const HASH_CHUNK_BYTES = 1_048_576
/** A fact line's `<id>` (§6.9 "`updates/after-update.txt`"). */
const FACT_ID = /^[a-z0-9][a-z0-9._-]{0,63}$/

/** Each system's start file at the drive root (§6.9 "The re-verification (2a)"), in the notice's order. */
const START_FILE_OF: ReadonlyArray<readonly [DriveSystem, string]> = [
  ['win32', 'Start HilbertRaum.cmd'],
  ['darwin', 'Start HilbertRaum.command'],
  ['linux', 'start-hilbertraum.sh']
]

/** The paths the previous content set never holds (§6.10): the start files (release 1's and the old names),
 *  `READ ME FIRST.txt`, and the two the reconcile never writes. "Go back"'s restore never looks for them either
 *  (go-back.ts; T7.5b). */
export const NEVER_SAVED: ReadonlySet<string> = new Set([...START_FILE_NAMES, ...OLD_START_FILE_NAMES, ...RECONCILE_NEVER_WRITES])

// ---- what the hook is handed

/** The steps later tasks build (§6.9 (3), (5a), (5b)); each runs after (2c) and before (6). */
export interface PostUpdateSteps {
  /** (3) the engine offer for this system (T8.5a). */
  readonly engineOffer?: (run: PostUpdateRun) => Promise<void>
  /** (5a) the prune of §6.6 (T8.5a). */
  readonly prune?: (run: PostUpdateRun) => Promise<void>
  /** (5b) the macOS cache prune (mac-cache-prune.ts, T8.6), called only when the run's system is darwin. */
  readonly macCachePrune?: (run: PostUpdateRun) => Promise<void>
}

/** What the composition root hands the hook (update-service-deps.ts). */
export interface PostUpdateEnv {
  /** `app.isPackaged`: the hook runs in a packaged app only, as "Go back" is offered only there (F-22 "a packaged app";
   *  T8.8a fix round 1, K3, review r6 F1). A development run started with HILBERTRAUM_DRIVE_ROOT at a drive is the
   *  drive's own app on macOS and Linux, and without this its hook would write that drive. */
  readonly packaged: boolean
  /** `<process.resourcesPath>`: the owned-hash table and `drive-content/` (the reconcile's). */
  readonly resourcesPath: string
  /** The bundled manifests (`resolveBundledManifestsDir`); null: no (2b), (2c) or (6) runs. */
  readonly bundledManifestsDir: string | null
  readonly fs: ReconcileFileSystem
  /** The payload-free `models:afterUpdateChanged`, once after (2c) (T8.10 wires its broadcast). */
  readonly afterUpdateChanged?: () => void
  readonly steps?: PostUpdateSteps
}

/** What the update service hands one run: the drive, the running version, its keys and envelope verdicts, its log. */
export interface PostUpdateRun {
  readonly root: string
  /** The drive's `updates/`, found a real folder by the service. */
  readonly updatesDir: string
  readonly platform: NodeJS.Platform
  readonly system: DriveSystem
  readonly runningVersion: string
  readonly keys: readonly UpdateKey[]
  /** The service's verdicts per SHA-256 of an envelope's bytes (readKeptEnvelope's map). */
  readonly envelopes: Map<string, KeptEnvelope>
  /** update-log.ts's appender, through the service. */
  readonly log: (event: UpdateLogEvent, fields: readonly UpdateLogField[]) => void
}

/** Where the hook stands in this process. `hook`: the trigger held. `perDrive`: `running` from (2a) to (6), `done`
 *  when the record already said so, `ended` once the part ran. `saveEnded`: (2b) ended in this process (saved, skipped
 *  or failed), so "Go back" may be offered (T7.5b). `appDamaged`: the damaged systems (2a) found, in the order win32,
 *  darwin, linux; null when it found none or did not run. `steps` (T8.5a, brief-notes r3 N5): true while the steps
 *  (3), (5a) and (5b) run, also after a per-drive part that was already done, so a `back` call is `busy` then; absent
 *  counts as false. */
export interface PostUpdateState {
  readonly hook: boolean
  readonly perDrive: 'not-run' | 'running' | 'done' | 'ended'
  readonly saveEnded: boolean
  readonly appDamaged: readonly DriveSystem[] | null
  readonly steps?: boolean
}

export interface PostUpdateHook {
  /** One run per process: a second call does nothing. Rejects only with a throw no step answers. */
  run(input: PostUpdateRun): Promise<void>
  state(): PostUpdateState
}

// ---- small helpers

const codeOf = (error: unknown): unknown => (typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined)
const isMissing = (error: unknown): boolean => codeOf(error) === 'ENOENT' || codeOf(error) === 'ENOTDIR'

/** The failed call's code and system call, as fields (update-log.ts drops a value its rule refuses). */
function errorFields(error: unknown): UpdateLogField[] {
  const fields: UpdateLogField[] = []
  const code = codeOf(error)
  const syscall = typeof error === 'object' && error !== null ? (error as { syscall?: unknown }).syscall : undefined
  if (typeof code === 'string') fields.push(['err', code])
  if (typeof syscall === 'string') fields.push(['syscall', syscall])
  return fields
}

/** Whether an entry of any kind stands at `path` (`lstat`): null when the call failed otherwise. */
async function entryAt(ctx: StagingContext, path: string): Promise<boolean | null> {
  try {
    await ctx.fs.lstat(path)
    return true
  } catch (error) {
    return isMissing(error) ? false : null
  }
}

async function closeQuietly(handle: StagingFileHandle): Promise<void> {
  try {
    await handle.close()
  } catch {
    // The answer is already decided.
  }
}

/** `bytes` to a new file at `path` (opened only when nothing is at that name), flushed and closed. Throws. */
async function writeNewFile(ctx: StagingContext, path: string, bytes: Buffer): Promise<void> {
  const handle = await ctx.fs.open(path, 'wx')
  try {
    for (let offset = 0; offset < bytes.length; ) {
      const { bytesWritten } = await handle.write(bytes, offset, bytes.length - offset)
      offset += bytesWritten
    }
    await handle.sync()
  } catch (error) {
    await closeQuietly(handle)
    throw error
  }
  await handle.close()
}

/** A folder at `path`, made when missing (one that stands is fine). Throws. */
async function makeFolder(ctx: StagingContext, path: string): Promise<void> {
  try {
    await ctx.fs.mkdir(path)
  } catch (error) {
    if (codeOf(error) !== 'EEXIST') throw error
  }
}

/** Removes what stands at `path`, never through a link: a link or file is unlinked (a link to a folder removed as a
 *  folder entry where unlink refuses it), a real folder emptied and removed, a folder that is not real by §4.5's test
 *  (a junction) removed as an entry. Nothing there is fine. Throws on a call that failed. */
async function removeEntry(ctx: StagingContext, path: string): Promise<void> {
  let info: Awaited<ReturnType<StagingContext['fs']['lstat']>>
  try {
    info = await ctx.fs.lstat(path)
  } catch (error) {
    if (isMissing(error)) return
    throw error
  }
  if (info.isDirectory() && !info.isSymbolicLink() && (await testRealFolder(ctx, path)) === 'real') {
    for (const name of await ctx.fs.readdir(path)) await removeEntry(ctx, join(path, name))
    await ctx.fs.rmdir(path)
    return
  }
  try {
    await ctx.fs.unlink(path)
  } catch (error) {
    if (!info.isDirectory() && !info.isSymbolicLink()) throw error
    await ctx.fs.rmdir(path)
  }
}

// ---- the trigger and the part's "done"

/** §6.9 "The trigger", the hook's own half: no entry at `updates/applying`, a marker of this version and system. */
async function triggerHolds(ctx: StagingContext, run: PostUpdateRun): Promise<boolean> {
  if ((await entryAt(ctx, join(run.updatesDir, APPLYING_FOLDER))) !== false) return false
  const confirmed = join(run.updatesDir, CONFIRMED_FOLDER)
  if ((await testRealFolder(ctx, confirmed)) !== 'real') return false
  return (await entryAt(ctx, join(confirmed, `${run.runningVersion}_${run.system}`))) === true
}

/** §6.9 "The per-drive part, and when it is done" (F-13's reader, F-4's order); "Go back"'s offer asks it too (§6.10
 *  "When it is offered": "or the per-drive part is done"; go-back.ts, T7.5b). */
export function partDone(root: string, runningVersion: string): boolean {
  const read = readDriveRelease(root)
  if (read.kind !== 'record') return false
  if (read.appVersion.state !== 'valid' || read.appVersion.value !== runningVersion) return false
  if (read.highestVersionSeen.state !== 'valid') return false
  const seen = parseSemver(read.highestVersionSeen.value)
  const running = parseSemver(runningVersion)
  return seen !== null && running !== null && compareSemver(seen, running) >= 0
}

// ---- (2a) the re-verification

/** A root app against its entry: `same`, `different` (another size or hash, or not a regular file with one name), or
 *  null when it was not hashed (gone, or a read that failed). */
async function appState(ctx: StagingContext, name: string, entry: AcceptedFile): Promise<'same' | 'different' | null> {
  const read = await readCheckedFile(join(ctx.root, name), ctx.fs, ctx.platform, async (handle, size) => {
    if (size !== entry.size) return 'different' as const
    const hash = createHash('sha256')
    const chunk = Buffer.alloc(Math.max(1, Math.min(HASH_CHUNK_BYTES, size)))
    let position = 0
    while (position < size) {
      const { bytesRead } = await handle.read(chunk, 0, Math.min(chunk.length, size - position), position)
      if (!(bytesRead > 0)) break
      hash.update(chunk.subarray(0, bytesRead))
      position += bytesRead
    }
    return position === size && hash.digest('hex') === entry.sha256 ? ('same' as const) : ('different' as const)
  })
  if (read.kind === 'read') return read.value
  return read.kind === 'not-a-file' ? 'different' : null
}

/** (2a): the damaged systems, logged as one `reverified` line. */
async function reverify(ctx: StagingContext, run: PostUpdateRun): Promise<DriveSystem[]> {
  const line = (apps: number, starts: number, damaged: number, envelope: 'verified' | 'missing' | 'invalid'): void =>
    run.log('reverified', [
      ['version', run.runningVersion],
      ['apps', String(apps)],
      ['starts', String(starts)],
      ['damaged', String(damaged)],
      ['envelope', envelope]
    ])
  const present = (await entryAt(ctx, join(run.updatesDir, APPLIED_FOLDER, `${run.runningVersion}.dsse.json`))) !== false
  let kept: KeptEnvelope = null
  try {
    kept = await readKeptEnvelope(ctx, run.updatesDir, run.runningVersion, run.keys, run.envelopes)
  } catch {
    kept = null // a throw out of the verification: the envelope does not verify
  }
  if (kept === null || kept.version !== run.runningVersion || kept.files === null) {
    line(0, 0, 0, present ? 'invalid' : 'missing')
    return []
  }
  const files = kept.files
  let apps: RootApp[] = []
  try {
    apps = rootApps(run.root).filter((app) => app.version === run.runningVersion)
  } catch {
    apps = [] // a root that cannot be listed: nothing to hash
  }
  const damaged = new Set<DriveSystem>()
  let hashed = 0
  for (const app of apps) {
    // By the entry's root name (record §2.4 `install_as`, else the member name); the first entry of that name decides.
    const entry = files.find((file) => (file.installAs ?? file.name) === app.name)
    if (entry === undefined) continue
    const state = await appState(ctx, app.name, entry)
    if (state === null) continue
    hashed += 1
    if (state === 'different') damaged.add(app.system)
  }
  const systems = new Set(rootSystems(apps))
  let starts = 0
  for (const [system, name] of START_FILE_OF) {
    if (!systems.has(system)) continue
    let info: Awaited<ReturnType<StagingContext['fs']['lstat']>>
    try {
      info = await ctx.fs.lstat(join(run.root, name))
    } catch {
      continue // absent, or a call that failed: not damaged (the reconcile's alone)
    }
    starts += 1
    if (info.isDirectory() || info.isSymbolicLink()) damaged.add(system)
  }
  const ordered = START_FILE_OF.map(([system]) => system).filter((system) => damaged.has(system))
  line(hashed, starts, ordered.length, 'verified')
  return ordered
}

// ---- (2b) the facts

const sortedIds = (ids: Iterable<string>): string[] => [...new Set(ids)].filter((id) => FACT_ID.test(id)).sort()

/** The (`local_path`, `sha256`) pairs a manifest pins: its main file, its mmproj, its `files[]` members, each with its
 *  `download` block (or none). */
function pinsOf(manifest: ModelManifest): Array<{ key: string; localPath: string; download: DownloadSpec | undefined }> {
  const pins = [{ key: `${manifest.localPath}\n${manifest.sha256}`, localPath: manifest.localPath, download: manifest.download }]
  if (manifest.mmproj !== undefined) {
    pins.push({ key: `${manifest.mmproj.localPath}\n${manifest.mmproj.sha256}`, localPath: manifest.mmproj.localPath, download: manifest.mmproj.download })
  }
  for (const extra of manifest.files ?? []) pins.push({ key: `${extra.localPath}\n${extra.sha256}`, localPath: extra.localPath, download: extra.download })
  return pins
}

/** Whether a manifest's main file is on the drive (the app's own check: a path that escapes the root names none). */
function mainPresent(root: string, manifest: ModelManifest): boolean {
  try {
    return existsSync(weightPath(root, manifest))
  } catch {
    return false
  }
}

/** A newly pinned file that counts in `<bytes>`: absent, or present with another size than its `size_bytes`. */
function needsDownload(root: string, localPath: string, sizeBytes: number): boolean {
  try {
    const info = lstatSync(join(root, localPath), { bigint: true })
    return !info.isFile() || info.size !== BigInt(sizeBytes)
  } catch {
    return true
  }
}

/**
 * The lines of `updates/after-update.txt` (§6.9; the rules of §6.4 "What counts as a new model" and "W-32's lines"),
 * read from the bundle and the drive's mirror `<root>/model-manifests` as they stand before the reconcile: line 1
 * `version <running>`, then `new`, `repointed <id> <bytes>`, `withdrawn` and `shadowed` lines, each kind by id in
 * code-unit order. A mirror that cannot be read lists nothing; a bundle that cannot be read gives no fact line.
 */
export async function afterUpdateFacts(input: {
  readonly root: string
  readonly platform: NodeJS.Platform
  readonly runningVersion: string
  readonly resourcesPath: string
  readonly bundledManifestsDir: string
  readonly fs: ReconcileFileSystem
}): Promise<string[]> {
  const lines = [`version ${input.runningVersion}`]
  let bundle: ReturnType<typeof discoverManifests>
  try {
    bundle = discoverManifests(input.bundledManifestsDir)
  } catch {
    return lines
  }
  const mirrorDir = join(input.root, MIRROR)
  let mirror: ReturnType<typeof discoverManifests> | null
  try {
    mirror = discoverManifests(mirrorDir)
  } catch {
    mirror = null
  }
  const earlier = new Map<string, ModelManifest>()
  for (const { manifest } of mirror?.manifests ?? []) if (!earlier.has(manifest.id)) earlier.set(manifest.id, manifest)
  const listedBefore = new Set<string>([...earlier.keys(), ...(mirror?.unsupported ?? []).map((u) => u.manifest.id)])
  const added: string[] = []
  const repointed = new Map<string, bigint>()
  const withdrawn: string[] = []
  for (const { manifest } of bundle.manifests) {
    const before = earlier.get(manifest.id)
    if (!listedBefore.has(manifest.id)) {
      if (manifest.download !== undefined && manifest.download.withdrawn === undefined && !mainPresent(input.root, manifest)) added.push(manifest.id)
      continue
    }
    if (before === undefined || !mainPresent(input.root, before)) continue // not installed
    if (manifest.download?.withdrawn !== undefined && before.download?.withdrawn === undefined) {
      withdrawn.push(manifest.id) // withdrawn wins over repointed
      continue
    }
    const held = new Set(pinsOf(before).map((pin) => pin.key))
    const fresh = pinsOf(manifest).filter((pin) => pin.download !== undefined && !held.has(pin.key))
    if (fresh.length === 0) continue
    let bytes = 0n
    for (const pin of fresh) {
      const size = pin.download!.sizeBytes
      if (size !== null && needsDownload(input.root, pin.localPath, size)) bytes += BigInt(size)
    }
    repointed.set(manifest.id, bytes)
  }
  const shadowed: string[] = []
  if (mirror !== null) {
    const table = await readOwnedHashTable(input.fs, join(input.resourcesPath, OWNED_HASHES_FILE), input.platform)
    const owned = new Set(ownedPaths(table, await bundleManifestPaths(input.fs, input.bundledManifestsDir)))
    const drivePath = (file: string): string => `${MIRROR}/${relative(mirrorDir, file).split(sep).join('/')}`
    const { shadowed: found } = discoverModelManifests({ bundled: input.bundledManifestsDir, overlay: mirrorDir })
    const heldByOwned = new Set(found.filter((s) => owned.has(drivePath(s.file))).map((s) => s.id))
    for (const s of found) if (!owned.has(drivePath(s.file)) && !heldByOwned.has(s.id)) shadowed.push(s.id)
  }
  for (const id of sortedIds(added)) lines.push(`new ${id}`)
  for (const id of sortedIds(repointed.keys())) lines.push(`repointed ${id} ${repointed.get(id)!.toString()}`)
  for (const id of sortedIds(withdrawn)) lines.push(`withdrawn ${id}`)
  for (const id of sortedIds(shadowed)) lines.push(`shadowed ${id}`)
  return lines
}

/** The facts to `updates/after-update.txt` through `after-update.txt.tmp`, a flush and a rename; never through a link:
 *  a folder or link at the name, or a folder at the work name, leaves it unwritten. */
async function writeFacts(ctx: StagingContext, updatesDir: string, lines: readonly string[]): Promise<'written' | 'not-written'> {
  const target = join(updatesDir, FACTS_FILE)
  const tmp = `${target}.tmp`
  try {
    const info = await ctx.fs.lstat(target)
    if (!info.isFile() || info.isSymbolicLink()) return 'not-written'
  } catch (error) {
    if (!isMissing(error)) return 'not-written'
  }
  try {
    const left = await ctx.fs.lstat(tmp)
    if (left.isDirectory() && !left.isSymbolicLink()) return 'not-written'
    await ctx.fs.unlink(tmp) // left by a run a kill cut short
  } catch (error) {
    if (!isMissing(error)) return 'not-written'
  }
  try {
    await writeNewFile(ctx, tmp, Buffer.from(lines.map((line) => `${line}\n`).join(''), 'latin1'))
    await ctx.fs.rename(tmp, target)
    return 'written'
  } catch {
    await ctx.fs.unlink(tmp).catch(() => undefined)
    return 'not-written'
  }
}

// ---- (2b) the previous content set

/** Whether `updates/previous/content/saved.txt` names the running version (its first line, byte for byte); "Go back"'s
 *  restore reads the set only then (§6.10 "Who puts it back, and how"; go-back.ts, T7.5b). */
export async function alreadySaved(ctx: StagingContext, updatesDir: string, runningVersion: string): Promise<boolean> {
  const previous = join(updatesDir, PREVIOUS_FOLDER)
  const content = join(previous, CONTENT_FOLDER)
  if ((await testRealFolder(ctx, previous)) !== 'real' || (await testRealFolder(ctx, content)) !== 'real') return false
  const read = await readCheckedFile(join(content, SAVED_FILE), ctx.fs, ctx.platform, async (handle, size) => (await readWindow(handle, size, 'start', SAVED_MAX_BYTES)).bytes)
  if (read.kind !== 'read') return false
  const lf = read.value.indexOf(0x0a)
  const first = (lf < 0 ? read.value : read.value.subarray(0, lf)).toString('latin1')
  return first === `version ${runningVersion}`
}

type SaveEnd = { readonly kind: 'saved' } | { readonly kind: 'failed' }

/** §6.10 "Who saves it, and when": the set from the plan's own reads, logged as one `content-saved` line. */
async function saveContent(ctx: StagingContext, run: PostUpdateRun, plan: ReconcilePlan, facts: 'written' | 'not-written'): Promise<SaveEnd> {
  const toSave = plan.paths.filter((p) => (p.action === 'replace' || p.action === 'remove') && p.before !== null && !NEVER_SAVED.has(p.path))
  const toAdd = plan.paths.filter((p) => p.action === 'add' && !NEVER_SAVED.has(p.path)).map((p) => p.path)
  const line = (result: 'saved' | 'failed', more: readonly UpdateLogField[]): void =>
    run.log('content-saved', [
      ['version', run.runningVersion],
      ['saved', String(toSave.length)],
      ['added', String(toAdd.length)],
      ['facts', facts],
      ['result', result],
      ...more
    ])
  const previous = join(run.updatesDir, PREVIOUS_FOLDER)
  const content = join(previous, CONTENT_FOLDER)
  const contentNew = join(previous, CONTENT_NEW_FOLDER)
  try {
    if ((await entryAt(ctx, previous)) === false) await makeFolder(ctx, previous)
    if ((await testRealFolder(ctx, previous)) !== 'real') {
      line('failed', [])
      return { kind: 'failed' }
    }
    const contentThere = await entryAt(ctx, content)
    if (contentThere !== false && (await testRealFolder(ctx, content)) !== 'real') {
      line('failed', [])
      return { kind: 'failed' }
    }
    await removeEntry(ctx, contentNew) // one left from a kill
    await ctx.fs.mkdir(contentNew)
    const files = join(contentNew, FILES_FOLDER)
    await ctx.fs.mkdir(files)
    for (const p of toSave) {
      const parts = p.path.split('/')
      let dir = files
      for (const part of parts.slice(0, -1)) {
        dir = join(dir, part)
        await makeFolder(ctx, dir)
      }
      await writeNewFile(ctx, join(files, ...parts), p.before!)
    }
    const addedPaths = [...toAdd].sort() // the default order compares UTF-16 code units
    await writeNewFile(ctx, join(contentNew, ADDED_FILE), Buffer.from(addedPaths.map((path) => `${path}\n`).join(''), 'latin1'))
    await writeNewFile(ctx, join(contentNew, SAVED_FILE), Buffer.from(`version ${run.runningVersion}\n`, 'latin1'))
    await removeEntry(ctx, content)
    await ctx.fs.rename(contentNew, content)
  } catch (error) {
    line('failed', errorFields(error))
    return { kind: 'failed' }
  }
  line('saved', [])
  return { kind: 'saved' }
}

// ---- the hook

/** The fixed cause the app.log line of a per-drive part that threw carries (K9). */
const PART_THREW = 'per-drive-part-threw'

/**
 * The one app.log line for a throw out of the per-drive part that none of its steps answers (T8.8a fix round 1, K9):
 * a fixed text and the fixed cause, with the error's errno code and system call each only in its token form; never a
 * path or a message text. Never throws.
 */
function reportPartThrew(error: unknown): void {
  try {
    const field = (key: 'code' | 'syscall'): unknown => (typeof error === 'object' && error !== null ? (error as Record<string, unknown>)[key] : undefined)
    const code = field('code')
    log.warn('Post-update hook: the per-drive part ended on an error no step answers', {
      cause: PART_THREW,
      code: typeof code === 'string' && /^[A-Z][A-Z0-9_]{0,39}$/.test(code) ? code : null,
      syscall: bareSyscall(field('syscall'))
    })
  } catch {
    // the log is best-effort
  }
}

/** The hook the composition root builds once per process (update-service-deps.ts). */
export function createPostUpdateHook(env: PostUpdateEnv): PostUpdateHook {
  let started = false
  let state: PostUpdateState = { hook: false, perDrive: 'not-run', saveEnded: false, appDamaged: null }
  const set = (more: Partial<PostUpdateState>): void => {
    state = { ...state, ...more }
  }

  /** (2a) to (2c) and the event: whether they all ran (so (6) may), and whether (2a) found damage. */
  async function perDrivePart(ctx: StagingContext, run: PostUpdateRun): Promise<{ readonly ran: boolean; readonly damaged: boolean }> {
    const damaged = await reverify(ctx, run)
    set({ appDamaged: damaged.length > 0 ? damaged : null })
    const bundled = env.bundledManifestsDir
    if (bundled === null) return { ran: false, damaged: damaged.length > 0 }
    const input: ReconcileInput = { root: run.root, platform: run.platform, runningVersion: run.runningVersion, resourcesPath: env.resourcesPath, bundledManifestsDir: bundled }
    try {
      if (!(await alreadySaved(ctx, run.updatesDir, run.runningVersion))) {
        const lines = await afterUpdateFacts({ ...input, bundledManifestsDir: bundled, fs: env.fs })
        const facts = await writeFacts(ctx, run.updatesDir, lines)
        const plan = await planReconcile(input, env.fs)
        if (plan === null) return { ran: false, damaged: damaged.length > 0 }
        if ((await saveContent(ctx, run, plan, facts)).kind === 'failed') return { ran: false, damaged: damaged.length > 0 }
      }
    } finally {
      set({ saveEnded: true })
    }
    await reconcileDrive(input, { fs: env.fs, log: (event, fields) => run.log(event, fields) })
    env.afterUpdateChanged?.()
    return { ran: true, damaged: damaged.length > 0 }
  }

  return {
    async run(run) {
      if (started || !env.packaged) return
      started = true
      const ctx: StagingContext = { root: run.root, platform: run.platform, fs: env.fs }
      if (!(await triggerHolds(ctx, run))) return
      set({ hook: true })
      const done = partDone(run.root, run.runningVersion)
      set({ perDrive: done ? 'done' : 'running' })
      try {
        let part: { readonly ran: boolean; readonly damaged: boolean } | null = null
        if (!done) {
          try {
            part = await perDrivePart(ctx, run)
          } catch (error) {
            // A throw none of the part's steps answers (none was found reachable) ends the part for this start: one
            // content-free app.log line, no update.log line, and no (6); the steps below still run, and the next start
            // runs the part again (§6.9 "The order"; T8.8a fix round 1, K9, review r4 n4).
            reportPartThrew(error)
          }
        }
        const failures: unknown[] = []
        set({ steps: true }) // r3 N5: a `back` call is `busy` while these run
        try {
          for (const step of [env.steps?.engineOffer, env.steps?.prune, run.platform === 'darwin' ? env.steps?.macCachePrune : undefined]) {
            if (step === undefined) continue
            try {
              await step(run)
            } catch (error) {
              failures.push(error) // a later step that fails holds nothing
            }
          }
        } finally {
          set({ steps: false })
        }
        if (part !== null && part.ran && !part.damaged) {
          await writeDriveReleaseAfterUpdate({
            root: run.root,
            runningVersion: run.runningVersion,
            fs: env.fs,
            realFolder: (path) => testRealFolder(ctx, path),
            log: (event, fields) => run.log(event, fields)
          })
        }
        if (failures.length > 0) throw failures[0]
      } finally {
        if (!done) set({ perDrive: 'ended' })
      }
    },
    state: () => state
  }
}
