import { describe, expect, it } from 'vitest'
import { spawn } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, type Stats } from 'node:fs'
import { join, sep } from 'node:path'
import { tempRoot } from '../helpers/db-fixtures'
import { hangBudgetMs, testBudgetMs, until, within } from '../helpers/hang-budget'
import { scanRunDir } from '../helpers/run-dir-scan'

// #1020: the rule the real-Electron PDF smoke's "#563" walk follows for a file another process still has open. The
// smoke runs on no CI leg (no Electron binary there), so the rule is tested here. The racing point (a Chromium helper
// holding, replacing or deleting a file of the profile during the walk) is forced through the scan's injected read, and
// once on Windows with a real handle that shares nothing.

const NEEDLE = 'Termination requires 30 days notice.'
const needles = [Buffer.from(NEEDLE, 'utf8')]

interface RunDir {
  root: string
  profile: string
  input: string
  state: string
  cache: string
}

/** A run directory as the smoke leaves it: an input that holds the text, a note beside it, a profile with two files. */
function runDir(): RunDir {
  const root = tempRoot('run-dir-scan')
  const profile = join(root, 'electron-profile')
  mkdirSync(join(profile, 'Network'), { recursive: true })
  mkdirSync(join(profile, 'Cache'), { recursive: true })
  const input = join(root, 'en.html')
  const state = join(profile, 'Network', 'state.tmp')
  const cache = join(profile, 'Cache', 'data_0')
  writeFileSync(input, `<p>${NEEDLE}</p>`)
  writeFileSync(join(root, 'job.json'), '{}')
  writeFileSync(state, 'cookies')
  writeFileSync(cache, 'bytes')
  return { root, profile, input, state, cache }
}

const fault = (code: string, path: string): NodeJS.ErrnoException => Object.assign(new Error(`${code}: forced, open '${path}'`), { code })
const scanOf = (d: RunDir, over: { waitMs?: number; read?: (path: string) => Buffer; stat?: (path: string) => Stats; list?: (dir: string) => string[] } = {}): ReturnType<typeof scanRunDir> =>
  scanRunDir(d.root, { needles, skip: new Set([d.input]), mayBeHeld: d.profile, waitMs: over.waitMs ?? hangBudgetMs(5_000), ...(over.read ? { read: over.read } : {}), ...(over.stat ? { stat: over.stat } : {}), ...(over.list ? { list: over.list } : {}) })

describe('scanRunDir: a run directory read while another process may still hold a file of the profile (#1020)', () => {
  it('reads every file but the ones to skip, in one pass, and finds nothing where nothing holds the text', async () => {
    const d = runDir()
    const scan = await scanOf(d)
    expect(scan).toMatchObject({ holders: [], held: [], passes: 1 })
    expect(scan.visited.sort()).toEqual([d.cache, d.state, d.input, join(d.root, 'job.json')].sort())
    expect(scan.read.sort()).toEqual([d.cache, d.state, join(d.root, 'job.json')].sort())
  })

  it('names a file that holds the text, in the profile and beside it (the walk does find what it looks for)', async () => {
    const d = runDir()
    writeFileSync(d.cache, `x${NEEDLE}x`)
    writeFileSync(join(d.root, 'copy.txt'), NEEDLE)
    expect((await scanOf(d)).holders.sort()).toEqual([`${sep}copy.txt`, `${sep}electron-profile${sep}Cache${sep}data_0`].sort())
  })

  it.each(['EBUSY', 'EPERM'])('a file of the profile held with %s is read once it is let go: nothing is left unread, and its text is still found', async (code) => {
    const d = runDir()
    writeFileSync(d.state, `late ${NEEDLE}`)
    // Held for the first two passes, then let go.
    let refused = 0
    const scan = await scanOf(d, {
      read: (path) => {
        if (path === d.state && refused < 2) {
          refused++
          throw fault(code, path)
        }
        return readFileSync(path)
      }
    })
    expect(refused).toBe(2)
    expect(scan.passes).toBe(3)
    expect(scan.held).toEqual([])
    expect(scan.read).toContain(d.state)
    expect(scan.holders).toEqual([`${sep}electron-profile${sep}Network${sep}state.tmp`])
  })

  it('a file of the profile still held when the wait is over is reported as held and not read; every other file is read', async () => {
    const d = runDir()
    writeFileSync(d.cache, NEEDLE)
    const scan = await scanOf(d, {
      waitMs: 120,
      read: (path) => {
        if (path === d.state) throw fault('EBUSY', path)
        return readFileSync(path)
      }
    })
    expect(scan.held).toEqual([d.state])
    expect(scan.read).not.toContain(d.state)
    expect(scan.visited).toContain(d.state)
    // The held file hides nothing else: the text in the other profile file is still found.
    expect(scan.holders).toEqual([`${sep}electron-profile${sep}Cache${sep}data_0`])
  })

  it('a file of the profile gone between its listing and its read sends the walk round again, and the next pass is the answer', async () => {
    const d = runDir()
    // The helper replaces its temp file by the final name while the walk stands at it.
    const final = join(d.profile, 'Network', 'state')
    const scan = await scanOf(d, {
      read: (path) => {
        if (path === d.state) {
          writeFileSync(final, `moved ${NEEDLE}`)
          rmSync(d.state)
        }
        return readFileSync(path)
      }
    })
    expect(scan.passes).toBe(2)
    expect(scan.visited).not.toContain(d.state)
    expect(scan.read).toContain(final)
    expect(scan.holders).toEqual([`${sep}electron-profile${sep}Network${sep}state`])
  })

  // The row's claim is that the text never reaches the disk, and a temp file Chromium deletes as it ends is what a
  // regression would look like: what one pass read with the text in it stays named, whatever the next pass finds.
  it('a file of the profile that holds the text when it is read, and is gone when the walk comes round again, is still named', async () => {
    const d = runDir()
    writeFileSync(d.cache, `temp ${NEEDLE}`)
    // Pass 1, in whichever order the walk meets the two: the cache file is read with the text and then deleted, and the
    // other file is held once, which sends the walk round again.
    let held = true
    let textRead = false
    const scan = await scanOf(d, {
      read: (path) => {
        if (path === d.state && held) {
          held = false
          if (textRead) rmSync(d.cache)
          throw fault('EBUSY', path)
        }
        const bytes = readFileSync(path)
        if (path === d.cache) {
          textRead = true
          if (!held) rmSync(d.cache)
        }
        return bytes
      }
    })
    expect(scan.passes).toBe(2)
    expect(scan.visited, 'gone in the last pass').not.toContain(d.cache)
    expect(scan.held).toEqual([])
    expect(scan.holders).toEqual([`${sep}electron-profile${sep}Cache${sep}data_0`])
  })

  // A helper can also hold a name against its stat, or a folder against its listing: the same rule as a held file.
  it.each(['EBUSY', 'EPERM'])('a name of the profile whose stat fails with %s, and a folder there whose listing does, are waited for and read once let go', async (code) => {
    const d = runDir()
    writeFileSync(d.cache, `late ${NEEDLE}`)
    const cacheDir = join(d.profile, 'Cache')
    // The stat is refused in the first pass, the listing in the first two.
    const refused = { stat: 0, list: 0 }
    const scan = await scanOf(d, {
      stat: (path) => {
        if (path === d.state && refused.stat < 1) {
          refused.stat++
          throw fault(code, path)
        }
        return statSync(path)
      },
      list: (dir) => {
        if (dir === cacheDir && refused.list < 2) {
          refused.list++
          throw fault(code, dir)
        }
        return readdirSync(dir)
      }
    })
    expect(refused).toEqual({ stat: 1, list: 2 })
    expect(scan.passes).toBe(3)
    expect(scan.held).toEqual([])
    expect(scan.read).toEqual(expect.arrayContaining([d.state, d.cache]))
    expect(scan.holders).toEqual([`${sep}electron-profile${sep}Cache${sep}data_0`])
  })

  it('a folder of the profile whose listing is still refused when the wait is over is reported as held; nothing below it is read, the rest is', async () => {
    const d = runDir()
    const cacheDir = join(d.profile, 'Cache')
    const scan = await scanOf(d, {
      waitMs: 120,
      list: (dir) => {
        if (dir === cacheDir) throw fault('EPERM', dir)
        return readdirSync(dir)
      }
    })
    expect(scan.held).toEqual([cacheDir])
    expect(scan.visited).not.toContain(d.cache)
    expect(scan.read).toContain(d.state)
  })

  it.each(['EBUSY', 'EPERM'])('a stat or a listing outside the profile that fails with %s fails the scan at once', async (code) => {
    const d = runDir()
    const stat = (path: string): Stats => {
      if (path === join(d.root, 'job.json')) throw fault(code, path)
      return statSync(path)
    }
    const list = (dir: string): string[] => {
      if (dir === d.root) throw fault(code, dir)
      return readdirSync(dir)
    }
    await expect(scanOf(d, { stat })).rejects.toMatchObject({ code })
    await expect(scanOf(d, { list })).rejects.toMatchObject({ code })
  })

  it.each(['EBUSY', 'EPERM', 'ENOENT'])('a file outside the profile that fails with %s fails the scan at once', async (code) => {
    const d = runDir()
    let reads = 0
    const scan = scanOf(d, {
      read: (path) => {
        reads++
        if (path === join(d.root, 'job.json')) throw fault(code, path)
        return readFileSync(path)
      }
    })
    await expect(scan).rejects.toMatchObject({ code })
    expect(reads, 'no second pass').toBeLessThanOrEqual(3)
  })

  it('any other failure under the profile fails the scan: only a held or vanished file is waited for', async () => {
    const d = runDir()
    await expect(
      scanOf(d, {
        read: (path) => {
          if (path === d.state) throw fault('EIO', path)
          return readFileSync(path)
        }
      })
    ).rejects.toMatchObject({ code: 'EIO' })
  })

  // The real thing once (Windows): a handle that shares nothing makes Node's read fail with EBUSY, the code the rule
  // waits on, and the scan reads the file once the handle is closed.
  it.skipIf(process.platform !== 'win32')(
    'a real handle that shares nothing (Windows): the scan meets EBUSY, waits, and reads the file once it is closed',
    async () => {
      const d = runDir()
      writeFileSync(d.state, `held ${NEEDLE}`)
      const ps = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
      // Holds the file until its standard input ends.
      const holder = spawn(ps, ['-NoProfile', '-NonInteractive', '-Command', "$f = [System.IO.File]::Open($env:HR_HELD, 'Open', 'Read', 'None'); [Console]::Out.WriteLine('HELD'); [Console]::Out.Flush(); $null = [Console]::In.ReadLine(); $f.Close()"], {
        env: { ...process.env, HR_HELD: d.state },
        stdio: ['pipe', 'pipe', 'ignore'],
        windowsHide: true
      })
      holder.stdin.on('error', () => undefined)
      const ended = new Promise<void>((res) => holder.on('exit', () => res()))
      try {
        let out = ''
        holder.stdout.setEncoding('utf8').on('data', (chunk: string) => (out += chunk))
        await until(() => out.includes('HELD'), 'the holder has the file', 20_000)
        const refused: string[] = []
        const scan = scanOf(d, {
          waitMs: hangBudgetMs(20_000),
          read: (path) => {
            try {
              return readFileSync(path)
            } catch (e) {
              refused.push(String((e as NodeJS.ErrnoException).code))
              throw e
            }
          }
        })
        await until(() => refused.length > 0, 'the scan met the held file', 20_000)
        expect(refused[0]).toBe('EBUSY')
        holder.stdin.end()
        const got = await scan
        expect(got.passes).toBeGreaterThan(1)
        expect(got.held).toEqual([])
        expect(got.holders).toEqual([`${sep}electron-profile${sep}Network${sep}state.tmp`])
      } finally {
        holder.stdin.end()
        await within(ended, 'the holder ended', 20_000)
      }
    },
    testBudgetMs(60_000)
  )
})
