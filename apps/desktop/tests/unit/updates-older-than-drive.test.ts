import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { rootArtifactOf, type RootArtifact, type RootEntryKind } from '../../src/main/services/updates/drive-release'
import { olderThanDrive } from '../../src/main/services/updates/older-than-drive'
import { DESKTOP_ROOT } from '../helpers/repo-files'
import { semver } from '../helpers/update-inputs'

// App-update T7.9 part B (F-19; docs/app-updates.md §5.7 "Older than the drive", "Which systems 'have a root
// artifact'"): the older-than-drive check, the pure function the start (through update-service-deps.ts) and the update
// service call. The oracle is the golden's `check` section (tests/fixtures/updates/offers/older-than-drive.json, written
// from the record before the check existed): each vector's root entries go through `rootArtifactOf`, the function
// `rootApps` lists the root with (a link is an entry of kind `other`; a hidden Windows file is a file like any other),
// and the answer is compared whole. Where the start and the service take the answer is update-service-deps.test.ts's,
// backend-start-failure.test.ts's and updates-handoff.test.ts's.

type Entry = string | { name: string; kind?: 'file' | 'folder' | 'link'; hidden?: boolean }
interface Vector {
  id: string
  why?: string
  platform: NodeJS.Platform
  running: string
  root: Entry[]
  answer: { version: string } | null
}

const GOLDEN = JSON.parse(readFileSync(join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates', 'offers', 'older-than-drive.json'), 'utf8')) as {
  check: { why: string; vectors: Vector[] }
}

/** A root entry as `rootApps` sees it: its name and its kind by `lstat` (a link of any kind is `other`). */
function artifactOf(entry: Entry): RootArtifact | null {
  const { name, kind } = typeof entry === 'string' ? { name: entry, kind: 'file' as const } : { name: entry.name, kind: entry.kind ?? 'file' }
  const byLstat: RootEntryKind = kind === 'link' ? 'other' : kind
  return rootArtifactOf(name, byLstat)
}

describe('older than the drive: the check (older-than-drive.json `check`)', () => {
  it.each(GOLDEN.check.vectors.map((v) => [v.id, v] as const))('%s', (_id, v) => {
    const rootApps = v.root.map(artifactOf).filter((a): a is RootArtifact => a !== null)
    expect(olderThanDrive({ platform: v.platform, runningVersion: semver(v.running), rootApps })).toEqual(v.answer)
  })

  it('the section holds the eighteen vectors this file runs, every one with an answer', () => {
    expect(GOLDEN.check.vectors).toHaveLength(18)
    expect(new Set(GOLDEN.check.vectors.map((v) => v.id)).size).toBe(18)
    for (const v of GOLDEN.check.vectors) expect(Object.hasOwn(v, 'answer'), v.id).toBe(true)
  })

  // This file's own rows, beside the golden: the record's order is SemVer 2.0.0 precedence (F-4), so a pre-release is
  // below its release and build metadata takes no part; a system Node names that is neither win32 nor darwin reads as
  // linux, as the update service's `systemOf` reads it.
  it('F-4\u{2019}s order: a pre-release of the running version is not above it, its release is, build metadata is equal', () => {
    const win = (version: string): RootArtifact => ({ system: 'win32', version })
    const check = (running: string, apps: RootArtifact[]): { version: string } | null =>
      olderThanDrive({ platform: 'win32', runningVersion: semver(running), rootApps: apps })
    expect(check('1.1.0', [win('1.1.0-rc.1')])).toBeNull()
    expect(check('1.1.0-rc.1', [win('1.1.0')])).toEqual({ version: '1.1.0' })
    expect(check('1.1.0', [win('1.1.0+build.7')])).toBeNull()
    expect(check('1.1.0', [win('1.2.0-rc.2'), win('1.2.0-rc.10')])).toEqual({ version: '1.2.0-rc.10' })
  })

  // Fix round 1 (A-5): the highest version wins whatever the listing's order. Here the higher is listed first, so a
  // check that took the last artifact listed would answer null; and 1.10.0 is above 1.9.0 by number, not by text.
  it('the higher version listed first: 1.10.0 before 1.9.0, running 1.9.0, answers 1.10.0', () => {
    const rootApps = ['HilbertRaum-1.10.0-portable.exe', 'HilbertRaum-1.9.0-portable.exe'].map((name) => artifactOf(name))
    expect(rootApps).toEqual([
      { system: 'win32', version: '1.10.0' },
      { system: 'win32', version: '1.9.0' }
    ])
    expect(olderThanDrive({ platform: 'win32', runningVersion: semver('1.9.0'), rootApps: rootApps as RootArtifact[] })).toEqual({ version: '1.10.0' })
  })

  it('a system that is neither win32 nor darwin reads as linux', () => {
    const apps: RootArtifact[] = [{ system: 'linux', version: '2.0.0' }, { system: 'win32', version: '3.0.0' }]
    expect(olderThanDrive({ platform: 'freebsd', runningVersion: semver('1.0.0'), rootApps: apps })).toEqual({ version: '2.0.0' })
  })
})
