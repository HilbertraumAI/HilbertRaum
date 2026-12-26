import { describe, expect, it } from 'vitest'
// App-update F-28 (record docs/app-updates.md §6.2, the bullet "App skills are bundled too" and "P8's G-3 values":
// "App skills"; T8.1): a packaged app reads its own bundled app skills, exactly `<process.resourcesPath>/app-skills`, and
// never the drive's `app-skills/`; a dev build reads the checkout's. The goldens are the oracle:
// tests/fixtures/updates/overlay/skills.json, written from the record before this code (PROVENANCE.md). The real resolvers
// run over a scratch resources folder, drive root and dev checkout; what a packaged app lists comes from the real skill
// registry (its reconcile over a fresh workspace database), as main builds it (index.ts: createSkillRegistry).
import { lstatSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { createHash } from 'node:crypto'
import { resolveAppSkillsDir, resolveUserSkillsDir } from '../../src/main/services/drive'
import { createSkillRegistry } from '../../src/main/services/skills/registry'
import { skillRecordDir } from '../../src/main/services/skills/loader'
import { openFreshDb, tempRoot } from '../helpers/db-fixtures'
import { DESKTOP_ROOT } from '../helpers/repo-files'
import { writeSkillPackage } from '../helpers/skill-fixtures'

interface Case {
  id: string
  why: string
  packaged: boolean
  driveApp?: boolean
  /** placeholder path of a skill folder → words ("missing": nothing there) */
  given?: Record<string, string>
  expect: Record<string, unknown>
}

const DATA = JSON.parse(readFileSync(join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates', 'overlay', 'skills.json'), 'utf8')) as { cases: Case[] }

/**
 * The keys whose steps are not T8.1's: P8's hook (T8.3), its reconcile (T8.2) and "Go back" (T7.5b/T8.x) are what
 * `p8Writes` and `driveAppSkills` speak of. T8.1's own share of them is asserted below (the app's skill reconcile writes
 * nothing under the drive's `app-skills/`); the rest is their tasks' rows.
 */
const LATER_STEPS = new Set(['p8Writes', 'driveAppSkills'])

interface World {
  values: Record<string, string>
  resources: string
  root: string
  appPath: string
}

/**
 * Where a packaged app's resources folder lies against the drive root: beside it (Windows' portable app and Linux's
 * AppImage unpack to a temporary folder) or inside it (a macOS app at the drive root, `<root>/HilbertRaum.app/Contents/
 * Resources`). Only the second puts `<root>/app-skills` on a walk-up from the app, so each packaged case runs in both.
 */
type Layout = 'beside the drive' | 'a macOS app at the drive root'
const LAYOUTS: readonly Layout[] = ['beside the drive', 'a macOS app at the drive root']

function makeWorld(c: Case, layout: Layout): World {
  const base = tempRoot('overlay-skills')
  const root = join(base, 'drive')
  const resources = layout === 'beside the drive' ? join(base, 'resources') : join(root, 'HilbertRaum.app', 'Contents', 'Resources')
  const checkout = join(base, 'checkout')
  mkdirSync(join(resources, 'app.asar'), { recursive: true })
  mkdirSync(root, { recursive: true })
  // A dev checkout holds its app-skills/ with the app below it (the walk-up's start).
  mkdirSync(join(checkout, 'app-skills'), { recursive: true })
  mkdirSync(join(checkout, 'apps', 'desktop'), { recursive: true })
  const values = { '<resources>': resources, '<root>': root, '<checkout>': checkout }
  let bundleHasFolder = false
  for (const [at, words] of Object.entries(c.given ?? {})) {
    const m = /^(<resources>|<root>)\/([^/]+)\/(?:([^/]+)\/)?$/.exec(at)
    if (!m) throw new Error(`${c.id}: a given this harness cannot place: ${at}`)
    const parent = join(values[m[1] as '<resources>' | '<root>'], m[2])
    if (words === 'missing') {
      if (m[3] !== undefined) throw new Error(`${c.id}: "missing" names a folder of skills, not one skill: ${at}`)
      continue
    }
    if (m[3] === undefined) throw new Error(`${c.id}: a given that names no skill folder: ${at}`)
    // The bundle's and the drive's copy of one id differ in their bytes (the title names the side).
    writeSkillPackage(parent, { id: m[3], title: `${m[1] === '<resources>' ? 'Bundled' : 'Drive'} ${m[3]}` })
    if (m[1] === '<resources>' && m[2] === 'app-skills') bundleHasFolder = true
  }
  // A packaged build's bundle holds its app-skills/ unless the case says it is missing (k02) or names none of it.
  if (c.packaged && !bundleHasFolder && c.given?.['<resources>/app-skills/'] !== 'missing') mkdirSync(join(resources, 'app-skills'), { recursive: true })
  return { values, resources, root, appPath: c.packaged ? join(resources, 'app.asar') : join(checkout, 'apps', 'desktop') }
}

const fill = (w: World, text: string): string => Object.entries(w.values).reduce((t, [key, value]) => t.split(key).join(value), text)
const folder = (w: World, v: string | null): string | null => (v === null ? null : resolve(fill(w, v)))

/** Every entry under `dir` (a missing folder: none), with each regular file's sha256: the drive copy's whole state. */
function treeOf(dir: string): Record<string, string> {
  const out: Record<string, string> = {}
  const walk = (at: string): void => {
    let names: string[]
    try {
      names = readdirSync(at)
    } catch {
      return
    }
    for (const name of names) {
      const path = join(at, name)
      const rel = relative(dir, path).split(sep).join('/')
      if (lstatSync(path).isDirectory()) {
        out[`${rel}/`] = 'folder'
        walk(path)
      } else out[rel] = createHash('sha256').update(readFileSync(path)).digest('hex')
    }
  }
  walk(dir)
  return out
}

describe('F-28 golden app skills: the bundle, never the drive (T8.1; fixtures/updates/overlay/skills.json)', () => {
  const rows = DATA.cases.flatMap((c) =>
    (c.packaged ? LAYOUTS : LAYOUTS.slice(0, 1)).map((layout) => [`${c.id} (${layout})`, c, layout] as const)
  )
  it.each(rows)('%s', (_name, c, layout) => {
    const w = makeWorld(c, layout)
    const driveAppSkills = join(w.root, 'app-skills')
    const before = treeOf(driveAppSkills)
    const known = new Set(['appSkillsDir', 'listsFromDrive', 'notListed', 'invoiceFrom', 'userSkillsDir', ...LATER_STEPS])
    for (const key of Object.keys(c.expect)) expect(known.has(key), `${c.id}: a key this harness does not read: ${key}`).toBe(true)

    const appSkillsDir = resolveAppSkillsDir({ isPackaged: c.packaged, resourcesPath: w.resources, appPath: w.appPath })
    if ('appSkillsDir' in c.expect) expect(appSkillsDir).toBe(folder(w, c.expect.appSkillsDir as string | null))
    if ('userSkillsDir' in c.expect) expect(resolveUserSkillsDir(w.root)).toBe(folder(w, c.expect.userSkillsDir as string))

    // What the app lists: the registry main builds, over the resolved folder and the drive's user-skills/.
    const db = openFreshDb('overlay-skills-db')
    const opts = { appSkillsDir, userSkillsDir: resolveUserSkillsDir(w.root) }
    const registry = createSkillRegistry({ getDb: () => db, ...opts })
    registry.reconcile()
    const listed = registry.list()
    const dirOf = (id: string): string | null => {
      const record = listed.find((r) => r.id === id)
      return record ? skillRecordDir(record, opts) : null
    }
    if (c.expect.listsFromDrive === false) {
      for (const r of listed) expect(resolve(dirOf(r.id) as string).startsWith(driveAppSkills + sep), r.id).toBe(false)
    }
    for (const id of (c.expect.notListed as string[] | undefined) ?? []) expect(listed.map((r) => r.id)).not.toContain(id)
    if ('invoiceFrom' in c.expect) expect(resolve(dirOf('invoice') ?? '(not listed)')).toBe(folder(w, c.expect.invoiceFrom as string))
    // T8.1's share of "the drive's app-skills/ is left as the Kit shipped it": resolving and listing write nothing there.
    expect(treeOf(driveAppSkills)).toEqual(before)
  })
})
