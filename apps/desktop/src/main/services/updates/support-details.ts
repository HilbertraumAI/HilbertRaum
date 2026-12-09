// "Copy details for support" (app-update W-16; F-14's block, F-11's reader side; docs/app-updates.md §5.9, table B.10 and
// "The channel's values"; T6.10a): the builder of the block the update service's fifth method answers. The service
// hands it what it holds (the reads `status` uses, `findUpdates`' answer for `updates/`, the staged update and whether
// this start's sweep proved the staged state, whether a run, a discard or the sweep goes) and the calls it may make (its
// staging file-system calls, `rootApps`, `readDriveRelease`, the probe); the builder makes no read of its own beyond
// those calls, imports no Electron and takes nothing from node:fs.
//
// The form: `HilbertRaum support details`, then the fifteen fields in B.10's order, each `<label>: <value>`; a field of
// lines (`Last update results`, `Update log (last 40 lines)`) is its label alone, then each line after two spaces, or
// `<label>: <value>` with no line. Every line ends in LF. Every value passes the byte rule (a byte outside 0x20-0x7E
// becomes `?`), so the block is ASCII. A line from the drive (`update.log`, `last-result.txt`) is read one byte per
// character (latin1) and passes three steps (V8): the log redaction, the byte rule, the log redaction once more, with the
// roots the service hands in (`logRedactionRoots()`, Q6). Nothing else passes the redaction.
//
// Every file it opens goes through last-result.ts's one checked open (`readCheckedFile`, Q3): `lstat`, never through a
// link, a regular file with one name, opened read-only with O_NOFOLLOW and O_NONBLOCK on macOS and Linux, the same file
// on its descriptor; then bounded reads (the last 65,536 bytes of an append-only file, the first 65,536 of any other
// text file, the kept envelope up to its 4 MiB cap, a start file 1 MiB at a time). The envelope's verdict is kept by the
// service per SHA-256 for the process. Its one write is the probe's (`probeDrive`, handed in by the service, which counts
// it as a run). It never throws: a read that fails gives its field's recorded value.

import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { redactLogText, type LogRedactionRoots } from '../log-redact'
import { START_FILE_NAMES, type DriveReleaseRead, type RootApp } from './drive-release'
import { ENVELOPE_MAX_BYTES, readJsonObject, verifyEnvelope, type UpdateKey } from './envelope'
import { LAST_RESULT_FILE, readCheckedFile, readLastValidLines, readWindow } from './last-result'
import { readPayloadFiles } from './payload'
import { testRealFolder, type StagingContext } from './staging'
import { parseSemver } from './version'
import type { AcceptedFile } from '../../../shared/updates/types'
import type { StagingRefused, SupportEndStatus, UpdatePolicyStatus } from '../../../shared/updates/import-types'

/** The block's first line (B.10). */
export const SUPPORT_FIRST_LINE = 'HilbertRaum support details'

const NOT_A_DRIVE = 'not a prepared drive'
const NOT_CHECKED = 'not checked'
const NOT_READ = 'not read'
const NONE = 'none'
const LINE_INDENT = '  '
const LOG_LINES = 40
const RESULT_LINES = 3
const LINE_MAX_BYTES = 1_024
const APPS_SHOWN = 16
const HASH_CHUNK_BYTES = 1_048_576
const ZERO_BSIZE_CLUSTER_BYTES = 1_048_576
const FIELD_MAX_BYTES = 64

const UPDATE_LOG_FILE = 'update.log'
const UNCONFIRMED_FILE = 'unconfirmed.txt'
const APPLYING_FOLDER = 'applying'
const APPLIED_FOLDER = 'applied'
const HANDOFF_FILE = 'handoff.txt'
const IN_PROGRESS_UNKNOWN = 'yes version=unknown launches=unknown hand-offs=unknown started=unknown'

/** `updates/` as the service found it (`findUpdates`' three-way answer, V7): missing, a real folder, or no real folder. */
export type UpdatesFolderRead = { readonly kind: 'absent' } | { readonly kind: 'not-real' } | { readonly kind: 'real'; readonly dir: string }

/** The applied envelope's verdict, kept by the service per SHA-256 of its bytes: null when it did not verify; else the
 *  payload's own `version` (null when it has none) and `readPayloadFiles`' list (null when it does not read). */
export type KeptEnvelope = { readonly version: string | null; readonly files: readonly AcceptedFile[] | null } | null

/** What the service hands the builder on a prepared drive. */
export interface SupportDriveInput {
  readonly ctx: StagingContext
  readonly updates: UpdatesFolderRead
  /** The policy `status` shows (the run's own while one goes). */
  readonly policy: UpdatePolicyStatus
  readonly supportEnd: SupportEndStatus
  /** The staged update the service holds. */
  readonly staged: { readonly version: string } | null
  /** This start's sweep proved the staged state, and no run or discard has set `staged` to null since. */
  readonly stagedProven: boolean
  /** A run, a discard or the start step's sweep goes: no root listing, no release read, no probe. */
  readonly busy: boolean
  /** `rootApps(root)`: throws when the root cannot be listed. */
  readonly apps: () => readonly RootApp[]
  /** `readDriveRelease(root)`. */
  readonly driveRelease: () => DriveReleaseRead
  /** Staging's probe on `updates/`, counted as a run by the service: `busy` when a run, a discard or the sweep began;
   *  `not-real` when `updates/`, tested again right before the probe, is no real folder (the probe then never runs). */
  readonly probe: (updatesDir: string) => Promise<StagingRefused | null | 'busy' | 'not-real'>
  readonly keys: readonly UpdateKey[]
  /** The kept envelope verdicts, per SHA-256 (the service's, for the process). */
  readonly envelopes: Map<string, KeptEnvelope>
}

export interface SupportFieldsInput {
  /** The running version's text. */
  readonly appVersion: string
  /** `process.platform`, `process.getSystemVersion()` (null when it cannot be read), `process.arch`; an empty one reads
   *  `unknown` in the block. */
  readonly system: { readonly platform: string; readonly osVersion: string | null; readonly arch: string }
  /** The log redaction's roots (`logRedactionRoots()`, read at the call). */
  readonly roots: LogRedactionRoots
  /** Null on a root that is no prepared drive (V5): nothing under the root is read. */
  readonly drive: SupportDriveInput | null
}

type FieldValue = string | readonly string[]

// ---- the byte rule and the drive's lines

const isPrintable = (byte: number): boolean => byte >= 0x20 && byte <= 0x7e

/** The byte rule over a value the app holds (its UTF-8 bytes): each byte outside 0x20-0x7E becomes `?`. */
function asciiOf(value: string): string {
  let out = ''
  for (const byte of Buffer.from(value, 'utf8')) out += isPrintable(byte) ? String.fromCharCode(byte) : '?'
  return out
}

/** The byte rule over a drive line read one byte per character (each code unit is one byte). */
function asciiOfLatin1(text: string): string {
  let out = ''
  for (let i = 0; i < text.length; i++) out += isPrintable(text.charCodeAt(i)) ? text[i] : '?'
  return out
}

/** V8's three steps over one line from the drive: the redaction, the byte rule, the redaction once more. */
const threePasses = (text: string, roots: LogRedactionRoots): string => redactLogText(asciiOfLatin1(redactLogText(text, roots)), roots)

/** G0's trimming: the LF and one CR at the end removed, spaces and TABs trimmed at both ends. */
function trimmed(raw: Buffer): Buffer {
  let b = raw
  if (b.length > 0 && b[b.length - 1] === 0x0a) b = b.subarray(0, -1)
  if (b.length > 0 && b[b.length - 1] === 0x0d) b = b.subarray(0, -1)
  let start = 0
  let end = b.length
  while (start < end && (b[start] === 0x20 || b[start] === 0x09)) start++
  while (end > start && (b[end - 1] === 0x20 || b[end - 1] === 0x09)) end--
  return b.subarray(start, end)
}

interface LogLine {
  /** The line after G0's trimming, not yet copied. */
  readonly bytes: Buffer
  /** Over 1,024 bytes, or a UTF-16 line: copied as its placeholder only, never passed through the redaction. */
  readonly placeholder: boolean
  /** A whole `r1-app … startup` line (neither torn nor long), CF-40's candidate. */
  readonly r1Startup: boolean
}

/** A zero byte directly between two bytes of 0x20-0x7E: a UTF-16 line (what Windows PowerShell 5.1's `>>` appends), in
 *  which a zero byte stands beside each ASCII character, so no redaction pattern reads a name or a path in it (record
 *  §5.9 `Update log (last 40 lines)`; T6.10a fix round 1). */
function zeroBetweenPrintable(b: Buffer): boolean {
  for (let i = 1; i < b.length - 1; i++) {
    if (b[i] === 0x00 && isPrintable(b[i - 1]!) && isPrintable(b[i + 1]!)) return true
  }
  return false
}

/** One `update.log` line by F-11's reading (§5.1 G0, §5.3), or null for a blank line. Nothing is copied here: the field
 *  copies only the lines it shows (`copiedText`). */
function readLogLine(raw: Buffer): LogLine | null {
  const b = trimmed(raw)
  if (b.length === 0) return null
  if (b.length > LINE_MAX_BYTES || zeroBetweenPrintable(b)) return { bytes: b, placeholder: true, r1Startup: false }
  const opaque = b.indexOf(' d="')
  const head = opaque < 0 ? b : b.subarray(0, opaque)
  const torn = !head.every((byte) => byte === 0x09 || isPrintable(byte))
  const fields = head.toString('latin1').split(/[ \t]+/)
  return { bytes: b, placeholder: false, r1Startup: !torn && fields[0] === 'r1-app' && fields[2] === 'startup' }
}

/** A line as the block copies it (F-11's `copied`): a line over 1,024 bytes and a UTF-16 line their placeholder only,
 *  never passed through the redaction (§5.9); any other through V8's three steps. */
const copiedText = (line: LogLine, roots: LogRedactionRoots): string =>
  line.placeholder ? `[line of ${line.bytes.length} bytes not shown]` : threePasses(line.bytes.toString('latin1'), roots)

/** The lines of a window read (the first partial line dropped when the file is longer), split at LF. */
function linesOf(bytes: Buffer, cut: boolean): Buffer[] {
  let b = bytes
  if (cut) {
    const lf = b.indexOf(0x0a)
    b = lf < 0 ? Buffer.alloc(0) : b.subarray(lf + 1)
  }
  const lines: Buffer[] = []
  for (let start = 0; start <= b.length; ) {
    const lf = b.indexOf(0x0a, start)
    lines.push(b.subarray(start, lf < 0 ? b.length : lf))
    if (lf < 0) break
    start = lf + 1
  }
  return lines
}

// ---- the fields

function policyValue(policy: UpdatePolicyStatus): string {
  if (policy.install === 'managed') return 'managed'
  if (policy.install === 'invalid') return 'invalid value'
  if (policy.file === 'unreadable') return 'unreadable'
  if (policy.maxVersion !== null) return `max ${policy.maxVersion}`
  return 'allowed'
}

const supportEndValue = (end: SupportEndStatus): string => (end.state === 'month' ? end.month : end.state)

function appsValue(drive: SupportDriveInput): string {
  if (drive.busy) return NOT_CHECKED
  let apps: readonly RootApp[]
  try {
    apps = drive.apps()
  } catch {
    return NOT_READ
  }
  const entries = apps.map((app) => `${app.system}=${app.version ?? 'unknown'}`).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  if (entries.length === 0) return NONE
  const more = entries.length - APPS_SHOWN
  return entries.slice(0, APPS_SHOWN).join(', ') + (more > 0 ? `, +${more} more` : '')
}

function driveReleaseValue(drive: SupportDriveInput): string {
  if (drive.busy) return NOT_CHECKED
  let read: DriveReleaseRead
  try {
    read = drive.driveRelease()
  } catch {
    return 'unreadable'
  }
  if (read.kind === 'record') return read.appVersion.state === 'valid' ? read.appVersion.value : 'absent'
  return read.kind === 'absent' ? 'absent' : 'unreadable'
}

const codeOf = (error: unknown): unknown => (typeof error === 'object' && error !== null ? (error as { code?: unknown }).code : undefined)

/** `there` (an lstat that answered), `absent` (ENOENT), or `unknown` (any other failure). */
async function presence(ctx: StagingContext, path: string): Promise<'there' | 'absent' | 'unknown'> {
  try {
    await ctx.fs.lstat(path)
    return 'there'
  } catch (error) {
    return codeOf(error) === 'ENOENT' ? 'absent' : 'unknown'
  }
}

/** §5.3's usable version: 1 to 64 characters of [0-9A-Za-z.+-], a digit first, no `..`, no `.` at the end. */
const usableVersion = (value: string): boolean => /^[0-9][0-9A-Za-z.+-]{0,63}$/.test(value) && !value.includes('..') && !value.endsWith('.')

/** `handoff.txt`'s version as the apply reads it (§5.5 "Reading `handoff.txt`"): the first line whose first field is
 *  `version` decides; printed only with exactly two fields and a usable value. */
async function handoffVersion(ctx: StagingContext, path: string): Promise<string> {
  const read = await readCheckedFile(path, ctx.fs, ctx.platform, (handle, size) => readWindow(handle, size, 'start'))
  if (read.kind !== 'read') return 'unknown'
  for (const raw of linesOf(read.value.bytes, false)) {
    const text = trimmed(raw).toString('latin1')
    const fields = text === '' ? [] : text.split(/[ \t]+/)
    if (fields[0] !== 'version') continue
    return fields.length === 2 && usableVersion(fields[1]!) ? fields[1]! : 'unknown'
  }
  return 'unknown'
}

async function inProgressValue(ctx: StagingContext, updatesDir: string): Promise<string> {
  const applying = join(updatesDir, APPLYING_FOLDER)
  if ((await presence(ctx, applying)) === 'absent') return 'no'
  if ((await testRealFolder(ctx, applying)) !== 'real') return IN_PROGRESS_UNKNOWN
  const version = await handoffVersion(ctx, join(applying, HANDOFF_FILE))
  const count = async (prefix: string): Promise<string> => {
    let n = 0
    for (let i = 1; i <= 3; i++) {
      const at = await presence(ctx, join(applying, `${prefix}-${i}`))
      if (at === 'unknown') return 'unknown'
      if (at === 'there') n++
    }
    return String(n)
  }
  const launches = await count('launch')
  const handoffs = await count('finish')
  const startedAt = await presence(ctx, join(applying, 'started'))
  const started = startedAt === 'unknown' ? 'unknown' : startedAt === 'there' ? 'yes' : 'no'
  return `yes version=${version} launches=${launches} hand-offs=${handoffs} started=${started}`
}

/** `unconfirmed.txt` by §5.3's rule after G0 (the app's reading, §5.9 `Unconfirmed`). */
async function unconfirmedValue(ctx: StagingContext, updatesDir: string): Promise<string> {
  const read = await readCheckedFile(join(updatesDir, UNCONFIRMED_FILE), ctx.fs, ctx.platform, (handle, size) => readWindow(handle, size, 'start'))
  if (read.kind === 'absent' || read.kind === 'failed') return NONE
  if (read.kind === 'not-a-file') return 'damaged'
  for (const raw of linesOf(read.value.bytes, false)) {
    const line = raw.length > 0 && raw[raw.length - 1] === 0x0d ? raw.subarray(0, -1) : raw
    if (!line.every((byte) => byte === 0x09 || isPrintable(byte))) continue
    const b = trimmed(line)
    if (b.length > LINE_MAX_BYTES || b.length === 0) continue
    const fields = b.toString('latin1').split(/[ \t]+/)
    const [version, token] = fields
    if (fields.length >= 2 && version!.length <= FIELD_MAX_BYTES && parseSemver(version) !== null && token!.length <= FIELD_MAX_BYTES) return version!
    return 'damaged'
  }
  return 'damaged'
}

async function lastResultsValue(ctx: StagingContext, updatesDir: string, roots: LogRedactionRoots): Promise<FieldValue> {
  const lines = await readLastValidLines(join(updatesDir, LAST_RESULT_FILE), ctx.fs, ctx.platform, RESULT_LINES)
  return lines.length === 0 ? NONE : lines.map((line) => threePasses(line.text, roots))
}

/** The last 40 non-empty lines of `update.log`, and CF-40's newest whole `r1-app … startup` line put first when it is
 *  not among them. Only those (at most 41) are copied: the window's other lines are read for CF-40's test alone, so the
 *  redaction's cost is bounded by the lines shown, never by the window (T6.9b lens 2 m-1; record §5.9 V7). */
async function updateLogValue(ctx: StagingContext, updatesDir: string, roots: LogRedactionRoots): Promise<FieldValue> {
  const read = await readCheckedFile(join(updatesDir, UPDATE_LOG_FILE), ctx.fs, ctx.platform, (handle, size) => readWindow(handle, size, 'end'))
  if (read.kind !== 'read') return NONE
  const lines: LogLine[] = []
  for (const raw of linesOf(read.value.bytes, read.value.cut)) {
    const line = readLogLine(raw)
    if (line !== null) lines.push(line)
  }
  const shown = lines.slice(-LOG_LINES)
  let startup = -1
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i]!.r1Startup) {
      startup = i
      break
    }
  }
  if (startup >= 0 && startup < lines.length - LOG_LINES) shown.unshift(lines[startup]!)
  return shown.length === 0 ? NONE : shown.map((line) => copiedText(line, roots))
}

async function freeSpaceValue(ctx: StagingContext): Promise<string> {
  let info: { bsize: number; bavail: number }
  try {
    info = await ctx.fs.statfs(ctx.root)
  } catch {
    return 'unknown'
  }
  const cluster = info.bsize > 0 ? info.bsize : ZERO_BSIZE_CLUSTER_BYTES
  const free = Math.min(Number(info.bavail) * cluster, Number.MAX_SAFE_INTEGER)
  return Number.isSafeInteger(free) && free >= 0 ? `${free} bytes` : 'unknown'
}

async function driveWritableValue(drive: SupportDriveInput, updatesDir: string): Promise<string> {
  if (drive.busy) return NOT_CHECKED
  const answer = await drive.probe(updatesDir)
  if (answer === 'busy' || answer === 'not-real') return NOT_CHECKED
  return answer === null ? 'yes' : `no code=${answer.refusal.code}`
}

/** The applied envelope's verdict, verified now (`readPayloadFiles` takes this verification's own result, CF-51). */
function verdictOf(bytes: Buffer, keys: readonly UpdateKey[], runningVersion: string): KeptEnvelope {
  const verified = verifyEnvelope(bytes, keys, runningVersion)
  if (!verified.verified) return null
  const files = readPayloadFiles(verified)
  const payload = readJsonObject(verified.payload)
  const version = payload !== null && Object.hasOwn(payload, 'version') && typeof payload.version === 'string' ? payload.version : null
  return { version, files }
}

/** One start file against its entry: `same`, `different` (a size that differs, a link or a folder at the name, a hash
 *  that differs), `missing`, or null for a read that failed. */
async function startFileState(ctx: StagingContext, entry: AcceptedFile): Promise<string | null> {
  const read = await readCheckedFile(join(ctx.root, entry.installAs!), ctx.fs, ctx.platform, async (handle, size) => {
    if (size !== entry.size) return 'different'
    const hash = createHash('sha256')
    const chunk = Buffer.alloc(Math.max(1, Math.min(HASH_CHUNK_BYTES, size)))
    let position = 0
    while (position < size) {
      const { bytesRead } = await handle.read(chunk, 0, Math.min(chunk.length, size - position), position)
      if (!(bytesRead > 0)) break
      hash.update(chunk.subarray(0, bytesRead))
      position += bytesRead
    }
    return position === size && hash.digest('hex') === entry.sha256 ? 'same' : 'different'
  })
  if (read.kind === 'read') return read.value
  if (read.kind === 'absent') return 'missing'
  return read.kind === 'not-a-file' ? 'different' : null
}

async function startFilesValue(drive: SupportDriveInput, updatesDir: string, runningVersion: string): Promise<string> {
  const { ctx } = drive
  if (drive.keys.length === 0) return NOT_CHECKED
  const applied = join(updatesDir, APPLIED_FOLDER)
  if ((await testRealFolder(ctx, applied)) !== 'real') return NOT_CHECKED
  const read = await readCheckedFile(join(applied, `${runningVersion}.dsse.json`), ctx.fs, ctx.platform, async (handle, size) =>
    size > ENVELOPE_MAX_BYTES ? null : (await readWindow(handle, size, 'start', ENVELOPE_MAX_BYTES)).bytes
  )
  if (read.kind !== 'read' || read.value === null) return NOT_CHECKED
  const sha = createHash('sha256').update(read.value).digest('hex')
  let kept = drive.envelopes.get(sha)
  if (kept === undefined) {
    kept = verdictOf(read.value, drive.keys, runningVersion)
    drive.envelopes.set(sha, kept)
  }
  if (kept === null || kept.files === null || kept.version !== runningVersion) return NOT_CHECKED
  const parts: string[] = []
  for (const name of START_FILE_NAMES) {
    const entry = kept.files.find((file) => file.installAs === name)
    if (entry === undefined) {
      parts.push(`${name}=not listed`)
      continue
    }
    const state = await startFileState(ctx, entry)
    if (state === null) return NOT_CHECKED
    parts.push(`${name}=${state}`)
  }
  return parts.join(', ')
}

/** A field's value, or its recorded value when a call threw (the builder never rejects). */
async function guarded(fallback: FieldValue, read: () => FieldValue | Promise<FieldValue>): Promise<FieldValue> {
  try {
    return await read()
  } catch {
    return fallback
  }
}

function fieldLines(label: string, value: FieldValue): string[] {
  if (typeof value === 'string') return [`${label}: ${asciiOf(value)}`]
  return [`${label}:`, ...value.map((line) => `${LINE_INDENT}${asciiOfLatin1(line)}`)]
}

/**
 * The block's lines from `App version` to `Drive writable` (everything but the first line and `Reference`), which the
 * service keeps for 250 ms (V7). Never throws.
 */
export async function buildSupportFields(input: SupportFieldsInput): Promise<string[]> {
  const { system } = input
  const head = [
    ...fieldLines('App version', input.appVersion),
    // An empty part is one that cannot be read, as null is (T6.9b lens 2 m-5: an empty system version left two blanks).
    ...fieldLines('System', `${system.platform || 'unknown'} ${system.osVersion || 'unknown'} ${system.arch || 'unknown'}`)
  ]
  const drive = input.drive
  if (drive === null) {
    const labels = ['Apps on the drive', 'Start files', 'Drive release record', 'Support end', 'Update policy', 'Staged update', 'Update in progress', 'Unconfirmed', 'Last update results', 'Update log (last 40 lines)', 'Free space', 'Drive writable']
    return [...head, ...labels.flatMap((label) => fieldLines(label, NOT_A_DRIVE))]
  }
  const { ctx, updates } = drive
  const roots = input.roots
  // The two synchronous reads first, with no await before or between them, so `busy` is as the call found it (V7): a run
  // or a discard that begins later finds both reads done.
  const apps = appsValue(drive)
  const release = driveReleaseValue(drive)
  // The folder row decides first (§5.9 "`updates/` missing, or no real folder"): a missing `updates/` gives each of its
  // seven fields its own value, one that is no real folder `not read`, and nothing under it is read.
  const dir = updates.kind === 'real' ? updates.dir : null
  const folder = (missing: FieldValue, read: (dir: string) => FieldValue | Promise<FieldValue>, fallback: FieldValue): Promise<FieldValue> =>
    dir !== null ? guarded(fallback, () => read(dir)) : Promise.resolve(updates.kind === 'absent' ? missing : NOT_READ)
  const startFiles = await folder(NOT_CHECKED, (at) => startFilesValue(drive, at, input.appVersion), NOT_CHECKED)
  const staged = await folder(NONE, () => drive.staged?.version ?? (drive.stagedProven ? NONE : NOT_CHECKED), NOT_CHECKED)
  const inProgress = await folder('no', (at) => inProgressValue(ctx, at), IN_PROGRESS_UNKNOWN)
  const unconfirmed = await folder(NONE, (at) => unconfirmedValue(ctx, at), NONE)
  const results = await folder(NONE, (at) => lastResultsValue(ctx, at, roots), NONE)
  const updateLog = await folder(NONE, (at) => updateLogValue(ctx, at, roots), NONE)
  const free = await guarded('unknown', () => freeSpaceValue(ctx))
  const writable = await folder('not checked (no updates folder)', (at) => driveWritableValue(drive, at), NOT_CHECKED)
  return [
    ...head,
    ...fieldLines('Apps on the drive', apps),
    ...fieldLines('Start files', startFiles),
    ...fieldLines('Drive release record', release),
    ...fieldLines('Support end', supportEndValue(drive.supportEnd)),
    ...fieldLines('Update policy', policyValue(drive.policy)),
    ...fieldLines('Staged update', staged),
    ...fieldLines('Update in progress', inProgress),
    ...fieldLines('Unconfirmed', unconfirmed),
    ...fieldLines('Last update results', results),
    ...fieldLines('Update log (last 40 lines)', updateLog),
    ...fieldLines('Free space', free),
    ...fieldLines('Drive writable', writable)
  ]
}

/** The block as the channel answers it: the first line, `Reference`, then the fields; every line ends in LF. */
export function supportBlockText(reference: string, fields: readonly string[]): string {
  return `${[SUPPORT_FIRST_LINE, ...fieldLines('Reference', reference), ...fields].join('\n')}\n`
}
