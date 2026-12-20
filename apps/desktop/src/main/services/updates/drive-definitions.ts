// The drive's yaml and notices after an engine job (app-update T8.4; docs/app-updates.md §6.5 "The yaml and the notices
// (T8.4, B3)", read with §6.3 "Two owned paths the reconcile never writes", "The rule, per path" and "How it writes"):
// after an engine job in pin-folder mode ends with every family of the job installed, either way, the drive's
// `model-manifests/runtime-sources.yaml` and `DRIVE-NOTICES.md` are refreshed from the app's own bundle (§6.2: the
// bundled yaml, `<process.resourcesPath>/drive-content/DRIVE-NOTICES.md`), each by §6.3's rule for one path and its way
// of writing, so the licence record follows what a job installs. The reconcile never writes these two paths
// (`RECONCILE_NEVER_WRITES`), the previous content set never saves them and "Go back" never puts them back (§6.10).
//
// The rule for one path is the reconcile's arms (a) and "no usable table" (reconcile.ts `planReconcile`), on the same
// table reader, the same no-follow reader and the same writer (`writeOwnedFile`), so a file is whole, old or new. A write
// that fails is counted and does not fail the install; one `drive-definitions` line per refresh, counts only (F-11). A dev
// build writes nothing (packaged builds only, P8's blast radius).
//
// The engine manager calls the step once, at the end of a job that wrote a pin folder and ended done
// (`PinSwitchHooks.driveDefinitions`, runtime-download.ts); the IPC layer hands the step in (registerEngineIpc.ts), and
// main/index.ts composes it with this drive and this app's bundle; the line goes through update-log.ts's appender.

import { createHash } from 'node:crypto'
import { join } from 'node:path'
import {
  NODE_RECONCILE_FS,
  OWNED_HASHES_FILE,
  RECONCILE_MAX_FILE_BYTES,
  RECONCILE_NEVER_WRITES,
  readOwnedHashTable,
  readRegular,
  reconcileSourceOf,
  writeOwnedFile,
  type OwnedHashTable,
  type ReconcileContext,
  type ReconcileFileSystem
} from './reconcile'
import { testRealFolder } from './staging'
import { appendUpdateLogLine, type UpdateLogField, type UpdateLogPaths } from './update-log'

/** The two drive paths, in the order they are written: code units (§6.3 "How it writes"). */
export const DRIVE_DEFINITION_PATHS: readonly string[] = [...RECONCILE_NEVER_WRITES].sort()

/** The `drive-definitions` line's counts. A path whose bytes already equal the bundle's counts in none. */
export interface DriveDefinitionCounts {
  readonly written: number
  readonly kept: number
  readonly failed: number
}

/** What the rule decides for one path before any write. */
type Decision = { readonly kind: 'write'; readonly bytes: Buffer } | { readonly kind: 'kept' } | { readonly kind: 'failed' } | { readonly kind: 'none' }

const sha256Of = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex')

const codeOf = (error: unknown): unknown => (typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined)

/** The parent folders of `path` under the root (§6.3 "How it writes"): all real, one missing, or one not real (§4.5). */
async function parentOf(ctx: ReconcileContext, path: string): Promise<'real' | 'missing' | 'not-real'> {
  const parts = path.split('/').slice(0, -1)
  for (let i = 1; i <= parts.length; i++) {
    const dir = join(ctx.root, ...parts.slice(0, i))
    try {
      await ctx.fs.lstat(dir)
    } catch (error) {
      return codeOf(error) === 'ENOENT' || codeOf(error) === 'ENOTDIR' ? 'missing' : 'not-real'
    }
    if ((await testRealFolder(ctx, dir)) !== 'real') return 'not-real'
  }
  return 'real'
}

/**
 * §6.3 "The rule, per path" for one of the two paths: the drive's entry looked at with `lstat`, never through a link
 * (a parent that is not a real folder keeps it). With a usable table: the bundle's file must be a regular file whose
 * sha256 a line of the path marks `shipped`, else the path is left and counts in `failed=`; then no entry -> written,
 * equal bytes -> nothing, a regular file whose hash the table lists for the path -> replaced, anything else -> kept.
 * With no usable table nothing is ours: an entry is kept, an absent path gets the bundle's file.
 */
async function decide(ctx: ReconcileContext, path: string, table: OwnedHashTable | null, at: Parameters<typeof reconcileSourceOf>[1]): Promise<Decision> {
  const parent = await parentOf(ctx, path)
  if (parent === 'not-real') return { kind: 'kept' }
  let entry: 'missing' | 'other' | Buffer
  if (parent === 'missing') entry = 'missing'
  else {
    const read = await readRegular(ctx.fs, join(ctx.root, ...path.split('/')), ctx.platform, RECONCILE_MAX_FILE_BYTES)
    if (read.kind === 'failed') return { kind: 'failed' }
    entry = read.kind === 'bytes' ? read.bytes : read.kind
  }
  const readSource = (): ReturnType<typeof readRegular> => readRegular(ctx.fs, reconcileSourceOf(path, at), ctx.platform, RECONCILE_MAX_FILE_BYTES)
  if (table === null) {
    if (entry !== 'missing') return { kind: 'kept' }
    const source = await readSource()
    if (source.kind === 'failed') return { kind: 'failed' }
    return source.kind === 'bytes' ? { kind: 'write', bytes: source.bytes } : { kind: 'none' }
  }
  const lines = table.lines.filter((l) => l.path === path)
  const marked = lines.filter((l) => l.shipped).map((l) => l.sha256)
  const source = await readSource()
  if (source.kind !== 'bytes' || !marked.includes(sha256Of(source.bytes))) return { kind: 'failed' }
  if (entry === 'missing') return { kind: 'write', bytes: source.bytes }
  if (entry === 'other') return { kind: 'kept' }
  const hash = sha256Of(entry)
  if (hash === sha256Of(source.bytes)) return { kind: 'none' }
  if (lines.some((l) => l.sha256 === hash)) return { kind: 'write', bytes: source.bytes }
  return { kind: 'kept' }
}

/** Where the refresh works and where the bundle lies. */
export interface DriveDefinitionsInput {
  readonly root: string
  readonly platform: NodeJS.Platform
  /** `<process.resourcesPath>`: the owned-hash table and `drive-content/`. */
  readonly resourcesPath: string
  /** The app's own manifests (`ctx.bundledManifestsDir`, #842): the bundled yaml. */
  readonly bundledManifestsDir: string
}

/** Both paths, each by the rule and the writer; never throws (a path whose read or write fails counts in `failed`). */
export async function refreshDriveDefinitions(input: DriveDefinitionsInput, fs: ReconcileFileSystem): Promise<DriveDefinitionCounts> {
  const ctx: ReconcileContext = { root: input.root, platform: input.platform, fs }
  const table = await readOwnedHashTable(fs, join(input.resourcesPath, OWNED_HASHES_FILE), input.platform)
  const at = { resourcesPath: input.resourcesPath, bundledManifestsDir: input.bundledManifestsDir }
  let written = 0
  let kept = 0
  let failed = 0
  for (const path of DRIVE_DEFINITION_PATHS) {
    let outcome: 'written' | 'kept' | 'failed' | 'none'
    try {
      const decision = await decide(ctx, path, table, at)
      outcome = decision.kind === 'write' ? (await writeOwnedFile(ctx, path, decision.bytes)).kind : decision.kind
    } catch {
      outcome = 'failed'
    }
    if (outcome === 'written') written++
    else if (outcome === 'kept') kept++
    else if (outcome === 'failed') failed++
  }
  return { written, kept, failed }
}

/** What main hands the step: the build, the drive, the bundle. */
export interface DriveDefinitionsDeps {
  /** `app.isPackaged`: a dev build never writes the drive's content. */
  readonly packaged: boolean
  /** The drive (`ResolvedPaths`): its root, and whether its `updates/update.log` takes the line. */
  readonly paths: UpdateLogPaths
  readonly platform: NodeJS.Platform
  readonly resourcesPath: string
  /** Null: the app holds no bundle (no pin-folder job runs then); nothing is written and no line logged. */
  readonly bundledManifestsDir: string | null
  /** Default node's, with staging's retrying rename. */
  readonly fs?: ReconcileFileSystem
  /** The one `drive-definitions` line; default update-log.ts's appender on `paths` (the one the hook's lines reach). */
  readonly log?: (event: 'drive-definitions', fields: readonly UpdateLogField[]) => void
}

/**
 * The refresh as the engine manager calls it at the end of a pin-folder job that ended done: both paths, then one
 * `drive-definitions written=<n> kept=<n> failed=<n>` line. Only on a prepared drive (`paths.isPreparedDrive`). Never
 * rejects, so it never fails the install.
 */
export function driveDefinitionsStep(deps: DriveDefinitionsDeps): () => Promise<void> {
  return async () => {
    const bundled = deps.bundledManifestsDir
    // T8.8 E10: a root that is no prepared drive takes no drive content, as it takes no update.log line (update-log.ts).
    if (!deps.packaged || bundled === null || !deps.paths.isPreparedDrive) return
    let counts: DriveDefinitionCounts
    try {
      counts = await refreshDriveDefinitions(
        { root: deps.paths.rootPath, platform: deps.platform, resourcesPath: deps.resourcesPath, bundledManifestsDir: bundled },
        deps.fs ?? NODE_RECONCILE_FS
      )
    } catch {
      return
    }
    const log = deps.log ?? ((event: 'drive-definitions', fields: readonly UpdateLogField[]): void => void appendUpdateLogLine(deps.paths, event, fields))
    try {
      log('drive-definitions', [
        ['written', String(counts.written)],
        ['kept', String(counts.kept)],
        ['failed', String(counts.failed)]
      ])
    } catch {
      // the log is best-effort
    }
  }
}
