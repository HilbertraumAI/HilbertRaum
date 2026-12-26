import { describe, it, expect } from 'vitest'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { testBudgetMs } from '../helpers/hang-budget'
import { alive, publicKey, scratch, setUpWalkFixtures, toolsSource, walkBuild } from '../helpers/walk-build-fixtures'

// T7.7a (app-update plan G-4 (d), W-35; docs/app-updates.md §10.4; CF-60 duty 5; the phase sheet impl/p7/blast-7b row
// A19; fix round 1, review m1): `buildWalkApps` returns, after a good build and after a failed one, only once no
// process of the copy runs (`processesInside`), and a build step that runs past its time limit is ended with every
// process it started. The rows run against throw-away repositories whose node_modules hold stand-in build tools
// (tests/helpers/walk-build-fixtures.ts). The checks after each electron-builder run are walk-build-checks.test.ts's.

setUpWalkFixtures()

describe('buildWalkApps and the processes of the copy (T7.7a, A19; CF-60 duty 5)', () => {
  it('returns only once a process that a build tool left behind in the copy has ended (duty 5)', async () => {
    const src = toolsSource()
    const { makeBuildCopy, buildWalkApps, processesInside } = await walkBuild()
    const copy = await makeBuildCopy({ repo: src.repo, rev: 'HEAD', root: scratch('build-linger-root'), publicKeys: [publicKey()] })
    try {
      writeFileSync(join(copy.dir, 'node_modules', 'electron-builder', 'mode.json'), JSON.stringify({ lingerMs: 4000 }))
      await buildWalkApps({ repo: src.repo, dir: copy.dir, apps: [{ version: '0.1.66' }] })
      const pid = Number(readFileSync(join(copy.dir, 'node_modules', 'electron-builder', 'linger-pid.txt'), 'utf8'))
      expect(pid).toBeGreaterThan(0)
      expect(() => process.kill(pid, 0)).toThrow()
      expect(processesInside(copy.dir)).toEqual([])
    } finally {
      copy.remove()
    }
  }, testBudgetMs(60_000))

  // Fix round 1 (review m1): a failed step's processes are waited for too, before the output is deleted (a file still in
  // use would stop the delete); and a step that runs past its time limit is ended with every process it started.
  it('after a failed build step, waits for the processes the step left in the copy, then deletes the output and refuses', async () => {
    const src = toolsSource()
    const { makeBuildCopy, buildWalkApps, processesInside } = await walkBuild()
    const copy = await makeBuildCopy({ repo: src.repo, rev: 'HEAD', root: scratch('build-failed-root'), publicKeys: [publicKey()] })
    const tool = join(copy.dir, 'node_modules', 'electron-builder')
    try {
      writeFileSync(join(tool, 'mode.json'), JSON.stringify({ lingerMs: 4000, exitCode: 1 }))
      await expect(buildWalkApps({ repo: src.repo, dir: copy.dir, apps: [{ version: '0.1.66' }] })).rejects.toThrow(
        "walk-build: electron-builder failed (exit 1); its output is in the copy's .walk-build folder; the build output was deleted"
      )
      expect(alive(Number(readFileSync(join(tool, 'linger-pid.txt'), 'utf8')))).toBe(false)
      expect(existsSync(join(copy.desktopDir, 'release'))).toBe(false)
      expect(processesInside(copy.dir)).toEqual([])
    } finally {
      copy.remove()
    }
  }, testBudgetMs(60_000))

  it('ends a build step that runs past its time limit with every process it started, deletes the output and refuses', async () => {
    const src = toolsSource()
    const { makeBuildCopy, buildWalkApps, processesInside } = await walkBuild()
    const copy = await makeBuildCopy({ repo: src.repo, rev: 'HEAD', root: scratch('build-limit-root'), publicKeys: [publicKey()] })
    const tool = join(copy.dir, 'node_modules', 'electron-builder')
    try {
      writeFileSync(join(tool, 'mode.json'), JSON.stringify({ hangMs: 120_000 }))
      await expect(buildWalkApps({ repo: src.repo, dir: copy.dir, apps: [{ version: '0.1.66' }], stepLimitMs: 3000 })).rejects.toThrow(
        'walk-build: electron-builder ran past its time limit (3 s) and was ended with its processes; the build output was deleted'
      )
      const pids = ['hang-pid.txt', 'hang-child-pid.txt'].map((file) => Number(readFileSync(join(tool, file), 'utf8')))
      expect(pids.map(alive)).toEqual([false, false])
      expect(existsSync(join(copy.desktopDir, 'release'))).toBe(false)
      expect(processesInside(copy.dir)).toEqual([])
    } finally {
      copy.remove()
    }
  }, testBudgetMs(60_000))
})
