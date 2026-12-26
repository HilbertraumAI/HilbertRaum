#!/usr/bin/env node
// The update-file builder (app-update P5, T5.4; W-23, W-76, F-16's writer side, G-5 (c), G-27 (a), G-36; plan Δ-41,
// Δ-79 rows 13, 17, 38, Δ-81 R7, R13; docs/app-updates.md §2.4 (`files[]`, `group`, `install_as`, the members' row), §4.3
// (the container), §5.5 "Name tables", §6.5, §9.3 step 3, §9.4, §10.8). Member 0 is the signed envelope, so the owner runs
// it after the offline signing, on any computer of theirs (it needs no key), and uploads what it writes to the draft
// release beside the envelope (record §9.3 step 3):
//
//   node scripts/release/build-hrupdate.mjs --envelope <the signed hilbertraum-release.dsse.json> --artifacts <folder of
//     the three apps> --checkout <the release commit's checkout> --apply <folder of apply.cmd and apply.sh> --out-dir
//     <folder for the update files> [--mirror-only] [--keys-of <the older release tag sign-release --keys-of named>]
//   node scripts/release/build-hrupdate.mjs --key-proof --envelope <the envelope sign-release --key-proof wrote>
//     --checkout <the candidate's checkout> --out-dir <folder for the proof file>
//
// What it writes (record §9.4, the owner's names): HilbertRaum_Update_<version>.hrupdate with every member, and one file
// per single system, HilbertRaum_Update_<version>_windows.hrupdate, …_mac.hrupdate and …_linux.hrupdate, each keeping whole
// the groups of its system (make-payload's groupsForSystems: the system's own, and `posix` for macOS and Linux) and every
// member without a group, and dropping every other group whole. The underscore keeps every name outside the
// HilbertRaum-* prefix that the start files and the sell gate match. Into --out-dir, an existing folder, never over a
// file: a folder that holds one of the four names already is refused.
//
// Each file is F-16's ustar subset (record §4.3, table A.2), written here in process with node:fs (no OS tar, whose
// records and extension headers release 1's reader refuses): member 0 the envelope's bytes as given, under
// hilbertraum-release.dsse.json; then the payload's members the file keeps, in this order (plan T5.4; record §4.3 lets
// the members after member 0 stand in any order): the apps (Windows, macOS, Linux), the start files and READ ME
// FIRST.txt (in drive-release.ts's START_FILE_NAMES order), the apply scripts (apply.cmd, apply.sh). Each is a 512-byte
// header in the writer's bytes of record §4.3, the member's bytes, zeros to a multiple of 512; then two zero blocks and
// the end of the file. No clock is read and no name, mode or date of a source file is used: the same inputs give the same
// bytes.
//
// The members are the payload's files[], read from the envelope's payload, which is decoded here and held to the writer
// duties (writer-duties.mjs) but not verified (check-draft verifies it under every supported tag's key set). Each member
// comes from where make-payload took it: an app from --artifacts, an apply script from --apply, a start file or READ ME
// FIRST.txt from the checkout's launchers/ under its root name (`install_as`, else its member name); its entry must be the
// one make-payload writes (the name, the role, the group and `install_as`). Each source is found by its exact name in its
// folder's listing and must be a regular file of the size and sha256 its entry names, all checked before anything is
// written, and each copy is hashed again while it is written. A member make-payload does not write (an engine archive or
// a kiwix source, record §6.5's escape hatch, which needs make-payload's and this builder's support first; the notices,
// which the app bundles, record §6.2) is refused by name.
//
// The sizes (G-27 (a), record §9.4): each file's size is known from the payload before a source is read. A file at or
// above GitHub's 2 GiB per-asset limit (2,147,483,648 bytes: GitHub takes only files under it) is refused unless
// --mirror-only is passed, and is then for the project's mirror only (O14), which a line says: no draft lists it, so
// check-draft reads it through its own --mirror-only (issue #1078). Every run that writes prints each file's size and its
// headroom below the limit, and a warning for a file at or above 1.9 GiB.
//
// The read-back (Δ-81 R7): every file written is read back before the run ends, (1) through release 1's reader
// (updates/bundle.ts, readUpdateFile, loaded through trust-core.mjs) on each system whose app it carries, under the
// checkout's keys.json, with the payload's own floors as the host values, `min_upgrade_from` (or 0.0.0-0) as the running
// version and `issued` as the clock: it must answer "checked", with member 0 the envelope byte for byte and exactly the
// file's members present; and (2) member by member against P6's goldens (the checkout's
// apps/desktop/tests/fixtures/updates/golden.hrupdate and golden-win32-only.hrupdate, record §10.8): member 0 first, then
// the members in the order above, each header the goldens' header with only its name, its size and its checksum its own
// (so the fields release 1's reader ignores too), each member's bytes the sha256 of its entry, the padding zero, and the
// goldens' end, two zero blocks and then the end of the file. The goldens are read before anything is written and must
// themselves be update files whose headers are all of one form. A mismatch removes every file this run wrote and ends
// the run with exit 1.
//
// --keys-of <tag> (the custody case, record §2.2; issue #1074): (1) runs under the keys.json of that older release tag, the
// set sign-release --keys-of signed with, read and refused by the signer's own function (a v* tag of the checkout, not the
// release's own, its set neither unreadable nor empty). It changes no byte of a file. The set used is printed, with a line
// that it shows nothing about a supported version (check-draft decides that), and, as (1) no longer holds the checkout's
// own keys.json, a warning when no key there verifies member 0: that release cannot verify itself, and the sell gate
// builds no Kit from it. The checkout's own keys.json must still read and hold a key.
//
// What it does not check: that the envelope's signature is genuine or by a key a supported tag holds (the read-back needs
// a key of the checkout's keys.json, or with --keys-of of the named tag's, that verifies member 0, nothing more: an
// envelope that no key there verifies is refused; check-draft is the authority, record §9.3 step 4); that the files are the
// ones the owner smoke-tested (the signer's rebuild compares them with the payload it signs); the name tables of the apply
// scripts (check-draft); the reader's data pass (check-draft's stand-in stages every member of every update file on the
// draft and in its --mirror-only folder). It writes nothing but the update files. An envelope whose payload's version is
// a key proof's (its A-Z fold starts 0.0.0-keyproof) is refused here: a key proof is packed with --key-proof alone.
//
// The key-proof mode (--key-proof; record §2.8 "The packer", T5.7 M-1): it packs the envelope sign-release --key-proof
// writes, for the owner's key proof on the release candidate, and nothing else. The envelope's payload must be the key
// proof's payload sign-release writes (its keyProofPayload: release 1's fixed values, a version KEY_PROOF_VERSION matches,
// 0.0.0-keyproof.<n>, no member), byte for byte; a release's envelope is refused. It writes one file,
// HilbertRaum_Update_<that version>.hrupdate (record §9.4's rule; its version marks it, and no release has such a
// version), holding member 0 alone and the end blocks, into --out-dir as above, and reads it back: (1) release 1's reader
// (readUpdateFile) on each system release 1 knows, under the checkout's keys.json, running the candidate's version (the
// checkout's apps/desktop/package.json, held to the version duty) on sign-release's key-proof host (keyProofInputs): each
// must answer UPD-SAME-OR-OLDER, which the reader gives only after the signature verified; "checked" (the file would
// install) or any other answer, an unknown signer included, removes the file and ends the run with exit 1; (2) member 0
// and the end against the form of P6's goldens, as in the release mode. It checks no clean tree or tag of the checkout
// (the signer did, at the signing) and prints that the file is never uploaded or published (record §2.8). What it does
// not check: that the candidate binary answers so (the owner's step on each sold system's draft asset, record §2.8).
//
// The trust core is loaded through trust-core.mjs (Node 22.18 or later, type stripping; one line otherwise). Node may
// print a MODULE_TYPELESS_PACKAGE_JSON warning when it loads the modules: harmless; `node --no-warnings` silences it.
//
// Exit codes: 0 written · 1 refused or failed (one line; nothing left behind) · 2 usage.

import { createHash } from 'node:crypto'
import { closeSync, fstatSync, fsyncSync, lstatSync, openSync, readdirSync, readFileSync, readSync, realpathSync, unlinkSync, writeSync } from 'node:fs'
import * as fsp from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { KEYS_JSON, loadTrustCore, readKeysJsonFile, TrustCoreError } from './trust-core.mjs'
import { makeWriterDuties, readStrictJson } from './writer-duties.mjs'
import { APP_MEMBER_NAMES, groupsForSystems, POSIX_GROUP, START_MEMBERS, SYSTEMS } from './make-payload.mjs'
import { UPDATE_FILE_EXTENSION } from './check-draft.mjs'
import { KEY_PROOF_VERSION, keyProofInputs, keyProofPayload, namedTagKeySet, releaseTags, SignRefusal } from './sign-release.mjs'

const TOOL = 'build-hrupdate'
const USAGE = [
  `${TOOL}: usage: node scripts/release/build-hrupdate.mjs --envelope <the signed hilbertraum-release.dsse.json> --artifacts <folder of the three apps> --checkout <the release commit's checkout> --apply <folder of apply.cmd and apply.sh> --out-dir <folder for the update files> [--mirror-only] [--keys-of <the older release tag sign-release --keys-of named>]`,
  `${TOOL}: usage: node scripts/release/build-hrupdate.mjs --key-proof --envelope <the envelope sign-release --key-proof wrote> --checkout <the candidate's checkout> --out-dir <folder for the proof file>`
].join('\n')

/** What a key proof's version starts with after the A-Z fold (record §2.8): the release mode refuses such an envelope. */
const KEY_PROOF_STEM = '0.0.0-keyproof'
/** The answer release 1's reader must give a key proof after the signature verified (record §2.8). */
const SAME_OR_OLDER = 'UPD-SAME-OR-OLDER'

/** The start of every update file's name (record §9.4): an underscore where the `HilbertRaum-*` prefix has its `-`. */
export const UPDATE_FILE_STEM = 'HilbertRaum_Update_'

/** The update files of a release (record §9.4): the full file, then one per single system, with the systems whose app it carries. */
export const UPDATE_FILES = Object.freeze([
  Object.freeze({ suffix: '', systems: SYSTEMS }),
  Object.freeze({ suffix: '_windows', systems: Object.freeze(['win32']) }),
  Object.freeze({ suffix: '_mac', systems: Object.freeze(['darwin']) }),
  Object.freeze({ suffix: '_linux', systems: Object.freeze(['linux']) })
])

/** An update file's name for a version and one of UPDATE_FILES' suffixes. */
export function updateFileName(version, suffix) {
  return `${UPDATE_FILE_STEM}${version}${suffix}${UPDATE_FILE_EXTENSION}`
}

/** GitHub's per-asset limit, 2 GiB (record §9.4): GitHub takes only a file under it. */
export const GITHUB_ASSET_LIMIT = 2_147_483_648
/** The warning's 1.9 GiB (record §9.4; G-27 (a)): the first whole byte count at or above 1.9 × 2^30 (2,040,109,465.6). */
export const SIZE_WARNING_BYTES = 2_040_109_466

/** P6's goldens (record §10.8), each a path in a checkout, '/'-separated: the read-back compares every file with their form. */
export const GOLDEN_FILES = Object.freeze(['apps/desktop/tests/fixtures/updates/golden.hrupdate', 'apps/desktop/tests/fixtures/updates/golden-win32-only.hrupdate'])
/** More than either golden holds (14,336 and 10,240 bytes): a larger file at the path is none of them. */
const GOLDEN_MAX_BYTES = 1_048_576

/** ustar's block (record §4.3): a header, the unit of a member's padding, one of the two end blocks. */
const BLOCK = 512
const END_BYTES = 2 * BLOCK
const COPY_BYTES = 1_048_576
/** The running version of the read-back when the payload names no `min_upgrade_from`: the lowest SemVer version. */
const LOWEST_VERSION = '0.0.0-0'

/** A header's fields that differ from member to member (record §4.3): [offset, length]. */
const NAME_FIELD = Object.freeze([0, 100])
const SIZE_FIELD = Object.freeze([124, 12])
const CHECKSUM_FIELD = Object.freeze([148, 8])
/**
 * The writer's bytes of every other field (record §4.3 "Ignored fields", "Type", "Magic and version", "Link name,
 * prefix"): mode, uid, gid, mtime, the type, the magic, the version, devmajor, devminor as [offset, text]; every other
 * byte zero.
 */
const WRITER_BYTES = Object.freeze([
  [100, '0000644\0'],
  [108, '0000000\0'],
  [116, '0000000\0'],
  [136, '00000000000\0'],
  [156, '0'],
  [257, 'ustar\0'],
  [263, '00'],
  [329, '0000000\0'],
  [337, '0000000\0']
])

/** The file-system calls release 1's reader is handed (as the update service and check-draft hand them). */
const UPDATE_FS = Object.freeze({ open: (path, flags) => fsp.open(path, flags), rename: (from, to) => fsp.rename(from, to), unlink: (path) => fsp.unlink(path) })

/**
 * A refusal of this tool: its message is the line's text. `wrote` is null when nothing was written yet, else the files
 * this run wrote that could not be removed (none, as a rule).
 */
export class BuildRefusal extends Error {
  constructor(message, wrote = null) {
    super(message)
    this.wrote = wrote
  }
}
function refuse(message) {
  throw new BuildRefusal(message)
}

/** The thrown error's code, for a line: never its message. */
function codeOf(err) {
  return typeof err?.code === 'string' ? err.code : (err?.name ?? 'error')
}

const padded = (size) => Math.ceil(size / BLOCK) * BLOCK
const allZero = (bytes) => bytes.every((byte) => byte === 0)
const sha256Of = (bytes) => createHash('sha256').update(bytes).digest('hex')
const gib = (bytes) => (bytes / 1_073_741_824).toFixed(2)
const keyCount = (keys) => `${keys.length} ${keys.length === 1 ? 'key' : 'keys'}`

// ---- the header (record §4.3, table A.2)

/** The size field's text: 11 zero-padded octal digits and NUL (record §4.3 "Size"). */
const sizeText = (size) => `${size.toString(8).padStart(11, '0')}\0`

/** Sets the checksum: the unsigned sum of the 512 bytes with its own field counted as spaces, as 6 octal digits, NUL, space. */
function setChecksum(header) {
  header.fill(0x20, CHECKSUM_FIELD[0], CHECKSUM_FIELD[0] + CHECKSUM_FIELD[1])
  let sum = 0
  for (const byte of header) sum += byte
  header.write(`${sum.toString(8).padStart(6, '0')}\0 `, CHECKSUM_FIELD[0], 'latin1')
}

/** A member's header in the writer's bytes of record §4.3. */
function writerHeader(name, size) {
  const header = Buffer.alloc(BLOCK)
  header.write(name, NAME_FIELD[0], 'latin1')
  for (const [at, text] of WRITER_BYTES) header.write(text, at, 'latin1')
  header.write(sizeText(size), SIZE_FIELD[0], 'latin1')
  setChecksum(header)
  return header
}

/** A header of the goldens' form: `template` (a golden header, its name, size and checksum zeroed) with this name and size. */
function formHeader(template, name, size) {
  const header = Buffer.from(template)
  header.write(name, NAME_FIELD[0], 'latin1')
  header.write(sizeText(size), SIZE_FIELD[0], 'latin1')
  setChecksum(header)
  return header
}

// ---- the sizes

/**
 * What a file of `size` bytes gets (record §9.4; G-27 (a)): `{ refusal, lines }`, the refusal's text (at or above
 * GitHub's limit without --mirror-only), else null and the lines to print: the size and the headroom below the limit, a
 * warning at or above 1.9 GiB, or (with --mirror-only) that the file is for the mirror only.
 */
export function sizeReport(name, size, mirrorOnly) {
  if (size >= GITHUB_ASSET_LIMIT) {
    if (!mirrorOnly) {
      return { refusal: `${name} would be ${size} bytes (${gib(size)} GiB), at or above GitHub's 2 GiB per-asset limit (${GITHUB_ASSET_LIMIT} bytes): such a file is for the project's mirror only; pass --mirror-only to write it (O14)`, lines: [] }
    }
    return { refusal: null, lines: [`${TOOL}: ${name}: ${size} bytes (${gib(size)} GiB), at or above GitHub's 2 GiB per-asset limit (${GITHUB_ASSET_LIMIT} bytes): for the project's mirror only (--mirror-only; O14), never a GitHub asset`] }
  }
  const headroom = GITHUB_ASSET_LIMIT - size
  const lines = [`${TOOL}: ${name}: ${size} bytes (${gib(size)} GiB); ${headroom} bytes (${gib(headroom)} GiB) below GitHub's 2 GiB per-asset limit`]
  if (size >= SIZE_WARNING_BYTES) lines.push(`${TOOL}: warning: ${name} is at or above 1.9 GiB (record §9.4; G-27): ${headroom} bytes below GitHub's 2 GiB per-asset limit, above which an update file goes to the project's mirror only`)
  return { refusal: null, lines }
}

// ---- files

/** `name` in `dir` by its exact spelling in the folder's listing (never matched in another letter case), as make-payload finds it. */
function exactly(dir, name, folder) {
  let names
  try {
    names = readdirSync(dir)
  } catch (err) {
    refuse(`the ${folder} folder ${dir} cannot be listed (${codeOf(err)})`)
  }
  if (!names.includes(name)) refuse(`the ${folder} folder ${dir} holds no file named exactly ${name}`)
  return join(dir, name)
}

/** Reads a regular file through one descriptor, a slice at a time, each slice handed to `sink` (if any) before the next is read. */
function readThrough(path, what, sink) {
  let fd
  try {
    fd = openSync(path, 'r')
  } catch (err) {
    refuse(`the ${what} ${path} cannot be read (${codeOf(err)})`)
  }
  try {
    if (!fstatSync(fd).isFile()) refuse(`the ${what} ${path} is not a regular file`)
    const hash = createHash('sha256')
    const buffer = Buffer.allocUnsafe(COPY_BYTES)
    let size = 0
    for (;;) {
      const n = readSync(fd, buffer, 0, buffer.length, null)
      if (n === 0) break
      const slice = buffer.subarray(0, n)
      hash.update(slice)
      if (sink) sink(slice)
      size += n
    }
    return { size, sha256: hash.digest('hex') }
  } finally {
    closeSync(fd)
  }
}

/** `length` bytes of `fd` at `position`, or null when the file ends first. */
function readAt(fd, length, position) {
  const buffer = Buffer.alloc(length)
  let got = 0
  while (got < length) {
    const n = readSync(fd, buffer, got, length - got, position + got)
    if (n === 0) return null
    got += n
  }
  return buffer
}

/** The sha256 of `size` bytes of `fd` from `position`, or null when the file ends first. */
function hashAt(fd, position, size) {
  const hash = createHash('sha256')
  const buffer = Buffer.allocUnsafe(Math.min(COPY_BYTES, Math.max(size, 1)))
  for (let done = 0; done < size; ) {
    const n = readSync(fd, buffer, 0, Math.min(buffer.length, size - done), position + done)
    if (n === 0) return null
    hash.update(buffer.subarray(0, n))
    done += n
  }
  return hash.digest('hex')
}

/**
 * Unlinks each path (a file this run wrote); on Windows a name another program holds for a moment (a scanner) is tried
 * again for about two seconds. The paths that could not be removed.
 */
function removeFiles(paths) {
  const left = []
  const pause = new Int32Array(new SharedArrayBuffer(4))
  for (const path of paths) {
    let removed = false
    for (let attempt = 0; attempt < 40 && !removed; attempt++) {
      try {
        unlinkSync(path)
        removed = true
      } catch (err) {
        if (err?.code === 'ENOENT') removed = true
        else if (process.platform === 'win32' && ['EBUSY', 'EPERM', 'EACCES'].includes(err?.code)) Atomics.wait(pause, 0, 0, 50)
        else break
      }
    }
    if (!removed) left.push(path)
  }
  return left
}

// ---- the inputs

/** The envelope's bytes (member 0, as given), at most `cap` bytes. */
function readEnvelope(path, cap) {
  let stats
  try {
    stats = lstatSync(path)
  } catch (err) {
    refuse(`the envelope ${path} cannot be read (${codeOf(err)})`)
  }
  if (!stats.isFile()) refuse(`the envelope ${path} is not a regular file`)
  if (stats.size > cap) refuse(`the envelope ${path} is larger than member 0 may be (${cap} bytes)`)
  const bytes = readFileSync(path)
  if (bytes.length > cap) refuse(`the envelope ${path} is larger than member 0 may be (${cap} bytes)`)
  return bytes
}

/** The payload's bytes from the envelope's `payload`, decoded (not verified): the writer form, the release type, base64. */
function payloadOf(bytes, path, releaseType) {
  const read = readStrictJson(bytes)
  if (!read.ok) refuse(`the envelope ${path} is no JSON object of the writer form (${read.refusal.duty})`)
  if (read.value.payloadType !== releaseType) refuse(`the envelope's payloadType is not ${releaseType}`)
  const text = read.value.payload
  if (typeof text !== 'string' || text.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) refuse("the envelope's payload is no standard base64 text")
  const payload = Buffer.from(text, 'base64')
  if (payload.toString('base64') !== text) refuse("the envelope's payload is no standard base64 text")
  return payload
}

const SOURCE_KINDS = Object.freeze({
  app: Object.freeze({ folder: 'artifacts', what: 'app' }),
  launcher: Object.freeze({ folder: "checkout's launchers", what: "checkout's file" }),
  apply: Object.freeze({ folder: 'apply', what: 'apply script' })
})

/**
 * Where make-payload took the member of `entry` from (record §2.4, the members' row): `{ kind, dir, file, rank }`, the
 * folder, the file's name there and the member's place in the file (the apps, the launchers, the apply scripts), or null
 * for an entry make-payload does not write (its name, role, group and install_as all compared).
 */
function sourceOf(entry, version, dirs, applyScripts, isMemberName) {
  const group = Object.hasOwn(entry, 'group') ? entry.group : null
  const installAs = Object.hasOwn(entry, 'install_as') ? entry.install_as : null
  for (const [i, system] of SYSTEMS.entries()) {
    if (entry.name === APP_MEMBER_NAMES[system](version) && entry.role === 'app' && group === system && installAs === null) return { kind: 'app', dir: dirs.artifacts, file: entry.name, rank: i }
  }
  for (const [i, m] of START_MEMBERS.entries()) {
    if (entry.name === m.name && entry.role === m.role && group === m.group && installAs === (isMemberName(m.root) ? null : m.root)) return { kind: 'launcher', dir: dirs.launchers, file: m.root, rank: 10 + i }
  }
  for (const [i, a] of applyScripts.entries()) {
    if (entry.name === a.name && entry.role === 'apply' && group === a.group && installAs === null) return { kind: 'apply', dir: dirs.apply, file: a.name, rank: 20 + i }
  }
  return null
}

/** Checks a member's source against its entry before anything is written: found by its exact name, a regular file, the size, the sha256. */
function checkSource(member) {
  const { entry, source } = member
  const kind = SOURCE_KINDS[source.kind]
  const path = exactly(source.dir, source.file, kind.folder)
  let stats
  try {
    stats = lstatSync(path)
  } catch (err) {
    refuse(`the ${kind.what} ${path} cannot be read (${codeOf(err)})`)
  }
  if (!stats.isFile()) refuse(`the ${kind.what} ${path} is not a regular file`)
  if (stats.size !== entry.size) refuse(`the ${kind.what} ${path} is ${stats.size} bytes, but the payload's ${entry.name} is ${entry.size}`)
  const read = readThrough(path, kind.what, null)
  if (read.size !== entry.size) refuse(`the ${kind.what} ${path} changed while it was read`)
  if (read.sha256 !== entry.sha256.toLowerCase()) refuse(`the ${kind.what} ${path} is not the payload's ${entry.name} (its sha256 differs)`)
  member.path = path
}

/** One golden's headers (`{ name, size, block }`, member 0 first), read as an update file of record §4.3. */
function readGolden(root, rel, envelopeName) {
  const path = join(root, ...rel.split('/'))
  let bytes
  try {
    const stats = lstatSync(path)
    if (!stats.isFile() || stats.size > GOLDEN_MAX_BYTES) refuse(`P6's golden ${path} is no regular file of at most ${GOLDEN_MAX_BYTES} bytes`)
    bytes = readFileSync(path)
  } catch (err) {
    if (err instanceof BuildRefusal) throw err
    refuse(`P6's golden ${path} cannot be read (${codeOf(err)})`)
  }
  const bad = (what) => refuse(`P6's golden ${path} does not read as an update file of record §4.3 (${what})`)
  const headers = []
  for (let at = 0; ; ) {
    if (at + BLOCK > bytes.length) bad('its end is not two zero blocks and then the end of the file')
    const block = bytes.subarray(at, at + BLOCK)
    if (allZero(block)) {
      if (at + END_BYTES !== bytes.length || !allZero(bytes.subarray(at + BLOCK, at + END_BYTES))) bad('its end is not two zero blocks and then the end of the file')
      break
    }
    const nameEnd = block.indexOf(0)
    if (nameEnd < 1 || nameEnd >= NAME_FIELD[1]) bad(`its header at byte ${at} names no member`)
    const name = block.toString('latin1', 0, nameEnd)
    const digits = block.toString('latin1', SIZE_FIELD[0], SIZE_FIELD[0] + 11)
    if (!/^[0-7]{11}$/.test(digits)) bad(`the size of ${name} is not 11 octal digits`)
    const size = Number.parseInt(digits, 8)
    const next = at + BLOCK + padded(size)
    if (next > bytes.length) bad(`it ends inside ${name}`)
    if (!allZero(bytes.subarray(at + BLOCK + size, next))) bad(`the padding after ${name} is not zero`)
    headers.push({ name, size, block: Buffer.from(block) })
    at = next
  }
  if (headers.length === 0 || headers[0].name !== envelopeName) bad(`its member 0 is not ${envelopeName}`)
  return { path, headers }
}

/**
 * The goldens' header form: golden.hrupdate's member 0 header with its name, size and checksum zeroed. Every header of
 * both goldens must be that form with its own name and size (a golden of another form, or two forms, is refused).
 */
function goldenForm(root, envelopeName) {
  const goldens = GOLDEN_FILES.map((rel) => readGolden(root, rel, envelopeName))
  const template = Buffer.from(goldens[0].headers[0].block)
  for (const [at, length] of [NAME_FIELD, SIZE_FIELD, CHECKSUM_FIELD]) template.fill(0, at, at + length)
  for (const golden of goldens) {
    for (const h of golden.headers) {
      if (!formHeader(template, h.name, h.size).equals(h.block)) refuse(`P6's golden ${golden.path} holds a header (${h.name}) of another form than the member 0 header of ${goldens[0].path}`)
    }
  }
  return { template, paths: goldens.map((g) => g.path) }
}

/**
 * The out folder: an existing folder that holds none of `files`' names (never written over). The line of a file that
 * appears there before this run opens it.
 */
function checkOutFolder(out, files) {
  let outStats
  try {
    outStats = lstatSync(out)
  } catch (err) {
    refuse(`the out folder ${out} cannot be read (${codeOf(err)})`)
  }
  if (!outStats.isDirectory()) refuse(`the out folder ${out} is no folder`)
  const existsLine = (file) => `the out folder ${out} holds ${file.name} already: the builder never writes over a file`
  for (const file of files) {
    let present = true
    try {
      lstatSync(file.path)
    } catch (err) {
      if (err?.code !== 'ENOENT') refuse(`the out folder's ${file.path} cannot be read (${codeOf(err)})`)
      present = false
    }
    if (present) refuse(existsLine(file))
  }
  return existsLine
}

/** A text for a line: as it is when it is printable ASCII, else as JSON (no character of a payload acts on the terminal). */
const shown = (text) => (typeof text === 'string' && /^[\x20-\x7e]*$/.test(text) ? text : JSON.stringify(text))

/** The candidate's version (record §2.8): the checkout's apps/desktop/package.json `version`, held to the version duty. */
function candidateVersion(duties, root) {
  const path = join(root, 'apps', 'desktop', 'package.json')
  let bytes
  try {
    const stats = lstatSync(path)
    if (!stats.isFile() || stats.size > 1_048_576) refuse(`the candidate's app package file ${path} is no regular file of at most 1048576 bytes`)
    bytes = readFileSync(path)
  } catch (err) {
    if (err instanceof BuildRefusal) throw err
    refuse(`the candidate's app package file ${path} cannot be read (${codeOf(err)})`)
  }
  const read = readStrictJson(bytes)
  if (!read.ok) refuse(`the candidate's app package file ${path} is no JSON object of the writer form (${read.refusal.duty})`)
  const version = Object.hasOwn(read.value, 'version') ? read.value.version : undefined
  const duty = duties.versionDuty(version)
  if (duty !== null) refuse(`the candidate's version: ${duty.duty}: ${duty.message}`)
  return version
}

/** The checkout's keys.json (record §2.7 "Path"), read as the release tools read one: the keys the read-back verifies member 0 under. */
function readBackKeys(core, root) {
  const file = join(root, ...KEYS_JSON.split('/'))
  let read
  try {
    read = readKeysJsonFile(core, file)
  } catch (err) {
    refuse(`the checkout's keys.json ${file} cannot be read (${codeOf(err)})`)
  }
  if (!read.valid) refuse(`the checkout's keys.json ${file} does not read (${read.fault})`)
  if (read.keys.length === 0) refuse(`the checkout's keys.json ${file} holds no key (an empty key set): the read-back verifies member 0 under it`)
  return read.keys
}

/** --keys-of (issue #1074): the key set of an older release tag, by the signer's own reading; its refusals are this tool's. */
function namedKeys(core, root, tagName, version) {
  try {
    return namedTagKeySet(core, root, tagName, releaseTags(root), version)
  } catch (err) {
    if (err instanceof SignRefusal) refuse(err.message)
    throw err
  }
}

// ---- the write and the read-back

/** Writes one update file (opened `wx`, never over a file), its sha256 kept; a source that changes while it is copied is refused. */
function writeUpdateFile(file, envelopeName, envelope, written, existsLine) {
  let fd
  try {
    fd = openSync(file.path, 'wx')
  } catch (err) {
    refuse(err?.code === 'EEXIST' ? existsLine(file) : `the update file ${file.path} could not be created (${codeOf(err)})`)
  }
  written.push(file.path)
  const hash = createHash('sha256')
  const put = (bytes) => {
    hash.update(bytes)
    for (let done = 0; done < bytes.length; ) {
      const n = writeSync(fd, bytes, done, bytes.length - done)
      if (!(n > 0)) refuse(`the update file ${file.path} could not be written`)
      done += n
    }
  }
  try {
    put(writerHeader(envelopeName, envelope.length))
    put(envelope)
    put(Buffer.alloc(padded(envelope.length) - envelope.length))
    for (const m of file.members) {
      put(writerHeader(m.entry.name, m.entry.size))
      const copied = readThrough(m.path, SOURCE_KINDS[m.source.kind].what, put)
      if (copied.size !== m.entry.size || copied.sha256 !== m.entry.sha256.toLowerCase()) refuse(`the ${SOURCE_KINDS[m.source.kind].what} ${m.path} changed while it was copied into ${file.name}`)
      put(Buffer.alloc(padded(m.entry.size) - m.entry.size))
    }
    put(Buffer.alloc(END_BYTES))
    fsyncSync(fd)
  } finally {
    closeSync(fd)
  }
  file.sha256 = hash.digest('hex')
}

/**
 * Reads one written file back (Δ-81 R7): release 1's reader on each system whose app it carries, then the file member
 * by member against the goldens' form, its members' bytes and its end. A mismatch is a refusal.
 */
async function readBack(core, file, envelopeName, envelope, keys, inputs, form) {
  for (const os of file.systems) {
    const input = inputs.find((i) => i.os === os)
    const read = await core.bundle.readUpdateFile(file.path, { keys, input, fs: UPDATE_FS, cancelled: () => false })
    if (read.kind !== 'checked') refuse(`release 1's reader (updates/bundle.ts) refuses ${file.name} on ${os} (${read.kind === 'refused' ? read.refusal.code : read.kind}) in the read-back`)
    try {
      if (!read.file.envelope.equals(envelope)) refuse(`release 1's reader finds another member 0 than the envelope in ${file.name}`)
      if (read.file.present.map((f) => f.name).join('\n') !== file.listed.join('\n')) refuse(`release 1's reader finds other members than its own in ${file.name} on ${os}`)
    } finally {
      await read.file.close()
    }
  }
  formReadBack(file, envelopeName, envelope, form)
}

/** The written file member by member against the goldens' form (Δ-81 R7): each header, its member's bytes, the padding, the end. */
function formReadBack(file, envelopeName, envelope, form) {
  const sequence = [{ name: envelopeName, size: envelope.length, sha256: sha256Of(envelope) }, ...file.members.map((m) => ({ name: m.entry.name, size: m.entry.size, sha256: m.entry.sha256.toLowerCase() }))]
  const fd = openSync(file.path, 'r')
  try {
    const length = fstatSync(fd).size
    if (length !== file.size) refuse(`${file.name} is ${length} bytes, not the ${file.size} its members make`)
    let at = 0
    for (const m of sequence) {
      const header = readAt(fd, BLOCK, at)
      if (header === null || !header.equals(formHeader(form.template, m.name, m.size))) refuse(`${file.name}'s header of ${m.name} (at byte ${at}) is not of the form of P6's goldens (record §4.3, §10.8)`)
      at += BLOCK
      if (hashAt(fd, at, m.size) !== m.sha256) refuse(`${file.name}'s member ${m.name} is not the bytes its payload entry names`)
      at += m.size
      const pad = readAt(fd, padded(m.size) - m.size, at)
      if (pad === null || !allZero(pad)) refuse(`${file.name}'s padding after ${m.name} is not zero`)
      at += pad.length
    }
    const end = readAt(fd, END_BYTES, at)
    if (end === null || !allZero(end) || at + END_BYTES !== length) refuse(`${file.name} does not end as P6's goldens do (two zero blocks, then the end of the file)`)
  } finally {
    closeSync(fd)
  }
}

/**
 * The whole tool (see the header): writes the update files into `outDir` and reads each back, printing its lines through
 * `io.print`. `{ files: [{ name, path, size, sha256, systems, members }] }`. Throws BuildRefusal (`.message` the line's
 * text, `.wrote` null when nothing was written, else the files that could not be removed) or TrustCoreError.
 */
export async function buildUpdateFiles({ envelope, artifacts, checkout, apply, outDir, mirrorOnly = false, keysOf }, io) {
  const core = await loadTrustCore(TOOL)
  const duties = makeWriterDuties(core)
  const { ENVELOPE_MEMBER_NAME, isMemberName } = core.memberName
  const { ENVELOPE_MAX_BYTES, RELEASE_PAYLOAD_TYPE } = core.envelope
  const root = resolve(checkout)
  const out = resolve(outDir)
  const envelopePath = resolve(envelope)

  // 1. Member 0 and the payload it carries, decoded (not verified), never a key proof's (T5.7 M-1), and held to the writer
  // duties.
  const envelopeBytes = readEnvelope(envelopePath, ENVELOPE_MAX_BYTES)
  const payloadBytes = payloadOf(envelopeBytes, envelopePath, RELEASE_PAYLOAD_TYPE)
  const asRead = readStrictJson(payloadBytes)
  const readVersion = asRead.ok && Object.hasOwn(asRead.value, 'version') ? asRead.value.version : undefined
  if (typeof readVersion === 'string' && core.memberName.foldMemberName(readVersion).startsWith(KEY_PROOF_STEM)) {
    refuse(`the envelope's payload is the version ${shown(readVersion)}, a key proof's (record §2.8): a key proof is packed with --key-proof, never as a release`)
  }
  const duty = duties.payloadDuties(payloadBytes)
  if (duty !== null) refuse(`the envelope's payload breaks a writer duty (${duty.duty}: ${duty.message})`)
  const payload = JSON.parse(payloadBytes.toString('utf8'))
  const version = payload.version

  // 2. Each member's source: the folder make-payload took it from.
  const dirs = { artifacts: resolve(artifacts), apply: resolve(apply), launchers: join(root, 'launchers') }
  const applyScripts = [...new Set(Object.values(core.bundle.APPLY_SCRIPT_NAMES))].map((name) => {
    const systems = SYSTEMS.filter((system) => core.bundle.APPLY_SCRIPT_NAMES[system] === name)
    return { name, group: systems.length === 1 ? systems[0] : POSIX_GROUP }
  })
  const members = payload.files.map((entry) => {
    const source = sourceOf(entry, version, dirs, applyScripts, isMemberName)
    if (source === null) {
      const role = entry.role === undefined ? 'no role' : `role ${JSON.stringify(entry.role)}`
      const group = Object.hasOwn(entry, 'group') ? `group ${JSON.stringify(entry.group)}` : 'no group'
      refuse(`the payload lists ${JSON.stringify(entry.name)} (${role}, ${group}), which is no member make-payload writes, so this builder has no source for it: an engine archive or a kiwix source (record §6.5's escape hatch) needs make-payload's and this builder's support first, and an update file carries no notices (record §6.2)`)
    }
    return { entry, source, path: null }
  })
  for (const system of SYSTEMS) {
    if (!members.some((m) => m.source.kind === 'app' && m.entry.group === system)) refuse(`the payload lists no ${system} app (${APP_MEMBER_NAMES[system](version)}): each per-system file carries its system's app`)
  }

  // 3. The files: their members in order, their sizes (before a source is read).
  const inOrder = [...members].sort((a, b) => a.source.rank - b.source.rank)
  const files = UPDATE_FILES.map(({ suffix, systems }) => {
    const kept = new Set(groupsForSystems(systems))
    const fileMembers = inOrder.filter((m) => !Object.hasOwn(m.entry, 'group') || kept.has(m.entry.group))
    const name = updateFileName(version, suffix)
    const size = BLOCK + padded(envelopeBytes.length) + fileMembers.reduce((sum, m) => sum + BLOCK + padded(m.entry.size), 0) + END_BYTES
    const listed = payload.files.filter((e) => fileMembers.some((m) => m.entry === e)).map((e) => e.name)
    return { name, path: join(out, name), systems, members: fileMembers, listed, size, sha256: null, sizeLines: [] }
  })
  for (const file of files) {
    const report = sizeReport(file.name, file.size, mirrorOnly)
    if (report.refusal !== null) refuse(report.refusal)
    file.sizeLines = report.lines
  }

  // 4. The out folder: an existing folder that holds none of the four names.
  const existsLine = checkOutFolder(out, files)

  // 5. What the read-back compares with, read before anything is written: P6's goldens, the checkout's keys.json and
  // (--keys-of) the named tag's, which the reader then runs under.
  const form = goldenForm(root, ENVELOPE_MEMBER_NAME)
  const ownKeys = readBackKeys(core, root)
  const named = keysOf === undefined ? null : namedKeys(core, root, keysOf, version)
  const keys = named === null ? ownKeys : named.keys

  // 6. Every source against its entry.
  for (const m of members) checkSource(m)

  // 7. Write, then read back; a mismatch or a failure removes every file this run wrote.
  const inputs = duties.payloadInputsFor(payload, typeof payload.min_upgrade_from === 'string' ? payload.min_upgrade_from : LOWEST_VERSION)
  const written = []
  try {
    for (const file of files) writeUpdateFile(file, ENVELOPE_MEMBER_NAME, envelopeBytes, written, existsLine)
    for (const file of files) await readBack(core, file, ENVELOPE_MEMBER_NAME, envelopeBytes, keys, inputs, form)
  } catch (err) {
    const left = removeFiles(written)
    throw new BuildRefusal(err instanceof BuildRefusal ? err.message : `failed (${codeOf(err)})`, left)
  }

  // 8. The lines.
  io.print(`${TOOL}: the envelope ${envelopePath}: ${envelopeBytes.length} bytes, sha256 ${sha256Of(envelopeBytes)}: member 0 of every file, as given (decoded, not verified here: check-draft verifies it under every supported tag's key set)`)
  io.print(`${TOOL}: the payload of ${version}: ${members.length} members, each its entry's size and sha256 (the apps from ${dirs.artifacts}, the apply scripts from ${dirs.apply}, the start files and READ ME FIRST.txt from ${dirs.launchers})`)
  for (const file of files) {
    io.print(`${TOOL}: wrote ${file.path}: ${file.members.length} members after member 0 (${file.systems.join(', ')}), sha256 ${file.sha256}`)
    for (const line of file.sizeLines) io.print(line)
  }
  const set = named === null ? `the checkout's keys.json (${keyCount(keys)})` : `${named.name} (${keyCount(keys)}), not the checkout's own (--keys-of)`
  io.print(`${TOOL}: read back: each file through release 1's reader (updates/bundle.ts) on the systems whose app it carries, under ${set}, and member by member against the form of P6's goldens (${form.paths.join(', ')})`)
  if (named !== null) {
    io.print(`${TOOL}: --keys-of: ${named.name} is the set you named; that it verifies member 0 does not show that a supported version does: check-draft pre refuses the release when a supported tag's key set verifies no signature of it (record §9.3 step 4)`)
    // The read-back above no longer holds the release's own set, and check-draft does not verify under it when a
    // supported tag is in scope (record §9.3 step 4): what it answers is said here.
    const own = core.envelope.verifyEnvelope(envelopeBytes, ownKeys, version)
    io.print(own.verified
      ? `${TOOL}: the checkout's own keys.json (${keyCount(ownKeys)}) verifies member 0 too`
      : `${TOOL}: warning: no key of the checkout's own keys.json (${keyCount(ownKeys)}) verifies member 0 (${own.refusal.code}): the app ${version} cannot verify its own release, and the sell gate builds no Kit from it; a second signature by a key of that set ends both (sign-release --add-to; record §2.2)`)
  }
  io.print(`${TOOL}: wrote ${files.length} update files into ${out}`)
  return { files: files.map((f) => ({ name: f.name, path: f.path, size: f.size, sha256: f.sha256, systems: [...f.systems], members: f.members.map((m) => m.entry.name) })) }
}

/**
 * The key-proof mode (see the header; record §2.8 "The packer", T5.7 M-1): writes the key proof's one file into `outDir`
 * and reads it back, printing its lines through `io.print`. `{ name, path, size, sha256, candidate }`. Throws BuildRefusal
 * (as buildUpdateFiles does) or TrustCoreError.
 */
export async function buildKeyProofFile({ envelope, checkout, outDir }, io) {
  const core = await loadTrustCore(TOOL)
  const duties = makeWriterDuties(core)
  const { ENVELOPE_MEMBER_NAME } = core.memberName
  const { ENVELOPE_MAX_BYTES, RELEASE_PAYLOAD_TYPE } = core.envelope
  const root = resolve(checkout)
  const out = resolve(outDir)
  const envelopePath = resolve(envelope)

  // 1. Member 0: a key proof's version, and the payload sign-release --key-proof writes for it, byte for byte.
  const envelopeBytes = readEnvelope(envelopePath, ENVELOPE_MAX_BYTES)
  const payloadBytes = payloadOf(envelopeBytes, envelopePath, RELEASE_PAYLOAD_TYPE)
  const read = readStrictJson(payloadBytes)
  if (!read.ok) refuse(`the envelope's payload is no JSON object of the writer form (${read.refusal.duty})`)
  const version = Object.hasOwn(read.value, 'version') ? read.value.version : undefined
  if (typeof version !== 'string' || !KEY_PROOF_VERSION.test(version)) {
    refuse(`the envelope's payload is the version ${shown(version)}, no key proof's (0.0.0-keyproof.<n>, n a number of 1 to 9 digits without a leading zero): a release is packed without --key-proof`)
  }
  if (!payloadBytes.equals(keyProofPayload(core, version))) refuse(`the envelope's payload is not the key proof's payload sign-release --key-proof writes (record §2.8: release 1's fixed values, the version ${version}, no member)`)

  // 2. The candidate the read-back runs, the file, the out folder; then what the read-back compares with, read before
  // anything is written: P6's goldens and the checkout's keys.json.
  const candidate = candidateVersion(duties, root)
  const name = updateFileName(version, '')
  const file = { name, path: join(out, name), systems: SYSTEMS, members: [], listed: [], size: BLOCK + padded(envelopeBytes.length) + END_BYTES, sha256: null }
  const existsLine = checkOutFolder(out, [file])
  const form = goldenForm(root, ENVELOPE_MEMBER_NAME)
  const keys = readBackKeys(core, root)

  // 3. Write, then read back: release 1's reader answers "same or older" on every system, then the goldens' form; a
  // failure removes the file.
  const inputs = keyProofInputs(core, candidate)
  const written = []
  try {
    writeUpdateFile(file, ENVELOPE_MEMBER_NAME, envelopeBytes, written, existsLine)
    for (const input of inputs) {
      const answer = await core.bundle.readUpdateFile(file.path, { keys, input, fs: UPDATE_FS, cancelled: () => false })
      if (answer.kind === 'checked') await answer.file.close()
      const code = answer.kind === 'refused' ? answer.refusal.code : answer.kind
      if (code !== SAME_OR_OLDER) refuse(`release 1's reader (updates/bundle.ts) answers ${name} on ${input.os} running the candidate ${candidate} with ${code}, not ${SAME_OR_OLDER}, in the read-back`)
    }
    formReadBack(file, ENVELOPE_MEMBER_NAME, envelopeBytes, form)
  } catch (err) {
    const left = removeFiles(written)
    throw new BuildRefusal(err instanceof BuildRefusal ? err.message : `failed (${codeOf(err)})`, left)
  }

  // 4. The lines.
  io.print(`${TOOL}: KEY PROOF: the envelope ${envelopePath}: ${envelopeBytes.length} bytes, sha256 ${sha256Of(envelopeBytes)}: the key proof ${version}, member 0 alone (no member: record §2.8)`)
  io.print(`${TOOL}: wrote ${file.path}: member 0 alone and the end blocks, ${file.size} bytes, sha256 ${file.sha256}`)
  io.print(`${TOOL}: read back: release 1's reader (updates/bundle.ts) verifies member 0 under the checkout's keys.json (${keys.length} ${keys.length === 1 ? 'key' : 'keys'}) and answers ${SAME_OR_OLDER} on ${inputs.map((i) => i.os).join(', ')} running the candidate ${candidate}, never "checked"; the file is of the form of P6's goldens`)
  io.print(`${TOOL}: wrote 1 key-proof file into ${out}: never upload or publish it (record §2.8)`)
  return { name, path: file.path, size: file.size, sha256: file.sha256, candidate }
}

// ---- the command line

/**
 * The options, or null for a usage error: each valued flag exactly once with a value, `--mirror-only` and `--key-proof`
 * at most once. The release mode takes the five first valued flags, and `--keys-of` when given (issue #1074); the
 * key-proof mode (T5.7 M-1) `--envelope`, `--checkout` and `--out-dir` alone.
 */
function parseArgs(argv) {
  const release = { '--envelope': 'envelope', '--artifacts': 'artifacts', '--checkout': 'checkout', '--apply': 'apply', '--out-dir': 'outDir' }
  const valued = { ...release, '--keys-of': 'keysOf' }
  const flags = { '--mirror-only': 'mirrorOnly', '--key-proof': 'keyProof' }
  const args = {}
  for (let i = 0; i < argv.length; i++) {
    const flag = flags[argv[i]]
    if (flag !== undefined) {
      if (Object.hasOwn(args, flag)) return null
      args[flag] = true
      continue
    }
    const key = valued[argv[i]]
    const value = argv[i + 1]
    if (key === undefined || value === undefined || value === '' || value.startsWith('--') || Object.hasOwn(args, key)) return null
    args[key] = value
    i++
  }
  const required = args.keyProof === true ? ['keyProof', 'envelope', 'checkout', 'outDir'] : Object.values(release)
  const allowed = args.keyProof === true ? required : [...required, 'mirrorOnly', 'keysOf']
  return required.every((key) => Object.hasOwn(args, key)) && Object.keys(args).every((key) => allowed.includes(key)) ? args : null
}

async function main(argv) {
  const args = parseArgs(argv)
  if (args === null) {
    console.error(USAGE)
    return 2
  }
  try {
    const io = { print: (line) => console.log(line) }
    if (args.keyProof === true) await buildKeyProofFile(args, io)
    else await buildUpdateFiles(args, io)
    return 0
  } catch (err) {
    if (err instanceof TrustCoreError) console.error(err.message)
    else if (err instanceof BuildRefusal) {
      const after =
        err.wrote === null
          ? 'nothing written'
          : err.wrote.length === 0
            ? 'the files this run wrote are removed'
            : `the files this run wrote are removed but ${err.wrote.join(', ')}, which could not be: remove ${err.wrote.length === 1 ? 'it' : 'them'} by hand`
      console.error(`${TOOL}: ${err.message}; ${after}`)
    } else console.error(`${TOOL}: failed (${codeOf(err)}); nothing written`)
    return 1
  }
}

/** Whether node's program is this file (argv[1] and this module compared as real paths, as make-payload.mjs does). */
function isProgram() {
  if (!process.argv[1]) return false
  try {
    const fold = (path) => (process.platform === 'win32' ? path.toLowerCase() : path)
    return fold(realpathSync.native(resolve(process.argv[1]))) === fold(realpathSync.native(fileURLToPath(import.meta.url)))
  } catch {
    return false
  }
}

if (isProgram()) process.exitCode = await main(process.argv.slice(2))
