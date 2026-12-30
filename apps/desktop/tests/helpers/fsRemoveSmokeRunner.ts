import { app } from 'electron'
import { chmodSync, closeSync, mkdirSync, openSync, readdirSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { removeSync } from '../../src/main/services/fs-remove'
import { writeSmokeResult } from './electron-smoke-child'

// REAL-Electron runner for #1112 — NOT a test file. `tests/unit/fs-remove.test.ts` bundles this entry with esbuild and
// spawns it under the locally installed Electron binary, so `removeSync` (bundled from `src/main/services/fs-remove.ts`)
// runs in Electron's main process on the Node build the app ships. There, `fs.rmSync` of a file another handle holds
// leaves the name "delete pending" (a rename onto it fails with EPERM), fails on a folder holding such a file, and fails
// on a read-only file; host Node, where CI runs, shows none of it. Each case removes the path while this process holds
// a file open (as an antivirus scan does, with delete sharing on), then writes what the name allows afterwards.
//
// argv (last two): <resultPath> <scratch folder>

const [resultPath, scratch] = process.argv.slice(-2)

/** 'ok', or the error code the step threw. */
function attempt(step: () => void): string {
  try {
    step()
    return 'ok'
  } catch (err) {
    return `ERR ${String((err as NodeJS.ErrnoException).code)}`
  }
}

function heldFile(dir: string, then: (name: string, next: string) => void): Record<string, string> {
  mkdirSync(dir)
  const name = join(dir, 'held.enc')
  const next = join(dir, 'next.tmp')
  writeFileSync(name, 'old')
  writeFileSync(next, 'new')
  const fd = openSync(name, 'r')
  try {
    const remove = attempt(() => removeSync(name, { force: true }))
    const listed = String(readdirSync(dir).includes('held.enc'))
    return { remove, listed, after: attempt(() => then(name, next)) }
  } finally {
    closeSync(fd)
  }
}

function heldInFolder(dir: string): Record<string, string> {
  mkdirSync(dir)
  const folder = join(dir, 'stage')
  mkdirSync(join(folder, 'inner'), { recursive: true })
  const held = join(folder, 'inner', 'held.bin')
  writeFileSync(held, 'x')
  const fd = openSync(held, 'r')
  try {
    const remove = attempt(() => removeSync(folder, { recursive: true, force: true }))
    return { remove, listed: String(readdirSync(dir).includes('stage')), after: attempt(() => mkdirSync(folder)) }
  } finally {
    closeSync(fd)
  }
}

function readOnlyFile(dir: string): Record<string, string> {
  mkdirSync(dir)
  const name = join(dir, 'read-only.bin')
  writeFileSync(name, 'x')
  chmodSync(name, 0o444)
  const remove = attempt(() => removeSync(name))
  return { remove, listed: String(readdirSync(dir).includes('read-only.bin')) }
}

/** The test made `tree/link`, a junction whose removal an access rule refuses (#1141), and looks behind it afterwards. */
function refusedLinkInFolder(dir: string): Record<string, string> {
  const tree = join(dir, 'tree')
  const remove = attempt(() => removeSync(tree, { recursive: true, force: true }))
  return { remove, listed: String(readdirSync(tree).includes('link')) }
}

app.whenReady().then(() => {
  let rows: Record<string, Record<string, string>> = {}
  let error: string | undefined
  try {
    rows = {
      'held file, then a rename onto its name': heldFile(join(scratch!, 'rename'), (name, next) => renameSync(next, name)),
      'held file, then a new file at its name': heldFile(join(scratch!, 'create'), (name) =>
        writeFileSync(name, 'fresh', { flag: 'wx' })
      ),
      'folder holding a held file, then a folder at its name': heldInFolder(join(scratch!, 'folder')),
      'read-only file': readOnlyFile(join(scratch!, 'read-only')),
      ...(process.platform === 'win32' && {
        'folder holding a refused link': refusedLinkInFolder(join(scratch!, 'refused'))
      })
    }
  } catch (err) {
    error = String(err)
  }
  writeSmokeResult(resultPath!, { electron: process.versions.electron, rows, error })
  app.exit(0)
})
