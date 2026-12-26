import { describe, it, expect } from 'vitest'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, sep } from 'node:path'
import { testBudgetMs, within } from '../helpers/hang-budget'
import { manifestsSource, publicKey, scratch, setUpWalkFixtures, toolRuns, toolsSource, walkBuild } from '../helpers/walk-build-fixtures'

// T7.7a (app-update plan G-4 (d), W-35; docs/app-updates.md §10.4; CF-60 duties 2, 3, 5; the phase sheet
// impl/p7/blast-7b rows A15, A16, A19), what `buildWalkApps` checks after each electron-builder run (the app.asar's
// name and version, the outputs named in the release folder, each written), and which processes are the copy's
// (`processesInside`). The rows run against throw-away repositories whose node_modules hold stand-in build tools
// (tests/helpers/walk-build-fixtures.ts). The waits for the copy's processes are walk-build-wait.test.ts's.

setUpWalkFixtures()

describe('buildWalkApps after each electron-builder run (T7.7a, Q1, A15, A16; CF-60 duties 2, 3)', () => {
  // What the build function checks after each electron-builder run (Q1, A15, A16): a build whose app.asar would open
  // another profile than the walk's, or that carries a release's version, or an output named outside release/, is
  // deleted, and nothing after it is built.
  it.each([
    ["the release's package name", { packageJson: { name: '@hilbertraum/desktop' } }, "walk-build: the built app.asar does not carry the walk's name and its -e2e version; the build output was deleted"],
    ['a version without -e2e', { packageJson: { version: '0.1.66' } }, "walk-build: the built app.asar does not carry the walk's name and its -e2e version; the build output was deleted"],
    ['a productName (Electron would name the profile after it)', { packageJson: { productName: 'HilbertRaum' } }, "walk-build: the built app.asar does not carry the walk's name and its -e2e version; the build output was deleted"],
    ['an exe outside the release folder', { exeOutside: true }, "walk-build: electron-builder named an output outside the copy's release folder; the build output was deleted"],
    // T11.1b review S3-3: the refusal names the system's own outputs (here Windows': the portable exe and win-unpacked).
    ['no output named in its log', { silent: true }, 'walk-build: electron-builder did not name HilbertRaum-0.1.66-e2e-portable.exe and win-unpacked in the release folder; the build output was deleted'],
    // Fix round 1 (review m4): the exe named in the log but never written.
    ['the portable exe named but not written', { noExe: true }, 'walk-build: electron-builder wrote no portable app and app.asar into the release folder; the build output was deleted']
  ] as const)('an electron-builder run whose output has %s: refused, the release folder deleted, nothing built after it', async (_label, mode, message) => {
    const src = toolsSource()
    const { makeBuildCopy, buildWalkApps } = await walkBuild()
    const copy = await makeBuildCopy({ repo: src.repo, rev: 'HEAD', root: scratch('build-checked-root'), publicKeys: [publicKey()] })
    try {
      writeFileSync(join(copy.dir, 'node_modules', 'electron-builder', 'mode.json'), JSON.stringify(mode))
      await expect(buildWalkApps({ repo: src.repo, dir: copy.dir, apps: [{ version: '0.1.66' }, { version: '0.1.67' }] })).rejects.toThrow(message)
      expect(existsSync(join(copy.desktopDir, 'release'))).toBe(false)
      expect(toolRuns(copy.dir).map((r) => r.tool)).toEqual(['electron-vite', 'electron-builder'])
    } finally {
      copy.remove()
    }
  }, testBudgetMs(60_000))

  // App-update P11b T11.6 (the per-app yaml): each build must bundle the engine pins it was asked for, its yaml
  // revision's or else the copy's own (vAp's pin change rests on it); a build that bundles none, or other bytes, is
  // deleted like the rest.
  it.each([
    ['no model-manifests at all (an app with no yaml revision)', { noExtra: true }, false],
    ['other bytes than its yaml revision\u{2019}s', { yamlText: 'llama_cpp:\n  version: b0\n' }, true]
  ] as const)('an electron-builder run whose app bundles %s: refused, the release folder deleted, nothing built after it', async (_label, mode, withRev) => {
    const src = manifestsSource(withRev ? 'yaml-other' : 'yaml-none')
    const { makeBuildCopy, buildWalkApps } = await walkBuild()
    const copy = await makeBuildCopy({ repo: src.repo, rev: 'HEAD', root: scratch('yaml-checked-root'), publicKeys: [publicKey()] })
    try {
      writeFileSync(join(copy.dir, 'node_modules', 'electron-builder', 'mode.json'), JSON.stringify(mode))
      const first = withRev ? { version: '0.1.65', yamlRev: src.old } : { version: '0.1.66' }
      await expect(buildWalkApps({ repo: src.repo, dir: copy.dir, apps: [first, { version: '0.1.67' }] })).rejects.toThrow(
        'walk-build: the built app does not bundle the model-manifests/runtime-sources.yaml asked for; the build output was deleted'
      )
      expect(existsSync(join(copy.desktopDir, 'release'))).toBe(false)
      expect(toolRuns(copy.dir).map((r) => r.tool)).toEqual(['electron-vite', 'electron-builder'])
    } finally {
      copy.remove()
    }
  }, testBudgetMs(60_000))
})

describe('processesInside: the processes whose program, or the script it runs, is inside a folder (T7.7a, duty 5)', () => {
  // Fix round 1 (review m3): paths compared as resolved folders, so a spelling with both separators is the same folder;
  // a process that only names a path inside the folder in a later argument (a runner given it as an operand) is not one
  // of the folder's.
  it('lists a process started from a script inside the folder (also spelled with both separators), never one from beside it or one that only names the folder in a later argument, and none once they ended', async () => {
    const dir = join(scratch('procs'), 'copy')
    const beside = join(dirname(dir), 'copy-beside')
    mkdirSync(dir)
    mkdirSync(beside)
    const hold = "process.stdout.write('ready'); setInterval(() => {}, 1000)"
    writeFileSync(join(dir, 'held.js'), `${hold}\n`)
    writeFileSync(join(beside, 'held.js'), `${hold}\n`)
    const start = async (args: string[]): Promise<{ pid: number; end: () => Promise<void> }> => {
      const child = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
      const exited = new Promise<void>((resolve) => child.once('exit', () => resolve()))
      await within(new Promise<void>((resolve, reject) => (child.stdout!.once('data', () => resolve()), child.once('error', reject))), 'the held script started')
      return { pid: child.pid!, end: async () => (child.kill(), await within(exited, 'the held script ended')) }
    }
    const started = [await start([join(dir, 'held.js')]), await start([join(beside, 'held.js')]), await start(['-e', hold, join(dir, 'named.txt')])]
    // Windows reads `C:/...\copy\held.js` as the same file; elsewhere a backslash is a letter of a name.
    if (process.platform === 'win32') started.push(await start([`${dir.split(sep).join('/')}\\held.js`]))
    const { processesInside } = await walkBuild()
    try {
      const listed = processesInside(dir)
      expect(listed.map((p) => p.pid).sort((a, b) => a - b)).toEqual([started[0]!.pid, ...(started[3] ? [started[3].pid] : [])].sort((a, b) => a - b))
      expect(listed.every((p) => p.command.includes('held.js'))).toBe(true)
    } finally {
      for (const child of started) await child.end()
    }
    expect(processesInside(dir)).toEqual([])
  }, testBudgetMs(30_000))
})
