import { describe, it, expect } from 'vitest'
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  dataPlaceAtStart,
  dataPlaceFacts,
  type DataPlaceHost,
  type DataPlaceInput
} from '../../src/main/services/data-place'

// #1146: what the gate and Settings may say about the place of the data. The rule under test is "no doubtful sentence":
// a fact that cannot be read, or that has another explanation, is left out, and nothing here ever throws into the start.
// The rows run both systems' rules on every machine, over a made-up disk.

const fail = (code: string) => (): never => {
  throw Object.assign(new Error(code), { code })
}

interface Disk {
  /** What a path really is, where it is a link, a junction, a `subst` letter or a mapped network drive. */
  links?: Record<string, string>
  /** Folders that are not there (yet). */
  missing?: readonly string[]
  /** Paths the system refuses to answer for. */
  refused?: readonly string[]
  /** The device number of each mount, by its path; everything else is on 1. */
  mounts?: Record<string, number>
  /** The files that exist. */
  files?: readonly string[]
}

const slashes = (path: string): string => path.split('\\').join('/')

function host({ links = {}, missing = [], refused = [], mounts = {}, files = [] }: Disk): DataPlaceHost {
  const known = (path: string): string => {
    if (refused.includes(path)) return fail('EACCES')()
    if (missing.includes(path)) return fail('ENOENT')()
    return links[path] ?? path
  }
  return {
    realpath: known,
    device: (path) => mounts[Object.keys(mounts).find((at) => known(path).startsWith(at)) ?? ''] ?? 1,
    exists: (path) => {
      if (refused.some((folder) => slashes(path).startsWith(slashes(folder)))) return fail('EACCES')()
      return files.some((file) => slashes(file) === slashes(path))
    }
  }
}

const WINDOWS_DATA = 'C:\\Users\\Ada\\AppData\\Roaming\\HilbertRaum'
const LINUX_DATA = '/home/ada/.config/HilbertRaum'

/** The portable exe on Windows, started from `dir`, with the data on the computer. */
function onWindows(dir: string | undefined, input: Partial<DataPlaceInput> = {}): DataPlaceInput {
  return {
    platform: 'win32',
    env: { PORTABLE_EXECUTABLE_DIR: dir, SystemRoot: 'C:\\Windows' },
    exePath: 'C:\\Users\\Ada\\AppData\\Local\\Temp\\2xKq\\HilbertRaum.exe',
    computerRoot: WINDOWS_DATA,
    home: 'C:\\Users\\Ada',
    temp: 'C:\\Users\\Ada\\AppData\\Local\\Temp',
    driveRoot: undefined,
    paths: { rootPath: WINDOWS_DATA, isPreparedDrive: false },
    ...input
  }
}

/** The AppImage on Linux, started from `dir`, with the data on the computer. */
function onLinux(dir: string, input: Partial<DataPlaceInput> = {}): DataPlaceInput {
  return {
    platform: 'linux',
    env: { APPIMAGE: `${dir}/HilbertRaum.AppImage`, APPDIR: '/tmp/.mount_Hilber' },
    exePath: '/tmp/.mount_Hilber/hilbertraum',
    computerRoot: LINUX_DATA,
    home: '/home/ada',
    temp: '/tmp',
    driveRoot: undefined,
    paths: { rootPath: LINUX_DATA, isPreparedDrive: false },
    ...input
  }
}

describe('dataPlaceFacts — the place itself', () => {
  it('is the computer when the start found no drive root, and the drive for every root it found', () => {
    expect(dataPlaceFacts(onWindows('E:\\'), host({})).place).toBe('computer')
    // A root without the marker is a folder a start file named: the data is there, not on the computer.
    const named = onWindows(undefined, { driveRoot: 'E:\\Kit', paths: { rootPath: 'E:\\Kit', isPreparedDrive: false } })
    expect(dataPlaceFacts(named, host({}))).toEqual({ place: 'drive' })
  })
})

describe('dataPlaceFacts — started from another drive than the one with the data', () => {
  it.each<[string, DataPlaceInput, Disk, string | undefined, boolean | undefined]>([
    ['Windows: the top of a stick', onWindows('E:\\'), {}, 'E:\\', true],
    ['Windows: the top of a stick, named without its backslash', onWindows('E:'), {}, 'E:\\', true],
    ['Windows: a folder on another drive', onWindows('E:\\Apps'), {}, 'E:\\Apps', true],
    ['Windows: a folder of the computer that is a link to a stick', onWindows('C:\\Stick'), { links: { 'C:\\Stick': 'E:\\' } }, 'C:\\Stick', true],
    ['Windows: the very first start, before the app-data folder exists', onWindows('E:\\'), { missing: [WINDOWS_DATA] }, 'E:\\', true],
    ['Windows: the desktop', onWindows('C:\\Users\\Ada\\Desktop'), {}, 'C:\\Users\\Ada\\Desktop', false],
    ['Windows: the same drive, its letter in the other case', onWindows('c:\\Tools'), {}, 'c:\\Tools', false],
    ['Windows: a letter that stands for a folder of the computer', onWindows('S:\\'), { links: { 'S:\\': 'C:\\Users\\Ada\\Kit' } }, 'S:\\', false],
    ['Windows: a network share', onWindows('\\\\server\\apps'), {}, '\\\\server\\apps', undefined],
    ['Windows: a letter that stands for a network share', onWindows('Z:\\'), { links: { 'Z:\\': '\\\\server\\apps' } }, 'Z:\\', undefined],
    [
      'Windows: the drive of the user’s account, with Windows and the app-data folder on others',
      onWindows('C:\\Tools', {
        env: { PORTABLE_EXECUTABLE_DIR: 'C:\\Tools', SystemRoot: 'W:\\Windows' },
        computerRoot: 'D:\\Profiles\\Ada\\HilbertRaum'
      }),
      {},
      'C:\\Tools',
      undefined
    ],
    [
      'Windows: the drive Windows is on, with the account elsewhere',
      onWindows('C:\\Tools', { computerRoot: 'D:\\Ada\\HilbertRaum', home: 'D:\\Ada' }),
      {},
      'C:\\Tools',
      undefined
    ],
    [
      'Windows: opened inside an archive, with the temp folder on another disk',
      onWindows('D:\\Temp\\7zO41\\', { temp: 'D:\\temp' }),
      {},
      'D:\\Temp\\7zO41\\',
      undefined
    ],
    ['Windows: the app’s folder cannot be read', onWindows('E:\\'), { refused: ['E:\\'] }, 'E:\\', undefined],
    ['Windows: the app-data folder cannot be read', onWindows('E:\\'), { refused: [WINDOWS_DATA] }, 'E:\\', undefined],
    [
      'Windows: where Windows is, is not known',
      onWindows('E:\\', { env: { PORTABLE_EXECUTABLE_DIR: 'E:\\' } }),
      {},
      'E:\\',
      undefined
    ],
    ['Windows: not the portable file', onWindows(undefined), {}, undefined, undefined],
    ['Linux: a stick on Debian or Ubuntu', onLinux('/media/ada/STICK'), { mounts: { '/media/ada/STICK': 7 } }, '/media/ada/STICK', true],
    ['Linux: a stick on Fedora or Arch', onLinux('/run/media/ada/STICK'), { mounts: { '/run/media/ada/STICK': 7 } }, '/run/media/ada/STICK', true],
    ['Linux: the home folder', onLinux('/home/ada/Downloads'), {}, '/home/ada/Downloads', false],
    ['Linux: a system folder with a device number of its own (btrfs)', onLinux('/opt/tools'), { mounts: { '/opt': 7 } }, '/opt/tools', undefined],
    [
      'Linux: the disk of the system, with the home folder on another',
      onLinux('/media/apps'),
      { mounts: { '/home': 7 } },
      '/media/apps',
      undefined
    ],
    [
      'Linux: the disk of the user’s account, with the system and the app-data folder on others',
      onLinux('/media/ada/DISK'),
      { mounts: { '/media/ada/DISK': 7, '/home/ada/.config': 5, '/home': 7 } },
      '/media/ada/DISK',
      undefined
    ],
    [
      'Linux: another program’s AppImage name in the environment',
      onLinux('/media/ada/STICK', { exePath: '/usr/lib/hilbertraum/hilbertraum' }),
      { mounts: { '/media/ada/STICK': 7 } },
      undefined,
      undefined
    ],
    [
      'Mac: where the app was started from is not known',
      onLinux('/Volumes/STICK', { platform: 'darwin' }),
      { mounts: { '/Volumes/STICK': 7 } },
      undefined,
      undefined
    ]
  ])('%s', (_what, input, disk, startedFrom, other) => {
    const facts = dataPlaceFacts(input, host(disk))
    expect(facts).toEqual({
      place: 'computer',
      ...(startedFrom === undefined ? {} : { startedFrom }),
      ...(other === undefined ? {} : { startedFromOtherDrive: other })
    })
  })
})

describe('dataPlaceFacts — a workspace on the computer beside the drive’s', () => {
  const onDrive = (input: Partial<DataPlaceInput> = {}): DataPlaceInput =>
    onWindows('E:\\', { driveRoot: 'E:\\', paths: { rootPath: 'E:\\', isPreparedDrive: true }, ...input })
  const linuxDrive = onLinux('/media/ada/KIT', {
    driveRoot: '/media/ada/KIT',
    paths: { rootPath: '/media/ada/KIT', isPreparedDrive: true }
  })
  const keyFile = `${WINDOWS_DATA}\\config\\workspace.json`

  it.each<[string, DataPlaceInput, Disk, boolean | undefined]>([
    ['its key file', onDrive(), { files: [keyFile] }, true],
    ['its encrypted database', onDrive(), { files: [`${WINDOWS_DATA}\\workspace\\hilbertraum.sqlite.enc`] }, true],
    ['its unencrypted database', onDrive(), { files: [`${WINDOWS_DATA}\\workspace\\hilbertraum.sqlite`] }, true],
    ['its key file on Linux', linuxDrive, { files: [`${LINUX_DATA}/config/workspace.json`] }, true],
    ['only settings files of the window', onDrive(), { files: [`${WINDOWS_DATA}\\Preferences`] }, false],
    ['no app-data folder at all', onDrive(), { missing: [WINDOWS_DATA] }, false],
    ['a folder that cannot be read', onDrive(), { refused: [WINDOWS_DATA], files: [keyFile] }, undefined],
    ['a config folder in it that cannot be read', onDrive(), { refused: [`${WINDOWS_DATA}\\config`] }, undefined],
    [
      'a drive root that is the app-data folder itself',
      onDrive({ paths: { rootPath: 'S:\\', isPreparedDrive: true } }),
      { links: { 'S:\\': WINDOWS_DATA }, files: [keyFile] },
      undefined
    ],
    ['a root without the drive marker', onDrive({ paths: { rootPath: 'E:\\', isPreparedDrive: false } }), { files: [keyFile] }, undefined],
    [
      'a Mac',
      { ...linuxDrive, platform: 'darwin' },
      { files: [`${LINUX_DATA}/config/workspace.json`] },
      undefined
    ]
  ])('%s', (_what, input, disk, holds) => {
    expect(dataPlaceFacts(input, host(disk))).toEqual({
      place: 'drive',
      ...(holds === undefined ? {} : { computerHoldsWorkspace: holds })
    })
  })
})

describe('dataPlaceAtStart — on the real disk', () => {
  // The two systems the look is for: a Mac runs the Linux rows (it has the same paths), Windows its own.
  const platform = process.platform === 'win32' ? 'win32' : 'linux'
  const start = (computerRoot: string, drive: string) =>
    dataPlaceAtStart(
      { app: { getPath: (name) => (name === 'exe' ? join(drive, 'HilbertRaum') : computerRoot) }, process: { platform, env: {} } },
      drive,
      { rootPath: drive, isPreparedDrive: true }
    )

  it('finds the workspace this computer holds, and makes nothing where there is none', () => {
    const root = mkdtempSync(join(tmpdir(), 'hilbertraum-data-place-'))
    const drive = join(root, 'drive')
    const computer = join(root, 'account', 'HilbertRaum')
    mkdirSync(drive)

    expect(start(computer, drive)).toEqual({ place: 'drive', computerHoldsWorkspace: false })
    expect(readdirSync(root)).toEqual(['drive'])

    mkdirSync(join(computer, 'config'), { recursive: true })
    writeFileSync(join(computer, 'config', 'workspace.json'), '{}')
    expect(start(computer, drive)).toEqual({ place: 'drive', computerHoldsWorkspace: true })
  })

  it('still says the place when the app cannot name its own folders', () => {
    const app = { getPath: fail('Failed to get path') }
    const paths = { rootPath: 'somewhere', isPreparedDrive: true }
    expect(dataPlaceAtStart({ app, process: { platform, env: {} } }, undefined, paths)).toEqual({ place: 'computer' })
    expect(dataPlaceAtStart({ app, process: { platform, env: {} } }, 'somewhere', paths)).toEqual({ place: 'drive' })
  })
})
