import { describe, it, expect } from 'vitest'
import { posix, win32 } from 'node:path'
import type { PlaceDriveAnswer, PlaceQuestion } from '../../src/shared/types'
import {
  createPlaceQuestion,
  PLACE_MIN_FREE_BYTES,
  type FolderEntry,
  type KnownFolder,
  type PlaceQuestionHost,
  type PlaceQuestionInput
} from '../../src/main/services/place-question'
import type { ReconcileFileSystem } from '../../src/main/services/updates/reconcile'
import type { StagingStats } from '../../src/main/services/updates/staging'
import { resolvePaths } from '../../src/main/services/workspace'
import { buildPolicyJson } from '../../src/main/services/drive'
import { hangBudgetMs, within } from '../helpers/hang-budget'

// #1146: when the first start asks where to keep the data, and when the drive answer can be given. The rows run both
// systems' rules on every machine, over a made-up disk: a wrong "ask" would offer to put a workspace into the user's own
// folders or onto a company server, and a wrong "offered" would write among files that are not HilbertRaum's. What the
// drive answer writes, and what a press can end in: tests/integration/prepare-drive-here.test.ts. Whether the app was
// started from another drive at all: data-place.test.ts.

const VERSION = '0.2.0'
const WINDOWS_APP = `HilbertRaum-${VERSION}-portable.exe`
const LINUX_APP = `HilbertRaum-${VERSION}.AppImage`

/** One spelling for a path of either system. The module joins with the slash of the machine the test runs on, so on Linux
 *  a file of the made-up `E:\` is asked for as `E:\/config`. */
const slashes = (path: string): string => path.replace(/[\\/]+/g, '/').replace(/(.)\/$/, '$1')

interface Disk {
  /** The app file as the folder lists it, where the start names it in other letters. */
  app?: string
  /** The files that exist, with what they hold; the folders above each exist too. A name that ends in `/` is an empty folder. */
  files?: Record<string, string>
  /** What a folder really is, where it is a link or a junction. */
  links?: Record<string, string>
  /** Folders the system refuses to answer for. */
  refused?: readonly string[]
  /** Folders whose server never answers. */
  silent?: readonly string[]
  free?: number
}

/** A disk in memory: what the module asks for (real paths, entries, small files, the free space), nothing else. */
function madeUp({ files = {}, links = {}, refused = [], silent = [], free = 64e9 }: Disk): Pick<PlaceQuestionHost, 'fs' | 'list'> {
  const entries = new Map<string, string | null>()
  for (const [name, content] of Object.entries(files)) {
    const path = slashes(name)
    entries.set(path, name.endsWith('/') ? null : content)
    for (let dir = posix.dirname(path); dir !== posix.dirname(dir); dir = posix.dirname(dir)) if (!entries.has(dir)) entries.set(dir, null)
  }
  const linked = new Map(Object.entries(links).map(([from, to]) => [slashes(from), to]))
  const answer = async (path: string): Promise<void> => {
    if (silent.includes(path)) await new Promise(() => undefined)
    if (refused.map(slashes).includes(slashes(path))) throw Object.assign(new Error('refused'), { code: 'EACCES' })
  }
  const kindOf = (path: string): 'file' | 'folder' | 'link' | null => {
    const at = slashes(path)
    if (linked.has(at)) return 'link'
    return entries.has(at) ? (entries.get(at) === null ? 'folder' : 'file') : null
  }
  const stats = (kind: string, size: number): StagingStats => ({
    size: BigInt(size),
    nlink: 1n,
    ino: 0n,
    dev: 0n,
    isFile: () => kind === 'file',
    isDirectory: () => kind === 'folder',
    isSymbolicLink: () => kind === 'link'
  })
  const unused = async (): Promise<never> => {
    throw new Error('the question changes nothing')
  }
  const sizeOf = (path: string): number => Buffer.byteLength(entries.get(slashes(path)) ?? '')
  const missing = (): never => {
    throw Object.assign(new Error('not there'), { code: 'ENOENT' })
  }
  const fs: Partial<ReconcileFileSystem> = {
    realpath: async (path) => {
      await answer(path)
      return linked.get(slashes(path)) ?? path
    },
    lstat: async (path) => {
      await answer(path)
      const kind = kindOf(path) ?? missing()
      return stats(kind, sizeOf(path))
    },
    open: async (path) => {
      const bytes = Buffer.from(entries.get(slashes(path)) ?? missing())
      return {
        stat: async () => stats('file', bytes.length),
        read: async (buffer: Buffer, offset: number, length: number, position: number) => ({
          bytesRead: bytes.copy(buffer, offset, position, position + length)
        }),
        close: async () => undefined,
        write: unused,
        sync: unused,
        chmod: unused
      }
    },
    statfs: async () => ({ bsize: 1_000, bavail: free / 1_000 })
  }
  const list = async (folder: string): Promise<FolderEntry[]> => {
    await answer(folder)
    const names = [...entries.keys(), ...linked.keys()].filter((path) => posix.dirname(path) === slashes(folder))
    return [...new Set(names)].map((path) => ({
      name: posix.basename(path),
      isFile: () => kindOf(path) === 'file',
      isDirectory: () => kindOf(path) === 'folder'
    }))
  }
  return { fs: fs as ReconcileFileSystem, list }
}

const windowsKnown: Record<KnownFolder, string> = {
  desktop: 'C:\\Users\\Ada\\Desktop',
  documents: 'C:\\Users\\Ada\\Documents',
  downloads: 'C:\\Users\\Ada\\Downloads'
}

/** The portable app on Windows, started from `folder` on another drive, with no workspace on the computer. */
function onWindows(folder = 'E:\\', app = WINDOWS_APP, change: Partial<PlaceQuestionInput> = {}): PlaceQuestionInput {
  return {
    packaged: true,
    platform: 'win32',
    env: { PORTABLE_EXECUTABLE_DIR: folder, PORTABLE_EXECUTABLE_FILE: win32.join(folder, app), APPDATA: 'C:\\Users\\Ada\\AppData\\Roaming' },
    appVersion: VERSION,
    dataPlace: { place: 'computer', startedFrom: folder, startedFromOtherDrive: true },
    paths: resolvePaths({ fallbackRoot: 'C:\\Users\\Ada\\AppData\\Roaming\\HilbertRaum' }),
    home: 'C:\\Users\\Ada',
    temp: 'C:\\Users\\Ada\\AppData\\Local\\Temp',
    knownFolder: (name) => windowsKnown[name],
    resourcesPath: 'unused',
    bundledManifestsDir: () => null,
    ...change
  }
}

/** The AppImage on Linux, the same. The table has Linux switched off, so its rows hand in one that has it on. */
function onLinux(folder = '/media/ada/STICK', app = LINUX_APP, change: Partial<PlaceQuestionInput> = {}): PlaceQuestionInput {
  return {
    packaged: true,
    platform: 'linux',
    env: { APPIMAGE: `${folder}/${app}`, APPDIR: '/tmp/.mount_Hilber' },
    appVersion: VERSION,
    dataPlace: { place: 'computer', startedFrom: folder, startedFromOtherDrive: true },
    paths: resolvePaths({ fallbackRoot: '/home/ada/.config/HilbertRaum' }),
    home: '/home/ada',
    temp: '/tmp',
    knownFolder: (name) => `/home/ada/${name}`,
    resourcesPath: 'unused',
    bundledManifestsDir: () => null,
    ...change
  }
}
const LINUX_ON = { switchedOn: { linux: true } }

/** What the gate is told, for `input` over `disk`. The app file is there, unless the disk's row says otherwise. */
async function asked(input: PlaceQuestionInput, disk: Disk = {}, host: PlaceQuestionHost = {}): Promise<PlaceQuestion | null> {
  const file = input.platform === 'win32' ? input.env.PORTABLE_EXECUTABLE_FILE! : input.env.APPIMAGE!
  const service = createPlaceQuestion(input, {
    ...madeUp({ ...disk, files: { [disk.app ?? file]: 'app', ...disk.files } }),
    ...(input.platform === 'linux' ? LINUX_ON : {}),
    ...host
  })
  if (service === null) throw new Error('the question can’t come up at all')
  return within(service.ask(), 'the question')
}

describe('the question at the first start: when it is asked (#1146)', () => {
  it('asks on a stick, with the folder of the app file and the system it then works on', async () => {
    expect(await asked(onWindows())).toEqual({ kind: 'ask', folder: 'E:\\', system: 'Windows', holdsWorkspace: false, drive: { offered: true } })
    expect(await asked(onLinux())).toEqual({
      kind: 'ask',
      folder: '/media/ada/STICK',
      system: 'Linux',
      holdsWorkspace: false,
      drive: { offered: true }
    })
  })

  it('is switched on for Windows, and off for Linux and macOS', () => {
    const { fs, list } = madeUp({})
    expect(createPlaceQuestion(onWindows(), { fs, list })).not.toBeNull()
    expect(createPlaceQuestion(onLinux(), { fs, list })).toBeNull()
    expect(createPlaceQuestion({ ...onLinux(), platform: 'darwin' }, { fs, list })).toBeNull()
  })

  it.each<[string, PlaceQuestionInput]>([
    ['a build that is not packaged', onWindows('E:\\', WINDOWS_APP, { packaged: false })],
    [
      'a root the start found: a prepared drive, or a start file’s folder',
      onWindows('E:\\', WINDOWS_APP, { dataPlace: { place: 'drive', startedFrom: 'E:\\', startedFromOtherDrive: true } })
    ],
    [
      'the drive that holds the data',
      onWindows('C:\\Tools', WINDOWS_APP, { dataPlace: { place: 'computer', startedFrom: 'C:\\Tools', startedFromOtherDrive: false } })
    ],
    [
      'a place that is not known for sure (a network folder, the system’s drive)',
      onWindows('Z:\\', WINDOWS_APP, { dataPlace: { place: 'computer', startedFrom: 'Z:\\' } })
    ],
    ['an app file whose name is not known', onWindows('E:\\', WINDOWS_APP, { env: { PORTABLE_EXECUTABLE_DIR: 'E:\\' } })],
    ['an app file named from another folder', onWindows('E:\\', WINDOWS_APP, { env: { PORTABLE_EXECUTABLE_FILE: `F:\\${WINDOWS_APP}` } })]
  ])('can’t come up on %s', (_name, input) => {
    expect(createPlaceQuestion(input, madeUp({}))).toBeNull()
  })

  it.each<[string, PlaceQuestionInput, Disk]>([
    ['Windows: Downloads, moved to the other drive', onWindows('E:\\Loads', WINDOWS_APP, { knownFolder: (n) => (n === 'downloads' ? 'E:\\Loads' : windowsKnown[n]) }), {}],
    ['Windows: a folder on the moved desktop, in the other case', onWindows('E:\\desk\\HilbertRaum', WINDOWS_APP, { knownFolder: () => 'E:\\Desk' }), {}],
    [
      'Windows: Documents, a link to a folder of the other drive',
      onWindows('E:\\Texts\\HilbertRaum'),
      { links: { [windowsKnown.documents]: 'E:\\Texts' } }
    ],
    ['Windows: a folder that is a link into Downloads', onWindows('E:\\app'), { links: { 'E:\\app': 'C:\\Users\\Ada\\Downloads\\app' } }],
    ['Windows: the home folder', onWindows('E:\\Ada\\app', WINDOWS_APP, { home: 'E:\\Ada' }), {}],
    ['Windows: the temp folder', onWindows('E:\\Temp\\7zO41', WINDOWS_APP, { temp: 'E:\\Temp' }), {}],
    [
      'Windows: a folder OneDrive keeps in sync',
      onWindows('E:\\OneDrive\\app', WINDOWS_APP, {
        env: { PORTABLE_EXECUTABLE_FILE: `E:\\OneDrive\\app\\${WINDOWS_APP}`, OneDrive: 'E:\\OneDrive' }
      }),
      {}
    ],
    [
      'Windows: a folder Dropbox keeps in sync',
      onWindows('E:\\Dropbox'),
      { files: { 'C:\\Users\\Ada\\AppData\\Roaming\\Dropbox\\info.json': '{"personal":{"path":"E:\\\\Dropbox"}}' } }
    ],
    ['Windows: the letter Google Drive makes', onWindows('K:\\My Drive\\app'), { files: { 'K:\\.shortcut-targets-by-id/': '' } }],
    [
      'Windows: a folder that is a link to Google Drive’s letter',
      onWindows('E:\\app'),
      { links: { 'E:\\app': 'K:\\My Drive\\app' }, files: { 'K:\\.shortcut-targets-by-id/': '' } }
    ],
    ['Linux: the home folder, a link to the other drive', onLinux('/media/ada/STICK/home/app'), { links: { '/home/ada': '/media/ada/STICK/home' } }],
    ['Linux: the desktop, moved to the other drive', onLinux('/media/ada/STICK/Desk', LINUX_APP, { knownFolder: () => '/media/ada/STICK/Desk' }), {}]
  ])('is not asked in one of the user’s own folders: %s', async (_name, input, disk) => {
    expect(await asked(input, disk)).toBeNull()
  })

  it.each<[string, PlaceQuestionInput, Disk]>([
    ['the folder can’t be read', onWindows(), { refused: ['E:\\'] }],
    ['the desktop can’t be read', onWindows(), { refused: [windowsKnown.desktop] }],
    ['Dropbox’s settings can’t be read', onWindows(), { refused: ['C:\\Users\\Ada\\AppData\\Roaming\\Dropbox\\info.json'] }],
    ['whether it is Google Drive’s letter can’t be read', onWindows('E:\\app'), { refused: ['E:\\.shortcut-targets-by-id'] }],
    [
      'the system does not say where Documents is',
      onWindows('E:\\', WINDOWS_APP, {
        knownFolder: () => {
          throw new Error("Failed to get 'documents' path")
        }
      }),
      {}
    ],
    ['the folder’s settings can’t be read', onWindows(), { refused: ['E:\\config\\policy.json'], files: { 'E:\\config\\policy.json': '' } }]
  ])('is not asked when a fact is not known: %s', async (_name, input, disk) => {
    expect(await asked(input, disk)).toBeNull()
  })

  // A folder on a company server that is switched off holds a call for minutes. The window must show its first screen.
  it('is not asked when a folder does not answer in time, and does not ask a network folder at all', async () => {
    expect(await asked(onWindows(), { silent: [windowsKnown.documents] }, { timeLimitMs: 20 })).toBeNull()
    const share = '\\\\server\\ada\\Documents'
    const redirected = onWindows('E:\\', WINDOWS_APP, { knownFolder: () => share })
    expect(await asked(redirected, { silent: [share] }, { timeLimitMs: hangBudgetMs(2_000) })).toMatchObject({ kind: 'ask' })
  })

  // Windows answers this one while the app stands still, so a server behind the folder would hold the window up each time.
  it.each<[string, (name: KnownFolder) => string, readonly KnownFolder[], object | null]>([
    ['its answers', (name) => windowsKnown[name], ['desktop', 'documents', 'downloads'], { kind: 'ask' }],
    [
      'its failure',
      () => {
        throw new Error("Failed to get 'desktop' path")
      },
      ['desktop'],
      null
    ]
  ])('asks Windows once in a run where the user’s own folders are, and keeps %s', async (_name, knownFolder, once, answer) => {
    const names: KnownFolder[] = []
    const input = onWindows('E:\\', WINDOWS_APP, {
      knownFolder: (name) => {
        names.push(name)
        return knownFolder(name)
      }
    })
    const service = createPlaceQuestion(input, madeUp({ files: { [`E:\\${WINDOWS_APP}`]: 'app' } }))!
    for (let n = 0; n < 2; n++) {
      const question = await service.ask()
      if (answer === null) expect(question).toBeNull()
      else expect(question).toMatchObject(answer)
    }
    expect(names).toEqual(once)
  })
})

describe('the question at the first start: whether the drive answer can be given (#1146)', () => {
  const OWN_POLICY = JSON.stringify(buildPolicyJson())
  const off = (appFileName: string): PlaceDriveAnswer => ({ offered: false, because: 'folder', appFileName })
  const drive = async (input: PlaceQuestionInput, disk: Disk = {}): Promise<PlaceDriveAnswer | null> => {
    const question = await asked(input, disk)
    return question?.kind === 'ask' ? question.drive : null
  }

  it.each<[string, PlaceQuestionInput, Record<string, string>]>([
    ['a browser’s second download', onWindows('E:\\', `HilbertRaum-${VERSION}-portable (1).exe`), {}],
    ['a name of the user’s own', onWindows('E:\\', 'Chat.exe'), {}],
    ['the name of another version', onWindows('E:\\', 'HilbertRaum-0.1.0-portable.exe'), {}],
    ['an older app file beside it', onWindows(), { 'E:\\HilbertRaum-0.1.0-portable.exe': 'app' }],
    ['a folder of the user’s with a name of HilbertRaum’s, in the other case', onWindows(), { 'E:\\Models\\ship.stl': 'x' }],
    ['a file with the name of one of HilbertRaum’s folders', onWindows(), { 'E:\\docs': 'x' }],
    ['another program’s config folder', onWindows(), { 'E:\\config\\settings.ini': 'x' }],
    ['a folder where a config file goes', onWindows(), { 'E:\\config\\policy.json/': '' }],
    ['another policy', onWindows(), { 'E:\\config\\policy.json': '{"network":{"allow_model_downloads":false}}' }],
    ['a policy file that is no JSON and not ours', onWindows(), { 'E:\\config\\policy.json': 'network: off' }],
    ['a file the copy of the drive’s own files would take for its work file', onWindows(), { 'E:\\LICENSE.tmp': 'x' }],
    [
      'the same in the other case, beside a workspace',
      onWindows(),
      { 'E:\\read me first.TXT.tmp': 'x', 'E:\\workspace\\hilbertraum.sqlite.enc': 'x' }
    ],
    ['an unencrypted database without its key file, which the app would not open', onWindows(), { 'E:\\workspace\\hilbertraum.sqlite': 'x' }]
  ])('can’t be given, and names the right app file, with %s', async (_name, input, files) => {
    expect(await drive(input, { files })).toEqual(off(WINDOWS_APP))
  })

  it('can’t be given with the wrong name on Linux, where the case of a letter counts', async () => {
    expect(await drive(onLinux('/media/ada/STICK', `hilbertraum-${VERSION}.AppImage`))).toEqual(off(LINUX_APP))
  })

  it('can’t be given with a link where one of HilbertRaum’s folders goes', async () => {
    expect(await drive(onWindows(), { links: { 'E:\\workspace': 'E:\\elsewhere' } })).toEqual(off(WINDOWS_APP))
  })

  it.each<[string, PlaceQuestionInput, Record<string, string>]>([
    ['files of the user’s own beside the app', onWindows(), { 'E:\\Holiday\\a.jpg': 'x', 'E:\\notes.txt': 'x', 'E:\\notes.tmp': 'x' }],
    ['the app files of the other systems', onWindows(), { [`E:\\${LINUX_APP}`]: 'app', [`E:\\HilbertRaum-${VERSION}-mac-arm64.app.zip`]: 'app' }],
    ['empty folders with HilbertRaum’s names', onWindows(), { 'E:\\models/': '', 'E:\\logs/': '', 'E:\\config/': '' }],
    ['what an earlier try left', onWindows(), { 'E:\\config\\policy.json': OWN_POLICY, 'E:\\config\\drive.json.4711.0a1b2c3d.tmp': '{' }],
    ['a policy file a broken write left empty', onWindows(), { 'E:\\config\\policy.json': '' }],
    ['a folder below the top of the drive, on Linux', onLinux('/media/ada/STICK/HilbertRaum'), {}]
  ])('can be given with %s', async (_name, input, files) => {
    expect(await drive(input, { files })).toEqual({ offered: true })
  })

  it('can be given on Windows whatever the case of the app file’s letters, on the drive and in what the start names', async () => {
    const input = onWindows('E:\\', `hilbertraum-${VERSION}-PORTABLE.EXE`)
    expect(await drive(input, { app: `E:\\HILBERTRAUM-${VERSION}-portable.exe` })).toEqual({ offered: true })
  })

  it.each(['hilbertraum.sqlite.enc', 'hilbertraum.sqlite'])('can be given beside a workspace, however full the drive is, and says so (%s)', async (name) => {
    // Its folders are full, and they are HilbertRaum's own.
    const files = {
      'E:\\config\\workspace.json': '{}',
      [`E:\\workspace\\${name}`]: 'x',
      'E:\\workspace\\documents\\a.enc': 'x',
      'E:\\models\\chat\\a.gguf': 'x'
    }
    expect(await asked(onWindows(), { files, free: 0 })).toMatchObject({ holdsWorkspace: true, drive: { offered: true } })
  })

  it('needs 2 GB of free space for a new workspace', async () => {
    expect(await drive(onWindows(), { free: PLACE_MIN_FREE_BYTES })).toEqual({ offered: true })
    expect(await drive(onWindows(), { free: PLACE_MIN_FREE_BYTES - 1_000 })).toEqual({
      offered: false,
      because: 'space',
      freeBytes: PLACE_MIN_FREE_BYTES - 1_000,
      neededBytes: 2_000_000_000
    })
  })

  it('is over once the folder is a prepared drive, set up from another account in the meantime', async () => {
    const files = { 'E:\\config\\policy.json': OWN_POLICY, 'E:\\config\\drive.json': '{"schema_version":1}' }
    expect(await asked(onWindows(), { files })).toEqual({ kind: 'done' })
  })
})
