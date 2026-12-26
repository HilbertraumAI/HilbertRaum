import { readdirSync, readFileSync, statSync, type Stats } from 'node:fs'
import { join, sep } from 'node:path'

// The walk of the real-Electron PDF smoke's "#563: no file under the run directory holds the pack text" row
// (tests/integration/evidence-pack-pdf-smoke.test.ts), extracted so its rule for a file another process still has
// open can be tested where the smoke itself never runs: no CI leg installs an Electron binary.
//
// #1020: the smoke helper ends the Electron child a grace after its result appears (#934), so a Chromium helper process
// can still hold, replace or delete a file of the profile when the walk reads it. Seen once under load:
// `EBUSY: resource busy or locked, open '…\electron-profile\Network\<uuid>.tmp'`. The row's claim was not wrong; the
// walk read a folder that was still being written. So a pass that meets a held file (EBUSY, EPERM) or one that has
// vanished since its listing (ENOENT) under that folder is not the answer: the whole directory is walked again until a
// pass meets neither, within a bound. Only a file still held when the bound is reached is left unread, and it is
// reported, never passed over in silence. Anywhere else such a file fails the scan at once, as before.

export interface RunDirScanOptions {
  /** The byte strings looked for in every file read. */
  needles: readonly Buffer[]
  /** Absolute paths listed but never read: the inputs and outputs the test wrote itself. */
  skip: ReadonlySet<string>
  /** The folder another process may still be writing (the Electron profile): the only place a held file is waited for. */
  mayBeHeld: string
  /** How long passes are repeated for a held or vanished file under `mayBeHeld`, in ms. */
  waitMs: number
  /** The read of one file (a unit row injects its fault here); `readFileSync` otherwise. */
  read?: (path: string) => Buffer
}

export interface RunDirScan {
  /** Every file the last pass listed. */
  visited: string[]
  /** Every file the last pass read. */
  read: string[]
  /** The files read that hold a needle, as paths from the root. */
  holders: string[]
  /** Files under `mayBeHeld` another process still had open when the wait was over: listed, not read. */
  held: string[]
  /** How many passes it took. */
  passes: number
}

const codeOf = (e: unknown): string | undefined => (e as NodeJS.ErrnoException | null)?.code

/**
 * Reads every file under `root` except `skip` and names those that hold one of `needles`. A pass that meets, under
 * `mayBeHeld`, a file it cannot open because another process has it or a name that is gone is repeated in full, at
 * most until `waitMs` has passed; the last pass is the answer, with what it still could not open in `held`.
 */
export async function scanRunDir(root: string, o: RunDirScanOptions): Promise<RunDirScan> {
  const read = o.read ?? ((path: string): Buffer => readFileSync(path))
  const within = (path: string): boolean => path === o.mayBeHeld || path.startsWith(o.mayBeHeld + sep)
  const start = Date.now()
  for (let passes = 1; ; passes++) {
    const pass: RunDirScan = { visited: [], read: [], holders: [], held: [], passes }
    let vanished = 0
    /** Whether the error is one a folder still being written explains: then the name is gone and the pass goes on. */
    const gone = (path: string, e: unknown): boolean => {
      if (!within(path) || codeOf(e) !== 'ENOENT') return false
      vanished++
      return true
    }
    const walk = (dir: string): void => {
      let names: string[]
      try {
        names = readdirSync(dir)
      } catch (e) {
        if (gone(dir, e)) return
        throw e
      }
      for (const name of names) {
        const full = join(dir, name)
        let st: Stats
        try {
          st = statSync(full)
        } catch (e) {
          if (gone(full, e)) continue
          throw e
        }
        if (st.isDirectory()) {
          walk(full)
          continue
        }
        if (!st.isFile()) continue
        pass.visited.push(full)
        if (o.skip.has(full)) continue
        let bytes: Buffer
        try {
          bytes = read(full)
        } catch (e) {
          if (gone(full, e)) continue
          if (!within(full) || (codeOf(e) !== 'EBUSY' && codeOf(e) !== 'EPERM')) throw e
          pass.held.push(full)
          continue
        }
        pass.read.push(full)
        if (o.needles.some((n) => bytes.includes(n))) pass.holders.push(full.slice(root.length))
      }
    }
    walk(root)
    if ((pass.held.length === 0 && vanished === 0) || Date.now() - start >= o.waitMs) return pass
    await new Promise((r) => setTimeout(r, 50))
  }
}
