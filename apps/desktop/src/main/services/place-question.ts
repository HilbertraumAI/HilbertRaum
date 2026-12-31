import { lstatSync, rmdirSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import { arch, homedir, release, tmpdir } from 'node:os'
import { join, posix, win32 } from 'node:path'
import type { DataPlaceInfo, PlaceDriveAnswer, PlaceQuestion } from '../../shared/types'
import { DRIVE_LAYOUT_DIRS } from './drive'
import { log } from './logging'
import { resolveBundledManifestsDir } from './models'
import { isOwnConfigName, isSetUp, prepareDriveHere, readConfigState, type SetUpStep } from './prepare-drive-here'
import { startFailureFrom } from './start-failure'
import { rootArtifactOf, type RootEntryKind } from './updates/drive-release'
import { NODE_RECONCILE_FS, ownedPaths, readRegular, type ReconcileFileSystem } from './updates/reconcile'
import { testRealFolder } from './updates/staging'
import { isSyncedFolder, SYNC_INFO_MAX_BYTES } from './updates/synced-folder'
import { resolvePaths, type ResolvedPaths } from './workspace'
import { vaultPathsFrom } from './workspace-vault'

// #1146: the question at the first start, where HilbertRaum keeps the data: next to the app on the drive it was started
// from, or in the user's account on this computer. Design record: docs/drive-layout.md "A drive the app sets up itself".
//
// When it is asked. A packaged app on a system the table below switches it on for; no start file and no prepared drive;
// no workspace on this computer; and an app file that surely lies on another drive than the user's account, the system and
// the app-data folder, and in none of the user's own folders, the temp folder or a synced folder. A fact that is not known
// means it is not asked, and the data goes to the computer as it always did.
//
// Where it is read. What the start knows without a question to the disk decides first (`placeQuestionAtStart`): the place
// itself, already read by data-place.ts. Everything else is asked for when the gate asks for its state, by calls that wait
// in the background and together get `TIME_LIMIT_MS`: a known folder can lie on a company server that does not answer, and
// no window may hang on that.

/**
 * The systems the question is switched on for: the one place to change. Linux: off until its runs on real desktops have
 * passed; the rule and the drive answer are built and tested for it. macOS: off; the system may run the app from a place
 * of its own, so the app does not know the folder it was started from.
 */
const SWITCHED_ON: Readonly<Partial<Record<NodeJS.Platform, boolean>>> = { win32: true, linux: false, darwin: false }

/** All the questions to the disk together. No answer in this time: not asked. */
const TIME_LIMIT_MS = 5_000

/** The least free space the drive answer is offered with: the choice can't be changed in the app later. */
export const PLACE_MIN_FREE_BYTES = 2_000_000_000

/** The folder names a drive of HilbertRaum's uses at its top, `updates` among them (the update makes it). */
const OWN_FOLDER_NAMES: ReadonlySet<string> = new Set([...DRIVE_LAYOUT_DIRS.map((dir) => dir.split('/')[0]!), 'updates'])

/** The work files of the drive's own files at the top of the folder. The reconcile takes such a file for a left-over of its
 *  own and removes it (`writeOwnedFile`), so one that is there before the folder is a drive is the user's. */
const WORK_FILE_NAMES: ReadonlySet<string> = new Set(
  ownedPaths(null, [])
    .filter((path) => !path.includes('/'))
    .map((path) => `${path.toLowerCase()}.tmp`)
)

/** What Google Drive keeps at the top of the drive letter it makes. Windows reports that letter as a fixed disk. */
const GOOGLE_DRIVE_MARK = '.shortcut-targets-by-id'

/** The user's own folders the app file must not lie in, by Electron's names. */
const KNOWN_FOLDERS = ['desktop', 'documents', 'downloads'] as const
export type KnownFolder = (typeof KNOWN_FOLDERS)[number]

export interface PlaceQuestionInput {
  /** `app.isPackaged`. */
  packaged: boolean
  platform: NodeJS.Platform
  env: Readonly<Record<string, string | undefined>>
  appVersion: string
  /** Where this start's data lies (data-place.ts): the folder the app was started from, and whether that is another drive. */
  dataPlace: DataPlaceInfo
  /** The layout on this computer. */
  paths: ResolvedPaths
  home: string
  temp: string
  /** Where one of the user's own folders lies. Throws when the system does not say. */
  knownFolder: (name: KnownFolder) => string
  resourcesPath: string
  /** The app's own model list, or null. */
  bundledManifestsDir: () => string | null
}

/** What the tests hand in instead: a made-up disk, another limit, another table. */
export interface PlaceQuestionHost {
  fs?: ReconcileFileSystem
  list?: (folder: string) => Promise<readonly FolderEntry[]>
  timeLimitMs?: number
  switchedOn?: Readonly<Partial<Record<NodeJS.Platform, boolean>>>
}

/** One entry of a folder, as `readdir` types it: a link is neither a file nor a folder. */
export interface FolderEntry {
  name: string
  isFile: () => boolean
  isDirectory: () => boolean
}

export type SetUpAnswer =
  | { kind: 'done' }
  /** Nothing was written: the drive answer is no longer the one that was offered. */
  | { kind: 'changed' }
  | { kind: 'failed'; reason: 'not_writable' | 'other'; details: string }

export interface PlaceQuestionService {
  /** What the gate shows now, or null: nothing is asked. Never rejects, and answers within the time limit. */
  ask: () => Promise<PlaceQuestion | null>
  /** The drive answer. A second call while one runs gets the same answer. Never rejects. */
  setUpDrive: () => Promise<SetUpAnswer>
  /** At the app's end: takes the empty folders this start made on the computer away again, when the question was shown and
   *  no workspace was made there. Never throws. */
  tidyUp: () => void
}

/** The parts of Electron's `app` and of `process` the start hands over. */
export interface PlaceQuestionEnv {
  app: { isPackaged: boolean; getPath: (name: KnownFolder) => string; getVersion: () => string; getAppPath: () => string }
  process: Pick<NodeJS.Process, 'platform' | 'env'> & { resourcesPath: string }
}

/** The question of this start, or null when it can't come up. Asks the disk only whether this start's own folders on the
 *  computer are there, so it runs before they are made. Never throws. */
export function placeQuestionAtStart(
  { app, process }: PlaceQuestionEnv,
  dataPlace: DataPlaceInfo,
  paths: ResolvedPaths
): PlaceQuestionService | null {
  try {
    return createPlaceQuestion({
      packaged: app.isPackaged,
      platform: process.platform,
      env: process.env,
      appVersion: app.getVersion(),
      dataPlace,
      paths,
      home: homedir(),
      temp: tmpdir(),
      knownFolder: (name) => app.getPath(name),
      resourcesPath: process.resourcesPath,
      bundledManifestsDir: () =>
        resolveBundledManifestsDir({ isPackaged: app.isPackaged, resourcesPath: process.resourcesPath, appPath: app.getAppPath() })
    })
  } catch {
    return null
  }
}

const codeOf = (error: unknown): string | undefined => (error as NodeJS.ErrnoException | null)?.code
const isMissing = (error: unknown): boolean => codeOf(error) === 'ENOENT' || codeOf(error) === 'ENOTDIR'

/** `work`, or a rejection when it takes longer than `ms`. The work itself can't be stopped; its answer is dropped. */
function within<T>(ms: number, work: Promise<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Object.assign(new Error('no answer in time'), { code: 'ETIMEDOUT' })), ms)
    work.then(resolve, reject).finally(() => clearTimeout(timer))
  })
}

/** `work`, done at the first call only: what it returned or threw is every later call's answer. */
function once<T>(work: () => T): () => T {
  let kept: { value: T } | { error: unknown } | null = null
  return () => {
    if (kept === null) {
      try {
        kept = { value: work() }
      } catch (error) {
        kept = { error }
      }
    }
    if ('error' in kept) throw kept.error
    return kept.value
  }
}

/** The app file's name in `folder`, where the system tells it. */
function appFileName({ platform, env, dataPlace }: PlaceQuestionInput): string | undefined {
  const paths = platform === 'win32' ? win32 : posix
  const file = (platform === 'win32' ? env.PORTABLE_EXECUTABLE_FILE : env.APPIMAGE)?.trim()
  if (!file || dataPlace.startedFrom === undefined || !paths.isAbsolute(file)) return undefined
  return paths.relative(dataPlace.startedFrom, paths.dirname(file)) === '' ? paths.basename(file) : undefined
}

export function createPlaceQuestion(input: PlaceQuestionInput, host: PlaceQuestionHost = {}): PlaceQuestionService | null {
  const { platform, dataPlace, paths: onComputer } = input
  const folder = dataPlace.startedFrom
  const appFile = appFileName(input)
  if (!input.packaged || (host.switchedOn ?? SWITCHED_ON)[platform] !== true) return null
  if (dataPlace.place !== 'computer' || dataPlace.startedFromOtherDrive !== true) return null
  if (folder === undefined || appFile === undefined) return null

  const fs = host.fs ?? NODE_RECONCILE_FS
  const list = host.list ?? ((path: string): Promise<readonly FolderEntry[]> => readdir(path, { withFileTypes: true }))
  const limit = host.timeLimitMs ?? TIME_LIMIT_MS
  const names = platform === 'win32' ? win32 : posix
  // The folders the start is about to make there: `workspace/documents` (ingestion's `documentsDir`) before its parent.
  const madeHere = [
    join(onComputer.workspacePath, 'documents'),
    onComputer.workspacePath,
    onComputer.modelsPath,
    onComputer.logsPath,
    onComputer.configPath
  ].filter(isAbsent)
  let shown = false
  let done = false
  /** The marker was written and could not be read back. It is taken away again; with the stick gone it is still there, and
   *  the next press has the drive's own files still to copy. */
  let unfinished = false
  let running: Promise<SetUpAnswer> | null = null

  // The one question here that can't wait in the background, so no time limit covers it: Windows is asked once in a run.
  const knownFolders = once(() => KNOWN_FOLDERS.map(input.knownFolder))

  /** What is at `path`, or null when nothing is. Throws when that is not known. */
  async function entryAt(path: string): Promise<{ isFile: () => boolean } | null> {
    try {
      return await fs.lstat(path)
    } catch (error) {
      if (isMissing(error)) return null
      throw error
    }
  }

  /** Whether the app file lies in `place` or below it, as the paths are written or as they really are. */
  async function liesIn(place: string, folders: readonly string[]): Promise<boolean> {
    // A network folder has no drive letter and the folder has one, so it lies in none: the server is not asked.
    if (platform === 'win32' && !/^[A-Za-z]:[\\/]/.test(place)) return false
    const holds = (parent: string): boolean =>
      folders.some((path) => {
        const rest = names.relative(parent, path)
        return !names.isAbsolute(rest) && rest !== '..' && !rest.startsWith(`..${names.sep}`)
      })
    if (holds(place)) return true
    try {
      return holds(await fs.realpath(place))
    } catch (error) {
      if (isMissing(error)) return false // a folder that is not there holds nothing
      throw error
    }
  }

  /** The rest of the rule: not in one of the user's own folders, not in the temp folder, not in a synced folder. */
  async function mayAsk(): Promise<boolean> {
    const realFolder = await fs.realpath(folder!)
    const folders = [folder!, realFolder]
    for (const place of [input.home, input.temp, ...knownFolders()]) {
      if (await liesIn(place, folders)) return false
    }
    for (const top of new Set(folders.map((path) => names.parse(path).root))) {
      if ((await entryAt(names.join(top, GOOGLE_DRIVE_MARK))) !== null) return false
    }
    const realHome = await fs.realpath(input.home)
    let unread = false
    const synced = await isSyncedFolder({
      platform,
      root: folder!,
      env: input.env,
      home: [input.home],
      readFile: async (path) => {
        const read = await readRegular(fs, path, platform, SYNC_INFO_MAX_BYTES)
        if (read.kind === 'failed') unread = true
        return read.kind === 'bytes' ? read.bytes : null
      },
      realpath: (path) => (path === folder ? realFolder : path === input.home ? realHome : null)
    })
    if (unread) throw new Error('a sync client’s settings can’t be read')
    return !synced
  }

  /** Whether the folder holds a workspace the next start opens: the encrypted database, or an unencrypted one with the key
   *  file (its encrypted one is gone, #911). An unencrypted database alone is not one: a packaged app doesn't open it, and
   *  sets it aside when a workspace is created there. */
  async function holdsWorkspace(entries: readonly FolderEntry[]): Promise<boolean> {
    if (!entries.some((entry) => entry.name.toLowerCase() === 'workspace' && entry.isDirectory())) return false
    const { descriptorPath, encPath, dbPath } = vaultPathsFrom(resolvePaths({ fallbackRoot: folder! }))
    const isFile = async (path: string): Promise<boolean> => (await entryAt(path))?.isFile() === true
    return (await isFile(encPath)) || ((await isFile(dbPath)) && (await isFile(descriptorPath)))
  }

  /** Whether one of HilbertRaum's folder names is taken in the folder by something else: a file or a link, or a folder with
   *  something in it that HilbertRaum did not put there. */
  async function isTaken(entry: FolderEntry, ownWorkspace: boolean): Promise<boolean> {
    const name = entry.name.toLowerCase()
    if (!OWN_FOLDER_NAMES.has(name)) return false
    if (!entry.isDirectory()) return true
    if (ownWorkspace) return false
    const inside = await list(join(folder!, entry.name))
    return name === 'config' ? !inside.every((file) => file.isFile() && isOwnConfigName(file.name)) : inside.length > 0
  }

  /** Whether the app file is the only one of this system in the folder, under the name the start files look for. */
  function appFileFits(entries: readonly FolderEntry[]): boolean {
    const kindOf = (entry: FolderEntry): RootEntryKind => (entry.isFile() ? 'file' : entry.isDirectory() ? 'folder' : 'other')
    const apps = entries.filter((entry) => rootArtifactOf(entry.name, kindOf(entry))?.system === platform)
    const same = platform === 'win32' ? (name: string): string => name.toLowerCase() : (name: string): string => name
    return (
      apps.length === 1 && same(apps[0]!.name) === same(appFile!) && rootArtifactOf(appFile!, 'file')?.version === input.appVersion
    )
  }

  async function driveAnswer(entries: readonly FolderEntry[], ownWorkspace: boolean, policyIsOther: boolean): Promise<PlaceDriveAnswer> {
    let fits = !policyIsOther && appFileFits(entries) && !entries.some((entry) => WORK_FILE_NAMES.has(entry.name.toLowerCase()))
    for (const entry of entries) if (fits && (await isTaken(entry, ownWorkspace))) fits = false
    if (fits && entries.some((entry) => entry.name.toLowerCase() === 'config')) {
      fits = (await testRealFolder({ root: folder!, platform, fs }, join(folder!, 'config'))) === 'real'
    }
    if (!fits) {
      const file = platform === 'win32' ? `HilbertRaum-${input.appVersion}-portable.exe` : `HilbertRaum-${input.appVersion}.AppImage`
      return { offered: false, because: 'folder', appFileName: file }
    }
    if (ownWorkspace) return { offered: true } // it is already there: nothing new has to fit
    const { bavail, bsize } = await fs.statfs(folder!)
    const freeBytes = bavail * bsize
    return freeBytes < PLACE_MIN_FREE_BYTES
      ? { offered: false, because: 'space', freeBytes, neededBytes: PLACE_MIN_FREE_BYTES }
      : { offered: true }
  }

  async function read(): Promise<PlaceQuestion | null> {
    if (!(await mayAsk())) return null
    const config = await readConfigState({ root: folder!, platform }, fs)
    // Set up since this start began: by the drive answer, or from another account of this computer.
    if (isSetUp(config)) return { kind: 'done' }
    const entries = await list(folder!)
    const ownWorkspace = await holdsWorkspace(entries)
    return {
      kind: 'ask',
      folder: folder!,
      system: platform === 'win32' ? 'Windows' : 'Linux',
      holdsWorkspace: ownWorkspace,
      drive: await driveAnswer(entries, ownWorkspace, config.policy === 'other')
    }
  }

  async function ask(): Promise<PlaceQuestion | null> {
    if (done) return { kind: 'done' }
    try {
      const question = await within(limit, read())
      if (question !== null) shown = true
      else log.info('Place question: not asked, the app lies in one of the user’s own folders or a synced one')
      return question
    } catch (error) {
      log.info('Place question: not asked, a fact could not be read', { code: startFailureFrom({ code: codeOf(error) }).code })
      return null
    }
  }

  function failed(step: SetUpStep, error: unknown, replaced: readonly string[]): SetUpAnswer {
    // The code alone: these calls all write, so a refusal means the folder can't be written to.
    const { cause, code } = startFailureFrom({ code: codeOf(error) })
    log.warn('The drive could not be set up', { step, code, replaced })
    return {
      kind: 'failed',
      reason: step !== 'check' && cause === 'drive_not_writable' ? 'not_writable' : 'other',
      details: [
        `HilbertRaum ${input.appVersion}: the drive could not be set up`,
        `system: ${platform} ${release()} ${arch()}`,
        `step: ${step}`,
        `code: ${code ?? 'none'}`,
        ...(replaced.length > 0 ? [`damaged files replaced: ${replaced.join(', ')}`] : [])
      ].join('\n')
    }
  }

  async function setUp(): Promise<SetUpAnswer> {
    if (done) return { kind: 'done' }
    let now: PlaceQuestion | null
    try {
      now = await within(limit, read())
    } catch (error) {
      return failed('check', error, [])
    }
    if (now === null) return failed('check', null, [])
    if (now.kind === 'ask' && !now.drive.offered) return { kind: 'changed' }
    if (now.kind === 'ask' || unfinished) {
      const result = await prepareDriveHere(
        {
          root: folder!,
          platform,
          runningVersion: input.appVersion,
          resourcesPath: input.resourcesPath,
          bundledManifestsDir: input.bundledManifestsDir()
        },
        fs
      )
      if (result.kind === 'taken') {
        // Something took the place in the meantime: the card that is read now says so, or the call failed.
        const after = await within(limit, read()).catch(() => null)
        return after?.kind === 'ask' && !after.drive.offered ? { kind: 'changed' } : failed('config', null, [])
      }
      if (result.kind === 'failed') {
        unfinished ||= result.step === 'marker-check'
        return failed(result.step, result.error, result.replaced)
      }
      log.info('The drive is set up', { replaced: result.replaced, files: result.files })
    }
    done = true
    return { kind: 'done' }
  }

  return {
    ask,
    setUpDrive: () => (running ??= setUp().catch((error: unknown) => failed('check', error, [])).finally(() => (running = null))),
    tidyUp: () => {
      const { descriptorPath, encPath, dbPath } = vaultPathsFrom(onComputer)
      if (!shown || ![descriptorPath, encPath, dbPath].every(isAbsent)) return
      for (const path of madeHere) {
        try {
          rmdirSync(path) // refuses a folder with anything in it
        } catch {
          // left as it is
        }
      }
    }
  }
}

/** Whether nothing is at `path`; false when that is not certain. */
function isAbsent(path: string): boolean {
  try {
    lstatSync(path)
    return false
  } catch (error) {
    return codeOf(error) === 'ENOENT'
  }
}
