#!/usr/bin/env node
// App-update P11a T11.1b (entry decisions A3 and row 23; G-4's note of 2026-12-15): the owner's macOS and Linux test drives
// from a POSIX update-walk job, made ready to copy, and the check that nothing private is in what that job uploads.
//
//   node scripts/release/walk-artifact.mjs pack --out <folder> --name <name> [--temp <folder>]
//   node scripts/release/walk-artifact.mjs builds --out <folder> --name <name> [--temp <folder>]
//   node scripts/release/walk-artifact.mjs check <folder>
//
// `pack` reads part 0's builds (`builds/builds.json` of the one walk run folder `hr-walk-<12 hex>` in the temp folder, the
// bash walk's form: `os`, `arch`, `vA`, `vB`, `launchers`, `manifests`, `updates['U-B']`) and writes into the new, empty
// folder `--out` two files: `<name>.tar.gz` and `SHA256SUMS.txt`. The tar holds `test-drive/`, a Kit-shaped vA drive (the
// four start files, the two bash ones executable; vA's root artifact, the AppImage executable; `config/drive.json` `{}`;
// `model-manifests/`; an empty `models/`; no `updates/`), and the U-B update file beside it. A tar, because upload-artifact
// keeps no execute bit. SHA256SUMS.txt (sha256sum's form) lists every file in the tar and the tar.gz, and is printed, so
// the owner's copy on a stick can be checked. Before it writes, `pack` checks that vA's artifact, the U-B file, the start
// files and the model manifests builds.json names lie in the run's own builds folder (by their real paths; T11.1b review
// S2-2), that each start file there is a plain file and no link (T11.R L5), that vA's artifact and the U-B file are the ones part 0 made (their sha256 in builds.json), that `--name` is
// `walk-<macos|linux>-<arch>-vA-<vA>-vB-<vB>-run-<digits>-<digits>` for those builds (the run's id and its attempt, so a job
// re-run never meets the first attempt's name; review S3-11 (c)), and, from the U-B file's own payload, that the
// vB carries `start-hilbertraum.command` (installed as `Start HilbertRaum.command`: the macOS apply opens it, spike 3),
// `start-hilbertraum.sh` and this system's vB app, each member's bytes as its payload lists them.
// P11b T11.0b (the visit kit, A1; lists.md §3 day 3 and §5): on macOS the tar also holds `test-drive-vAp-<vAp>/`, a
// Kit-shaped drive of vAp (the older engine's version, which part 0 builds since round 4) beside vA's: the start files,
// vAp's app, `config/drive.json` `{}`, vAp's model manifests (`manifestsAp`: the checkout's with VAP_YAML_REV's
// runtime-sources.yaml), an empty `models/`. The same checks as vA's (inside the run's builds folder by their real paths,
// vAp's sha256 part 0's), and SHA256SUMS.txt lists its files too. vB's U-B file updates vAp as well (part 0 checks that).
// The Linux visit has no step on vAp, so the Linux tar stays as it was.
//
// `builds` (P11b T11.6 round 4; MS-C, rulings 3 T6-O4) reads the same run's builds.json, which round 4's bash part 0 also
// fills with `vAp` and the box key line (`multiKey`, the box part 0's public key its builds embed, or null when the
// checkout carried none; `multi`, the line that says which), and writes into the new, empty folder `--out` the input the
// box's part 0 reads for its multi-system build (U-F): `vB/<vB app>`, `vAp/<vAp app>`, a builds.json naming each app by
// its file name only (no path of the runner's), and SHA256SUMS.txt over the three, printed with the `multi` line. Before
// it writes, it checks each app's name, that it lies in the run's builds folder (real paths), that its sha256 is part
// 0's, and that `--name` is `walk-builds-<macos|linux>-<arch>-vB-<vB>-vAp-<vAp>-run-<digits>-<digits>`.
//
// `check` is the gate before the upload (the artifact is public for its one day): it fails when the folder lies in a walk
// run folder (where the process that held the walk's private key ran; the key itself is never written), when anything in
// it is named like a run folder, is a link or no plain file or folder, has a key file's name, or holds private-key
// material: PEM (`-----BEGIN … PRIVATE KEY-----`), PKCS#8 DER (the Ed25519, Ed448, EC and RSA algorithm prefixes), or a
// JWK with a private `d`. A `.tar.gz` or `.tgz` is read member by member, as strictly as the folder (review S2-2): a member
// whose type is not a file or a folder (a link; a pax or GNU long-name header, which would hide a name), whose name is
// absolute, has a `..` part, a part named like a run folder or a key file's name, and a tar that does not end in its two
// zero blocks (or holds anything but zero bytes after them) fail it. What it does not read: bytes stored compressed
// inside a member (the macOS app zip, the AppImage's squashfs) are scanned as stored; a key in another encoding is not
// recognised. The walk's build copy only ever holds the public key (walk-build.mjs `makeBuildCopy`), so the apps cannot
// carry the private half.
//
// Exit codes: 0 done · 1 refused or failed (one line) · 2 usage.

import { createHash } from 'node:crypto'
import { constants, copyFileSync, createReadStream, createWriteStream, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createGunzip, createGzip } from 'node:zlib'
import { fileURLToPath } from 'node:url'

const TOOL = 'walk-artifact'
const USAGE = `${TOOL}: usage: node scripts/release/walk-artifact.mjs pack|builds --out <folder> --name <name> [--temp <folder>] | check <folder>`
const RUN_FOLDER = /^hr-walk-[0-9a-f]{12}$/
export const START_FILES = Object.freeze(['Start HilbertRaum.cmd', 'Start HilbertRaum.command', 'start-hilbertraum.sh', 'READ ME FIRST.txt'])
const EXECUTABLE_START = new Set(['Start HilbertRaum.command', 'start-hilbertraum.sh'])
/** P11b T11.0b (A1): the systems whose tar also holds vAp's test drive (the Mac's day 3 runs on vAp; Linux has no vAp step). */
const VAP_DRIVE_SYSTEMS = new Set(['darwin'])
/** vAp's test drive folder in the tar: its name says vAp and its version. */
export const vapDriveName = (version) => `test-drive-vAp-${version}`
const VERSION = /^[0-9A-Za-z.+-]{1,64}$/
const KEY_NAME = /\.(pem|key|p8|p12|pfx|jwk|der)$|^id_(rsa|dsa|ecdsa|ed25519)/i
/** PKCS#8's version 0 and algorithm identifier, per key type (DER). */
const DER_PREFIXES = [
  ['020100300506032b657004', 'Ed25519'],
  ['020100300506032b657104', 'Ed448'],
  ['020100301306072a8648ce3d0201', 'EC'],
  ['020100300d06092a864886f70d0101010500', 'RSA']
].map(([hex]) => Buffer.from(hex, 'hex'))
const TAIL = 2048

export class WalkArtifactError extends Error {}
const refuse = (message) => {
  throw new WalkArtifactError(`${TOOL}: ${message}`)
}
const say = (line) => process.stdout.write(`${line}\n`)

/** A walk run folder among `path`'s folders, by name, or null. */
function runFolderOf(path) {
  return path.split(/[\\/]+/).find((part) => RUN_FOLDER.test(part)) ?? null
}

/** Whether `path` (a string) exists and its real path lies below the real folder `parent`. */
function insideReal(parent, path) {
  if (typeof path !== 'string' || path === '') return false
  let real = null
  try {
    real = realpathSync.native(resolve(path))
  } catch {
    return false
  }
  const rel = relative(parent, real)
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel)
}

async function fileSha(path) {
  const h = createHash('sha256')
  for await (const chunk of createReadStream(path)) h.update(chunk)
  return h.digest('hex')
}

// ---- pack

function octal(buf, at, length, value) {
  const text = value.toString(8)
  if (text.length > length - 1) refuse(`a tar field cannot hold ${value}`)
  buf.write(`${text.padStart(length - 1, '0')}\0`, at, length, 'latin1')
}
/** A ustar header: `name` split into prefix and name at a `/` when longer than 100 bytes. */
function header(name, type, mode, size) {
  const h = Buffer.alloc(512)
  let base = name
  let prefix = ''
  if (Buffer.byteLength(name) > 100) {
    const cut = name.lastIndexOf('/', 155)
    if (cut < 0) refuse(`a name too long for a tar: ${name}`)
    prefix = name.slice(0, cut)
    base = name.slice(cut + 1)
  }
  if (Buffer.byteLength(base) > 100 || Buffer.byteLength(prefix) > 155) refuse(`a name too long for a tar: ${name}`)
  h.write(base, 0, 100, 'utf8')
  octal(h, 100, 8, mode)
  octal(h, 108, 8, 0)
  octal(h, 116, 8, 0)
  octal(h, 124, 12, size)
  octal(h, 136, 12, Math.floor(Date.now() / 1000))
  h.fill(' ', 148, 156)
  h.write(type, 156, 1, 'latin1')
  h.write('ustar\0', 257, 6, 'latin1')
  h.write('00', 263, 2, 'latin1')
  h.write(prefix, 345, 155, 'utf8')
  let sum = 0
  for (const b of h) sum += b
  h.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 8, 'latin1')
  return h
}

/** Writes `entries` (`{ name, type: '0' | '5', mode, path?, data? }`) as `<out>` (ustar, gzip); answers each file's
 *  sha256 by name and the .tar.gz's. */
async function writeTarGz(out, entries) {
  const sums = []
  async function* tar() {
    for (const e of entries) {
      if (e.type === '5') {
        yield header(`${e.name}/`, '5', e.mode, 0)
        continue
      }
      const size = e.data !== undefined ? e.data.length : statSync(e.path).size
      yield header(e.name, '0', e.mode, size)
      const h = createHash('sha256')
      let seen = 0
      for await (const chunk of e.data !== undefined ? [e.data] : createReadStream(e.path)) {
        h.update(chunk)
        seen += chunk.length
        yield chunk
      }
      if (seen !== size) refuse(`${e.name} changed while it was packed`)
      sums.push([h.digest('hex'), e.name])
      if (size % 512 !== 0) yield Buffer.alloc(512 - (size % 512))
    }
    yield Buffer.alloc(1024)
  }
  const gz = createHash('sha256')
  const hashing = new Transform({
    transform(chunk, _enc, done) {
      gz.update(chunk)
      done(null, chunk)
    }
  })
  await pipeline(Readable.from(tar()), createGzip({ level: 6 }), hashing, createWriteStream(out, { flags: 'wx' }))
  return { sums, gz: gz.digest('hex') }
}

/** A ustar file's members by name: `{ offset, size }` (pack reads the U-B file, which is plain ustar). */
function ustarMembers(bytes) {
  const members = []
  let at = 0
  while (at + 512 <= bytes.length) {
    const h = bytes.subarray(at, at + 512)
    if (h.every((b) => b === 0)) break
    const field = (from, length) => h.subarray(from, from + length).toString('latin1').replace(/\0.*$/s, '')
    const size = parseInt(field(124, 12).trim() || '0', 8)
    if (!Number.isSafeInteger(size) || size < 0) refuse('the vB file is no tar')
    const prefix = field(345, 155)
    members.push({ name: prefix === '' ? field(0, 100) : `${prefix}/${field(0, 100)}`, offset: at + 512, size })
    at += 512 + Math.ceil(size / 512) * 512
  }
  return members
}

/** The vB app's name for `os` at `version`: the names apply.sh and the start files look for. */
const appName = (os, version) => (os === 'darwin' ? `HilbertRaum-${version}-mac-arm64.app.zip` : `HilbertRaum-${version}.AppImage`)

/** Answers the line that says what the U-B file carries, or refuses (see the header). */
function provePayload(bytes, os, vB) {
  const members = ustarMembers(bytes)
  if (members[0]?.name !== 'hilbertraum-release.dsse.json') refuse('the vB file does not start with its envelope')
  let files = null
  try {
    const envelope = JSON.parse(bytes.subarray(members[0].offset, members[0].offset + members[0].size).toString('utf8'))
    files = JSON.parse(Buffer.from(envelope.payload, 'base64').toString('utf8')).files
  } catch {
    files = null
  }
  if (!Array.isArray(files)) refuse("the vB file's payload does not read")
  const app = appName(os, vB)
  const wanted = [
    ['start-hilbertraum.command', 'darwin', 'start', 'Start HilbertRaum.command'],
    ['start-hilbertraum.sh', 'linux', 'start', undefined],
    [app, os, 'app', undefined]
  ]
  for (const [name, group, role, installAs] of wanted) {
    const listed = files.find((f) => f?.name === name)
    const member = members.find((m) => m.name === name)
    const ok = listed !== undefined && member !== undefined && listed.group === group && listed.role === role && listed.install_as === installAs
    if (!ok) refuse(`the vB file does not carry ${name}${installAs === undefined ? '' : ` as ${installAs}`} for ${group}`)
    const data = bytes.subarray(member.offset, member.offset + member.size)
    if (listed.size !== data.length || listed.sha256 !== createHash('sha256').update(data).digest('hex')) refuse(`the vB file's ${name} is not the bytes its payload lists`)
  }
  return `the vB file carries start-hilbertraum.command (Start HilbertRaum.command), start-hilbertraum.sh and ${app} (${os}), each as its payload lists it`
}

/** The files and folders under `dir` as tar entries below `as` (folders first, names sorted). */
function treeEntries(dir, as) {
  const entries = [{ name: as, type: '5', mode: 0o755 }]
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name)
    const st = lstatSync(path)
    if (st.isDirectory()) entries.push(...treeEntries(path, `${as}/${name}`))
    else if (st.isFile()) entries.push({ name: `${as}/${name}`, type: '0', mode: 0o644, path })
    else refuse(`${path} is neither a file nor a folder`)
  }
  return entries
}

/** The one walk run folder with builds in the temp folder (`temp`, or the real temp folder), its builds.json (a bash
 *  walk's: os, arch, vA, vB) and its builds folder's real path; `name` checked against `label(m)` + `<run id>-<attempt>`
 *  (`label` may refuse a builds.json short of what its command needs). */
function runBuilds(temp, name, label) {
  const folder = temp === null ? realpathSync.native(tmpdir()) : resolve(temp)
  const runs = readdirSync(folder).filter((n) => RUN_FOLDER.test(n) && statSync(join(folder, n, 'builds', 'builds.json'), { throwIfNoEntry: false })?.isFile())
  if (runs.length !== 1) refuse(`one walk run folder with builds expected in ${folder}, ${runs.length} found`)
  let m = null
  try {
    m = JSON.parse(readFileSync(join(folder, runs[0], 'builds', 'builds.json'), 'utf8'))
  } catch {
    refuse("the run's builds.json does not read")
  }
  if (!['darwin', 'linux'].includes(m?.os) || !/^(arm64|x64)$/.test(m?.arch ?? '') || !VERSION.test(m?.vA?.version ?? '') || !VERSION.test(m?.vB?.version ?? '')) {
    refuse("the run's builds.json is not a bash walk's (os, arch, vA, vB)")
  }
  const prefix = label(m)
  if (typeof name !== 'string' || !name.startsWith(prefix) || !/^[0-9]+-[0-9]+$/.test(name.slice(prefix.length))) refuse(`the name is not ${prefix}<run id>-<attempt>`)
  return { m, builds: realpathSync.native(join(folder, runs[0], 'builds')) }
}
/** The empty output folder `out` (made), outside every walk run folder. */
function outFolder(out) {
  const target = resolve(out)
  mkdirSync(target, { recursive: true })
  if (readdirSync(target).length > 0) refuse(`${target} is not empty`)
  const inRun = runFolderOf(realpathSync.native(target))
  if (inRun !== null) refuse(`the output folder lies in the walk run folder ${inRun}`)
  return target
}

/** A Kit-shaped test drive below `drive` in the tar: the start files (the two bash ones executable), the app `exe` (the
 *  AppImage executable), `config/drive.json` `{}`, the model manifests `manifests`, an empty `models/`; no `updates/`. */
function driveEntries(drive, m, exe, manifests) {
  return [
    { name: drive, type: '5', mode: 0o755 },
    ...START_FILES.map((n) => ({ name: `${drive}/${n}`, type: '0', mode: EXECUTABLE_START.has(n) ? 0o755 : 0o644, path: join(m.launchers, n) })),
    { name: `${drive}/${basename(exe)}`, type: '0', mode: m.os === 'linux' ? 0o755 : 0o644, path: exe },
    { name: `${drive}/config`, type: '5', mode: 0o755 },
    { name: `${drive}/config/drive.json`, type: '0', mode: 0o644, data: Buffer.from('{}') },
    ...treeEntries(manifests, `${drive}/model-manifests`),
    { name: `${drive}/models`, type: '5', mode: 0o755 }
  ]
}

/** P11b T11.0b (A1): vAp's app and its model manifests as builds.json names them, with vA's checks: named for vAp's
 *  version, inside the run's builds folder by their real paths, the app's sha256 part 0's. Answers `{ version, exe }`. */
async function checkedVap(m, builds) {
  const v = m.vAp
  if (!VERSION.test(v?.version ?? '') || typeof m.manifestsAp !== 'string') refuse("the run's builds.json names no vAp or no vAp model manifests (manifestsAp)")
  if (typeof v.exe !== 'string' || basename(v.exe) !== appName(m.os, v.version)) refuse(`the vAp app is not named ${appName(m.os, v.version)}`)
  for (const [path, what] of [[v.exe, 'the vAp app'], [m.manifestsAp, "vAp's model manifests"]]) {
    if (!insideReal(builds, path)) refuse(`builds.json names ${what} outside the run's builds folder`)
  }
  if ((await fileSha(v.exe)) !== v.sha256) refuse('the vAp app is not the one part 0 built')
  return { version: v.version, exe: v.exe }
}

async function pack({ temp, out, name }) {
  const { m, builds } = runBuilds(temp, name, (b) => `walk-${b.os === 'darwin' ? 'macos' : 'linux'}-${b.arch}-vA-${b.vA.version}-vB-${b.vB.version}-run-`)
  const ub = m.updates?.['U-B']
  if (typeof m.vA.exe !== 'string' || basename(m.vA.exe) !== appName(m.os, m.vA.version)) refuse(`the vA app is not named ${appName(m.os, m.vA.version)}`)
  // Review S2-2: everything packed lies in this run's builds folder (part 0's), as builds.json names it; checked by the
  // real paths, so a link out of the folder does not pass.
  for (const [path, what] of [[m.vA.exe, 'the vA app'], [ub?.file, 'the vB file'], [m.launchers, 'the start files'], [m.manifests, 'the model manifests']]) {
    if (!insideReal(builds, path)) refuse(`builds.json names ${what} outside the run's builds folder`)
  }
  // T11.R L5: only the start files' folder is judged by its real path above, so each start file is read as itself,
  // never through a link (one could hand pack bytes from outside the builds folder), as treeEntries reads the manifests.
  for (const n of START_FILES) {
    const st = lstatSync(join(m.launchers, n), { throwIfNoEntry: false })
    if (st === undefined || st.isSymbolicLink() || !st.isFile()) refuse(`the start file ${n} is ${st === undefined ? 'missing' : st.isSymbolicLink() ? 'a link' : 'no plain file'} in the run's builds folder`)
  }
  if ((await fileSha(m.vA.exe)) !== m.vA.sha256) refuse('the vA app is not the one part 0 built')
  if (typeof ub?.file !== 'string' || (await fileSha(ub.file)) !== ub.sha256) refuse('the vB file is not the one part 0 signed')
  const carries = provePayload(readFileSync(ub.file), m.os, m.vB.version)
  // P11b T11.0b (A1): vAp's drive beside vA's, checked as vA's is.
  const vap = VAP_DRIVE_SYSTEMS.has(m.os) ? await checkedVap(m, builds) : null

  const target = outFolder(out)
  const entries = [
    ...driveEntries('test-drive', m, m.vA.exe, m.manifests),
    { name: basename(ub.file), type: '0', mode: 0o644, path: ub.file },
    ...(vap === null ? [] : driveEntries(vapDriveName(vap.version), m, vap.exe, m.manifestsAp))
  ]
  const tarName = `${name}.tar.gz`
  const { sums, gz } = await writeTarGz(join(target, tarName), entries)
  const lines = [...sums.map(([s, n]) => `${s}  ${n}`), `${gz}  ${tarName}`]
  writeFileSync(join(target, 'SHA256SUMS.txt'), `${lines.join('\n')}\n`, { flag: 'wx' })
  say(`${TOOL}: ${carries}`)
  if (vap !== null) say(`${TOOL}: the tar also holds ${vapDriveName(vap.version)}/, vAp ${vap.version}'s test drive (the older engine's version), with vAp's model manifests`)
  say(`${TOOL}: ${tarName}: ${statSync(join(target, tarName)).size} bytes; SHA256SUMS.txt:`)
  for (const line of lines) say(line)
}

// ---- builds

/** P11b T11.6 round 4 (MS-C; rulings 3 T6-O4): part 0's vB and vAp apps for the box's multi-system build (see the header). */
async function buildsPack({ temp, out, name }) {
  const { m, builds } = runBuilds(temp, name, (b) => {
    // Checked before the name, which names vAp's version: a part 0 from before round 4 made no vAp and wrote no key line.
    if (!VERSION.test(b.vAp?.version ?? '') || !(b.multiKey === null || typeof b.multiKey === 'string') || typeof b.multi !== 'string') {
      refuse("the run's builds.json names no vAp or no box key line (multiKey, multi)")
    }
    return `walk-builds-${b.os === 'darwin' ? 'macos' : 'linux'}-${b.arch}-vB-${b.vB.version}-vAp-${b.vAp.version}-run-`
  })
  const apps = []
  for (const label of ['vB', 'vAp']) {
    const { exe, version, sha256 } = m[label]
    const want = appName(m.os, version)
    if (typeof exe !== 'string' || basename(exe) !== want) refuse(`the ${label} app is not named ${want}`)
    if (!insideReal(builds, exe)) refuse(`builds.json names the ${label} app outside the run's builds folder`)
    if ((await fileSha(exe)) !== sha256) refuse(`the ${label} app is not the one part 0 built`)
    apps.push({ label, exe, version, sha256, rel: `${label}/${want}` })
  }

  const target = outFolder(out)
  const reduced = { os: m.os, arch: m.arch, multiKey: m.multiKey, multi: m.multi }
  for (const a of apps) {
    mkdirSync(join(target, a.label))
    copyFileSync(a.exe, join(target, ...a.rel.split('/')), constants.COPYFILE_EXCL)
    if ((await fileSha(join(target, ...a.rel.split('/')))) !== a.sha256) refuse(`the ${a.label} app changed while it was copied`)
    reduced[a.label] = { version: a.version, exe: basename(a.rel), sha256: a.sha256 }
  }
  const json = `${JSON.stringify(reduced, null, 2)}\n`
  writeFileSync(join(target, 'builds.json'), json, { flag: 'wx' })
  const lines = [`${createHash('sha256').update(json).digest('hex')}  builds.json`, ...apps.map((a) => `${a.sha256}  ${a.rel}`)]
  writeFileSync(join(target, 'SHA256SUMS.txt'), `${lines.join('\n')}\n`, { flag: 'wx' })
  say(`${TOOL}: ${m.multi}`)
  say(`${TOOL}: ${name}: vB ${m.vB.version} and vAp ${m.vAp.version} for ${m.os}; SHA256SUMS.txt:`)
  for (const line of lines) say(line)
}

// ---- check

/** A byte scanner over a stream's chunks: the first private-key marker it meets, or null. */
function scanner() {
  let tail = Buffer.alloc(0)
  let found = null
  return {
    push(chunk) {
      if (found !== null) return
      const buf = Buffer.concat([tail, chunk])
      const text = buf.toString('latin1')
      if (/-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY-----/.test(text)) found = 'PEM'
      else if (DER_PREFIXES.some((p) => buf.indexOf(p) >= 0)) found = 'PKCS#8 DER'
      else {
        for (let at = text.indexOf('"kty"'); at >= 0 && found === null; at = text.indexOf('"kty"', at + 1)) {
          const around = text.slice(Math.max(0, at - 1000), at + 1000)
          if (/"d"\s*:\s*"[A-Za-z0-9_-]{16,}"/.test(around)) found = 'JWK'
        }
      }
      tail = buf.subarray(Math.max(0, buf.length - TAIL))
    },
    get found() {
      return found
    }
  }
}

const isZero = (buf) => buf.every((b) => b === 0)
/** A tar member's type flags pack writes: a file (`0`, or NUL, ustar's old form) and a folder (`5`). */
const PLAIN_TYPES = new Set(['0', '', '5'])

/** What is wrong with a tar member by its header's name and type flag (`rel` the tar's name in the checked folder), or
 *  null (review S2-2): any type but a file's or a folder's (a link, whose size is 0 so no byte scan sees it; a pax or GNU
 *  long-name header, which would hide the next member's real name), an absolute name or a `..` part, a part named like a
 *  walk run folder, a key file's name. */
function memberProblem(name, type, rel) {
  const parts = name.split(/[\\/]+/)
  if (!PLAIN_TYPES.has(type)) return `a member that is no plain file or folder (type ${JSON.stringify(type)}) in ${rel}: ${name}`
  if (/^[\\/]|^[A-Za-z]:/.test(name) || parts.includes('..')) return `a member named outside its tar (absolute, or a .. part) in ${rel}: ${name}`
  if (parts.some((part) => RUN_FOLDER.test(part))) return `a member from a walk run folder in ${rel}: ${name}`
  if (KEY_NAME.test(parts.filter((part) => part !== '').pop() ?? '')) return `a key file by its name: ${rel}: ${name}`
  return null
}

/** The members of a .tar.gz stream (`rel` its name in the checked folder), each header read and each member's bytes
 *  scanned: the first problem as a line, or null. A tar must end in its two zero blocks, with only zero bytes after. */
async function scanTarGz(path, rel) {
  let buf = Buffer.alloc(0)
  let member = null // { name, left, pad, scan }
  let problem = null
  let ended = false
  for await (const chunk of createReadStream(path).pipe(createGunzip())) {
    if (problem !== null) continue
    if (ended) {
      if (!isZero(chunk)) problem = `${rel} holds data after its end blocks`
      continue
    }
    buf = Buffer.concat([buf, chunk])
    for (;;) {
      if (member !== null) {
        const take = Math.min(member.left, buf.length)
        member.scan.push(buf.subarray(0, take))
        if (member.scan.found !== null) {
          problem = `private-key material (${member.scan.found}) in ${rel}: ${member.name}`
          break
        }
        member.left -= take
        buf = buf.subarray(take)
        if (member.left > 0) break
        if (buf.length < member.pad) {
          member.left = 0
          break
        }
        buf = buf.subarray(member.pad)
        member = null
      }
      if (buf.length < 512) break
      const h = buf.subarray(0, 512)
      if (isZero(h)) {
        // The end: two zero blocks, then nothing but zero bytes (a lone zero block before more members ends a tar
        // reader early, and what follows it would go unread here too).
        if (buf.length < 1024) break
        if (!isZero(buf.subarray(512, 1024))) problem = `${rel} holds a lone zero block before more members`
        else if (!isZero(buf.subarray(1024))) problem = `${rel} holds data after its end blocks`
        else ended = true
        break
      }
      const field = (from, length) => h.subarray(from, from + length).toString('latin1').replace(/\0.*$/s, '')
      const size = parseInt(field(124, 12).trim() || '0', 8)
      if (!Number.isSafeInteger(size) || size < 0) refuse(`${path} holds no readable tar`)
      const prefix = field(345, 155)
      const name = prefix === '' ? field(0, 100) : `${prefix}/${field(0, 100)}`
      problem = memberProblem(name, field(156, 1), rel)
      if (problem !== null) break
      buf = buf.subarray(512)
      member = { name, left: size, pad: (512 - (size % 512)) % 512, scan: scanner() }
      if (size === 0) {
        member = null
      }
    }
  }
  if (problem === null && !ended) problem = `${rel} holds no complete tar (it ends before its two end blocks)`
  return problem
}

async function scanFile(path) {
  const scan = scanner()
  for await (const chunk of createReadStream(path)) {
    scan.push(chunk)
    if (scan.found !== null) break
  }
  return scan.found
}

async function check(dir) {
  const root = realpathSync.native(resolve(dir))
  const problems = []
  const inRun = runFolderOf(root)
  if (inRun !== null) problems.push(`the folder lies in the walk run folder ${inRun}`)
  const walk = async (folder) => {
    for (const name of readdirSync(folder).sort()) {
      const path = join(folder, name)
      const rel = relative(root, path).split(sep).join('/')
      const st = lstatSync(path)
      if (RUN_FOLDER.test(name)) problems.push(`an entry named like a walk run folder: ${rel}`)
      if (st.isSymbolicLink()) problems.push(`a link: ${rel}`)
      else if (st.isDirectory()) await walk(path)
      else if (!st.isFile()) problems.push(`no plain file: ${rel}`)
      else if (KEY_NAME.test(name)) problems.push(`a key file by its name: ${rel}`)
      else if (/\.(tar\.gz|tgz)$/i.test(name)) {
        const problem = await scanTarGz(path, rel)
        if (problem !== null) problems.push(problem)
      } else {
        const found = await scanFile(path)
        if (found !== null) problems.push(`private-key material (${found}) in ${rel}`)
      }
    }
  }
  await walk(root)
  if (problems.length > 0) refuse(`the artifact must not be uploaded: ${problems.join('; ')}`)
  say(`${TOOL}: no private-key material, no link, nothing from a walk run folder in ${root}`)
}

// ---- the command line

function parseArgs(argv) {
  const [command, ...rest] = argv
  if (command === 'check') return rest.length === 1 && rest[0] !== '' ? { command, dir: rest[0] } : null
  if (command !== 'pack' && command !== 'builds') return null
  const o = { command, temp: null, out: null, name: null }
  for (let i = 0; i < rest.length; i += 2) {
    const key = { '--temp': 'temp', '--out': 'out', '--name': 'name' }[rest[i]]
    if (key === undefined || i + 1 >= rest.length || rest[i + 1] === '' || o[key] !== null) return null
    o[key] = rest[i + 1]
  }
  return o.out !== null && o.name !== null ? o : null
}

async function main(argv) {
  const args = parseArgs(argv)
  if (args === null) {
    process.stderr.write(`${USAGE}\n`)
    return 2
  }
  try {
    if (args.command === 'pack') await pack(args)
    else if (args.command === 'builds') await buildsPack(args)
    else await check(args.dir)
    return 0
  } catch (err) {
    process.stderr.write(`${err instanceof WalkArtifactError ? err.message : `${TOOL}: ${err?.message ?? err}`}\n`)
    return 1
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2))
}
