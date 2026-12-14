import { describe, it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { existsSync, lstatSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { commitDate } from '../../build-date-plugin'
import { testBudgetMs } from '../helpers/hang-budget'
import { REPO_ROOT } from '../helpers/repo-files'
import {
  COMMITTED_KEYS,
  DESKTOP_PACKAGE,
  KEYS_REL,
  PACKAGE_REL,
  SCRIPT,
  WALK_NAME,
  gitIn,
  headDate,
  keysText,
  linksIn,
  makeSource,
  manifest,
  publicKey,
  runScript,
  scratch,
  setUpWalkFixtures,
  shape,
  skipWorktree,
  snapshot,
  trackedChanges,
  variantCommit,
  walkBuild,
  type BuildCopy,
  type BuiltApp,
  type Source
} from '../helpers/walk-build-fixtures'

// T7.7a (app-update plan G-4 (d), W-35; docs/app-updates.md §10.4, §2.7; CF-60, CF-70, CF-82; the phase sheet
// impl/p7/blast-7b rows A1-A24 and its rulings Q1-Q12), the copies: `make` marks every file it rewrites skip-worktree,
// so a keyed copy shows no tracked change and builds with HEAD's date; `makeBuildCopy` makes a copy whose package
// folders are real folders copied from the source (after its lockfile is proven the source's) and whose
// apps/desktop/package.json names the walk's package; loading the module starts nothing; and the command line's
// make-build, build and remove. The builds of a build copy are walk-build-apps.test.ts's; the scratch-copy half (T6.11)
// is walk-build.test.ts's. Every row runs against a git repository the test makes in a temp folder, some with stand-in
// build tools in their node_modules (tests/helpers/walk-build-fixtures.ts).

setUpWalkFixtures()

describe('make marks the files it rewrites skip-worktree, so the copy shows no tracked change and builds with HEAD\u{2019}s date (T7.7a, Q3, CF-70)', () => {
  it('make: keys.json alone is marked, git shows no tracked change in the copy, the build-date step reads HEAD\u{2019}s date, and remove() still removes the copy', async () => {
    const src = makeSource('mark')
    const before = src.git('worktree', 'list', '--porcelain')
    const copy = await (await walkBuild()).makeScratchCopy({ repo: src.repo, rev: 'HEAD', root: scratch('mark-root'), publicKeys: [publicKey()] })
    try {
      expect(readFileSync(copy.keysJson)).not.toEqual(COMMITTED_KEYS)
      expect(skipWorktree(copy.dir)).toEqual([KEYS_REL])
      expect(trackedChanges(copy.dir)).toBe('')
      expect(commitDate(copy.desktopDir)).toBe(headDate(src.repo))
    } finally {
      copy.remove()
    }
    expect(existsSync(copy.dir)).toBe(false)
    expect(src.git('worktree', 'list', '--porcelain')).toBe(before)
  }, testBudgetMs(60_000))

  // Fact 3 of the phase sheet (A8): the release tools still refuse a keyed copy once it is dated; the walk signs its
  // own payload in its test process (Q5).
  it('make-payload refuses a keyed copy by its skip-worktree mark, and writes nothing', async () => {
    const src = makeSource('payload')
    const copy = await (await walkBuild()).makeScratchCopy({ repo: src.repo, rev: 'HEAD', root: scratch('payload-root'), publicKeys: [publicKey()] })
    try {
      const none = join(scratch('payload-none'), 'none')
      const out = join(scratch('payload-out'), 'payload.json')
      const tool = join(REPO_ROOT, 'scripts', 'release', 'make-payload.mjs')
      const r = spawnSync(process.execPath, [tool, '--checkout', copy.dir, '--artifacts', none, '--apply', none, '--inputs', none, '--out', out], { encoding: 'utf8' })
      const own = String(r.stderr)
        .split(/\r?\n/)
        .filter((line) => line.startsWith('make-payload'))
      expect([r.status, own]).toEqual([
        1,
        [`make-payload: the checkout ${copy.dir} holds an assume-unchanged or skip-worktree entry (git ls-files -v), which hides a change from git: use a fresh clone; nothing written`]
      ])
      expect(existsSync(out)).toBe(false)
    } finally {
      copy.remove()
    }
  }, testBudgetMs(60_000))
})

describe('makeBuildCopy: real package folders copied from the source, and the walk\u{2019}s package name (T7.7a, Q1, Q3, Q4; CF-60 duty 4)', () => {
  it('copies the source\u{2019}s packages into real folders (the app\u{2019}s workspace link under the walk\u{2019}s name, into the copy), renames the package in the copy only, marks both rewritten files, and leaves the source as it was', async () => {
    const src = makeSource('build-copy', 'tools')
    const modules = manifest(join(src.repo, 'node_modules'))
    const desktopModules = manifest(join(src.repo, 'apps', 'desktop', 'node_modules'))
    const status = src.git('status', '--porcelain', '--ignored')
    const refs = src.git('for-each-ref')
    const before = src.git('worktree', 'list', '--porcelain')
    const keys = [publicKey()]
    const copy = await (await walkBuild()).makeBuildCopy({ repo: src.repo, rev: 'HEAD', root: scratch('build-copy-root'), publicKeys: keys })
    try {
      expect([copy.commit, copy.packageJson, copy.links]).toEqual([src.head, join(copy.dir, ...PACKAGE_REL.split('/')), []])
      // The walk's name, in the copy only: the revision's package file with its name changed and nothing else.
      const renamed = DESKTOP_PACKAGE.replace('"name": "@hilbertraum/desktop",', `"name": "${WALK_NAME}",`)
      expect(renamed).not.toBe(DESKTOP_PACKAGE)
      expect(readFileSync(copy.packageJson, 'utf8')).toBe(renamed)
      expect(readFileSync(copy.keysJson, 'utf8')).toBe(keysText(keys))
      expect(skipWorktree(copy.dir).sort()).toEqual([KEYS_REL, PACKAGE_REL].sort())
      expect(trackedChanges(copy.dir)).toBe('')
      expect(commitDate(copy.desktopDir)).toBe(headDate(src.repo))
      // The packages: real folders holding the source's files (npm's hidden lockfile left out), its workspace link to
      // the app made again under the walk's name and leading into the copy, so npm finds the renamed package there.
      expect(readFileSync(join(copy.dir, 'package-lock.json'))).toEqual(readFileSync(join(src.repo, 'package-lock.json')))
      for (const rel of ['node_modules', 'apps/desktop/node_modules']) expect(lstatSync(join(copy.dir, ...rel.split('/'))).isDirectory(), rel).toBe(true)
      const expected = shape(modules)
        .filter((line) => !line.startsWith('.package-lock.json\t') && !line.startsWith('@hilbertraum/desktop\t'))
        .concat('@hilbertraum/desktop-walk\tlink\t0')
        .sort()
      expect(shape(manifest(join(copy.dir, 'node_modules')))).toEqual(expected)
      expect(shape(manifest(join(copy.dir, 'apps', 'desktop', 'node_modules')))).toEqual(shape(desktopModules))
      expect(realpathSync.native(join(copy.dir, 'node_modules', '@hilbertraum', 'desktop-walk'))).toBe(realpathSync.native(copy.desktopDir))
      for (const rel of ['electron-builder/cli.js', 'electron/checksums.json', 'sentinel.txt']) {
        expect(readFileSync(join(copy.dir, 'node_modules', ...rel.split('/'))), rel).toEqual(readFileSync(join(src.repo, 'node_modules', ...rel.split('/'))))
      }
      expect(linksIn(copy.dir)).toEqual([join(copy.dir, 'node_modules', '@hilbertraum', 'desktop-walk')])
      // The source as it was: its packages, its package file, its status and its refs.
      expect(manifest(join(src.repo, 'node_modules'))).toEqual(modules)
      expect(readFileSync(join(src.repo, ...PACKAGE_REL.split('/')), 'utf8')).toBe(DESKTOP_PACKAGE)
      expect(src.git('status', '--porcelain', '--ignored')).toBe(status)
      expect(src.git('for-each-ref')).toBe(refs)
    } finally {
      copy.remove()
    }
    expect(existsSync(copy.dir)).toBe(false)
    expect(src.git('worktree', 'list', '--porcelain')).toBe(before)
    expect(manifest(join(src.repo, 'node_modules'))).toEqual(modules)
    expect(manifest(join(src.repo, 'apps', 'desktop', 'node_modules'))).toEqual(desktopModules)
  }, testBudgetMs(60_000))

  type BuildCopyCase = () => { repo?: string; rev?: string }
  const refusals: Array<[string, BuildCopyCase, string]> = [
    [
      "HEAD while the source's lockfile differs from HEAD's",
      () => {
        const changed = makeSource('bc-lockfile', 'tools')
        writeFileSync(join(changed.repo, 'package-lock.json'), '{ "lockfileVersion": 3, "changed": true }\n')
        return { repo: changed.repo }
      },
      "walk-build: the source's package-lock.json differs from the revision's"
    ],
    [
      "a revision whose lockfile is not the source's",
      () => {
        const src = makeSource('bc-rev-lockfile', 'tools')
        const rev = variantCommit(src, (index) => {
          const blob = index(['hash-object', '-w', '--stdin'], '{ "lockfileVersion": 3, "older": true }\n').trim()
          index(['update-index', '--cacheinfo', `100644,${blob},package-lock.json`])
        })
        return { repo: src.repo, rev }
      },
      "walk-build: the source's package-lock.json differs from the revision's"
    ],
    ['a source without node_modules', () => ({ repo: makeSource('bc-no-packages', 'none').repo }), 'walk-build: the source has no node_modules to copy'],
    [
      'a source whose node_modules holds a link out of the checkout',
      () => {
        const src = makeSource('bc-link-out', 'tools')
        symlinkSync(scratch('bc-link-out-target'), join(src.repo, 'node_modules', 'elsewhere'), 'junction')
        return { repo: src.repo }
      },
      "walk-build: the source's node_modules holds a link out of the checkout"
    ],
    [
      "a revision whose apps/desktop/package.json is not in npm's form",
      () => {
        const src = makeSource('bc-package-form', 'tools')
        const rev = variantCommit(src, (index) => {
          const blob = index(['hash-object', '-w', '--stdin'], '{"name":"@hilbertraum/desktop","version":"0.1.66"}\n').trim()
          index(['update-index', '--cacheinfo', `100644,${blob},${PACKAGE_REL}`])
        })
        return { repo: src.repo, rev }
      },
      "walk-build: the revision's apps/desktop/package.json is no package file in npm's form with a name"
    ],
    [
      'a revision whose apps/desktop/package.json names no package',
      () => {
        const src = makeSource('bc-package-name', 'tools')
        const rev = variantCommit(src, (index) => {
          const blob = index(['hash-object', '-w', '--stdin'], '{\n  "version": "0.1.66"\n}\n').trim()
          index(['update-index', '--cacheinfo', `100644,${blob},${PACKAGE_REL}`])
        })
        return { repo: src.repo, rev }
      },
      "walk-build: the revision's apps/desktop/package.json is no package file in npm's form with a name"
    ]
  ]

  it.each(refusals)('refuses %s before it writes anything', async (_label, make, message) => {
    const given = make()
    const repo = given.repo!
    const root = scratch('bc-guard-root')
    const watched: Source = { repo, first: '', head: '', git: (...args: string[]) => gitIn(repo, args) }
    const before = snapshot(watched, root)
    const modules = existsSync(join(repo, 'node_modules')) ? manifest(join(repo, 'node_modules')) : null
    await expect((await walkBuild()).makeBuildCopy({ repo, rev: given.rev ?? 'HEAD', root, publicKeys: [publicKey()] })).rejects.toThrow(message)
    expect(snapshot(watched, root)).toEqual(before)
    if (modules !== null) expect(manifest(join(repo, 'node_modules'))).toEqual(modules)
  }, testBudgetMs(60_000))

  // git stores a CRLF working lockfile and the LF blob alike (`* text=auto eol=lf`), so only the copy's checkout shows
  // that its package-lock.json is not the source's byte for byte.
  it("refuses a source whose working lockfile differs from the copy's checkout of it only in its line ends, and removes the copy again", async () => {
    const src = makeSource('bc-lockfile-crlf', 'tools')
    writeFileSync(join(src.repo, 'package-lock.json'), '{ "lockfileVersion": 3 }\r\n')
    const root = scratch('bc-lockfile-crlf-root')
    const before = snapshot(src, root)
    await expect((await walkBuild()).makeBuildCopy({ repo: src.repo, rev: 'HEAD', root, publicKeys: [publicKey()] })).rejects.toThrow(
      "walk-build: the copy's package-lock.json is not the source's byte for byte"
    )
    expect(snapshot(src, root)).toEqual(before)
  }, testBudgetMs(60_000))
})

describe('loading the module (T7.7a, A1, A2: the release tools and the signer import it)', () => {
  it('starts no process and writes no file when it is imported', () => {
    const dir = scratch('import')
    const preload = join(dir, 'watch.cjs')
    writeFileSync(
      preload,
      [
        "'use strict'",
        "const childProcess = require('node:child_process')",
        "const fs = require('node:fs')",
        "const { syncBuiltinESMExports } = require('node:module')",
        'const calls = []',
        "for (const name of ['spawn', 'spawnSync', 'exec', 'execSync', 'execFile', 'execFileSync', 'fork']) {",
        '  const real = childProcess[name]',
        '  childProcess[name] = function (...args) { calls.push(name); return real.apply(this, args) }',
        '}',
        "for (const name of ['writeFileSync', 'writeFile', 'appendFileSync', 'appendFile', 'mkdirSync', 'mkdir', 'mkdtempSync', 'rmSync', 'rm', 'rmdirSync', 'unlinkSync', 'renameSync', 'copyFileSync', 'cpSync', 'symlinkSync', 'createWriteStream']) {",
        '  const real = fs[name]',
        '  fs[name] = function (...args) { calls.push(name); return real.apply(this, args) }',
        '}',
        'syncBuiltinESMExports()',
        "process.on('exit', () => process.stdout.write(JSON.stringify(calls)))",
        ''
      ].join('\n')
    )
    const code = `const m = await import(${JSON.stringify(pathToFileURL(SCRIPT).href)}); if (typeof m.buildWalkApps !== 'function') process.exitCode = 3`
    const r = spawnSync(process.execPath, ['--require', preload, '--input-type=module', '-e', code], { encoding: 'utf8' })
    expect([r.status, r.stdout], String(r.stderr)).toEqual([0, '[]'])
  })
})

describe('the command line: make-build, build and remove (T7.7a)', () => {
  const run = runScript

  it('make-build prints the build copy as one JSON line, build prints the walk apps it built, and remove removes the copy (T7.7a)', () => {
    const src = makeSource('cli-build', 'tools')
    const before = src.git('worktree', 'list', '--porcelain')
    const made = run('make-build', '--repo', src.repo, '--rev', 'HEAD', '--root', scratch('cli-build-root'), '--key', publicKey())
    expect(made.status, String(made.stderr)).toBe(0)
    const copy = JSON.parse(String(made.stdout).trim()) as Omit<BuildCopy, 'remove'>
    expect([copy.links, copy.packageJson]).toEqual([[], join(copy.dir, ...PACKAGE_REL.split('/'))])
    const built = run('build', '--repo', src.repo, '--dir', copy.dir, '--app', '0.1.66', '--stub', '0.1.67')
    expect(built.status, String(built.stderr)).toBe(0)
    const { builds } = JSON.parse(String(built.stdout).trim()) as { builds: BuiltApp[] }
    expect(builds.map((b) => [b.kind, b.version, existsSync(b.exe)])).toEqual([
      ['app', '0.1.66-e2e', true],
      ['stub', '0.1.67-e2e', true]
    ])
    expect([run('build', '--dir', copy.dir).status, run('build', '--dir', copy.dir, '--app').status]).toEqual([2, 2])
    const removed = run('remove', '--repo', src.repo, '--dir', copy.dir)
    expect(removed.status, String(removed.stderr)).toBe(0)
    expect(existsSync(copy.dir)).toBe(false)
    expect(src.git('worktree', 'list', '--porcelain')).toBe(before)
  }, testBudgetMs(60_000))
})
