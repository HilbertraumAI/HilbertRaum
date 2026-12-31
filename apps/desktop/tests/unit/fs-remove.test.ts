import { describe, it, expect, beforeAll, vi } from 'vitest'
import {
  chmodSync,
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { createRequire } from 'node:module'
import { basename, dirname, join, relative } from 'node:path'
import { removeSync } from '../../src/main/services/fs-remove'
import { tempRoot } from '../helpers/db-fixtures'
import { runSmokeChild } from '../helpers/electron-smoke-child'
import { denyRemoval, FOLDER_LINKS, UNSEEN_JUNCTIONS, unlinkFolder } from '../helpers/folder-links'
import { testBudgetMs } from '../helpers/hang-budget'
import { DESKTOP_ROOT, filesUnder } from '../helpers/repo-files'

// #1112: in the app, `fs.rmSync` is Node's C++ build on Chromium's libc++, and on Windows it leaves the name of a file
// another program holds "delete pending" (a rename onto it fails with EPERM), fails on a folder holding such a file, and
// fails on a read-only file. The tests run on host Node, whose `rmSync` does none of that, so `removeSync`
// (`src/main/services/fs-remove.ts`) does the removing in code that ships. Three layers here:
//   - its contract, on the runtime the suite runs on (a port of Node's own JavaScript `rmSync` is new code);
//   - the cases that differ, run in a real Electron main process; they SKIP where the Electron binary is absent
//     (CI installs none), like tests/integration/close-guard-electron-smoke.test.ts;
//   - a scan of `src/` for `rmSync`: the only check CI can run against the call coming back.

const isWindows = process.platform === 'win32'

/** A link whose removal is refused where no access rule can say so: `unlink` and `rmdir` of it answer EPERM (#1141). */
const refused = vi.hoisted(() => ({ link: null as string | null }))
vi.mock('node:fs', async (importOriginal) => {
  const orig = await importOriginal<typeof import('node:fs')>()
  const refusable =
    (call: (path: string) => void) =>
    (path: string | Buffer): void => {
      if (refused.link !== null && String(path) === refused.link) {
        throw Object.assign(new Error('EPERM: played'), { code: 'EPERM' })
      }
      call(path as string)
    }
  const mocked = { ...orig, unlinkSync: refusable(orig.unlinkSync), rmdirSync: refusable(orig.rmdirSync) }
  return { ...mocked, default: mocked }
})

const codeOf = (fn: () => void): string | undefined => {
  try {
    fn()
    return undefined
  } catch (err) {
    return (err as NodeJS.ErrnoException).code
  }
}

/** A folder with content for a link to reach, and what `filesOf` lists in it. */
function folderOutside(root: string): string {
  const outside = join(root, 'outside')
  mkdirSync(join(outside, 'sub'), { recursive: true })
  writeFileSync(join(outside, 'keep.bin'), 'x')
  writeFileSync(join(outside, 'sub', 'deep.bin'), 'x')
  return outside
}
const OUTSIDE_FILES = ['keep.bin', 'sub', join('sub', 'deep.bin')]
const filesOf = (folder: string): string[] => readdirSync(folder, { recursive: true }).map(String).sort()

describe('removeSync: rmSync’s contract, with unlink and rmdir (#1112)', () => {
  it('an absent path: nothing with force, ENOENT without it', () => {
    const missing = join(tempRoot('fsremove'), 'missing.bin')
    expect(codeOf(() => removeSync(missing, { force: true }))).toBeUndefined()
    expect(codeOf(() => removeSync(missing))).toBe('ENOENT')
  })

  it('a file goes; a folder without recursive stays and throws ERR_FS_EISDIR, as rmSync does', () => {
    const root = tempRoot('fsremove')
    const file = join(root, 'a.bin')
    writeFileSync(file, 'x')
    removeSync(file)
    expect(existsSync(file)).toBe(false)

    const folder = join(root, 'folder')
    mkdirSync(folder)
    writeFileSync(join(folder, 'kept.bin'), 'x')
    expect(codeOf(() => removeSync(folder, { force: true }))).toBe('ERR_FS_EISDIR')
    expect(readdirSync(folder)).toEqual(['kept.bin'])
  })

  it('recursive: a folder goes with its files and sub-folders', () => {
    const root = tempRoot('fsremove')
    const folder = join(root, 'tree')
    mkdirSync(join(folder, 'a', 'b'), { recursive: true })
    writeFileSync(join(folder, 'top.bin'), 'x')
    writeFileSync(join(folder, 'a', 'mid.bin'), 'x')
    writeFileSync(join(folder, 'a', 'b', 'deep.bin'), 'x')
    removeSync(folder, { recursive: true, force: true })
    expect(readdirSync(root)).toEqual([])
  })

  it('a read-only file goes', () => {
    const file = join(tempRoot('fsremove'), 'read-only.bin')
    writeFileSync(file, 'x')
    chmodSync(file, 0o444)
    removeSync(file, { force: true })
    expect(existsSync(file)).toBe(false)
  })

  // A link inside a removed folder is removed as a link: what it points to (here outside the folder) stays. A junction on
  // Windows, where it needs no privilege; a symbolic link elsewhere.
  it('recursive: a link inside is removed, never followed', () => {
    const root = tempRoot('fsremove')
    const outside = join(root, 'outside')
    mkdirSync(outside)
    writeFileSync(join(outside, 'keep.bin'), 'x')
    const folder = join(root, 'tree')
    mkdirSync(folder)
    symlinkSync(outside, join(folder, 'link'), process.platform === 'win32' ? 'junction' : 'dir')
    removeSync(folder, { recursive: true, force: true })
    expect(existsSync(folder)).toBe(false)
    expect(readFileSync(join(outside, 'keep.bin'), 'utf8')).toBe('x')
  })

  // #1141: the link stays, the caller gets the refusal, and the folder behind it keeps its content. On Windows a real
  // access rule refuses it; elsewhere the test plays what Linux answers for another user's link in a folder with the
  // sticky bit (EPERM to both calls), which no test can set up without a second user.
  describe.each(FOLDER_LINKS)('%s whose removal is refused stays, and nothing behind it goes (#1141)', (_kind, make, can) => {
    it.skipIf(!can).each([
      { name: 'the path itself', inFolder: false },
      { name: 'deep inside a removed folder', inFolder: true }
    ])('$name', ({ inFolder }) => {
      const root = tempRoot('fsremove')
      const outside = folderOutside(root)
      const path = join(root, 'holder', 'entry')
      const link = inFolder ? join(path, 'a', 'link') : path
      mkdirSync(dirname(link), { recursive: true })
      make(outside, link)
      let undo: () => void
      if (isWindows) undo = denyRemoval(link)
      else {
        refused.link = link
        undo = () => {
          refused.link = null
        }
      }
      try {
        expect(codeOf(() => removeSync(path, { recursive: true, force: true }))).toBe('EPERM')
        expect(filesOf(outside)).toEqual(OUTSIDE_FILES)
        expect(readdirSync(dirname(link))).toEqual([basename(link)])
      } finally {
        try {
          undo()
        } finally {
          unlinkFolder(link)
        }
      }
    })
  })

  // #1141: `lstat` answers ENOENT for these two junctions once their target is gone, though the folder's listing names
  // them; a folder that held one stayed for good, with ENOTEMPTY.
  describe.each(UNSEEN_JUNCTIONS)('%s whose target is gone goes with the folder that holds it (#1141)', (_kind, make, can) => {
    it.skipIf(!can)('deep inside a removed folder', () => {
      const root = tempRoot('fsremove')
      const link = join(root, 'tree', 'a', 'link')
      mkdirSync(dirname(link), { recursive: true })
      make(join(root, 'gone'), link)
      expect(readdirSync(dirname(link))).toEqual(['link'])
      try {
        removeSync(join(root, 'tree'), { recursive: true, force: true })
        expect(readdirSync(root)).toEqual([])
      } finally {
        unlinkFolder(link)
      }
    })
  })

  // The case of #1112 on the suite's runtime. Host Node frees the name with `rmSync` too, so this row alone cannot see
  // the defect; the real-Electron rows below can.
  it('a file this process holds open: the name is free at once (a rename onto it works)', () => {
    const root = tempRoot('fsremove')
    const name = join(root, 'held.enc')
    const next = join(root, 'next.tmp')
    writeFileSync(name, 'old')
    writeFileSync(next, 'new')
    const fd = openSync(name, 'r')
    try {
      removeSync(name, { force: true })
      expect(readdirSync(root)).toEqual(['next.tmp'])
      renameSync(next, name)
    } finally {
      closeSync(fd)
    }
    expect(readFileSync(name, 'utf8')).toBe('new')
  })
})

const req = createRequire(__filename)

function electronBinaryPath(): string | null {
  try {
    const pkgDir = dirname(req.resolve('electron/package.json'))
    const bin = join(pkgDir, 'dist', readFileSync(join(pkgDir, 'path.txt'), 'utf8').trim())
    return existsSync(bin) ? bin : null
  } catch {
    return null
  }
}

const ELECTRON_BIN = electronBinaryPath()
const displayReachable = process.platform !== 'linux' || Boolean(process.env.DISPLAY || process.env.WAYLAND_DISPLAY)
// A child takes about a second alone; the smoke helper's bounds (tests/helpers/electron-smoke-child.ts) come from this.
const ROW_BUDGET_MS = testBudgetMs(70_000)

interface RemoveSmokeResult {
  electron?: string
  rows: Record<string, Record<string, string>>
  error?: string
}

describe.skipIf(ELECTRON_BIN === null || !displayReachable)(
  'removeSync in a real Electron main process (#1112; skips where the Electron binary is absent, e.g. CI)',
  () => {
    let result: RemoveSmokeResult
    let behindRefusedLink: string[] | undefined

    beforeAll(async () => {
      const root = tempRoot('fsremove-electron')
      const runnerPath = join(root, 'fs-remove-smoke-runner.cjs')
      const esbuild = await import('esbuild')
      await esbuild.build({
        entryPoints: [join(__dirname, '..', 'helpers', 'fsRemoveSmokeRunner.ts')],
        bundle: true,
        platform: 'node',
        format: 'cjs',
        target: 'node20',
        external: ['electron'],
        outfile: runnerPath,
        logLevel: 'silent'
      })
      const scratch = join(root, 'scratch')
      mkdirSync(scratch)
      const resultPath = join(root, 'result.json')
      // #1141: a folder with a junction inside whose removal an access rule refuses; the runner removes the folder.
      const link = join(scratch, 'refused', 'tree', 'link')
      const outside = folderOutside(root)
      mkdirSync(dirname(link), { recursive: true })
      let undo = (): void => undefined
      if (isWindows) {
        symlinkSync(outside, link, 'junction')
        undo = denyRemoval(link)
      }
      let run: Awaited<ReturnType<typeof runSmokeChild<RemoveSmokeResult>>>
      try {
        run = await runSmokeChild<RemoveSmokeResult>({
          what: 'fs-remove',
          args: [resultPath, scratch],
          bin: ELECTRON_BIN!,
          runnerPath,
          resultPath,
          profileDir: join(root, 'profile'),
          rowBudgetMs: ROW_BUDGET_MS
        })
        behindRefusedLink = filesOf(outside)
      } finally {
        try {
          undo()
        } finally {
          unlinkFolder(link)
        }
      }
      result = run.result
      expect(result.error, run.stderr).toBeUndefined()
      expect(result.electron, 'the runner ran under Electron').toMatch(/^\d+\.\d+\.\d+/)
    }, ROW_BUDGET_MS)

    it('a held file: removed, its name no longer listed, and a rename onto it works', () => {
      expect(result.rows['held file, then a rename onto its name']).toEqual({ remove: 'ok', listed: 'false', after: 'ok' })
    })

    it('a held file: a new file can be written at its name at once', () => {
      expect(result.rows['held file, then a new file at its name']).toEqual({ remove: 'ok', listed: 'false', after: 'ok' })
    })

    it('a folder holding a held file: removed, and a new folder can take its name', () => {
      expect(result.rows['folder holding a held file, then a folder at its name']).toEqual({
        remove: 'ok',
        listed: 'false',
        after: 'ok'
      })
    })

    it('a read-only file: removed', () => {
      expect(result.rows['read-only file']).toEqual({ remove: 'ok', listed: 'false' })
    })

    it.runIf(isWindows)('a refused junction inside a folder: it stays, and nothing behind it goes (#1141)', () => {
      expect(result.rows['folder holding a refused link']).toEqual({ remove: 'ERR EPERM', listed: 'true' })
      expect(behindRefusedLink).toEqual(OUTSIDE_FILES)
    })
  }
)

describe('no code that ships calls fs.rmSync (#1112)', () => {
  // CI runs host Node, where `rmSync` frees a held file's name at once, so a new call in `src/` would pass every suite
  // and still fail in the app. Comment lines are skipped: the reasons are written down beside the code.
  it('src/ removes through removeSync, never rmSync', () => {
    const found: string[] = []
    for (const path of filesUnder(join(DESKTOP_ROOT, 'src'), /\.(ts|tsx|mts|cts|js|mjs|cjs)$/)) {
      readFileSync(path, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          const code = line.trim()
          if (code.startsWith('//') || code.startsWith('*') || code.startsWith('/*')) return
          if (/\brmSync\b/.test(line)) found.push(`${relative(DESKTOP_ROOT, path).replace(/\\/g, '/')}:${i + 1}`)
        })
    }
    expect(found).toEqual([])
  })
})
