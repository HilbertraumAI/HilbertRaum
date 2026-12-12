import { afterEach, describe, expect, it, vi } from 'vitest'

// Fix round 1 of part A2 (lens A notes, the test gap "production's default spawn path"): the hand-off is handed no spawn
// here, as production hands none (update-service-deps.ts), so it calls node:child_process's own; this seam passes every
// call through to it and keeps each child, so a row can wait for its end (and end it when it hangs).
const seams = vi.hoisted(() => ({ children: [] as import('node:child_process').ChildProcess[] }))
vi.mock('node:child_process', async (importOriginal) => {
  const orig = await importOriginal<typeof import('node:child_process')>()
  const spawn = ((...args: Parameters<typeof orig.spawn>) => {
    const child = orig.spawn(...args)
    seams.children.push(child)
    return child
  }) as typeof orig.spawn
  const mocked = { ...orig, spawn }
  return { ...mocked, default: mocked }
})

import type { ChildProcess } from 'node:child_process'
import { constants, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative, sep } from 'node:path'
import { handOff, type AfterLockParts, type HandOffPlan } from '../../src/main/services/updates/handoff-spawn'
import { NODE_STAGING_FS, type StagingFileSystem } from '../../src/main/services/updates/staging'
import type { UpdateLogEvent, UpdateLogField } from '../../src/main/services/updates/update-log'
import { until } from '../helpers/hang-budget'

// App-update T7.1 part A2 (docs/app-updates.md §5.4 "Windows spawn", "macOS and Linux spawn", "`cwd` (both systems)",
// "Environment", "Start acknowledgement", "`applying/` write order" (the folder fsyncs), "Failed spawn, classes"): the
// hand-off after a `clean` lock on THIS host, with what tests/unit/updates-after-lock.test.ts replaces made real: the
// shell this system runs (cmd.exe from `SystemRoot`, or the first of /bin/bash, /usr/bin/bash, /bin/sh), node:child_process's
// spawn, the folder fsyncs (macOS and Linux), node:fs's stat and the timers. The script it runs is this test's own,
// written by the hand-off into a scratch drive under the temp folder: it records the argument it was given and whether a
// dropped variable reached it, then `started`, and the test waits for its end. Every value the systems' rows pin (the
// lines, the bytes, the order, each class) is the unit file's, from the goldens; this file holds what only a real child
// shows. A support copy's `updates/.write-probe` (record "`confirm`": no `busy`) is left as it is by the writes.

const WIN = process.platform === 'win32'
const VERSION = '1.1.0'
const BOOT = 1_781_000_000
/** The test's apply scripts: the argument (the app's pid) and a dropped variable's presence go to `started`. */
const APPLY_CMD = ['@echo off', '>started.tmp echo %1', 'if defined ELECTRON_RUN_AS_NODE >>started.tmp echo leaked', 'move /y started.tmp started >nul', ''].join('\r\n')
const APPLY_SH = ['#!/bin/sh', 'printf \'%s\\n\' "$1" > started.tmp', 'if [ -n "${ELECTRON_RUN_AS_NODE+x}" ]; then printf \'leaked\\n\' >> started.tmp; fi', 'mv started.tmp started', 'exit 0', ''].join('\n')

const roots: string[] = []

afterEach(async () => {
  for (const child of seams.children.splice(0)) {
    if (child.exitCode === null && child.signalCode === null) child.kill()
  }
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

interface Drive {
  root: string
  at(rel: string): string
  rel(path: string): string
}
function makeDrive(): Drive {
  const root = mkdtempSync(join(tmpdir(), 'hilbertraum-handoff-writes-'))
  roots.push(root)
  mkdirSync(join(root, 'updates', 'staging', VERSION, 'files'), { recursive: true })
  return { root, at: (rel) => join(root, ...rel.split('/')), rel: (path) => relative(root, path).split(sep).join('/') }
}

/** node:fs as staging exports it, recording each open of a folder (its fsync) by its drive-relative path. */
function recordingFolderOpens(drive: Drive, opened: string[]): StagingFileSystem {
  return {
    ...NODE_STAGING_FS,
    open: async (path, flags) => {
      if (typeof flags === 'number' && (flags & (constants.O_DIRECTORY ?? 0)) !== 0 && (constants.O_DIRECTORY ?? 0) !== 0) opened.push(drive.rel(path))
      return NODE_STAGING_FS.open(path, flags)
    }
  }
}

interface Run {
  lines: Array<[UpdateLogEvent, string]>
  reports: string[]
  spawned: ChildProcess[]
  boxes: number
  folderOpens: string[]
}

/** The process's environment as stored, `drop` names (matched without case) left out, `add` added. */
function envWith(add: Record<string, string>, drop: string[] = []): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {}
  for (const [name, value] of Object.entries(process.env)) if (!drop.includes(name.toUpperCase())) out[name] = value
  return { ...out, ...add }
}

/** A `restart` hand-off on `drive` with this host's real parts, `env` its environment. */
async function restartHere(drive: Drive, env: Record<string, string | undefined>): Promise<Run> {
  const run: Run = { lines: [], reports: [], spawned: [], boxes: 0, folderOpens: [] }
  const plan: HandOffPlan = {
    action: 'restart',
    version: VERSION,
    logVersion: VERSION,
    scripts: new Map([
      ['apply.cmd', { kind: 'bytes', bytes: Buffer.from(APPLY_CMD, 'latin1') }],
      ['apply.sh', { kind: 'bytes', bytes: Buffer.from(APPLY_SH, 'latin1') }]
    ])
  }
  // No `spawn`: the hand-off calls node:child_process's own (production's default path), through the seam above.
  const parts: AfterLockParts = {
    pid: process.pid,
    env: () => env,
    stat: (path) => stat(path),
    delay: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    box: async () => void run.boxes++
  }
  const spawnedBefore = seams.children.length
  await handOff({
    ctx: { root: drive.root, platform: process.platform, fs: recordingFolderOpens(drive, run.folderOpens) },
    updatesDir: drive.at('updates'),
    plan,
    computer: { os: process.platform as 'win32' | 'darwin' | 'linux', boot: BOOT },
    parts,
    monotonic: () => performance.now(),
    line: (event: UpdateLogEvent, fields: readonly UpdateLogField[]) => void run.lines.push([event, fields.map(([k, v]) => `${k}=${v}`).join(' ')]),
    report: (reason) => void run.reports.push(reason),
    control: { endAsked: () => false, spawned: () => undefined, exited: () => false }
  })
  run.spawned.push(...seams.children.slice(spawnedBefore))
  return run
}

/** The child's end: its exit code. */
async function ended(child: ChildProcess): Promise<number | null> {
  await until(() => child.exitCode !== null || child.signalCode !== null, 'the apply script\u{2019}s end')
  return child.exitCode
}

describe('the hand-off after the lock on this host: the real shell runs the script it wrote (app-update T7.1 part A2)', () => {
  it(`restart: ${WIN ? 'cmd.exe from SystemRoot' : 'the first shell found'} runs ${WIN ? 'apply.cmd' : 'apply.sh'} in updates/applying/ with the app\u{2019}s pid and the environment minus its dropped names; \`started\` acknowledges`, async () => {
    const drive = makeDrive()
    const probe = Buffer.from('a support copy\u{2019}s probe in flight\n', 'latin1')
    writeFileSync(drive.at('updates/.write-probe'), probe)
    const run = await restartHere(drive, envWith({ ELECTRON_RUN_AS_NODE: '1' }))
    expect(run.spawned).toHaveLength(1)
    const child = run.spawned[0]!
    expect(await ended(child)).toBe(0)
    if (WIN) expect(child.spawnfile.toLowerCase()).toBe(join(process.env.SystemRoot ?? '', 'System32', 'cmd.exe').toLowerCase())
    else expect(['/bin/bash', '/usr/bin/bash', '/bin/sh']).toContain(child.spawnfile)
    // What the script saw: the app's pid as its argument, and no ELECTRON_ variable (§5.4 "Environment").
    expect(readFileSync(drive.at('updates/applying/started'), 'latin1').split(/\r?\n/).filter((l) => l.trim() !== '')).toEqual([String(process.pid)])
    expect(run.lines.map(([event]) => event)).toEqual(['handoff-spawned', 'handoff-started'])
    expect(run.lines[1]![1]).toMatch(/^version=1\.1\.0 ms=\d+$/)
    expect(run.boxes).toBe(0)
    expect(run.reports).toEqual([])
    // The folder fsyncs are real on macOS and Linux (`applying/`, then `updates/`); Windows opens no folder.
    expect(run.folderOpens).toEqual(WIN ? [] : ['updates/applying', 'updates'])
    expect(readdirSync(drive.at('updates/applying')).filter((n) => n.endsWith('.tmp'))).toEqual([])
    expect(readFileSync(drive.at('updates/.write-probe')).equals(probe)).toBe(true)
  })

  // Node reports a shell that is not there through the child's `error` event, ENOENT; with nothing at the shell's path
  // that is `no-shell` (spawn.json `classes`), and restart removes the folder it made. Windows only: on macOS and Linux
  // the shells are fixed paths this host has.
  it.runIf(WIN)('a SystemRoot whose cmd.exe is not there: the spawn fails ENOENT, class no-shell, and restart removes updates/applying/', async () => {
    const drive = makeDrive()
    const nowhere = join(drive.root, 'NoWindows')
    const run = await restartHere(drive, envWith({ SystemRoot: nowhere }, ['SYSTEMROOT']))
    expect(run.spawned).toHaveLength(1)
    expect(run.spawned[0]!.pid).toBeUndefined()
    expect(run.lines.map(([event, fields]) => `${event} ${fields}`)).toEqual(['handoff-failed version=1.1.0 class=no-shell code=UPD-HELPER-BLOCKED'])
    expect(existsSync(drive.at('updates/applying'))).toBe(false)
    expect(run.boxes).toBe(1)
  })
})
