// "Go back to version {n}" (app-update T7.5b part A; F-6, F-13, F-14, F-19, F-20 "P8 adds"; docs/app-updates.md §6.10
// "P8's \"Go back\" values", §8.5 "When \"Go back\" writes, and what", §5.8 "F-20 (P8 adds)"): main's reads and writes of
// "Go back" that are not the hand-off's own. The update service asks them; handoff-spawn.ts writes `applying/`.
//
// - goBackTargetOf: "Go back"'s own test of `updates/previous/` (§6.10 "When it is offered"): a real folder holding at
//   least one app, every app there carrying one version `<t>` by the root globs (rootArtifactOf; a `*.app` folder carries
//   none), `<t>` below the running version (F-4's order), and every system with an app at the root having its app of
//   `<t>` there. Its answer also tells a reverse apply's `io-error` and `synced-folder` lines (§5.8 "F-20 (P8 adds)").
// - goBackOffered: the rest of "When it is offered" (a packaged app; a confirmation of the running version for any
//   system; this process's hook past (2b) or the per-drive part done; no entry at `updates/applying`; both bundled apply
//   scripts regular files). Not the drive's app and older than the drive are refusals, which do not hide it.
// - recordCheckOf, readBundledScripts: two of the answers before the lock (§6.10 "Its answers before the lock").
// - goBackBeforeApplying: the two writes after the lock and before `applying/` (§6.10 "The order"): the record
//   (drive-release.ts's writer, `by=go-back`), then the content set put back (§6.10 "Who puts it back, and how").
//
// Every call on the drive and on the bundle goes through the file-system calls handed in. Nothing here holds a path in
// an answer or a line.

import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { parse as parseYaml } from 'yaml'
import { validateManifest } from '../../../shared/manifest'
import { manifestFiles } from '../models'
import { rootArtifactOf, writeDriveReleaseForGoBack, type DriveReleaseRead, type RootApp, type RootArtifact, type RootEntryKind } from './drive-release'
import type { VerifiedScript } from './handoff'
import { readCheckedFile, readWindow } from './last-result'
import type { GoBackTarget } from './outcome'
import { alreadySaved, NEVER_SAVED, partDone, type PostUpdateHook } from './post-update'
import {
  bundleManifestPaths,
  OWNED_HASHES_FILE,
  ownedPaths,
  readOwnedHashTable,
  RECONCILE_MAX_FILE_BYTES,
  reconcileSourceOf,
  writeOwnedFile,
  type OwnedHashTable,
  type OwnedWrite,
  type ReconcileContext,
  type ReconcileFileSystem
} from './reconcile'
import { testRealFolder, type StagingContext } from './staging'
import type { UpdateLogEvent, UpdateLogField } from './update-log'
import { compareSemver, parseSemver, type Semver } from './version'

const PREVIOUS_FOLDER = 'previous'
const CONTENT_FOLDER = 'content'
const FILES_FOLDER = 'files'
const SAVED_FILE = 'saved.txt'
const ADDED_FILE = 'added.txt'
const APPLYING_FOLDER = 'applying'
const CONFIRMED_FOLDER = 'confirmed'
const CONFIG_FOLDER = 'config'
/** The record's work name (§8.5 "How both write"). */
const RECORD_WORK_NAME = 'drive-release.json.tmp'
const APPLY_FOLDER = 'apply'
const MIRROR = 'model-manifests'
/** The bundled apply scripts (§6.2 `<process.resourcesPath>/apply/`), in the order `applying/` gets them. */
const SCRIPTS = ['apply.cmd', 'apply.sh'] as const
/** `added.txt` is read as `after-update.txt` is: at most this many bytes (§6.10 "Who puts it back, and how"). */
const ADDED_MAX_BYTES = 65_536
/** The systems a confirmation marker names (record §5.7: `updates/confirmed/<version>_<system>`). */
const CONFIRMATION_SYSTEMS = ['win32', 'darwin', 'linux'] as const

const NONE: GoBackTarget = Object.freeze({ kind: 'none' })
const FAILED: GoBackTarget = Object.freeze({ kind: 'failed' })

/** What main hands "Go back" (update-service-deps.ts builds it). A service built without it never offers "Go back". */
export interface GoBackDeps {
  /** `app.isPackaged`: a dev build never offers it. */
  readonly packaged: boolean
  /** `<process.resourcesPath>`: the apply scripts, the owned-hash table and `drive-content/`. */
  readonly resourcesPath: string
  /** The bundled manifests (`resolveBundledManifestsDir`), or null (no `S` under `model-manifests/`). */
  readonly bundledManifestsDir: string | null
  /** node:fs/promises with staging's retrying rename: the bundle's reads and the writes after the lock. */
  readonly fs: ReconcileFileSystem
}

const codeOf = (error: unknown): unknown => (typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined)
const isMissing = (error: unknown): boolean => codeOf(error) === 'ENOENT' || codeOf(error) === 'ENOTDIR'
const sha256Of = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')
const drivePath = (root: string, path: string): string => join(root, ...path.split('/'))

/** Whether an entry stands at `path`: true, false (ENOENT or ENOTDIR), or null when the lstat proved nothing. */
async function entryAt(ctx: StagingContext, path: string): Promise<boolean | null> {
  try {
    await ctx.fs.lstat(path)
    return true
  } catch (error) {
    return isMissing(error) ? false : null
  }
}

/** One regular file with one name of at most `limit` bytes, read whole through one opened handle (last-result.ts's
 *  checked read): its bytes, `other` (no regular file with one name, or a file over the limit), `absent`, or `failed`. */
type WholeRead = { readonly kind: 'bytes'; readonly bytes: Buffer } | { readonly kind: 'other' } | { readonly kind: 'absent' } | { readonly kind: 'failed' }

async function readWhole(fs: ReconcileFileSystem, path: string, platform: NodeJS.Platform, limit: number): Promise<WholeRead> {
  const read = await readCheckedFile(path, fs, platform, async (handle, size) => {
    if (size > limit) return null
    const { bytes } = await readWindow(handle, size, 'start', size)
    return bytes.length === size ? bytes : undefined
  })
  if (read.kind === 'absent') return { kind: 'absent' }
  if (read.kind === 'not-a-file') return { kind: 'other' }
  if (read.kind === 'failed' || read.value === undefined) return { kind: 'failed' }
  return read.value === null ? { kind: 'other' } : { kind: 'bytes', bytes: read.value }
}

// ---- when it is offered (§6.10 "When it is offered")

/**
 * "Go back"'s own test of `updates/previous/` in `updatesDir` (§6.10 "When it is offered"; §5.8 "F-20 (P8 adds)"'s
 * folder test): `target` with `<t>`, `none` when the folder holds no target, or `failed` when a read proved nothing (an
 * lstat or a listing that failed, a real-folder test that proved nothing, a root that could not be listed). `rootApps`
 * lists the drive root's apps (the service's `reads.rootApps`; it throws when the root cannot be listed). Never throws.
 */
export async function goBackTargetOf(ctx: StagingContext, updatesDir: string, running: Semver, rootApps: () => readonly RootApp[]): Promise<GoBackTarget> {
  const previous = join(updatesDir, PREVIOUS_FOLDER)
  const stands = await entryAt(ctx, previous)
  if (stands === false) return NONE
  if (stands === null) return FAILED
  const real = await testRealFolder(ctx, previous)
  if (real !== 'real') return real === 'not-real' ? NONE : FAILED
  let names: string[]
  try {
    names = await ctx.fs.readdir(previous)
  } catch {
    return FAILED
  }
  const apps: RootArtifact[] = []
  for (const name of names) {
    let kind: RootEntryKind
    try {
      const info = await ctx.fs.lstat(join(previous, name))
      kind = info.isSymbolicLink() ? 'other' : info.isDirectory() ? 'folder' : info.isFile() ? 'file' : 'other'
    } catch (error) {
      if (isMissing(error)) continue // gone since the listing
      return FAILED
    }
    const app = rootArtifactOf(name, kind)
    if (app !== null) apps.push(app)
  }
  const versions = new Set(apps.map((app) => app.version))
  const [only] = versions
  if (versions.size !== 1 || only === null || only === undefined) return NONE
  const target = parseSemver(only)
  if (target === null || compareSemver(target, running) >= 0) return NONE
  let atRoot: readonly RootApp[]
  try {
    atRoot = rootApps()
  } catch {
    return FAILED
  }
  const held = new Set(apps.map((app) => app.system))
  if (atRoot.some((app) => !held.has(app.system))) return NONE
  return { kind: 'target', version: only }
}

/** What goBackOffered tests beside the folder test's answer. */
export interface GoBackOfferInput {
  readonly deps: GoBackDeps
  readonly ctx: StagingContext
  readonly updatesDir: string
  /** The running version's text. */
  readonly running: string
  /** This process's post-update hook, when one is set. */
  readonly hook: PostUpdateHook | undefined
  /** This process's start failed (the start-failure card): no hook runs in it, so the hook's condition does not apply
   *  (the owner's C22; T8.8a fix round 1, K10). */
  readonly startFailed: boolean
  readonly target: GoBackTarget
  /** Whether "no entry at `updates/applying`" is tested: the offer and `confirm`'s re-test test it; the call's answers
   *  before the lock do not (their own step refuses `UPD-IN-PROGRESS`: §6.10 "Its answers before the lock"). */
  readonly applying: boolean
}

/** `<t>` while "Go back to version {n}" is offered by §6.10 "When it is offered", else null. On a failed start the hook's
 *  condition is not tested: no hook runs in that process (C22, K10). Never throws. */
export async function goBackOffered(input: GoBackOfferInput): Promise<string | null> {
  const { deps, ctx, updatesDir, running, target } = input
  if (!deps.packaged || target.kind !== 'target') return null
  if (!(await confirmedAnywhere(ctx, updatesDir, running))) return null
  if (!input.startFailed && !hookPassed(input.hook, ctx.root, running)) return null
  if (input.applying && (await entryAt(ctx, join(updatesDir, APPLYING_FOLDER))) !== false) return null
  for (const name of SCRIPTS) if (!(await regularFile(deps, join(deps.resourcesPath, APPLY_FOLDER, name)))) return null
  return target.version
}

/** An entry at `updates/confirmed/<running>_<s>` for any of the three systems, under a real `updates/confirmed/`. */
async function confirmedAnywhere(ctx: StagingContext, updatesDir: string, running: string): Promise<boolean> {
  const confirmed = join(updatesDir, CONFIRMED_FOLDER)
  if ((await testRealFolder(ctx, confirmed)) !== 'real') return false
  for (const system of CONFIRMATION_SYSTEMS) if ((await entryAt(ctx, join(confirmed, `${running}_${system}`))) === true) return true
  return false
}

/** This process's hook has passed (2b), whatever (2b) did, or the per-drive part is done (§6.9). */
function hookPassed(hook: PostUpdateHook | undefined, root: string, running: string): boolean {
  try {
    if (hook?.state().saveEnded === true) return true
  } catch {
    // a state that cannot be read: the part's own "done" decides
  }
  try {
    return partDone(root, running)
  } catch {
    return false
  }
}

/** A regular file by `lstat` (never through a link). */
async function regularFile(deps: GoBackDeps, path: string): Promise<boolean> {
  try {
    const info = await deps.fs.lstat(path)
    return info.isFile() && !info.isSymbolicLink()
  } catch {
    return false
  }
}

// ---- the answers before the lock (§6.10 "Its answers before the lock")

/** The record check's answer (§8.5 "When \"Go back\" writes": T8.0g STOP S2). */
export type RecordCheck = { readonly kind: 'ok' | 'cant-write' } | { readonly kind: 'cant-read'; readonly code: string | null }

/**
 * The record check of §8.5 for the target `target`, over the record as `read` found it: a record the reader cannot read
 * just now → `cant-read` (its errno token); one to be written (a record whose `app_version` is valid and other than
 * `target`) where `config/` is no real folder, or where a folder (or an entry the lstat could not tell) stands at its
 * work name `config/drive-release.json.tmp` → `cant-write`; else `ok`. Never throws.
 */
export async function recordCheckOf(ctx: StagingContext, read: DriveReleaseRead, target: string): Promise<RecordCheck> {
  if (read.kind === 'unreadable') return { kind: 'cant-read', code: read.code }
  if (read.kind !== 'record' || read.appVersion.state !== 'valid' || read.appVersion.value === target) return { kind: 'ok' }
  const config = join(ctx.root, CONFIG_FOLDER)
  if ((await testRealFolder(ctx, config)) !== 'real') return { kind: 'cant-write' }
  try {
    const left = await ctx.fs.lstat(join(config, RECORD_WORK_NAME))
    if (left.isDirectory() && !left.isSymbolicLink()) return { kind: 'cant-write' }
  } catch (error) {
    if (!isMissing(error)) return { kind: 'cant-write' }
  }
  return { kind: 'ok' }
}

/** The two bundled scripts, read whole and kept in memory (§6.10 "Its answers before the lock", "The scripts"): by
 *  name, or null when a read failed or found no regular file with one name (the call answers `none`). Never throws. */
export async function readBundledScripts(deps: GoBackDeps, platform: NodeJS.Platform): Promise<ReadonlyMap<string, VerifiedScript> | null> {
  const scripts = new Map<string, VerifiedScript>()
  for (const name of SCRIPTS) {
    const read = await readWhole(deps.fs, join(deps.resourcesPath, APPLY_FOLDER, name), platform, Number.MAX_SAFE_INTEGER)
    if (read.kind !== 'bytes') return null
    scripts.set(name, { kind: 'bytes', bytes: read.bytes })
  }
  return scripts
}

// ---- after the lock (§6.10 "The order"; §8.5; "Who puts it back, and how")

/** What the two writes after the lock are handed. */
export interface GoBackWrites {
  readonly deps: GoBackDeps
  /** The drive root and `updates/` under the name its listing gave. */
  readonly root: string
  readonly updatesDir: string
  readonly platform: NodeJS.Platform
  /** The running version's text, and the target `<t>`. */
  readonly running: string
  readonly target: string
  /** update-log.ts's appender, through the service (`release-written`, `content-restored`). */
  readonly log: (event: UpdateLogEvent, fields: readonly UpdateLogField[]) => void
}

/**
 * The record write, then the content set put back (§6.10 "The order"): true when the hand-off goes on to `applying/`;
 * false when the record was not written (logged by the writer) or no confirmation of the running version stands any
 * more (the offer's condition gone after the lock: nothing written, nothing logged), and the hand-off ends as §5.4's
 * failures after the lock do. The restore's own failures only count (`failed=`). Never throws.
 */
export async function goBackBeforeApplying(input: GoBackWrites): Promise<boolean> {
  const ctx: ReconcileContext = { root: input.root, platform: input.platform, fs: input.deps.fs }
  let written: Awaited<ReturnType<typeof writeDriveReleaseForGoBack>>
  try {
    written = await writeDriveReleaseForGoBack(
      { root: input.root, runningVersion: input.running, fs: input.deps.fs, realFolder: (path) => testRealFolder(ctx, path), log: (event, fields) => input.log(event, fields) },
      input.target
    )
  } catch {
    return false
  }
  if (written.kind === 'not-written' || written.kind === 'not-confirmed') return false
  try {
    await restoreContent(input)
  } catch {
    // the restore counts its own failures; a throw past them changes nothing of the hand-off
  }
  return true
}

/** The restore's counts (the `content-restored` line). */
interface RestoreCounts {
  restored: number
  removed: number
  kept: number
  failed: number
}

/** How one write of a saved file counted. */
function countWrite(counts: RestoreCounts, end: OwnedWrite): void {
  if (end.kind === 'written') counts.restored++
  else if (end.kind === 'kept') counts.kept++
  else counts.failed++
}

/**
 * §6.10 "Who puts it back, and how", only when `updates/previous/content/saved.txt` names the running version (else
 * nothing under `content/` is read and no line is logged). Each owned path `P` of the running version's list (§6.3's
 * (a) to (c), never a start-file name, `READ ME FIRST.txt`, `model-manifests/runtime-sources.yaml` or `DRIVE-NOTICES.md`)
 * is looked for at `files/<P>`; then the paths `added.txt` names; then, when nothing failed, `saved.txt` removed; one
 * `content-restored` line.
 */
async function restoreContent(input: GoBackWrites): Promise<void> {
  const { deps } = input
  const ctx: ReconcileContext = { root: input.root, platform: input.platform, fs: deps.fs }
  if (!(await alreadySaved(ctx, input.updatesDir, input.running))) return
  const previous = join(input.updatesDir, PREVIOUS_FOLDER)
  const content = join(previous, CONTENT_FOLDER)
  const table = await readOwnedHashTable(deps.fs, join(deps.resourcesPath, OWNED_HASHES_FILE), input.platform)
  const bundleA = table === null && deps.bundledManifestsDir !== null ? await bundleManifestPaths(deps.fs, deps.bundledManifestsDir) : []
  const list = ownedPaths(table, bundleA).filter((path) => !NEVER_SAVED.has(path))
  const counts: RestoreCounts = { restored: 0, removed: 0, kept: 0, failed: 0 }
  const ours = oursTest(input, table)
  for (const path of list) await putBack(ctx, previous, path, table, ours, counts)
  for (const path of await addedPaths(ctx, content, new Set(list))) await removeAdded(ctx, path, ours, counts)
  if (counts.failed === 0) await deps.fs.unlink(join(content, SAVED_FILE)).catch(() => undefined)
  input.log('content-restored', [
    ['version', input.target],
    ['restored', String(counts.restored)],
    ['removed', String(counts.removed)],
    ['kept', String(counts.kept)],
    ['failed', String(counts.failed)]
  ])
}

/** Whether `bytes` at `path` are ours (§6.10): their SHA-256 in the table for `path`, or equal to the bundle's `S`. */
type OursTest = (path: string, bytes: Buffer) => Promise<boolean>

function oursTest(input: GoBackWrites, table: OwnedHashTable | null): OursTest {
  const { deps } = input
  return async (path, bytes) => {
    const hash = sha256Of(bytes)
    if (table !== null && table.lines.some((line) => line.path === path && line.sha256 === hash)) return true
    if (deps.bundledManifestsDir === null && path.startsWith(`${MIRROR}/`)) return false
    const source = reconcileSourceOf(path, { resourcesPath: deps.resourcesPath, bundledManifestsDir: deps.bundledManifestsDir ?? '' })
    const read = await readWhole(deps.fs, source, input.platform, RECONCILE_MAX_FILE_BYTES)
    return read.kind === 'bytes' && read.bytes.equals(bytes)
  }
}

/** One saved file put back by §6.3's rule, read the other way (`previous`: `updates/previous/`). */
async function putBack(ctx: ReconcileContext, previous: string, path: string, table: OwnedHashTable | null, ours: OursTest, counts: RestoreCounts): Promise<void> {
  const content = join(previous, CONTENT_FOLDER)
  const files = join(content, FILES_FOLDER)
  const member = join(files, ...path.split('/'))
  // No entry at files/<P>, or none at a folder on the way to it: nothing was saved for P, and nothing counts. An lstat
  // that proved nothing counts as failed.
  const savedAt = await entryAt(ctx, member)
  if (savedAt !== true) {
    if (savedAt === null) counts.failed++
    return
  }
  // updates/previous/, content/, files/ and every folder between files/ and the member: real folders by §4.5's test.
  const folders = [previous, content, files]
  const parts = path.split('/')
  for (let i = 1; i < parts.length; i++) folders.push(join(files, ...parts.slice(0, i)))
  for (const folder of folders) {
    if ((await testRealFolder(ctx, folder)) !== 'real') {
      counts.failed++
      return
    }
  }
  const saved = await readWhole(ctx.fs, member, ctx.platform, RECONCILE_MAX_FILE_BYTES)
  if (saved.kind !== 'bytes' || table === null || !table.lines.some((line) => line.path === path && line.sha256 === sha256Of(saved.bytes))) {
    counts.failed++
    return
  }
  const target = drivePath(ctx.root, path)
  const stands = await entryAt(ctx, target)
  if (stands === null) {
    counts.failed++
    return
  }
  if (stands === false) {
    countWrite(counts, await writeOwnedFile(ctx, path, saved.bytes))
    return
  }
  const now = await readWhole(ctx.fs, target, ctx.platform, RECONCILE_MAX_FILE_BYTES)
  if (now.kind === 'failed' || now.kind === 'absent') {
    counts.failed++
    return
  }
  if (now.kind === 'other') {
    counts.kept++ // a folder, a link, a junction, a file with a second name or over 16 MiB
    return
  }
  if (now.bytes.equals(saved.bytes)) return
  if (await ours(path, now.bytes)) countWrite(counts, await writeOwnedFile(ctx, path, saved.bytes))
  else counts.kept++
}

/** The paths `added.txt` names that are, byte for byte, owned paths of the list (read as `after-update.txt` is: at most
 *  65,536 bytes, LF); none when it cannot be read. */
async function addedPaths(ctx: ReconcileContext, content: string, list: ReadonlySet<string>): Promise<string[]> {
  const read = await readWhole(ctx.fs, join(content, ADDED_FILE), ctx.platform, ADDED_MAX_BYTES)
  if (read.kind !== 'bytes') return []
  const lines = read.bytes.toString('latin1').split('\n')
  if (lines.at(-1) === '') lines.pop() // the file's one LF at the end
  return lines.filter((line) => list.has(line))
}

/** One path `added.txt` names: removed when its file is still ours and is no manifest naming a file present on the drive
 *  (W-25 (d)); kept when it is no longer ours or is such a manifest, or when a parent folder of it is no real folder
 *  (§6.3's test, as "How it writes" keeps such a path: nothing is removed through a link or a junction; T8.8a fix round
 *  1, K5); no entry counts nowhere. */
async function removeAdded(ctx: ReconcileContext, path: string, ours: OursTest, counts: RestoreCounts): Promise<void> {
  const target = drivePath(ctx.root, path)
  const stands = await entryAt(ctx, target)
  if (stands === false) return
  if (stands === null) {
    counts.failed++
    return
  }
  const parts = path.split('/')
  for (let i = 1; i < parts.length; i++) {
    if ((await testRealFolder(ctx, join(ctx.root, ...parts.slice(0, i)))) !== 'real') {
      counts.kept++
      return
    }
  }
  const now = await readWhole(ctx.fs, target, ctx.platform, RECONCILE_MAX_FILE_BYTES)
  if (now.kind === 'failed' || now.kind === 'absent') {
    counts.failed++
    return
  }
  if (now.kind === 'other' || !(await ours(path, now.bytes))) {
    counts.kept++
    return
  }
  if (/\.ya?ml$/.test(path) && path.startsWith(`${MIRROR}/`) && (await namesFilePresent(ctx, now.bytes))) {
    counts.kept++
    return
  }
  try {
    await ctx.fs.unlink(target)
    counts.removed++
  } catch {
    counts.failed++
  }
}

/** A manifest, read by the app's validator, that names a file present on the drive (its main file, its mmproj or a
 *  `files[]` member): W-25 (d), so the target still lists that model through its overlay (§6.2). */
async function namesFilePresent(ctx: ReconcileContext, bytes: Buffer): Promise<boolean> {
  let raw: unknown
  try {
    raw = parseYaml(bytes.toString('utf8'))
  } catch {
    return false
  }
  const result = validateManifest(raw)
  if (!result.ok || !result.manifest) return false
  let files: ReturnType<typeof manifestFiles>
  try {
    files = manifestFiles(ctx.root, result.manifest)
  } catch {
    return false // a path that leaves the drive names no file on it
  }
  for (const file of files) if ((await entryAt(ctx, file.path)) === true) return true
  return false
}
