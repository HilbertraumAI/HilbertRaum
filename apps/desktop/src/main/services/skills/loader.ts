// Skill package loader (skills plan §8.1, revised §0 — ONE mode).
//
// Because skills are now plain folders for BOTH sources (app-skills/ + user-skills/), there is a
// single load path: "read the folder". This is a thin, source-agnostic wrapper over S2's
// `parseSkillManifestFromDir` (the single SKILL.md read+validate point) — there is no decrypt,
// no transient, no shred (DS11 revoked). It resolves a registry record's stored folder basename
// against the appropriate source directory and reads its SKILL.md (manifest + injected body).

import { join } from 'node:path'
import { statSync } from 'node:fs'
import type { SkillParseResult } from '../../../shared/skill-manifest'
import { parseSkillManifestFromDir } from './manifest'
import type { SkillRecord } from './registry'

export interface SkillLoadOptions {
  /** The app-skills directory (resolveAppSkillsDir; null: this build has none) — needed for `source === 'app'` records. */
  appSkillsDir: string | null
  /** The user-skills directory (resolveUserSkillsDir) — needed for `source === 'user'` records. */
  userSkillsDir: string
}

/**
 * The folder a row's stored `path` names in its skills folder, or null when that is no bare folder name (empty, `.`, a
 * separator, a `..`), so it would lead to another folder. The one test of a stored folder name, for the delete (app-update
 * T2.7 fix round, R2 M-2) and for the reads: the load and the export (#1048). Every `path` this app writes passes: the
 * reconcile stores a folder's own name, a valid skill id.
 */
export function skillFolderIn(baseDir: string, name: string): string | null {
  if (name === '' || name === '.' || name.includes('..') || /[\\/]/.test(name)) return null
  return join(baseDir, name)
}

/** Absolute folder of a registry record (its source dir + the stored basename); null for an app record when the
 *  build has no app skills (app-update F-28: never the drive's `app-skills/`), and for a stored name that is no bare
 *  folder name ({@link skillFolderIn}). */
export function skillRecordDir(record: SkillRecord, opts: SkillLoadOptions): string | null {
  const baseDir = record.source === 'app' ? opts.appSkillsDir : opts.userSkillsDir
  return baseDir === null ? null : skillFolderIn(baseDir, record.path)
}

// ---- Per-turn parse cache (perf) ------------------------------------------------------------
//
// `resolveTurnSkill` calls `loadSkillPackage` on the chat hot path for EVERY turn an active skill
// shapes, and the read+YAML-parse+validate is pure work that only changes when SKILL.md changes on
// disk. Measured ~0.65 ms/turn from an OS-cached SSD for a ~1.5 KB bundled skill — and HilbertRaum
// runs from a PORTABLE DRIVE where a per-turn read can cost far more, while a large user skill (cap
// 64 KB) re-parses + re-sizes every turn. We cache the parsed result keyed by the SKILL.md's
// (mtime, size) so an edit on disk (DS1/DS2 — disk is the source of truth) re-parses on the next
// turn, but an unchanged skill is a `statSync` + map hit. Content-class clean: the cache holds only
// the already-parsed manifest+body in memory, nothing is logged/audited (§22-M1). The reconcile /
// installer paths call `parseSkillManifestFromDir` DIRECTLY (not through here), so disk→DB
// reconciliation always reads fresh — only the per-turn load is cached.
interface ParseCacheEntry {
  mtimeMs: number
  size: number
  result: SkillParseResult
}
const parseCache = new Map<string, ParseCacheEntry>()

/**
 * Load a discovered skill from disk: read + validate its SKILL.md and return the manifest plus
 * the trimmed Markdown body (the instructions a later phase injects). The same one path serves
 * app and user skills (revised §0). A vanished/garbled folder surfaces as `ok: false` with a
 * friendly error, never a throw. Cached per-turn by the SKILL.md (mtime,size) — see above.
 */
export function loadSkillPackage(record: SkillRecord, opts: SkillLoadOptions): SkillParseResult {
  const dir = skillRecordDir(record, opts)
  // No app-skills folder in this build, or a stored name that is no folder name (#1048): the package is not there, the
  // parser's own "not found" answer.
  if (dir === null) return { ok: false, errors: ['SKILL.md was not found in the skill package'], notes: [] }
  let st: { mtimeMs: number; size: number }
  try {
    st = statSync(join(dir, 'SKILL.md'))
  } catch {
    // Missing / unreadable SKILL.md: can't key the cache — defer to the parser's friendly
    // `ok:false` (and don't poison the cache with a transient mount/permission failure).
    return parseSkillManifestFromDir(dir)
  }
  const hit = parseCache.get(dir)
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.result
  const result = parseSkillManifestFromDir(dir)
  parseCache.set(dir, { mtimeMs: st.mtimeMs, size: st.size, result })
  return result
}
