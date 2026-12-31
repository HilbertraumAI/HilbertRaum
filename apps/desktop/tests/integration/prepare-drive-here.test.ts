import { describe, it, expect, beforeAll } from 'vitest'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { buildDriveJson, buildPolicyJson } from '../../src/main/services/drive'
import { documentsDir } from '../../src/main/services/ingestion'
import { loadPolicy } from '../../src/main/services/policy'
import { createPlaceQuestion, type PlaceQuestionHost, type PlaceQuestionService } from '../../src/main/services/place-question'
import { prepareDriveHere, type PrepareInput, type PrepareResult } from '../../src/main/services/prepare-drive-here'
import { NODE_RECONCILE_FS, type ReconcileFileSystem } from '../../src/main/services/updates/reconcile'
import { ensureWorkspaceDirs, locateDriveRoot, resolvePaths, type ResolvedPaths } from '../../src/main/services/workspace'
import { tempRoot } from '../helpers/db-fixtures'
import { FOLDER_LINKS } from '../helpers/folder-links'
import { testBudgetMs } from '../helpers/hang-budget'
import { builderConfig, DESKTOP_ROOT, REPO_ROOT } from '../helpers/repo-files'
import { denyNewFolders } from '../helpers/unreadable-dir'

// #1146: the drive answer of the first start, on real folders. What a person can lose here: a file of their own (nothing
// is overwritten or removed that is not HilbertRaum's), and a working app (a drive with the marker and without a readable
// policy refuses every model download). So every row ends with what the NEXT start makes of the folder, through the real
// `locateDriveRoot` and `loadPolicy`, and the fault rows stop the preparation at each of its writes in turn. When the
// question is asked, and when the answer is offered: tests/unit/place-question.test.ts.

const VERSION = '0.2.0'
// The question is asked on no Mac, where the app doesn't know its own folder, so a Mac runs these rows by the Linux rule.
const HERE = process.platform === 'win32' ? 'win32' : 'linux'
const APP_FILE = HERE === 'win32' ? `HilbertRaum-${VERSION}-portable.exe` : `HilbertRaum-${VERSION}.AppImage`

/** The packaged app's resources, laid out as electron-builder does it. */
let resources = ''
beforeAll(() => {
  resources = tempRoot('place-resources')
  for (const { from, to } of builderConfig().extraResources as Array<{ from: string; to: string }>) {
    cpSync(join(DESKTOP_ROOT, from), join(resources, ...to.split('/')), { recursive: true })
  }
}, testBudgetMs(60_000))

/** A folder on "the stick", with the app file in it. */
function stick(files: Record<string, string> = {}): string {
  const root = realpathSync.native(tempRoot('place'))
  for (const [name, content] of Object.entries({ [APP_FILE]: 'app', ...files })) {
    mkdirSync(dirname(join(root, name)), { recursive: true })
    writeFileSync(join(root, name), content)
  }
  return root
}

/** `bundle`: with the files the app copies, or only the two config files (the fault rows, which are about those). */
const input = (root: string, bundle = false): PrepareInput => ({
  root,
  platform: HERE,
  runningVersion: VERSION,
  resourcesPath: resources,
  bundledManifestsDir: bundle ? join(resources, 'model-manifests') : null
})

/** What the next start of the app file in `folder` makes of it. */
function nextStart(folder: string): { root: string | undefined; prepared: boolean; downloads: boolean; encrypted: boolean; warnings: string[] } {
  const { root } = locateDriveRoot({ portableExeDir: folder, exePath: join(tempRoot('place-exe'), 'HilbertRaum.exe') })
  const paths = resolvePaths({ envRoot: root, fallbackRoot: tempRoot('place-computer') })
  const warnings: string[] = []
  const { policy } = loadPolicy(paths.configPath, (line) => warnings.push(line), { isDev: false })
  return {
    root,
    prepared: paths.isPreparedDrive,
    downloads: policy.network.allowModelDownloads,
    encrypted: policy.workspace.encryptionRequired && !policy.workspace.allowPlaintextDevMode,
    warnings
  }
}
const aPreparedDrive = (root: string): ReturnType<typeof nextStart> => ({ root, prepared: true, downloads: true, encrypted: true, warnings: [] })

/** Every file below `root` with its content, and every empty folder. */
function contents(root: string, below = ''): Record<string, string> {
  const out: Record<string, string> = {}
  for (const entry of readdirSync(join(root, below), { withFileTypes: true })) {
    const path = below === '' ? entry.name : `${below}/${entry.name}`
    if (!entry.isDirectory()) out[path] = readFileSync(join(root, path), 'latin1')
    else if (readdirSync(join(root, path)).length === 0) out[`${path}/`] = ''
    else Object.assign(out, contents(root, path))
  }
  return out
}

/** The real file system, with every call that changes something handed to `before` first, and every one that reads by name
 *  to `read` (a throw is the call's own). */
function watched(before: (call: string, path: string) => void, read: (path: string) => void = () => undefined): ReconcileFileSystem {
  return {
    ...NODE_RECONCILE_FS,
    lstat: async (path) => {
      read(path)
      return NODE_RECONCILE_FS.lstat(path)
    },
    realpath: async (path) => {
      read(path)
      return NODE_RECONCILE_FS.realpath(path)
    },
    mkdir: async (path) => {
      before('mkdir', path)
      await NODE_RECONCILE_FS.mkdir(path)
    },
    unlink: async (path) => {
      before('unlink', path)
      await NODE_RECONCILE_FS.unlink(path)
    },
    rename: async (from, to) => {
      before('rename', to)
      await NODE_RECONCILE_FS.rename(from, to)
    },
    open: async (path, flags) => {
      if (flags !== 'wx') {
        read(path)
        return NODE_RECONCILE_FS.open(path, flags)
      }
      before('create', path)
      const handle = await NODE_RECONCILE_FS.open(path, flags)
      return {
        ...handle,
        write: async (buffer, offset, length) => {
          before('write', path)
          return handle.write(buffer, offset, length)
        },
        sync: async () => {
          before('sync', path)
          await handle.sync()
        }
      }
    }
  }
}

const gone = (): Error => Object.assign(new Error('i/o error'), { code: 'EIO', syscall: 'write' })

describe('prepareDriveHere: a folder becomes a prepared drive (#1146)', () => {
  it('writes the policy, then the marker, then the drive’s own files, and the next start takes it as its drive', async () => {
    const root = stick()
    const put: string[] = []
    const result = await prepareDriveHere(
      input(root, true),
      watched((call, path) => void (call === 'rename' && put.push(basename(path))))
    )
    expect(nextStart(root)).toEqual(aPreparedDrive(root))

    expect(put.slice(0, 2)).toEqual(['policy.json', 'drive.json'])
    const now = contents(root)
    // The files the texts of the app and of the start files name, as this version ships them.
    for (const [onDrive, inRepo] of [
      ['Start HilbertRaum.cmd', 'launchers/Start HilbertRaum.cmd'],
      ['start-hilbertraum.sh', 'launchers/start-hilbertraum.sh'],
      ['READ ME FIRST.txt', 'launchers/READ ME FIRST.txt'],
      ['docs/troubleshooting.md', 'docs/troubleshooting.md'],
      ['LICENSE', 'LICENSE']
    ] as const) {
      expect(now[onDrive], onDrive).toBe(readFileSync(join(REPO_ROOT, inRepo), 'latin1'))
    }
    expect(Object.keys(now).filter((name) => name.startsWith('model-manifests/')).length).toBeGreaterThan(5)
    expect(Object.keys(now).filter((name) => name.endsWith('.tmp'))).toEqual([])
    // Its one line in the new drive's update log, with the same counts.
    expect(result).toMatchObject({ kind: 'done', replaced: [], files: { failed: 0, kept: 0, removed: 0 } })
    const written = (result as Extract<PrepareResult, { kind: 'done' }>).files!.written
    const log = now['updates/update.log']!.trim().split('\n')
    expect(log).toHaveLength(1)
    expect(log[0]).toMatch(new RegExp(`\\breconciled\\b.*version=${VERSION} written=${written} .*failed=0`))
  })

  it('leaves the user’s own files as they are, a workspace among them, and one that has the name of a drive file', async () => {
    const own = {
      'Holiday/a.jpg': 'picture',
      'READ ME FIRST.txt': 'my own notes',
      'workspace/hilbertraum.sqlite.enc': '\u0000\u0001secret',
      'workspace/documents/a.enc': 'x',
      'config/policy.json': JSON.stringify(buildPolicyJson()) // the app's own rules, written another way
    }
    const root = stick(own)
    expect(await prepareDriveHere(input(root, true))).toMatchObject({ kind: 'done', replaced: [], files: { kept: 1 } })
    expect(contents(root)).toMatchObject(own)
    expect(nextStart(root)).toEqual(aPreparedDrive(root))
  })

  // What a power cut or a pulled stick leaves of a file on a file system without a journal.
  const policy = `${JSON.stringify(buildPolicyJson(), null, 2)}\n`
  const marker = `${JSON.stringify(buildDriveJson({ createdAt: '2031-05-04T03:02:01.000Z' }), null, 2)}\n` // another day than the test's
  it.each<[string, Record<string, string>, string[]]>([
    ['an empty policy', { 'config/policy.json': '' }, ['policy.json']],
    ['a policy of zeros', { 'config/policy.json': '\u0000'.repeat(policy.length) }, ['policy.json']],
    ['half a policy, filled up with zeros', { 'config/policy.json': policy.slice(0, 80) + '\u0000'.repeat(40) }, ['policy.json']],
    ['half a marker', { 'config/policy.json': policy, 'config/drive.json': marker.slice(0, 40) }, ['drive.json']],
    [
      'half a marker that breaks off inside its date',
      { 'config/policy.json': policy, 'config/drive.json': marker.slice(0, marker.indexOf('created_at') + 20) },
      ['drive.json']
    ]
  ])('puts right what a broken write of its own left, and says so: %s', async (_name, left, replaced) => {
    const root = stick(left)
    expect(await prepareDriveHere(input(root))).toMatchObject({ kind: 'done', replaced })
    expect(nextStart(root)).toEqual(aPreparedDrive(root))
  })

  it.each<[string, Record<string, string>]>([
    ['another program’s policy', { 'config/policy.json': '{"rules":[]}' }],
    ['a policy that is no JSON', { 'config/policy.json': 'rules: none' }],
    ['a folder at the policy’s name', { 'config/policy.json/keep.txt': 'x' }],
    ['a file at the folder’s name', { config: 'x' }]
  ])('writes nothing at all where something of someone else’s stands: %s', async (_name, own) => {
    const root = stick(own)
    const before = contents(root)
    const result = await prepareDriveHere(input(root))
    expect(contents(root)).toEqual(before)
    expect(result).toEqual({ kind: 'taken' })
  })

  it.each(FOLDER_LINKS.filter(([, , here]) => here))('never writes through %s at `config`', async (_name, link) => {
    const root = stick()
    const elsewhere = realpathSync.native(tempRoot('place-elsewhere'))
    link(elsewhere, join(root, 'config'))
    expect(await prepareDriveHere(input(root))).toEqual({ kind: 'taken' })
    expect(readdirSync(elsewhere)).toEqual([])
  })
})

describe('prepareDriveHere: stopped at any of its writes (#1146)', () => {
  /** The calls of an undisturbed run that change something, in their order. */
  const undisturbed = async (): Promise<string[]> => {
    const calls: string[] = []
    const root = stick()
    await prepareDriveHere(
      input(root),
      watched((call, path) => void calls.push(`${call} ${basename(path).replace(/\.\d+\.[0-9a-f]{8}\.tmp$/, '.tmp')}`))
    )
    return calls
  }

  it('changes the drive in this order', async () => {
    expect(await undisturbed()).toEqual([
      'create .hilbertraum.tmp',
      'write .hilbertraum.tmp',
      'sync .hilbertraum.tmp',
      'unlink .hilbertraum.tmp',
      'mkdir config',
      'create policy.json.tmp',
      'write policy.json.tmp',
      'sync policy.json.tmp',
      'rename policy.json',
      'unlink policy.json.tmp',
      'create drive.json.tmp',
      'write drive.json.tmp',
      'sync drive.json.tmp',
      'rename drive.json',
      'unlink drive.json.tmp'
    ])
  })

  it.each([
    ['one call fails', false],
    ['the stick is gone from then on, for reads as well', true]
  ])('leaves either no prepared drive or a sound one, and the next try succeeds: %s', async (_name, staysAway) => {
    const calls = await undisturbed()
    const ends: string[] = []
    for (let at = 0; at < calls.length; at++) {
      const root = stick({ 'workspace/hilbertraum.sqlite.enc': 'mine' })
      let n = 0
      let away = false
      const result = await prepareDriveHere(
        input(root),
        watched(
          () => {
            const fails = n++ === at
            away ||= fails && staysAway
            if (fails || away) throw gone()
          },
          () => {
            if (away) throw gone()
          }
        )
      )
      const where = `stopped at "${calls[at]}"`
      const start = nextStart(root)
      if (start.prepared) expect(start, where).toEqual(aPreparedDrive(root))
      else expect(start.root, where).toBeUndefined()
      // The one stop where they can't: the stick went between the marker's rename and its read-back, so the marker can
      // neither be read nor taken away (known-limitations.md).
      const outOfReach = staysAway && calls[at] === 'unlink drive.json.tmp'
      expect(start.prepared, `${where}: the answer and the drive agree`).toBe(result.kind === 'done' || outOfReach)
      ends.push(result.kind === 'failed' ? result.step : result.kind)

      expect(await prepareDriveHere(input(root)), `${where}, then tried again`).toMatchObject({ kind: 'done' })
      expect(nextStart(root), `${where}, then tried again`).toEqual(aPreparedDrive(root))
      expect(contents(root), where).toMatchObject({ 'workspace/hilbertraum.sqlite.enc': 'mine' })
    }
    // The step the details name, by the call of the row above that failed. A removal that fails stops nothing by itself.
    const probe = ['probe', 'probe', 'probe', staysAway ? 'config' : 'done']
    const policy = ['policy', 'policy', 'policy', 'policy', staysAway ? 'policy-check' : 'done']
    const marker = ['marker', 'marker', 'marker', 'marker', staysAway ? 'marker-check' : 'done']
    expect(ends).toEqual([...probe, 'config', ...policy, ...marker])
  })

  it.each([
    ['policy.json', 'policy-check'],
    ['drive.json', 'marker-check']
  ])('leaves no prepared drive when a file can’t be read once it has its name (%s), and the next try succeeds', async (file, step) => {
    const root = stick()
    const unreadable = watched(
      () => undefined,
      (path) => {
        if (basename(path) === file && existsSync(path)) throw gone()
      }
    )
    expect(await prepareDriveHere(input(root), unreadable)).toMatchObject({ kind: 'failed', step })
    expect(nextStart(root)).toMatchObject({ root: undefined, prepared: false })
    expect(await prepareDriveHere(input(root))).toMatchObject({ kind: 'done' })
    expect(nextStart(root)).toEqual(aPreparedDrive(root))
  })

  it('reads a file back again when a scanner holds it for a moment', async () => {
    const held: Record<string, number> = { 'policy.json': 2, 'drive.json': 2 }
    const root = stick()
    const scanned = watched(
      () => undefined,
      (path) => {
        const file = basename(path)
        if (existsSync(path) && (held[file] ?? 0) > 0) {
          held[file]!--
          throw Object.assign(new Error('held'), { code: 'EPERM' })
        }
      }
    )
    expect(await prepareDriveHere(input(root), scanned)).toMatchObject({ kind: 'done' })
    expect(held).toEqual({ 'policy.json': 0, 'drive.json': 0 })
  })

  it('takes away no marker another account wrote in the meantime, when it can’t read that one back', async () => {
    const root = stick()
    const theirs = join(root, 'config', 'drive.json')
    let unreadable = false
    const result = await prepareDriveHere(
      input(root),
      watched(
        (call, path) => {
          if (!basename(path).startsWith('drive.json.')) return
          if (call === 'sync') writeFileSync(theirs, '{"theirs":true}')
          if (call === 'unlink') unreadable = true
        },
        (path) => {
          if (unreadable && path === theirs) throw gone()
        }
      )
    )
    expect(result).toMatchObject({ kind: 'failed', step: 'marker-check' })
    expect(readFileSync(theirs, 'utf8')).toBe('{"theirs":true}')
  })

  // On Windows a virus scanner often still holds a file that was made a moment ago.
  it('takes its own work files away again when a write fails, also when a scanner holds them for a moment', async () => {
    const root = stick()
    let held = 2
    await prepareDriveHere(
      input(root),
      watched((call, path) => {
        if (!basename(path).startsWith('drive.json')) return
        if (call === 'sync') throw gone()
        if (call === 'unlink' && held-- > 0) throw Object.assign(new Error('held'), { code: 'EPERM' })
      })
    )
    expect(Object.keys(contents(root)).sort()).toEqual([APP_FILE, 'config/policy.json'].sort())
  })

  it('believes no file it can’t read back: a policy the drive did not keep never gets its marker', async () => {
    const root = stick()
    const kept: ReconcileFileSystem = {
      ...NODE_RECONCILE_FS,
      rename: async (from, to) => {
        await NODE_RECONCILE_FS.rename(from, to)
        writeFileSync(to, '') // a stick that reports a write it did not make
      }
    }
    expect(await prepareDriveHere(input(root), kept)).toMatchObject({ kind: 'failed', step: 'policy-check' })
    expect(nextStart(root)).toMatchObject({ root: undefined, prepared: false })
  })

  it('counts a drive file it can’t write after the marker, and the drive stays set up', async () => {
    const root = stick()
    const result = await prepareDriveHere(
      input(root, true),
      watched((call, path) => {
        if (call === 'rename' && basename(path) === 'user-guide.md') throw gone()
      })
    )
    expect(result).toMatchObject({ kind: 'done', files: { failed: 1 } })
    expect(contents(root)['updates/update.log']).toContain('failed=1')
    expect(nextStart(root)).toEqual(aPreparedDrive(root))
  })

  it('says it is done when the app’s own files can’t be read at all', async () => {
    const root = stick()
    expect(await prepareDriveHere({ ...input(root, true), resourcesPath: join(root, 'nothing here') })).toMatchObject({ kind: 'done' })
    expect(nextStart(root)).toEqual(aPreparedDrive(root))
  })
})

describe('the drive answer, from the press to the end of the app (#1146)', () => {
  interface World {
    root: string
    onComputer: ResolvedPaths
    service: PlaceQuestionService
  }
  /** A start of the app file on the stick with no workspace on the computer, up to the folders the start makes there. */
  function started(files: Record<string, string> = {}, host: PlaceQuestionHost = {}, before?: (onComputer: ResolvedPaths) => void): World {
    const root = stick(files)
    const onComputer = resolvePaths({ fallbackRoot: join(tempRoot('place-computer'), 'HilbertRaum') })
    before?.(onComputer)
    const file = join(root, APP_FILE)
    const service = createPlaceQuestion(
      {
        packaged: true,
        platform: HERE,
        env: HERE === 'win32' ? { PORTABLE_EXECUTABLE_FILE: file } : { APPIMAGE: file },
        appVersion: VERSION,
        dataPlace: { place: 'computer', startedFrom: root, startedFromOtherDrive: true },
        paths: onComputer,
        home: tempRoot('place-home'),
        temp: tempRoot('place-temp'),
        knownFolder: () => join(onComputer.rootPath, 'known'),
        resourcesPath: resources,
        bundledManifestsDir: () => join(resources, 'model-manifests')
      },
      { switchedOn: { [HERE]: true }, ...host }
    )
    ensureWorkspaceDirs(onComputer)
    documentsDir(onComputer.workspacePath) // the start makes it with the documents' calls
    return { root, onComputer, service: service! }
  }

  it('sets the drive up, asks nothing more in this run, and leaves nothing on the computer', async () => {
    const { root, onComputer, service } = started()
    expect(await service.ask()).toMatchObject({ kind: 'ask', folder: root, drive: { offered: true } })
    expect(await service.setUpDrive()).toEqual({ kind: 'done' })
    expect(await service.ask()).toEqual({ kind: 'done' })
    expect(nextStart(root)).toEqual(aPreparedDrive(root))
    service.tidyUp()
    expect(readdirSync(onComputer.rootPath)).toEqual([])
  })

  it('answers two presses with one run', async () => {
    let policies = 0
    const { service } = started({}, { fs: watched((call, path) => void (call === 'rename' && basename(path) === 'policy.json' && policies++)) })
    expect(await Promise.all([service.setUpDrive(), service.setUpDrive()])).toEqual([{ kind: 'done' }, { kind: 'done' }])
    expect(policies).toBe(1)
  })

  it.each<[string, (root: string) => void]>([
    ['a second app file', (root) => writeFileSync(join(root, APP_FILE.replace(VERSION, '0.1.0')), 'app')],
    [
      'a folder of the user’s own with a name of HilbertRaum’s',
      (root) => {
        mkdirSync(join(root, 'models'))
        writeFileSync(join(root, 'models', 'ship.stl'), 'x')
      }
    ]
  ])('writes nothing when the folder has changed since the card was shown (%s), and the new card says why', async (_name, change) => {
    const { root, service } = started()
    await service.ask()
    change(root)
    const before = contents(root)
    expect(await service.setUpDrive()).toEqual({ kind: 'changed' })
    expect(contents(root)).toEqual(before)
    expect(await service.ask()).toMatchObject({ kind: 'ask', drive: { offered: false, because: 'folder' } })
  })

  it('fails with the step and the code, and no path, while the stick is pulled; back in the port the next press succeeds', async () => {
    let pulled = false
    const fs = watched(() => {
      if (pulled) throw gone()
    })
    const { root, service } = started({}, { fs })
    await service.ask()
    pulled = true
    const failed = await service.setUpDrive()
    expect(failed).toMatchObject({ kind: 'failed', reason: 'other' })
    const { details } = failed as Extract<typeof failed, { kind: 'failed' }>
    expect(details).toContain(`HilbertRaum ${VERSION}: the drive could not be set up`)
    expect(details).toContain('step: probe')
    expect(details).toContain('code: EIO')
    expect(details).not.toContain(basename(root))
    pulled = false
    expect(await service.setUpDrive()).toEqual({ kind: 'done' })
    expect(nextStart(root)).toEqual(aPreparedDrive(root))
  })

  it('names the files it had to replace in the details', async () => {
    const fs = watched((call, path) => {
      if (call === 'create' && basename(path).startsWith('drive.json')) throw gone()
    })
    const { service } = started({ 'config/policy.json': '' }, { fs })
    expect((await service.setUpDrive()) as object).toMatchObject({ details: expect.stringContaining('damaged files replaced: policy.json') })
  })

  it('says that the folder can’t be written to when the system refuses it', async () => {
    const { root, service } = started()
    const undo = denyNewFolders(root)
    try {
      const failed = await service.setUpDrive()
      expect(failed).toMatchObject({ kind: 'failed', reason: 'not_writable' })
    } finally {
      undo()
    }
    expect(existsSync(join(root, 'config'))).toBe(false)
  })

  // The card then says "Try again, or choose this computer", so both must be true: with the marker left on the drive, the
  // next start would use the drive and not open the workspace the person made on the computer.
  it('leaves both answers open when the marker can’t be read back', async () => {
    let refuse = true
    const fs = watched(
      () => undefined,
      (path) => {
        if (refuse && basename(path) === 'drive.json' && existsSync(path)) throw gone()
      }
    )
    const { root, service } = started({}, { fs })
    expect(await service.setUpDrive()).toMatchObject({ kind: 'failed', details: expect.stringContaining('step: marker-check') })
    refuse = false
    expect(nextStart(root)).toMatchObject({ root: undefined, prepared: false })
    expect(await service.ask()).toMatchObject({ kind: 'ask', drive: { offered: true } })
    expect(await service.setUpDrive()).toEqual({ kind: 'done' })
    expect(nextStart(root)).toEqual(aPreparedDrive(root))
  })

  // Nothing can take the marker away then: the drive is set up, but the files the app copies come after the marker.
  it('goes on where it stopped when the stick was pulled before the marker could be read back', async () => {
    let pulled = false
    const fs = watched(
      (call, path) => {
        if (call === 'unlink' && basename(path).startsWith('drive.json.')) pulled = true
        if (pulled) throw gone()
      },
      () => {
        if (pulled) throw gone()
      }
    )
    const { root, service } = started({}, { fs })
    expect(await service.setUpDrive()).toMatchObject({ kind: 'failed', details: expect.stringContaining('step: marker-check') })
    expect(nextStart(root)).toEqual(aPreparedDrive(root))
    expect(readdirSync(root)).not.toContain('READ ME FIRST.txt')
    pulled = false
    expect(await service.setUpDrive()).toEqual({ kind: 'done' })
    expect(readdirSync(root)).toContain('READ ME FIRST.txt')
  })

  describe('the folders this start made on the computer', () => {
    const left = ({ onComputer }: World): string[] => readdirSync(onComputer.rootPath).sort()

    it('go at the end of the app when the window was closed at the question', async () => {
      const world = started()
      await world.service.ask()
      world.service.tidyUp()
      expect(left(world)).toEqual([])
    })

    it('stay when one of them holds something, and never with its content', async () => {
      const world = started()
      await world.service.ask()
      writeFileSync(join(world.onComputer.logsPath, 'app.log'), 'x')
      world.service.tidyUp()
      expect(left(world)).toEqual(['logs'])
      expect(readFileSync(join(world.onComputer.logsPath, 'app.log'), 'utf8')).toBe('x')
    })

    it('stay when they were there before this start, empty or not', async () => {
      const world = started({}, {}, (onComputer) => mkdirSync(onComputer.modelsPath, { recursive: true }))
      await world.service.ask()
      world.service.tidyUp()
      expect(left(world)).toEqual(['models'])
    })

    it.each(['config/workspace.json', 'workspace/hilbertraum.sqlite.enc', 'workspace/hilbertraum.sqlite'])(
      'all stay once a workspace is there (%s)',
      async (file) => {
        const world = started()
        await world.service.ask()
        writeFileSync(join(world.onComputer.rootPath, file), 'x')
        world.service.tidyUp()
        expect(left(world)).toEqual(['config', 'logs', 'models', 'workspace'])
      }
    )

    it('stay on a start that asked nothing', () => {
      const world = started()
      world.service.tidyUp()
      expect(left(world)).toEqual(['config', 'logs', 'models', 'workspace'])
    })
  })
})
