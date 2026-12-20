import { afterEach, describe, expect, it } from 'vitest'
import { lstatSync, mkdirSync, readdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { createMacCachePrune, type MacCachePruneEnv } from '../../src/main/services/updates/mac-cache-prune'
import { NODE_RECONCILE_FS, type ReconcileFileSystem } from '../../src/main/services/updates/reconcile'
import { formatRegisteredLine, type UpdateLogField } from '../../src/main/services/updates/update-log'
import { tempRoot } from '../helpers/db-fixtures'

// App-update T8.6 (W-31, #849, #887; docs/app-updates.md §6.9 "The macOS cache prune: where and when", "… which
// entries", "What it logs"; owner 2026-12-17, B1): step (5b) of the post-update hook, built by mac-cache-prune.ts, run
// here on a scratch HOME on the real file system, on every system (the step is the hook's on macOS only, and its rules
// read names, `lstat` kinds and `process.kill(<pid>, 0)` answers, which every system gives). The cache folder is laid
// out as the drive's `Start HilbertRaum.command` leaves it (`:334-354`): one folder per zip name, an unpack in progress
// as `<folder name>.partial.<pid>`, and a copy that lost the publish race nested as `<folder>/<folder name>.partial.<pid>`.
//
// What the composition root hands the step (update-service-deps.ts, the brief's item 6) stands in here as the
// dependency it is: HOME, `process.execPath`, `process.pid`, `process.kill` and node:fs. `kill` answers by pid as the
// row says (a pid that is gone throws ESRCH; another user's process EPERM; a live one returns), and the last describe
// runs the real `process.kill`. The hook's own gate (darwin only, after (3) and (5a), before (6), a step that fails holds
// nothing) is updates-post-update.test.ts's; the wiring with this process's own parts update-service-deps.test.ts's; the
// line's golden vector p15 update-log.test.ts's.
//
// Links: a link to a folder is made as a junction, which every system lets a test make (a symbolic link on macOS and
// Linux, an NTFS junction on Windows, which lstat reads as a link there too), so no row needs the Windows symlink
// privilege and none is skipped for it.

const RUNNING = '1.1.0'
/** The step's own pid (`process.pid` in the app): the name an (a) folder is renamed to carries it. */
const PID = 51_001

const cacheName = (w: string): string => `HilbertRaum-${w}-mac-arm64.app`
const partialName = (w: string, pid: number | string): string => `${cacheName(w)}.partial.${pid}`

interface World {
  readonly dir: string
  readonly home: string
  /** `<home>/Library/Caches/HilbertRaum`. */
  readonly cache: string
  /** The drive's `updates/`. */
  readonly updatesDir: string
  /** A real file outside the cache: the running executable unless a row says otherwise. */
  readonly exec: string
}

function world(label: string): World {
  const dir = tempRoot(`mac-cache-prune-${label}`)
  const home = join(dir, 'home')
  const cache = join(home, 'Library', 'Caches', 'HilbertRaum')
  mkdirSync(cache, { recursive: true })
  const updatesDir = join(dir, 'drive', 'updates')
  mkdirSync(updatesDir, { recursive: true })
  const exec = join(dir, 'running', 'HilbertRaum.app', 'Contents', 'MacOS', 'HilbertRaum')
  mkdirSync(dirname(exec), { recursive: true })
  writeFileSync(exec, 'the running app')
  return { dir, home, cache, updatesDir, exec }
}

/** An unpacked app as the start file leaves one: `<folder>/HilbertRaum.app/Contents/{Info.plist, MacOS/HilbertRaum}`. */
function unpacked(folder: string): string {
  mkdirSync(join(folder, 'HilbertRaum.app', 'Contents', 'MacOS'), { recursive: true })
  writeFileSync(join(folder, 'HilbertRaum.app', 'Contents', 'Info.plist'), 'plist')
  writeFileSync(join(folder, 'HilbertRaum.app', 'Contents', 'MacOS', 'HilbertRaum'), 'app')
  return folder
}

/** A link to a folder at `path` (see the header: a junction on Windows). */
const linkTo = (target: string, path: string): void => symlinkSync(target, path, 'junction')

/** A real folder outside the cache with one file in it, for a link to name. */
function outsideFolder(w: World, name: string): string {
  const folder = join(w.dir, 'outside', name)
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'keep.txt'), 'not the cache\u{2019}s')
  return folder
}

/** `updates/previous/` holding files of these names. */
function previousHolds(w: World, ...names: string[]): void {
  mkdirSync(join(w.updatesDir, 'previous'), { recursive: true })
  for (const name of names) writeFileSync(join(w.updatesDir, 'previous', name), 'an app of the version before')
}

/** Every entry under `dir` as `<path> <kind>`, sorted; links by lstat, never followed. */
function tree(dir: string): string[] {
  const out: string[] = []
  const walk = (at: string, rel: string): void => {
    for (const name of readdirSync(at)) {
      const path = join(at, name)
      const r = rel === '' ? name : `${rel}/${name}`
      const info = lstatSync(path)
      if (info.isSymbolicLink()) out.push(`${r} link`)
      else if (info.isDirectory()) {
        out.push(`${r}/`)
        walk(path, r)
      } else out.push(`${r} file`)
    }
  }
  walk(dir, '')
  return out.sort()
}

type Answer = 'ESRCH' | 'EPERM' | 'alive' | 'EINVAL' | 'ERR_INVALID_ARG_TYPE' | 'no code'

/** `process.kill(pid, 0)` as a row needs it: the answer for each pid (`fallback` for the rest), every call recorded. */
function killer(answers: Record<number, Answer> = {}, fallback: Answer = 'alive') {
  const calls: Array<[number, number]> = []
  const kill: MacCachePruneEnv['kill'] = (pid, signal) => {
    calls.push([pid, signal])
    const answer = answers[pid] ?? fallback
    if (answer === 'alive') return true
    if (answer === 'no code') throw new Error('a throw with no code')
    throw Object.assign(new Error(answer), { code: answer })
  }
  return { kill, calls }
}

interface Fault {
  readonly op: 'lstat' | 'readdir' | 'realpath' | 'rename' | 'rmdir' | 'unlink'
  /** The path as `place` names it. */
  readonly at: string
  readonly code: string
}

/** Where a path lies, for faults and the op record: `cache:<rel>`, `updates:<rel>`, or `other`. */
function place(w: World, path: string): string {
  for (const [label, root] of [
    ['cache', w.cache],
    ['updates', w.updatesDir]
  ] as const) {
    const rel = relative(root, path)
    if (rel === '') return `${label}:`
    if (!rel.startsWith('..') && !rel.startsWith(sep) && !/^[A-Za-z]:/.test(rel)) return `${label}:${rel.split(sep).join('/')}`
  }
  return 'other'
}

/** node:fs as the composition root hands it, with a row's faults, and each change (rename, rmdir, unlink) recorded. */
function faultyFs(w: World, faults: readonly Fault[] = [], ops: string[] = []): ReconcileFileSystem {
  const check = (op: Fault['op'], path: string): void => {
    const f = faults.find((x) => x.op === op && x.at === place(w, path))
    if (f !== undefined) throw Object.assign(new Error(`${f.code}: ${op}`), { code: f.code, syscall: op })
  }
  return {
    ...NODE_RECONCILE_FS,
    lstat: async (path) => {
      check('lstat', path)
      return NODE_RECONCILE_FS.lstat(path)
    },
    readdir: async (path) => {
      check('readdir', path)
      return NODE_RECONCILE_FS.readdir(path)
    },
    realpath: async (path) => {
      check('realpath', path)
      return NODE_RECONCILE_FS.realpath(path)
    },
    rename: async (from, to) => {
      ops.push(`rename ${place(w, from)} -> ${place(w, to)}`)
      check('rename', from)
      return NODE_RECONCILE_FS.rename(from, to)
    },
    rmdir: async (path) => {
      ops.push(`rmdir ${place(w, path)}`)
      check('rmdir', path)
      return NODE_RECONCILE_FS.rmdir(path)
    },
    unlink: async (path) => {
      ops.push(`unlink ${place(w, path)}`)
      check('unlink', path)
      return NODE_RECONCILE_FS.unlink(path)
    }
  }
}

interface RunOptions {
  /** HOME as the step reads it; the world's own unless the key is given (`undefined`: unset). */
  readonly home?: string | undefined
  readonly execPath?: string
  readonly pid?: number
  readonly kill?: MacCachePruneEnv['kill']
  readonly fs?: ReconcileFileSystem
  readonly running?: string
}

/** One run of the step on the world, as the hook runs it: the `update.log` fields it hands `run.log`, one entry a line. */
async function prune(w: World, o: RunOptions = {}): Promise<Array<{ event: string; fields: UpdateLogField[] }>> {
  const lines: Array<{ event: string; fields: UpdateLogField[] }> = []
  const step = createMacCachePrune({
    home: () => ('home' in o ? o.home : w.home),
    execPath: o.execPath ?? w.exec,
    pid: o.pid ?? PID,
    kill: o.kill ?? killer().kill,
    fs: o.fs ?? NODE_RECONCILE_FS
  })
  await step({ updatesDir: w.updatesDir, runningVersion: o.running ?? RUNNING, log: (event, fields) => lines.push({ event, fields: [...fields] }) })
  return lines
}

/** The line's text without its frame: `cache-pruned caches=<n> partials=<n> kept=<n>`. */
const texts = (lines: Array<{ event: string; fields: UpdateLogField[] }>): string[] =>
  lines.map(({ event, fields }) => [event, ...fields.map(([key, value]) => `${key}=${value}`)].join(' '))
const pruned = (caches: number, partials: number, kept: number): string[] => [`cache-pruned caches=${caches} partials=${partials} kept=${kept}`]

describe('the macOS cache prune: which entries (record §6.9 "The macOS cache prune: which entries")', () => {
  // (a): each condition alone, on one folder of the cache. Removed: the folder and the partial it was renamed to are
  // gone, and the line counts one cache; stays: the cache as it was, and no line.
  it.each<[string, string, (w: World) => RunOptions, 'removed' | 'stays']>([
    ['a valid version below the running one', '1.0.0', () => ({}), 'removed'],
    ['a pre-release of the running version is below it (F-4\u{2019}s order)', '1.1.0-rc.1', () => ({}), 'removed'],
    ['build metadata takes no part in the order: 1.1.0+mac is not below 1.1.0', '1.1.0+mac', () => ({}), 'stays'],
    ['the running version', RUNNING, () => ({}), 'stays'],
    ['a newer version', '1.2.0', () => ({}), 'stays'],
    ['the version of the app updates/previous/ holds (the "Go back" target)', '1.0.0', (w) => (previousHolds(w, 'HilbertRaum-1.0.0-mac-arm64.app.zip'), {}), 'stays'],
    [
      'a live partial of its own name nested in it (EPERM: another user\u{2019}s process)',
      '1.0.0',
      (w) => {
        mkdirSync(join(w.cache, cacheName('1.0.0'), partialName('1.0.0', 4242)))
        return { kill: killer({ 4242: 'EPERM' }).kill }
      },
      'stays'
    ],
    [
      'the real path of the running executable lies inside it',
      '1.0.0',
      (w) => ({ execPath: join(w.cache, cacheName('1.0.0'), 'HilbertRaum.app', 'Contents', 'MacOS', 'HilbertRaum') }),
      'stays'
    ]
  ])('(a) %s: %s', async (_label, version, setup, end) => {
    const w = world('a')
    unpacked(join(w.cache, cacheName(version)))
    const options = setup(w)
    const before = tree(w.cache)
    const lines = await prune(w, options)
    if (end === 'removed') {
      expect(tree(w.cache)).toEqual([])
      expect(texts(lines)).toEqual(pruned(1, 0, 0))
    } else {
      expect(tree(w.cache)).toEqual(before)
      expect(texts(lines)).toEqual([])
    }
  })

  it('(a) the real path decides: an executable reached through a link outside the cache whose real path lies inside the folder keeps it', async () => {
    const w = world('a-exec-link')
    const folder = unpacked(join(w.cache, cacheName('1.0.0')))
    const through = join(w.dir, 'translocated')
    linkTo(folder, through)
    const before = tree(w.cache)
    const lines = await prune(w, { execPath: join(through, 'HilbertRaum.app', 'Contents', 'MacOS', 'HilbertRaum') })
    expect(tree(w.cache)).toEqual(before)
    expect(texts(lines)).toEqual([])
  })

  // (b): `<pid>` 1 to 10 digits not starting with 0; kill is asked only for a name in that grammar, with signal 0.
  it.each<[string, boolean]>([
    ['1', true],
    ['1234567890', true],
    ['2147483647', true],
    ['12345678901', false],
    ['0', false],
    ['0123', false],
    ['12a', false],
    ['-1', false],
    ['1.5', false],
    ['+1', false]
  ])('(b) a dead partial whose pid is %j: removed %s', async (pid, grammatical) => {
    const w = world('b-grammar')
    unpacked(join(w.cache, partialName('1.0.0', pid)))
    const before = tree(w.cache)
    const k = killer({}, 'ESRCH')
    const lines = await prune(w, { kill: k.kill })
    if (grammatical) {
      expect(tree(w.cache)).toEqual([])
      expect(k.calls).toEqual([[Number(pid), 0]])
      expect(texts(lines)).toEqual(pruned(0, 1, 0))
    } else {
      expect(tree(w.cache)).toEqual(before)
      expect(k.calls).toEqual([])
      expect(texts(lines)).toEqual([])
    }
  })

  // (b) only for ESRCH; (c) every other answer, EPERM (another user's process) included, is a live process.
  it.each<[Answer, boolean]>([
    ['ESRCH', true],
    ['EPERM', false],
    ['alive', false],
    ['EINVAL', false],
    ['ERR_INVALID_ARG_TYPE', false],
    ['no code', false]
  ])('(b)/(c) a partial whose kill(pid, 0) answers %s: removed %s', async (answer, removed) => {
    const w = world('b-answer')
    unpacked(join(w.cache, partialName('1.0.0', 777)))
    const before = tree(w.cache)
    const lines = await prune(w, { kill: killer({ 777: answer }).kill })
    expect(tree(w.cache)).toEqual(removed ? [] : before)
    expect(texts(lines)).toEqual(removed ? pruned(0, 1, 0) : [])
  })

  // (b) `<w>` as in (a), and a real folder by lstat: a dead partial of any other version, and anything but a real
  // folder at a partial's name, stays.
  it.each<[string, (w: World) => void]>([
    ['the running version\u{2019}s (its own start file sweeps it)', (w) => unpacked(join(w.cache, partialName(RUNNING, 5)))],
    ['a newer version\u{2019}s', (w) => unpacked(join(w.cache, partialName('1.2.0', 5)))],
    ['the "Go back" target\u{2019}s version', (w) => (previousHolds(w, 'HilbertRaum-1.0.0-mac-arm64.app.zip'), unpacked(join(w.cache, partialName('1.0.0', 5))))],
    ['a name whose <w> is no version', (w) => unpacked(join(w.cache, partialName('01.0.0', 5)))],
    ['a file at a partial\u{2019}s name', (w) => writeFileSync(join(w.cache, partialName('1.0.0', 5)), 'x')],
    ['a link at a partial\u{2019}s name (what it names stays too)', (w) => linkTo(unpacked(outsideFolder(w, 'named-by-a-partial-link')), join(w.cache, partialName('1.0.0', 5)))]
  ])('(b) a dead partial stays when it is %s', async (_label, setup) => {
    const w = world('b-stays')
    setup(w)
    const before = tree(w.dir)
    const lines = await prune(w, { kill: killer({}, 'ESRCH').kill })
    expect(tree(w.dir)).toEqual(before)
    expect(texts(lines)).toEqual([])
  })

  it('(c) a live partial of an older version at the top is never touched; a dead one beside it is removed', async () => {
    const w = world('c-top')
    unpacked(join(w.cache, partialName('1.0.0', 300)))
    unpacked(join(w.cache, partialName('1.0.0', 301)))
    const lines = await prune(w, { kill: killer({ 300: 'EPERM', 301: 'ESRCH' }).kill })
    expect(tree(join(w.cache, partialName('1.0.0', 300)))).toEqual(['HilbertRaum.app/', 'HilbertRaum.app/Contents/', 'HilbertRaum.app/Contents/Info.plist file', 'HilbertRaum.app/Contents/MacOS/', 'HilbertRaum.app/Contents/MacOS/HilbertRaum file'])
    expect(readdirSync(w.cache)).toEqual([partialName('1.0.0', 300)])
    expect(texts(lines)).toEqual(pruned(0, 1, 0))
  })

  // (c) nested: only the start file's own nested form (`<folder>/<folder name>.partial.<pid>`) holds an (a) folder, and
  // only while its pid answers other than ESRCH, whatever stands at that name.
  it.each<[string, 'removed' | 'stays', (folder: string) => void, Record<number, Answer>]>([
    ['a dead nested partial (removed with the folder)', 'removed', (f) => unpacked(join(f, partialName('1.0.0', 61))), { 61: 'ESRCH' }],
    ['a live nested partial', 'stays', (f) => unpacked(join(f, partialName('1.0.0', 62))), { 62: 'EPERM' }],
    ['a live nested partial that is a file', 'stays', (f) => writeFileSync(join(f, partialName('1.0.0', 63)), 'x'), { 63: 'alive' }],
    ['a nested name whose pid is no pid', 'removed', (f) => unpacked(join(f, partialName('1.0.0', '0123'))), {}],
    ['a live partial of another version nested in it (not the start file\u{2019}s form)', 'removed', (f) => unpacked(join(f, partialName('0.9.0', 64))), { 64: 'EPERM' }]
  ])('(c) an older version\u{2019}s folder holding %s: %s', async (_label, end, setup, answers) => {
    const w = world('c-nested')
    const folder = unpacked(join(w.cache, cacheName('1.0.0')))
    setup(folder)
    const before = tree(w.cache)
    const lines = await prune(w, { kill: killer(answers).kill })
    expect(tree(w.cache)).toEqual(end === 'removed' ? [] : before)
    expect(texts(lines)).toEqual(end === 'removed' ? pruned(1, 0, 0) : [])
  })

  it('everything else stays: the running and a newer version, any other name (letter case included), a file, a link', async () => {
    const w = world('stays')
    unpacked(join(w.cache, cacheName('1.0.0'))) // the one (a) folder: the run did run
    unpacked(join(w.cache, cacheName(RUNNING)))
    unpacked(join(w.cache, partialName(RUNNING, 11)))
    unpacked(join(w.cache, cacheName('1.2.0')))
    unpacked(join(w.cache, partialName('1.2.0', 12)))
    unpacked(join(w.cache, 'Other.app'))
    unpacked(join(w.cache, 'HilbertRaum-0.9.0-mac-x64.app'))
    unpacked(join(w.cache, cacheName('01.0.0')))
    unpacked(join(w.cache, 'HilbertRaum--mac-arm64.app'))
    writeFileSync(join(w.cache, cacheName('0.9.0')), 'a file at an (a) name')
    linkTo(unpacked(outsideFolder(w, 'named-by-a-cache-link')), join(w.cache, cacheName('0.8.0')))
    unpacked(join(w.cache, 'hilbertraum-0.7.0-mac-arm64.app'))
    unpacked(join(w.cache, 'HilbertRaum-0.6.0-MAC-ARM64.app'))
    unpacked(join(w.cache, 'HilbertRaum-0.5.0-mac-arm64.APP'))
    unpacked(join(w.cache, 'HilbertRaum-0.4.0-mac-arm64.app.PARTIAL.13'))
    writeFileSync(join(w.cache, 'HilbertRaum-0.3.0-mac-arm64.app.zip'), 'a zip')
    writeFileSync(join(w.cache, '.DS_Store'), 'x')
    const others = tree(w.dir).filter((entry) => !entry.startsWith(`home/Library/Caches/HilbertRaum/${cacheName('1.0.0')}`))
    const lines = await prune(w, { kill: killer({}, 'ESRCH').kill })
    expect(tree(w.dir)).toEqual(others)
    expect(texts(lines)).toEqual(pruned(1, 0, 0))
  })

  it('a link inside an (a) folder is removed by its name and never entered: what it names stays', async () => {
    const w = world('link-inside')
    const folder = unpacked(join(w.cache, cacheName('1.0.0')))
    linkTo(outsideFolder(w, 'top-link-target'), join(folder, 'linked'))
    mkdirSync(join(folder, 'HilbertRaum.app', 'Contents', 'Frameworks'))
    linkTo(outsideFolder(w, 'deep-link-target'), join(folder, 'HilbertRaum.app', 'Contents', 'Frameworks', 'Current'))
    const outside = tree(join(w.dir, 'outside'))
    const lines = await prune(w)
    expect(tree(w.cache)).toEqual([])
    expect(tree(join(w.dir, 'outside'))).toEqual(outside)
    expect(outside).toContain('top-link-target/keep.txt file')
    expect(texts(lines)).toEqual(pruned(1, 0, 0))
  })

  it('an (a) folder is first renamed to <name>.partial.<process.pid> (one rename), then removed under that name', async () => {
    const w = world('rename-first')
    unpacked(join(w.cache, cacheName('1.0.0')))
    const ops: string[] = []
    const lines = await prune(w, { fs: faultyFs(w, [], ops) })
    const from = `cache:${cacheName('1.0.0')}`
    const to = `cache:${partialName('1.0.0', PID)}`
    expect(ops[0]).toBe(`rename ${from} -> ${to}`)
    expect(ops.filter((op) => op.startsWith('rename '))).toHaveLength(1)
    expect(ops.slice(1).every((op) => op === `rmdir ${to}` || op.startsWith(`rmdir ${to}/`) || op.startsWith(`unlink ${to}/`))).toBe(true)
    expect(ops.at(-1)).toBe(`rmdir ${to}`)
    expect(tree(w.cache)).toEqual([])
    expect(texts(lines)).toEqual(pruned(1, 0, 0))
  })

  it('a removal cut short after the rename leaves a partial of this process (kept), untouched while it lives, swept by (b) at the next start', async () => {
    const w = world('cut')
    unpacked(join(w.cache, cacheName('1.0.0')))
    const left = partialName('1.0.0', PID)
    const cut = faultyFs(w, [{ op: 'rmdir', at: `cache:${left}`, code: 'ENOTEMPTY' }])
    expect(texts(await prune(w, { fs: cut }))).toEqual(pruned(0, 0, 1))
    expect(readdirSync(w.cache)).toEqual([left])
    // The same process again (its pid alive): the partial is (c), never touched, and no line.
    expect(texts(await prune(w, { kill: killer({ [PID]: 'alive' }).kill }))).toEqual([])
    expect(readdirSync(w.cache)).toEqual([left])
    // The next start of the app: another pid, and this one gone.
    expect(texts(await prune(w, { pid: PID + 1, kill: killer({ [PID]: 'ESRCH' }).kill }))).toEqual(pruned(0, 1, 0))
    expect(tree(w.cache)).toEqual([])
  })

  // A failure before the rename leaves the folder at its name; each counts as kept and is tried again at the next start.
  it.each<[string, (w: World, ops: string[]) => RunOptions, number]>([
    ['its rename fails: kept, the folder at its name as it was', (w, ops) => ({ fs: faultyFs(w, [{ op: 'rename', at: `cache:${cacheName('1.0.0')}`, code: 'EACCES' }], ops) }), 1],
    [
      'an entry stands at the name it would be renamed to: kept, no rename, both as they were',
      (w, ops) => (mkdirSync(join(w.cache, partialName('1.0.0', PID))), { fs: faultyFs(w, [], ops) }),
      0
    ],
    ['the listing of its entries fails: kept, as it was', (w, ops) => ({ fs: faultyFs(w, [{ op: 'readdir', at: `cache:${cacheName('1.0.0')}`, code: 'EACCES' }], ops) }), 0]
  ])('(a) %s', async (_label, setup, renames) => {
    const w = world('a-kept')
    unpacked(join(w.cache, cacheName('1.0.0')))
    const ops: string[] = []
    const options = setup(w, ops)
    const before = tree(w.cache)
    const lines = await prune(w, { ...options, kill: killer({ [PID]: 'alive' }).kill })
    expect(tree(w.cache)).toEqual(before)
    expect(ops.filter((op) => op.startsWith('rename '))).toHaveLength(renames)
    expect(ops.filter((op) => !op.startsWith('rename '))).toEqual([])
    expect(texts(lines)).toEqual(pruned(0, 0, 1))
  })

  it('(b) a dead partial whose removal fails: kept, and tried again at the next start', async () => {
    const w = world('b-kept')
    unpacked(join(w.cache, partialName('1.0.0', 88)))
    const kill = killer({ 88: 'ESRCH' }).kill
    const fails = faultyFs(w, [{ op: 'unlink', at: `cache:${partialName('1.0.0', 88)}/HilbertRaum.app/Contents/Info.plist`, code: 'EACCES' }])
    expect(texts(await prune(w, { kill, fs: fails }))).toEqual(pruned(0, 0, 1))
    expect(readdirSync(w.cache)).toEqual([partialName('1.0.0', 88)])
    expect(texts(await prune(w, { kill }))).toEqual(pruned(0, 1, 0))
    expect(tree(w.cache)).toEqual([])
  })

  it('the counts: caches the (a) folders removed, partials the dead partials removed, kept every (a) or (b) entry that failed; one line in the registered form', async () => {
    const w = world('counts')
    for (const w0 of ['0.8.0', '0.9.0', '1.0.0']) unpacked(join(w.cache, cacheName(w0)))
    for (const pid of [71, 72]) unpacked(join(w.cache, partialName('1.0.0', pid)))
    unpacked(join(w.cache, partialName('1.0.0', 73))) // live: counts nowhere
    unpacked(join(w.cache, cacheName(RUNNING))) // stays: counts nowhere
    const fs = faultyFs(w, [
      { op: 'rename', at: `cache:${cacheName('0.8.0')}`, code: 'EACCES' },
      { op: 'rmdir', at: `cache:${partialName('1.0.0', 72)}`, code: 'EBUSY' }
    ])
    const lines = await prune(w, { fs, kill: killer({ 71: 'ESRCH', 72: 'ESRCH', 73: 'EPERM' }).kill })
    expect(texts(lines)).toEqual(pruned(2, 1, 2))
    expect(readdirSync(w.cache).sort()).toEqual([cacheName('0.8.0'), partialName('1.0.0', 72), partialName('1.0.0', 73), cacheName(RUNNING)].sort())
    // The fields as the hook's appender writes them: every key registered, in the schema's order (an unregistered key
    // would be dropped from the line without a word).
    const at = { platform: 'darwin' as const, now: new Date('2026-12-19T10:00:00.250Z') }
    expect(formatRegisteredLine('cache-pruned', lines[0]!.fields, at)).toBe('r1-app darwin cache-pruned caches=2 partials=1 kept=2 t=2026-12-19T10:00:00Z')
  })

  it('no line when nothing was removed or kept, though the cache holds what the rules leave alone', async () => {
    const w = world('no-line')
    unpacked(join(w.cache, cacheName(RUNNING)))
    unpacked(join(w.cache, partialName('1.0.0', 90)))
    unpacked(join(w.cache, cacheName('1.2.0')))
    const before = tree(w.cache)
    expect(texts(await prune(w, { kill: killer({ 90: 'EPERM' }).kill }))).toEqual([])
    expect(tree(w.cache)).toEqual(before)
  })
})

describe('the macOS cache prune: where and when (record §6.9 "The macOS cache prune: where and when"; the orchestrator\u{2019}s reads 2, 3)', () => {
  const cwd = process.cwd()
  afterEach(() => process.chdir(cwd))

  // Each world holds what a run would remove (an older folder and a dead partial); the row's HOME or folder means no
  // prune: nothing changes, and no line.
  it.each<[string, (w: World) => RunOptions]>([
    ['HOME unset', () => ({ home: undefined })],
    [
      'HOME empty (here the folder lies under the working folder, as an empty HOME would name it)',
      (w) => {
        process.chdir(w.home)
        return { home: '' }
      }
    ],
    [
      'HOME relative (here it names the very folder, from the working folder)',
      (w) => {
        process.chdir(w.dir)
        return { home: 'home' }
      }
    ],
    ['no cache folder under HOME', (w) => ({ home: join(w.dir, 'another-home') })],
    [
      'the cache folder a file',
      (w) => {
        const other = join(w.dir, 'file-home')
        mkdirSync(join(other, 'Library', 'Caches'), { recursive: true })
        writeFileSync(join(other, 'Library', 'Caches', 'HilbertRaum'), 'x')
        return { home: other }
      }
    ],
    [
      'the cache folder a link (to the very folder)',
      (w) => {
        const other = join(w.dir, 'link-home')
        mkdirSync(join(other, 'Library', 'Caches'), { recursive: true })
        linkTo(w.cache, join(other, 'Library', 'Caches', 'HilbertRaum'))
        return { home: other }
      }
    ]
  ])('no prune: %s', async (_label, setup) => {
    const w = world('home')
    unpacked(join(w.cache, cacheName('1.0.0')))
    unpacked(join(w.cache, partialName('1.0.0', 21)))
    const options = setup(w)
    const before = tree(w.dir)
    const k = killer({}, 'ESRCH')
    const lines = await prune(w, { ...options, kill: k.kill })
    expect(tree(w.dir)).toEqual(before)
    expect(k.calls).toEqual([])
    expect(texts(lines)).toEqual([])
  })

  it('HOME is read at the run: the same step, its HOME set after it was built, prunes', async () => {
    const w = world('home-at-run')
    unpacked(join(w.cache, cacheName('1.0.0')))
    let home: string | undefined
    const lines: string[] = []
    const step = createMacCachePrune({ home: () => home, execPath: w.exec, pid: PID, kill: killer().kill, fs: NODE_RECONCILE_FS })
    home = w.home
    await step({ updatesDir: w.updatesDir, runningVersion: RUNNING, log: (event) => lines.push(event) })
    expect(lines).toEqual(['cache-pruned'])
    expect(tree(w.cache)).toEqual([])
  })

  // The orchestrator's read 2: every version an app in updates/previous/ carries by the root globs keeps its cache; no
  // previous/, no version kept; a previous/ that stands but is no real folder, or cannot be listed: nothing removed and
  // no line in that start (not even a dead partial).
  it.each<[string, (w: World) => RunOptions, string[] | 'all', string[]]>([
    ['no updates/previous/: no version kept', () => ({}), [], pruned(2, 1, 0)],
    ['a macOS app of 1.0.0 there: 1.0.0 keeps its cache, 0.9.0 does not', (w) => (previousHolds(w, 'HilbertRaum-1.0.0-mac-arm64.app.zip'), {}), [cacheName('1.0.0'), partialName('1.0.0', 31)], pruned(1, 0, 0)],
    ['a Windows app of 1.0.0 there (any app counts)', (w) => (previousHolds(w, 'hilbertraum-1.0.0-portable.exe'), {}), [cacheName('1.0.0'), partialName('1.0.0', 31)], pruned(1, 0, 0)],
    ['a Linux app of 0.9.0 there', (w) => (previousHolds(w, 'HilbertRaum-0.9.0.AppImage'), {}), [cacheName('0.9.0')], pruned(1, 1, 0)],
    ['both 0.9.0 and 1.0.0 there', (w) => (previousHolds(w, 'HilbertRaum-0.9.0.AppImage', 'HilbertRaum-1.0.0-mac-arm64.app.zip'), {}), [cacheName('0.9.0'), cacheName('1.0.0'), partialName('1.0.0', 31)], []],
    ['only names no glob reads as an app of a version (an app folder, notes)', (w) => (previousHolds(w, 'notes.txt', 'HilbertRaum-x-mac-arm64.app.zip'), mkdirSync(join(w.updatesDir, 'previous', 'HilbertRaum.app')), {}), [], pruned(2, 1, 0)],
    ['previous a file: nothing removed', (w) => (writeFileSync(join(w.updatesDir, 'previous'), 'x'), {}), 'all', []],
    ['previous a link to a folder: nothing removed', (w) => (linkTo(outsideFolder(w, 'previous-elsewhere'), join(w.updatesDir, 'previous')), {}), 'all', []],
    ['previous cannot be listed: nothing removed', (w) => (previousHolds(w), { fs: faultyFs(w, [{ op: 'readdir', at: 'updates:previous', code: 'EACCES' }]) }), 'all', []],
    ['previous cannot be looked at: nothing removed', (w) => (previousHolds(w), { fs: faultyFs(w, [{ op: 'lstat', at: 'updates:previous', code: 'EACCES' }]) }), 'all', []]
  ])('updates/previous/: %s', async (_label, setup, staying, line) => {
    const w = world('previous')
    unpacked(join(w.cache, cacheName('0.9.0')))
    unpacked(join(w.cache, cacheName('1.0.0')))
    unpacked(join(w.cache, partialName('1.0.0', 31)))
    const all = readdirSync(w.cache).sort()
    const options = setup(w)
    const lines = await prune(w, { ...options, kill: killer({ 31: 'ESRCH' }).kill })
    expect(readdirSync(w.cache).sort()).toEqual(staying === 'all' ? all : [...staying].sort())
    expect(texts(lines)).toEqual(line)
  })

  // The orchestrator's read 3: when the real path of process.execPath cannot be read, no (a) folder is removed in that
  // start; (b) still runs.
  it('the executable\u{2019}s real path cannot be read: no (a) folder removed, a dead partial is', async () => {
    const w = world('exec-unread')
    unpacked(join(w.cache, cacheName('1.0.0')))
    unpacked(join(w.cache, partialName('1.0.0', 41)))
    const lines = await prune(w, { execPath: join(w.dir, 'gone', 'HilbertRaum'), kill: killer({ 41: 'ESRCH' }).kill })
    expect(readdirSync(w.cache)).toEqual([cacheName('1.0.0')])
    expect(texts(lines)).toEqual(pruned(0, 1, 0))
  })

  it('the cache folder\u{2019}s real path cannot be read: no (a) folder removed, a dead partial is', async () => {
    const w = world('cache-unread')
    unpacked(join(w.cache, cacheName('1.0.0')))
    unpacked(join(w.cache, partialName('1.0.0', 42)))
    const lines = await prune(w, { fs: faultyFs(w, [{ op: 'realpath', at: 'cache:', code: 'EACCES' }]), kill: killer({ 42: 'ESRCH' }).kill })
    expect(readdirSync(w.cache)).toEqual([cacheName('1.0.0')])
    expect(texts(lines)).toEqual(pruned(0, 1, 0))
  })

  it('a running version that does not parse: nothing is below it, nothing removed', async () => {
    const w = world('running-unparsed')
    unpacked(join(w.cache, cacheName('1.0.0')))
    unpacked(join(w.cache, partialName('1.0.0', 43)))
    const before = tree(w.cache)
    expect(texts(await prune(w, { running: 'not-a-version', kill: killer({}, 'ESRCH').kill }))).toEqual([])
    expect(tree(w.cache)).toEqual(before)
  })
})

// The real `process.kill(<pid>, 0)` (the composition root's own), on each system: a pid no process has (2147483646:
// above macOS's and Linux's pid range, and no Windows pid), another user's process (pid 1 on macOS and Linux, the
// System process 4 on Windows: EPERM for a process that is not root), this process, and a 10-digit pid above 2^31-1,
// which Node refuses to signal (ERR_INVALID_ARG_TYPE). Each row runs where its probe answers as the row needs.
describe('the liveness test with the real process.kill (record §6.9 (b), (c); handoff.ts\u{2019}s rule)', () => {
  const answerOf = (pid: number): string => {
    try {
      process.kill(pid, 0)
      return 'alive'
    } catch (error) {
      return String((error as { code?: unknown }).code)
    }
  }
  const OTHER_USER = process.platform === 'win32' ? 4 : 1
  const realKill: MacCachePruneEnv['kill'] = (pid, signal) => process.kill(pid, signal)

  it.for<[string, number, string, boolean]>([
    ['a pid no process has', 2_147_483_646, 'ESRCH', true],
    ['another user\u{2019}s process', OTHER_USER, 'EPERM', false],
    ['this process', process.pid, 'alive', false],
    ['a 10-digit pid Node refuses to signal', 9_999_999_999, 'ERR_INVALID_ARG_TYPE', false]
  ])('%s (pid %d, kill answers %s): removed %s', async ([, pid, answer, removed], ctx) => {
    if (answerOf(pid) !== answer) ctx.skip()
    const w = world('real-kill')
    unpacked(join(w.cache, partialName('1.0.0', pid)))
    const lines = await prune(w, { kill: realKill, pid: process.pid })
    expect(readdirSync(w.cache)).toEqual(removed ? [] : [partialName('1.0.0', pid)])
    expect(texts(lines)).toEqual(removed ? pruned(0, 1, 0) : [])
  })
})
