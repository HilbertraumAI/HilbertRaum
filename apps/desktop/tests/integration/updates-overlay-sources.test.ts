import { describe, expect, it } from 'vitest'
// App-update F-28 (record docs/app-updates.md §6.2 "P8's G-3 values": "The bundled manifests", "The overlay"; T8.1):
// which folders are the app's bundle and the drive's overlay. The goldens are the oracle:
// tests/fixtures/updates/overlay/sources.json, written from the record before this code (PROVENANCE.md). The two real
// functions run in main's order (index.ts): `resolveBundledManifestsDir` over a scratch resources folder and dev
// checkout, then `resolveManifestSources` with the case's packaged flag, its `isDriveApp` answer, its variable and its
// system. The system is handed in, so a case of any system runs on any host (only the comparison with the bundle
// depends on it: without case on win32, byte for byte elsewhere, as §5.4 compares paths). Whether an overlay can be used
// is discovery.json's (updates-overlay-discovery.test.ts), not this file's.
import { mkdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { resolveBundledManifestsDir, resolveManifestSources } from '../../src/main/services/models'
import { tempRoot } from '../helpers/db-fixtures'
import { DESKTOP_ROOT } from '../helpers/repo-files'

type Os = 'win32' | 'darwin' | 'linux'
interface Case {
  id: string
  why: string
  os?: Os | Os[]
  packaged: boolean
  driveApp: boolean
  env: string | null
  given?: string
  expect: { bundled: string | null; overlay: string | null }
}

const OSES: Os[] = ['win32', 'darwin', 'linux']
const DATA = JSON.parse(readFileSync(join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates', 'overlay', 'sources.json'), 'utf8')) as { cases: Case[] }

interface World {
  /** placeholder → its value on this host */
  values: Record<string, string>
  resources: string
  root: string
  appPath: (packaged: boolean) => string
}

/** A scratch world: `<resources>` (with its `model-manifests/` unless the case says it does not exist), the drive root,
 *  and a dev checkout holding `model-manifests/` with the app below it. */
function makeWorld(c: Case): World {
  const base = tempRoot('overlay-sources')
  const resources = join(base, 'resources')
  const root = join(base, 'drive')
  const checkout = join(base, 'checkout')
  const values: Record<string, string> = {
    '<resources>': resources,
    // The schema: "<RESOURCES> is <resources> in upper case" (ASCII letters, the fold §5.4 applies on win32).
    '<RESOURCES>': resources.replace(/[a-z]/g, (ch) => ch.toUpperCase()),
    '<root>': root,
    '<checkout>': checkout,
    '<cwd>': process.cwd()
  }
  const absent = new Set<string>()
  if (c.given !== undefined) {
    const m = /^(<[A-Za-z]+>(?:\/[^ ]+)?) does not exist$/.exec(c.given)
    if (!m) throw new Error(`${c.id}: a given this harness cannot place: ${c.given}`)
    absent.add(m[1])
  }
  if (!absent.has('<resources>/model-manifests')) mkdirSync(join(resources, 'model-manifests'), { recursive: true })
  mkdirSync(join(resources, 'app.asar'), { recursive: true })
  mkdirSync(join(checkout, 'model-manifests'), { recursive: true })
  mkdirSync(join(checkout, 'apps', 'desktop'), { recursive: true })
  mkdirSync(root, { recursive: true })
  return {
    values,
    resources,
    root,
    appPath: (packaged) => (packaged ? join(resources, 'app.asar') : join(checkout, 'apps', 'desktop'))
  }
}

/** A case's text with its placeholders put in (longest first, so `<RESOURCES>` never reads as `<resources>`). */
function fill(w: World, text: string): string {
  return Object.keys(w.values)
    .sort((a, b) => b.length - a.length)
    .reduce((t, key) => t.split(key).join(w.values[key]), text)
}

const runs = DATA.cases.flatMap((c) => {
  const oses = c.os === undefined ? OSES : Array.isArray(c.os) ? c.os : [c.os]
  return oses.map((os) => [c.id, os, c] as const)
})

describe('F-28 golden manifest sources: the bundle and the overlay (T8.1; fixtures/updates/overlay/sources.json)', () => {
  it.each(runs)('%s on %s', (_id, os, c) => {
    const w = makeWorld(c)
    const bundled = resolveBundledManifestsDir({ isPackaged: c.packaged, resourcesPath: w.resources, appPath: w.appPath(c.packaged) })
    const got = resolveManifestSources({
      bundled,
      isPackaged: c.packaged,
      driveApp: c.driveApp,
      driveRoot: w.root,
      envDir: c.env === null ? undefined : fill(w, c.env),
      platform: os
    })
    // An expected folder is compared as this host's path.resolve spells it (the record's "after path.resolve").
    const folder = (v: string | null): string | null => (v === null ? null : resolve(fill(w, v)))
    expect(got).toEqual({ bundled: folder(c.expect.bundled), overlay: folder(c.expect.overlay) })
  })
})
