import { describe, it, expect, beforeAll } from 'vitest'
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
import { dirname, join, relative } from 'node:path'
import { removeSync } from '../../src/main/services/fs-remove'
import { tempRoot } from '../helpers/db-fixtures'
import { runSmokeChild } from '../helpers/electron-smoke-child'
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

const codeOf = (fn: () => void): string | undefined => {
  try {
    fn()
    return undefined
  } catch (err) {
    return (err as NodeJS.ErrnoException).code
  }
}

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
      const run = await runSmokeChild<RemoveSmokeResult>({
        what: 'fs-remove',
        args: [resultPath, scratch],
        bin: ELECTRON_BIN!,
        runnerPath,
        resultPath,
        profileDir: join(root, 'profile'),
        rowBudgetMs: ROW_BUDGET_MS
      })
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
