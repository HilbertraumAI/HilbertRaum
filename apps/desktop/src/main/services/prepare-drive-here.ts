import { randomBytes } from 'node:crypto'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { isDeepStrictEqual } from 'node:util'
import { buildDriveJson, buildPolicyJson } from './drive'
import { NODE_RECONCILE_FS, readRegular, reconcileDrive, type ReconcileCounts, type ReconcileFileSystem } from './updates/reconcile'
import { testRealFolder } from './updates/staging'
import { appendUpdateLogLine } from './updates/update-log'

// #1146: makes a prepared drive of the folder the app was started from, the first run's drive answer. Design record:
// docs/drive-layout.md "A drive the app sets up itself". Who asks, and whether this folder may be offered at all, is
// place-question.ts.
//
// Two files make a prepared drive, the two that `prepare-drive` writes: `config/policy.json`, then `config/drive.json`,
// the marker every later start looks for. The policy goes first: a marker without a readable policy reads as a drive that
// lost its rules, and the app then refuses every model download (`services/policy.ts`). The rename that gives the marker
// its name is the commit point. What fails before it leaves no prepared drive, and the next try reads what is there. A
// marker that can't be read back is taken away again. After it the drive's own files are copied from the app (the start
// files, the guides, the licence, the model list), and a file that can't be written is counted, never a reason to undo
// the choice.
//
// Nothing of the user's is overwritten or removed: a file that is not one of the two, or not recognisably what a broken
// write of this module left, ends the call before the first write. `config` must be a real folder, never a link, so
// nothing is written outside `root`.

/** The step a failed call stopped at, for the details support gets. */
export type SetUpStep = 'check' | 'probe' | 'config' | 'policy' | 'policy-check' | 'marker' | 'marker-check'

export interface PrepareInput {
  /** The folder to prepare: the one that holds the app file. */
  root: string
  platform: NodeJS.Platform
  runningVersion: string
  /** `process.resourcesPath` and the app's own model list: where the drive's files are copied from. */
  resourcesPath: string
  bundledManifestsDir: string | null
}

export type PrepareResult =
  /** The folder is a prepared drive. `files`: what the copy of the drive's own files did, null when it could not run. */
  | { kind: 'done'; replaced: readonly string[]; files: ReconcileCounts | null }
  /** Something that is not HilbertRaum's stands where a file has to go. Nothing was overwritten. */
  | { kind: 'taken' }
  | { kind: 'failed'; step: SetUpStep; error: unknown; replaced: readonly string[] }

const POLICY = 'policy.json'
const MARKER = 'drive.json'
type ConfigFile = typeof POLICY | typeof MARKER

/** More than either file ever holds. */
const CONFIG_FILE_MAX_BYTES = 65_536

/**
 * What a config file holds. `sound`: a policy that says what the app's own says, or a marker that reads. `torn`: nothing
 * but what a broken write of ours leaves (empty, zeros, or the beginning of our bytes), so it may be replaced. `other`:
 * anything else, not ours to touch.
 */
type FileState = 'missing' | 'sound' | 'torn' | 'other'

export interface ConfigState {
  policy: FileState
  marker: FileState
}

/** Whether a start would take the folder as a prepared drive whose policy it can read, so nothing is left to do. */
export const isSetUp = ({ policy, marker }: ConfigState): boolean => (marker === 'sound' || marker === 'other') && policy !== 'torn'

/** The two files and the work files they are written through. The process id keeps two accounts of one computer apart. */
export const isOwnConfigName = (name: string): boolean => /^(policy|drive)\.json(\.\d+\.[0-9a-f]{8}\.tmp)?$/i.test(name)

/** The bytes a config file is written with. */
const bytesOf = (value: object): Buffer => Buffer.from(`${JSON.stringify(value, null, 2)}\n`, 'utf8')

/** Whether `found` is what a write of `ours` leaves when it breaks off: its beginning, perhaps filled up with zeros. */
function isBrokenWrite(found: Buffer, ours: Buffer): boolean {
  let end = found.length
  while (end > 0 && found[end - 1] === 0) end--
  return end <= ours.length && found.subarray(0, end).equals(ours.subarray(0, end))
}

function stateOf(file: ConfigFile, found: Buffer): FileState {
  let value: unknown
  try {
    value = JSON.parse(found.toString('utf8'))
  } catch {
    // The marker carries the moment it was written; the rest of it never changes.
    const createdAt = /"created_at": "([^"]*)/.exec(found.toString('utf8'))?.[1]
    return isBrokenWrite(found, bytesOf(file === POLICY ? buildPolicyJson() : buildDriveJson({ createdAt }))) ? 'torn' : 'other'
  }
  return file === MARKER || isDeepStrictEqual(value, buildPolicyJson()) ? 'sound' : 'other'
}

/** What `config/` in `root` holds now. Throws when a file can't be read. */
export async function readConfigState(
  { root, platform }: Pick<PrepareInput, 'root' | 'platform'>,
  fs: ReconcileFileSystem = NODE_RECONCILE_FS
): Promise<ConfigState> {
  const read = async (file: ConfigFile): Promise<FileState> => {
    const found = await readRegular(fs, join(root, 'config', file), platform, CONFIG_FILE_MAX_BYTES)
    if (found.kind === 'failed') throw found.error
    return found.kind === 'bytes' ? stateOf(file, found.bytes) : found.kind
  }
  return { policy: await read(POLICY), marker: await read(MARKER) }
}

/** `<name>.<process id>.<8 random hex digits>.tmp`: a name nothing else has. */
const workName = (name: string): string => `${name}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`

/** On Windows a scanner may still hold a file that was just made: a second in all, a tenth of one between two tries. */
const TRIES = 10
const PAUSE_MS = 100

/** Takes away a file this module made, where it can. */
async function removeOwn(fs: ReconcileFileSystem, path: string): Promise<void> {
  for (let tries = 0; tries < TRIES; tries++) {
    try {
      return await fs.unlink(path)
    } catch (error) {
      if (!['EPERM', 'EACCES', 'EBUSY'].includes((error as NodeJS.ErrnoException | null)?.code ?? '')) return
      await sleep(PAUSE_MS)
    }
  }
}

/** Writes `bytes` into the new file `path` and flushes it. A file that could not be written whole is taken away again. */
async function writeNew(fs: ReconcileFileSystem, path: string, bytes: Buffer): Promise<void> {
  const handle = await fs.open(path, 'wx')
  try {
    try {
      for (let offset = 0; offset < bytes.length; ) offset += (await handle.write(bytes, offset, bytes.length - offset)).bytesWritten
      await handle.sync()
    } finally {
      await handle.close()
    }
  } catch (error) {
    await removeOwn(fs, path)
    throw error
  }
}

/** Ends the call with `taken`. */
class Taken extends Error {}

/** Makes a prepared drive of `input.root`. Never rejects. */
export async function prepareDriveHere(input: PrepareInput, fs: ReconcileFileSystem = NODE_RECONCILE_FS): Promise<PrepareResult> {
  const { root, platform } = input
  const config = join(root, 'config')
  const replaced: string[] = []
  let step: SetUpStep = 'probe'

  /** Puts one of the two files in place, through a work file and a rename, unless a sound one is there. Whether it did. */
  const place = async (file: ConfigFile, value: object): Promise<boolean> => {
    const key = file === POLICY ? 'policy' : 'marker'
    const now = async (): Promise<FileState> => (await readConfigState(input, fs))[key]
    const before = await now()
    if (before === 'other') throw new Taken()
    if (before === 'sound') return false
    const work = join(config, workName(file))
    await writeNew(fs, work, bytesOf(value))
    try {
      // Another account may have set the same drive up while the work file was written: what it put there stays.
      if ((await now()) !== before) return false
      await fs.rename(work, join(config, file))
      if (before === 'torn') replaced.push(file)
      return true
    } finally {
      await removeOwn(fs, work) // after the rename there is none
    }
  }
  /** Reads a file back before anything rests on it. */
  const check = async (key: keyof ConfigState): Promise<void> => {
    for (let tries = 1; ; tries++) {
      try {
        if ((await readConfigState(input, fs))[key] !== 'sound') throw new Error('not what was written')
        return
      } catch (error) {
        if (tries === TRIES) throw error
        await sleep(PAUSE_MS)
      }
    }
  }

  try {
    const probe = join(root, workName('.hilbertraum'))
    await writeNew(fs, probe, Buffer.from('HilbertRaum'))
    await removeOwn(fs, probe)

    step = 'config'
    try {
      await fs.mkdir(config)
    } catch (error) {
      if ((error as NodeJS.ErrnoException | null)?.code !== 'EEXIST') throw error
    }
    const kind = await testRealFolder({ root, platform, fs }, config)
    if (kind === 'not-real') throw new Taken()
    if (kind === 'unknown') throw new Error('config cannot be read')

    // With a marker there already (another account's, or this run's own that could not be read back) the folder is a
    // prepared drive: its policy is that drive's, a missing one included, and only a broken write of ours is put right.
    const { policy, marker } = await readConfigState(input, fs)
    if (marker === 'missing' || policy === 'torn') {
      step = 'policy'
      await place(POLICY, buildPolicyJson())
      step = 'policy-check'
      await check('policy')
    }
    if (marker === 'missing' || marker === 'torn') {
      step = 'marker'
      const ours = await place(MARKER, buildDriveJson())
      step = 'marker-check'
      try {
        await check('marker')
      } catch (error) {
        // The answer is "could not be set up", and the user may choose the computer now. With the marker left there, the
        // next start would use the drive all the same and not open that workspace.
        if (ours) await removeOwn(fs, join(config, MARKER))
        throw error
      }
    }
  } catch (error) {
    return error instanceof Taken ? { kind: 'taken' } : { kind: 'failed', step, error, replaced }
  }
  return { kind: 'done', replaced, files: await copyDriveFiles(input, fs) }
}

/**
 * The files a drive owns, from the app's own copies, by the rule of the app update (`updates/reconcile.ts`): a missing one
 * is added, an older one of ours replaced, everything else left. Its count line is the first line of the new drive's
 * `updates/update.log`. Null when it could not run; it never undoes the choice.
 */
async function copyDriveFiles(input: PrepareInput, fs: ReconcileFileSystem): Promise<ReconcileCounts | null> {
  try {
    return await reconcileDrive(input, {
      fs,
      log: (event, fields) => {
        appendUpdateLogLine({ rootPath: input.root, isPreparedDrive: true }, event, fields)
      }
    })
  } catch {
    return null
  }
}
