// Skill registry (skills plan §8 / DS1, revised §0 — uniform disk reconcile of plain folders).
//
// Disk is the source of truth for BOTH sources (app-skills/ + user-skills/); the `skills` table
// is a derived index + state cache. This module mirrors the discover+validate shape of
// `services/models.ts` and the DB-index reconcile of doc-org `collections.ts`:
//   discover (read each folder's SKILL.md, validate) → reconcile against the DB (insert new,
//   update changed, MARK-UNAVAILABLE the vanished — never blind-delete) → list/get/enable.
//
// Trust is APP-ASSIGNED here: a skill found under app-skills/ is `app`, under user-skills/ is
// `user` (a self-declared `trust` in frontmatter is already ignored by the S2 parser). A folder a
// power user drops into user-skills/ installs DISABLED (DS19) — only a deliberate zip-import via
// the Skills view (S4) installs enabled-with-warning (DS7). A DB rebuild re-derives every skill
// from disk, so there is no orphan and no recovery path (revised §0). All synchronous SQLite +
// local file reads — no network, no model calls.

import { mkdirSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { Db } from '../db'
import { removeSync } from '../fs-remove'
import { log } from '../logging'
import {
  SKILL_ANALYSIS_MODES,
  SKILL_ID_RE,
  SKILL_V1_PERMISSION_CEILING,
  failedSkillNeedsNewerApp,
  parseSemverCore,
  skillNeedsNewerApp,
  type SkillCompatibility,
  type SkillKind,
  type SkillLocalizedText,
  type SkillManifest,
  type SkillPermissions,
  type SkillTrustedLevel,
  type SkillTriggers
} from '../../../shared/skill-manifest'
import type { SkillUnavailableReason } from '../../../shared/types'
import { parseSkillManifestFromDir } from './manifest'
import { resolveSkillLimits, type SkillLimits } from './limits'

/** A skill source folder + the trust level the registry assigns to everything found in it. */
export type SkillSource = SkillTrustedLevel // 'app' | 'user' — source folder == assigned trust in v1

/** The derived registry record for one installed skill (a `skills` row, decoded). */
export interface SkillRecord {
  /** Deterministic natural key `"<source>:<id>"` (the `skills` PK). */
  installId: string
  id: string
  title: string
  version: string
  kind: SkillKind
  source: SkillSource
  /** On-disk folder BASENAME, relative to the source dir (portable; resolved by the loader). */
  path: string
  enabled: boolean
  warningAck: boolean
  trustedLevel: SkillTrustedLevel
  manifest: SkillManifest
  /** NULL = folder present; ISO timestamp = the folder vanished (mark-unavailable). */
  unavailableAt: string | null
  installedAt: string
  updatedAt: string
}

/**
 * Why a skill row is disabled (`skills.disabled_reason`, #846). Main-side only: never in `SkillRecord` /
 * `SkillInfo`. The reconcile ACTS on `'min_app_version'` alone (an app skill comes back on once this build
 * satisfies it); every other value, including one only a newer build knows, means "leave it alone". The value
 * is meaningful only while `enabled = 0`: an older build's writes can leave it stale on an enabled row.
 *   'user'            the user switched it off (the Settings toggle).
 *   'min_app_version' the app was too old for it (the reconcile insert of an app skill, the import gate).
 *   'duplicate'       DS12: a same-id sibling is the active one.
 *   'unconfirmed'     DS19: a user drop-in, which had no import confirmation.
 */
export type SkillDisabledReason = 'user' | 'min_app_version' | 'duplicate' | 'unconfirmed'

/** One validated skill found on disk during discovery (pre-reconcile). */
export interface DiscoveredSkill {
  source: SkillSource
  /** The on-disk folder basename (already SKILL_ID_RE-validated). */
  folderName: string
  manifest: SkillManifest
}

/**
 * Structural reason code per discovery error (SKA-32) — the ONLY log/IPC-safe projection of a
 * failed folder. The parallel human-readable `errors` strings may carry a (SKILL_ID_RE-validated)
 * folder path and the parser's fixed structural messages; they are for tests/debugging in-process
 * and must never be logged or sent to the renderer (§22-M1).
 * `needsNewerApp` (W-65, app-update wave T2.14): a SKILL.md this version cannot accept that declares a well-formed
 * minimum above this app (`failedSkillNeedsNewerApp`): made for a newer version, counted apart from the unreadable ones.
 */
export type SkillDiscoveryErrorCode = 'invalidFolderName' | 'unreadable' | 'invalidManifest' | 'duplicateId' | 'needsNewerApp'

export interface DiscoveryResult {
  skills: DiscoveredSkill[]
  /** One human-readable line per folder that exists but failed to parse/validate (never logged). */
  errors: string[]
  /** Structural reason codes parallel to `errors` (SKA-32) — safe to log/surface as counts+codes. */
  errorCodes: SkillDiscoveryErrorCode[]
  /** W-65 (T2.14 fix round 2): the names of the folders filed `needsNewerApp` (always valid skill ids), so the
   *  reconcile can tell which unavailable row's folder holds a skill made for a newer version. */
  needsNewerAppFolders: string[]
}

export interface ReconcileResult {
  inserted: number
  updated: number
  markedUnavailable: number
  /** #846: app skills switched back on because this build now satisfies their `minAppVersion`. */
  reenabled: number
  /** Total skills present on disk after reconcile. */
  present: number
  errors: string[]
  /** Structural reason codes parallel to `errors` (SKA-32) — safe to log/surface as counts+codes. */
  errorCodes: SkillDiscoveryErrorCode[]
  /**
   * W-65 (T2.14 fix round 2, review R2-3): the install ids of the rows this pass left unavailable because their folder
   * (the row's `path`, in its source) now holds a skill made for a newer version. Derived per pass, never stored: the
   * row's columns are a vanished folder's (F-25), and the Skills tab reads "Needs newer app" for it instead of "Files
   * missing" (`SkillInfo.unavailableReason`).
   */
  needsNewerAppRows: string[]
}

export interface ReconcileOptions {
  /** null: this build has no app-skills folder (app-update F-28), so no app skill is discovered. */
  appSkillsDir: string | null
  userSkillsDir: string
  limits?: SkillLimits
  /** Injectable clock for deterministic tests. */
  now?: () => string
  /** The running app version, for the §6.5 minAppVersion gate. Absent ⇒ treated as compatible. */
  appVersion?: string
}

/** The deterministic natural key for a skill (skills plan §8.2). */
export function skillInstallId(source: SkillSource, id: string): string {
  return `${source}:${id}`
}

interface SkillRow {
  install_id: string
  id: string
  title: string
  version: string
  kind: string
  source: string
  path: string
  enabled: number
  warning_ack: number
  trusted_level: string
  manifest_json: string
  unavailable_at: string | null
  installed_at: string
  updated_at: string
  /** #846. A plain string: a newer build may write a value this one does not know. */
  disabled_reason: string | null
}

function rowToRecord(r: SkillRow): SkillRecord {
  return {
    installId: r.install_id,
    id: r.id,
    title: r.title,
    version: r.version,
    kind: r.kind as SkillKind,
    source: r.source as SkillSource,
    path: r.path,
    enabled: r.enabled === 1,
    warningAck: r.warning_ack === 1,
    trustedLevel: r.trusted_level as SkillTrustedLevel,
    manifest: storedManifest(r),
    unavailableAt: r.unavailable_at,
    installedAt: r.installed_at,
    updatedAt: r.updated_at
  }
}

function isMapping(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

const isStringList = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string')

/** The values each permission can hold in a manifest this build wrote (`validateSkillManifest` clamps to them). */
const STORED_PERMISSION_VALUES: { [K in keyof SkillPermissions]: readonly string[] } = {
  documents: ['none', 'selected_only'],
  network: ['denied'],
  filesystem: ['none', 'skill_resources_only']
}

/**
 * App-update T2.7 fix round (R1 MJ-1 = R2 M-1): a row's cached `manifest_json`, read tolerantly. The reconcile rewrites
 * it only for a folder this build can read, so the rows read as another version wrote them are exactly those whose
 * folder it cannot read (marked unavailable). One of those whose cache is no JSON, or lacks or mistypes a member this
 * build reads, used to throw for the whole Skills list, the picker and the suggestion. Each member now falls back to this
 * build's own default where it is missing or of another shape (the v1 permission ceiling per permission, no minimum, no
 * triggers, no tools, no per-language texts; the id, title, version and kind from the row's columns), and the row shows
 * by the states it already has. A manifest this build wrote reads exactly as before.
 */
function storedManifest(r: SkillRow): SkillManifest {
  let parsed: unknown
  try {
    parsed = JSON.parse(r.manifest_json)
  } catch {
    parsed = undefined
  }
  const m = isMapping(parsed) ? parsed : {}
  const text = (v: unknown, fallback: string): string => (typeof v === 'string' ? v : fallback)

  const compat = isMapping(m.compatibility) ? m.compatibility : {}
  const compatibility: SkillCompatibility = typeof compat.minAppVersion === 'string' ? { minAppVersion: compat.minAppVersion } : {}

  const perms = isMapping(m.permissions) ? m.permissions : {}
  const permission = <K extends keyof SkillPermissions>(key: K): SkillPermissions[K] => {
    const v = perms[key]
    return (typeof v === 'string' && STORED_PERMISSION_VALUES[key].includes(v) ? v : SKILL_V1_PERMISSION_CEILING[key]) as SkillPermissions[K]
  }
  const permissions: SkillPermissions = {
    documents: permission('documents'),
    network: permission('network'),
    filesystem: permission('filesystem')
  }

  let localized: SkillManifest['localized']
  if (isMapping(m.localized)) {
    const out: NonNullable<SkillManifest['localized']> = {}
    for (const [lang, entry] of Object.entries(m.localized)) {
      if (!isMapping(entry)) continue
      const kept: SkillLocalizedText = {
        ...(typeof entry.title === 'string' ? { title: entry.title } : {}),
        ...(typeof entry.description === 'string' ? { description: entry.description } : {})
      }
      if (kept.title !== undefined || kept.description !== undefined) out[lang] = kept
    }
    if (Object.keys(out).length > 0) localized = out
  }

  const trig = isMapping(m.triggers) ? m.triggers : {}
  const triggers: SkillTriggers = {
    keywords: isStringList(trig.keywords) ? trig.keywords : [],
    mimeTypes: isStringList(trig.mimeTypes) ? trig.mimeTypes : [],
    filenamePatterns: isStringList(trig.filenamePatterns) ? trig.filenamePatterns : [],
    ...(typeof trig.autoFire === 'boolean' ? { autoFire: trig.autoFire } : {})
  }

  const analysis = SKILL_ANALYSIS_MODES.find((mode) => mode !== 'none' && mode === m.analysis)
  return {
    id: text(m.id, r.id),
    title: text(m.title, r.title),
    description: text(m.description, ''),
    version: text(m.version, r.version),
    author: text(m.author, ''),
    language: text(m.language, 'en'),
    kind: text(m.kind, r.kind) as SkillKind,
    compatibility,
    ...(localized ? { localized } : {}),
    permissions,
    allowedTools: isStringList(m.allowedTools) ? m.allowedTools : [],
    ...(typeof m.reservesTools === 'boolean' ? { reservesTools: m.reservesTools } : {}),
    ...(analysis ? { analysis } : {}),
    triggers
  }
}

/**
 * Discover + validate every skill folder under one source directory. A subdirectory with no
 * SKILL.md — or a NON-FILE SKILL.md (a directory of that name, trivially created by
 * hand-unpacking; SKA-16) — is silently skipped (not every folder is a skill); a folder whose
 * name is not a safe skill id (SKILL_ID_RE — the on-disk-name safety check) or whose SKILL.md
 * fails validation is recorded as an error and skipped. Duplicate declared ids within the same
 * source keep the first (deterministic readdir order) and record an error for the rest — they
 * cannot both own `"<source>:<id>"`. An absent/unreadable directory yields zero skills (graceful —
 * app-skills/ is empty on a fresh install). SKA-16: every per-folder read is guarded, so ONE
 * unreadable folder (EACCES, a mid-scan vanish) can never abort discovery — before this guard a
 * single throw here killed ALL reconciliation for the session (drop-ins never appeared, disk edits
 * never propagated, mark-unavailable never ran, and every import errored AFTER placing its files).
 * Pure-ish: reads disk only, no DB.
 */
export function discoverSkillsInDir(
  dir: string,
  source: SkillSource,
  /** `appVersion`: the running app's, for W-65's verdict on a failed SKILL.md (absent ⇒ '', which never gives it). */
  opts: { limits?: SkillLimits; appVersion?: string } = {}
): DiscoveryResult {
  const skills: DiscoveredSkill[] = []
  const errors: string[] = []
  const errorCodes: SkillDiscoveryErrorCode[] = []
  const needsNewerAppFolders: string[] = []
  const limits = opts.limits ?? resolveSkillLimits()

  // §22-M1 + the SKA-32 content nuance: a folder name may ride the human-readable line ONLY when
  // it is a valid skill id (then it is exactly what audit events already carry); an INVALID name
  // is arbitrary user text and is omitted — the structural code alone describes the failure.
  const pushError = (code: SkillDiscoveryErrorCode, folderName: string, detail: string): void => {
    const label = SKILL_ID_RE.test(folderName) ? `${source}-skills/${folderName}` : `${source}-skills`
    errors.push(`${label}: ${detail}`)
    errorCodes.push(code)
  }

  let entries: string[]
  try {
    entries = readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort()
  } catch {
    return { skills, errors, errorCodes, needsNewerAppFolders } // absent/unreadable dir → no skills (not an error)
  }

  const seenIds = new Map<string, string>() // declared id → folder it was first claimed by
  for (const folderName of entries) {
    // Dot-named dirs are NEVER skill packages (the `.skill-import-*`/`.skill-backup-*` lifecycle
    // names live here by design) — skip before any check, so a crash leftover younger than the
    // SKA-36 sweep's age gate doesn't surface as a "folder could not be read" error (SKA-32).
    if (folderName.startsWith('.')) continue
    const full = join(dir, folderName)
    // SKA-16: require a real SKILL.md FILE. Absent or a non-file (directory/socket) → not a skill
    // package, skip quietly; a throwing stat (EACCES) → structural error, keep discovering.
    let skillMdStat
    try {
      skillMdStat = statSync(join(full, 'SKILL.md'), { throwIfNoEntry: false })
    } catch {
      pushError('unreadable', folderName, 'the folder could not be read (skipped)')
      continue
    }
    if (!skillMdStat || !skillMdStat.isFile()) continue // not a skill package — skip quietly
    if (!SKILL_ID_RE.test(folderName)) {
      pushError('invalidFolderName', folderName, 'folder name is not a valid skill id (skipped)')
      continue
    }
    // SKA-16: the parse does further I/O (SKILL.md read, manifest.json stat) — guard it per folder
    // so a race/permission throw skips THIS folder instead of aborting the whole discovery.
    let parsed
    try {
      parsed = parseSkillManifestFromDir(full, { limits })
    } catch {
      pushError('unreadable', folderName, 'the folder could not be read (skipped)')
      continue
    }
    if (!parsed.ok || !parsed.manifest) {
      // W-65 (F-25's typed case): made for a newer version, not broken. Its own code, so Settings → Skills counts it on
      // its own line (C06/C07) instead of sending the user to look for a typo. Fail-open like the gate: on an app
      // version it cannot read, the folder stays `invalidManifest`.
      if (failedSkillNeedsNewerApp(parsed, opts.appVersion ?? '')) {
        pushError('needsNewerApp', folderName, 'the skill needs a newer app version (skipped)')
        needsNewerAppFolders.push(folderName)
        continue
      }
      // The parser's errors are fixed structural strings (content-free by SKA-31/§22-M1).
      pushError('invalidManifest', folderName, parsed.errors.join('; '))
      continue
    }
    const id = parsed.manifest.id
    const dup = seenIds.get(id)
    if (dup) {
      pushError('duplicateId', folderName, `duplicate skill id "${id}" (also in ${dup}); skipped`)
      continue
    }
    seenIds.set(id, folderName)
    skills.push({ source, folderName, manifest: parsed.manifest })
  }
  return { skills, errors, errorCodes, needsNewerAppFolders }
}

/**
 * Reconcile the `skills` table against the two source folders (disk is truth, DS1). For every
 * discovered skill: insert a NEW row (app → enabled; user drop-in → DISABLED, DS19) or update an
 * EXISTING row's derived fields while PRESERVING its user state (enabled, warning_ack) and
 * clearing any stale unavailable flag. Any DB row whose folder is gone is MARKED UNAVAILABLE — the
 * row is left in place (a transiently-unmounted drive must not lose the user's enable choice or
 * the conversations/messages references), never blind-deleted. The one exception to "preserve
 * enabled" (#846): an app skill the §6.5 version gate kept off is switched back on once this build
 * satisfies it (`disabled_reason = 'min_app_version'`, or inferred for a row an older build wrote);
 * a skill off for any other reason stays off. Idempotent: a second run over the same disk changes
 * nothing observable.
 */
export function reconcileSkills(db: Db, opts: ReconcileOptions): ReconcileResult {
  const now = (opts.now ?? (() => new Date().toISOString()))()
  const limits = opts.limits ?? resolveSkillLimits()

  // user-skills/ is the read-write area the app owns; create it so a drop-in has somewhere to
  // land. app-skills/ is read-only product content — never created here.
  try {
    mkdirSync(opts.userSkillsDir, { recursive: true })
  } catch {
    /* best-effort; discovery tolerates an absent dir */
  }

  // SKA-36: sweep crash-leftover `.skill-import-*` staging / `.skill-backup-*` dirs (dot-names are
  // excluded from discovery, so they otherwise accumulate invisibly on the portable drive forever).
  sweepStaleSkillTempDirs(opts.userSkillsDir, now)

  const app: DiscoveryResult =
    opts.appSkillsDir === null
      ? { skills: [], errors: [], errorCodes: [], needsNewerAppFolders: [] }
      : discoverSkillsInDir(opts.appSkillsDir, 'app', { limits, appVersion: opts.appVersion })
  const user = discoverSkillsInDir(opts.userSkillsDir, 'user', { limits, appVersion: opts.appVersion })
  const discovered = [...app.skills, ...user.skills]
  const errors = [...app.errors, ...user.errors]
  const errorCodes = [...app.errorCodes, ...user.errorCodes]
  // W-65 (T2.14 fix round 2): the folders made for a newer version, keyed like a row's (source, path).
  const newerFolders = new Set<string>([
    ...app.needsNewerAppFolders.map((f) => folderKey('app', f)),
    ...user.needsNewerAppFolders.map((f) => folderKey('user', f))
  ])

  const present = new Set<string>()
  let inserted = 0
  let updated = 0
  let reenabled = 0
  const appVersion = opts.appVersion ?? ''
  const knownAppVersion = parseSemverCore(appVersion) !== null // the §6.5 gate's own parse (#846 review)

  const selectStmt = db.prepare('SELECT * FROM skills WHERE install_id = ?')
  for (const d of discovered) {
    const installId = skillInstallId(d.source, d.manifest.id)
    present.add(installId)
    const manifestJson = JSON.stringify(d.manifest)
    const existing = selectStmt.get(installId) as unknown as SkillRow | undefined

    if (!existing) {
      // New discovery. A drop-in had no import-time permission confirmation, so user skills
      // install DISABLED (DS19); app skills are trusted product content and install enabled —
      // UNLESS the skill declares a newer minAppVersion than this app (§6.5), in which case it is
      // listed but kept DISABLED until the app is updated (the re-enable below, #846).
      // #846: the reason is recorded with the decision, so the re-enable below can tell the gate's "off"
      // from the user's. A drop-in is 'unconfirmed' first: even once the app is new enough it still needs
      // the user's confirmation.
      const needsNewerApp = skillNeedsNewerApp(d.manifest.compatibility.minAppVersion, appVersion)
      const enabled = d.source === 'app' && !needsNewerApp ? 1 : 0
      const disabledReason: SkillDisabledReason | null =
        d.source === 'user' ? 'unconfirmed' : needsNewerApp ? 'min_app_version' : null
      const warningAck = d.source === 'app' ? 1 : 0
      db.prepare(
        `INSERT INTO skills (install_id, id, title, version, kind, source, path, enabled,
           warning_ack, trusted_level, manifest_json, unavailable_at, installed_at, updated_at, disabled_reason)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`
      ).run(
        installId,
        d.manifest.id,
        d.manifest.title,
        d.manifest.version,
        d.manifest.kind,
        d.source,
        d.folderName,
        enabled,
        warningAck,
        d.source,
        manifestJson,
        now,
        now,
        disabledReason
      )
      inserted++
      continue
    }

    // Existing row: re-derive cached fields from disk, but PRESERVE user state (enabled,
    // warning_ack, installed_at, disabled_reason). Only write — and bump updated_at — when something
    // actually changed (incl. clearing a stale unavailable flag), so reconcile stays idempotent.
    // #846: the version-gate verdict is read BEFORE that write moves updated_at (the inference reads it).
    const gateReason = versionGateReason(existing, d.source)
    const changed =
      existing.title !== d.manifest.title ||
      existing.version !== d.manifest.version ||
      existing.kind !== d.manifest.kind ||
      existing.path !== d.folderName ||
      existing.manifest_json !== manifestJson ||
      existing.trusted_level !== d.source ||
      existing.source !== d.source ||
      existing.unavailable_at !== null
    if (changed) {
      db.prepare(
        `UPDATE skills SET title = ?, version = ?, kind = ?, source = ?, path = ?,
           trusted_level = ?, manifest_json = ?, unavailable_at = NULL, updated_at = ?
         WHERE install_id = ?`
      ).run(
        d.manifest.title,
        d.manifest.version,
        d.manifest.kind,
        d.source,
        d.folderName,
        d.source,
        manifestJson,
        now,
        installId
      )
      updated++
    }

    // #846: an app skill the version gate kept off comes back on once this build satisfies it. Only on a
    // KNOWN app version: `skillNeedsNewerApp` reads '' (or junk) as compatible, which must not count here.
    if (gateReason !== null) {
      if (knownAppVersion && !skillNeedsNewerApp(d.manifest.compatibility.minAppVersion, appVersion)) {
        if (setSkillEnabled(db, installId, true, now)) reenabled++
      } else if (gateReason === 'inferred') {
        // Record what was inferred while its evidence (installed_at = updated_at) still holds: the next
        // manifest change moves updated_at. No updated_at bump: nothing the user can see changed.
        db.prepare("UPDATE skills SET disabled_reason = 'min_app_version' WHERE install_id = ?").run(installId)
      }
    }
  }

  // Anything in the DB that disk no longer has → mark unavailable (never delete).
  // W-65 (T2.14 fix round 2, review R2-3): a row whose folder is still there but now holds a skill made for a newer
  // version is marked the same way (its columns are a vanished folder's, F-25) and named in `needsNewerAppRows`.
  let markedUnavailable = 0
  const needsNewerAppRows: string[] = []
  const rows = db.prepare('SELECT install_id, source, path FROM skills').all() as Array<{
    install_id: string
    source: string
    path: string
  }>
  for (const { install_id, source, path } of rows) {
    if (present.has(install_id)) continue
    if (markSkillUnavailable(db, install_id, now)) markedUnavailable++
    if (newerFolders.has(folderKey(source, path))) needsNewerAppRows.push(install_id)
  }

  // Safety net for the one-active-per-id invariant (DS12). The enable IPC + import already enforce
  // it, but a DB rebuild — or an app skill shipped AFTER a user skill of the same id was enabled —
  // could leave two AVAILABLE rows of one declared id enabled at once. Collapse to one here.
  enforceOneActivePerId(db, now)

  // #846 (G-13): a log line with the count, no audit event (reconcile inserts are not audited either).
  // Content-free: the count only, never an id or a title.
  if (reenabled > 0) {
    log.info('Skills re-enabled: this app now meets their minimum version', { count: reenabled })
  }

  return { inserted, updated, markedUnavailable, reenabled, present: present.size, errors, errorCodes, needsNewerAppRows }
}

/** A skill folder's key, as a row's `source` and `path` (the folder name, a valid skill id: no `/`) name it. */
function folderKey(source: string, folder: string): string {
  return `${source}/${folder}`
}

/**
 * #846: is this existing row one the version gate switched off? `'recorded'` when its reason says so;
 * `'inferred'` for a row a build without the column wrote: an app row is inserted disabled ONLY by the gate,
 * the insert sets `installed_at = updated_at` from one clock, and every later write moves `updated_at`. The one
 * writer that reuses the reconcile's clock, the DS12 safety net, never disables an app row (there is one
 * available app row per id, and it wins); every other disable (the toggle, the enable IPC's sibling disable)
 * takes a fresh clock. So "app, off, no reason, never touched since" can only be the gate's insert. A row an
 * older build touched again (updated or marked unavailable) is not inferred and stays off: fail-safe. null
 * otherwise, including any reason this build does not know.
 */
function versionGateReason(row: SkillRow, source: SkillSource): 'recorded' | 'inferred' | null {
  if (source !== 'app' || row.source !== 'app' || row.enabled !== 0) return null
  if (row.disabled_reason === 'min_app_version') return 'recorded'
  if (row.disabled_reason === null && row.installed_at === row.updated_at) return 'inferred'
  return null
}

/** Age gate for the SKA-36 temp-dir sweep: only dirs this stale are certainly not a live import. */
const SKILL_TEMP_SWEEP_MIN_AGE_MS = 60 * 60 * 1000 // 1 h

/**
 * SKA-36 (audit 2026-07-03, U7): remove crash-leftover import staging dirs (`.skill-import-*`,
 * mkdtemp'd by `importSkill` and normally consumed by the atomic rename) and stale placement
 * backups (`.skill-backup-<id>`, normally dropped at the end of the same import). Their dot-names
 * fail SKILL_ID_RE so discovery skips them — correct, but it also means nothing ever cleaned them
 * up after a crash/kill mid-import. AGE-GATED (> 1 h by mtime) so a dir a LIVE import could still
 * own is never swept — reconcile runs during `importSkill` itself (and a second window could be
 * importing concurrently), so "sweep only at startup" would not be a sufficient guard by itself.
 * Best-effort per entry: a locked dir is skipped and retried on a later reconcile.
 */
function sweepStaleSkillTempDirs(userSkillsDir: string, nowIso: string): void {
  const nowMs = Date.parse(nowIso)
  if (!Number.isFinite(nowMs)) return
  let entries
  try {
    entries = readdirSync(userSkillsDir, { withFileTypes: true })
  } catch {
    return // absent dir — nothing to sweep
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    if (!entry.name.startsWith('.skill-import-') && !entry.name.startsWith('.skill-backup-')) continue
    const full = join(userSkillsDir, entry.name)
    try {
      const st = statSync(full)
      if (nowMs - st.mtimeMs < SKILL_TEMP_SWEEP_MIN_AGE_MS) continue // possibly a live import — spare it
      removeSync(full, { recursive: true, force: true })
    } catch {
      /* locked/vanished — leave it for the next reconcile */
    }
  }
}

/** A row considered for the one-active-per-id check. */
interface ActiveRow {
  install_id: string
  id: string
  source: string
  version: string
  updated_at: string
}

/** Higher MAJOR.MINOR.PATCH first (−1 ⇒ a before b). Both are SKILL_SEMVER_RE-valid; coerce defensively. */
function compareVersionDesc(a: string, b: string): number {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) {
    const x = pa[i] ?? 0
    const y = pb[i] ?? 0
    if (x !== y) return y - x
  }
  return 0
}

/**
 * Enforce one active row per declared id across AVAILABLE rows (DS12). Among the enabled, available
 * rows sharing a declared id, keep the highest-precedence one — trust (app > user) → higher version
 * → most-recently updated → install_id — and disable the rest. Unavailable rows keep their enabled
 * flag (so a remounted drive restores the user's choice) and are never treated as "active". Returns
 * how many rows it disabled (0 in the common single-owner case — idempotent).
 */
function enforceOneActivePerId(db: Db, now: string): number {
  const rows = db
    .prepare(
      'SELECT install_id, id, source, version, updated_at FROM skills WHERE enabled = 1 AND unavailable_at IS NULL'
    )
    .all() as unknown as ActiveRow[]
  const byId = new Map<string, ActiveRow[]>()
  for (const r of rows) {
    const list = byId.get(r.id)
    if (list) list.push(r)
    else byId.set(r.id, [r])
  }
  let disabled = 0
  for (const list of byId.values()) {
    if (list.length <= 1) continue
    list.sort(
      (a, b) =>
        (a.source === 'app' ? 0 : 1) - (b.source === 'app' ? 0 : 1) ||
        compareVersionDesc(a.version, b.version) ||
        (a.updated_at < b.updated_at ? 1 : a.updated_at > b.updated_at ? -1 : 0) ||
        (a.install_id < b.install_id ? -1 : 1)
    )
    for (const loser of list.slice(1)) {
      if (setSkillEnabled(db, loser.install_id, false, now, 'duplicate')) disabled++
    }
  }
  return disabled
}

/**
 * Mark a skill unavailable: its folder vanished, so the row is flagged (not deleted) and the
 * referencing conversations/messages keep pointing at a known-but-unavailable skill. A NEW helper
 * (there is no availability-flag op in collections.ts). Sets `unavailable_at` only on first
 * detection (idempotent). Returns true if it flipped an available row to unavailable.
 */
export function markSkillUnavailable(db: Db, installId: string, now = new Date().toISOString()): boolean {
  const res = db
    .prepare('UPDATE skills SET unavailable_at = ?, updated_at = ? WHERE install_id = ? AND unavailable_at IS NULL')
    .run(now, now, installId)
  return Number(res.changes) > 0
}

/** All skills, app first then by title (stable list order for the picker/Settings). */
export function listSkills(db: Db): SkillRecord[] {
  const rows = db
    .prepare("SELECT * FROM skills ORDER BY CASE source WHEN 'app' THEN 0 ELSE 1 END, title ASC")
    .all() as unknown as SkillRow[]
  return rows.map(rowToRecord)
}

export function getSkill(db: Db, installId: string): SkillRecord | null {
  const row = db.prepare('SELECT * FROM skills WHERE install_id = ?').get(installId) as unknown as
    | SkillRow
    | undefined
  return row ? rowToRecord(row) : null
}

/** Every installed skill declaring `id` (the DS12 duplicate-id lookup, app then user). */
export function getSkillsByDeclaredId(db: Db, id: string): SkillRecord[] {
  const rows = db
    .prepare("SELECT * FROM skills WHERE id = ? ORDER BY CASE source WHEN 'app' THEN 0 ELSE 1 END")
    .all(id) as unknown as SkillRow[]
  return rows.map(rowToRecord)
}

/**
 * Flip a skill's enabled flag (persisted). Returns false if the install id is unknown. Enabling clears the
 * #846 `disabled_reason`; disabling records the caller's `reason`, `'user'` unless the caller says otherwise,
 * so the Settings toggle and every existing call keep their meaning.
 */
export function setSkillEnabled(
  db: Db,
  installId: string,
  enabled: boolean,
  now = new Date().toISOString(),
  reason: SkillDisabledReason = 'user'
): boolean {
  const res = db
    .prepare('UPDATE skills SET enabled = ?, disabled_reason = ?, updated_at = ? WHERE install_id = ?')
    .run(enabled ? 1 : 0, enabled ? null : reason, now, installId)
  return Number(res.changes) > 0
}

// ---- registry handle (wired into AppContext.skills) ---------------------------------

/** Structural summary of the LAST reconcile's discovery errors (SKA-32) — counts+codes only. */
export interface SkillReconcileStatus {
  /** Skill folders that exist but could not be read/validated on the last reconcile (W-65: not those made for a newer
   *  version, which `needsNewerAppCount` counts). */
  errorCount: number
  /** Structural reason codes (deduplicated) of the `errorCount` folders — never folder names or package content (§22-M1). */
  errorCodes: SkillDiscoveryErrorCode[]
  /** W-65 (T2.14): skill folders made for a newer version (`needsNewerApp`). Absent when there are none. */
  needsNewerAppCount?: number
}

/** The registry object carried on `AppContext.skills` — bundles the resolved dirs + a DB getter. */
export interface SkillRegistry {
  /** The app's own app-skills folder (resolveAppSkillsDir), null when the build has none. */
  readonly appSkillsDir: string | null
  readonly userSkillsDir: string
  /** The running app version (for the §6.5 minAppVersion gate at the use-sites). '' ⇒ compatible. */
  readonly appVersion: string
  reconcile(): ReconcileResult
  list(): SkillRecord[]
  get(installId: string): SkillRecord | null
  setEnabled(installId: string, enabled: boolean): boolean
  /** SKA-32: counts+codes of the last reconcile's discovery errors (zeros before the first one). */
  reconcileStatus(): SkillReconcileStatus
  /** W-65 (T2.14 fix round 2, review R2-3): why the last reconcile left this row unavailable, when it knows more than
   *  "the folder is gone": `needsNewerApp` (its folder now holds a skill made for a newer version). null otherwise. */
  unavailableReason(installId: string): SkillUnavailableReason | null
}

export interface SkillRegistryDeps {
  /** Returns the live workspace DB (throws while the vault is locked — callers guard). */
  getDb: () => Db
  appSkillsDir: string | null
  userSkillsDir: string
  limits?: SkillLimits
  /** The running app version, for the §6.5 minAppVersion gate (passed into reconcile). */
  appVersion?: string
}

/** Build the registry handle (the `services/models.ts`/manager shape, deps injected for tests). */
export function createSkillRegistry(deps: SkillRegistryDeps): SkillRegistry {
  const { getDb, appSkillsDir, userSkillsDir, limits, appVersion } = deps

  // Post-unlock lazy reconcile (the RATIFIED S3 guidance, implemented in S4). The startup
  // reconcile in main/index.ts no-ops while an encrypted DB is locked; rather than hook the
  // unlock critical path, the FIRST registry read after the first unlock reconciles disk→DB. The
  // flag is never reset, so that is once per app PROCESS, not per unlock: a skill folder copied onto
  // the drive later appears after a restart (or an import/delete, below). The flag is set only on a
  // SUCCESSFUL reconcile, so a read attempted while still locked (reconcile throws) simply retries
  // on the next read. The S4 import/delete IPC handlers
  // mutate disk and then call THIS handle's `reconcile()`, which also arms the flag and refreshes
  // the SKA-32 status summary (the installer's own internal reconcile bypasses this closure).
  let reconciledThisSession = false
  // SKA-32: the last reconcile's structural error summary, for the Settings → Skills surfacing.
  // Counts + deduplicated codes only — the human-readable strings never leave the process (§22-M1).
  let lastStatus: SkillReconcileStatus = { errorCount: 0, errorCodes: [] }
  // W-65 (R2-3): the rows the last reconcile left unavailable because their folder holds a newer version's skill.
  let newerRows: ReadonlySet<string> = new Set()
  const doReconcile = (): ReconcileResult => {
    const result = reconcileSkills(getDb(), { appSkillsDir, userSkillsDir, limits, appVersion })
    reconciledThisSession = true
    newerRows = new Set(result.needsNewerAppRows)
    // W-65: the folders made for a newer version are counted on their own; the "could not be read" count and its codes
    // are the rest. `errorCodes` is parallel to `errors`, so the codes alone give both counts.
    const unreadable = result.errorCodes.filter((code) => code !== 'needsNewerApp')
    const newer = result.errorCodes.length - unreadable.length
    lastStatus = {
      errorCount: unreadable.length,
      errorCodes: [...new Set(unreadable)],
      ...(newer > 0 ? { needsNewerAppCount: newer } : {})
    }
    return result
  }
  const ensureReconciled = (): void => {
    if (reconciledThisSession) return
    try {
      doReconcile()
    } catch {
      /* DB still locked — leave the flag unset so the next read tries again */
    }
  }

  return {
    appSkillsDir,
    userSkillsDir,
    appVersion: appVersion ?? '',
    reconcile: doReconcile,
    list: () => {
      ensureReconciled()
      return listSkills(getDb())
    },
    get: (installId) => {
      ensureReconciled()
      return getSkill(getDb(), installId)
    },
    setEnabled: (installId, enabled) => setSkillEnabled(getDb(), installId, enabled),
    reconcileStatus: () => lastStatus,
    unavailableReason: (installId) => (newerRows.has(installId) ? 'needsNewerApp' : null)
  }
}
