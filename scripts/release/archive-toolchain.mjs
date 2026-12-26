#!/usr/bin/env node
// The toolchain archive of a Kit tag (app-update P5, T5.12; W-60, O14, O16; plan Δ-79 rows 5, 31, Δ-81 R10;
// docs/app-updates.md §9.9 "The archive tool", §5.10). A Kit tag must stay rebuildable for its whole support period, but
// every input of its build is fetched at run time. The owner runs this after the publish, at a git checkout of the Kit
// tag with a clean tree, and stores the folder it writes in the release's two homes (the offline copy and the mirror):
//
//   node scripts/release/archive-toolchain.mjs --tag <the Kit tag> --checkout <a git checkout of it, HEAD at the tag,
//     a clean tree> --node-version <x.y.z> [--electron-builder-cache-win <electron-builder-cache-win.tar>]
//     [--electron-builder-cache-mac <electron-builder-cache-mac.tar>] [--electron-builder-cache-linux
//     <electron-builder-cache-linux.tar>] --build-logs <folder> [--walk-build <folder>] --out <a new folder>
//
// What it downloads, each only by a hash the checkout pins (read from git at the tag's commit, never the working tree),
// each kept only when it matches that hash:
// - every npm tarball of package-lock.json (its `resolved` address, checked against its `integrity`; one download per
//   address);
// - the three Electron zips of the locked electron version (package-lock.json's node_modules/electron, the systems a
//   release ships: win32-x64, darwin-arm64, linux-x64), each checked against both the checksums.json inside the
//   lockfile's own electron package (that tarball fetched and checked by its integrity first, the file read from it
//   with node:zlib and a small ustar reader, never from a node_modules folder) and Electron's SHASUMS256.txt beside
//   the zips; the two lists must agree (ruling Q6);
// - the Node files of --node-version (the version the release run's log names, which release.yml pins since #1077; an
//   earlier tag's asks for a major only, and the run took the newest of it; T5.5 S-2), checked against nodejs.org's
//   SHASUMS256.txt beside them: the Windows zip and installer, the macOS arm64 archive and installer, the Linux x64
//   archive. The version is named missing unless a file of --build-logs shows that exact x.y.z, a number no longer one
//   holds (setup-node prints the version it installs, `node: v<x.y.z>`; T5.7 m-4); the files are downloaded for the
//   version given either way;
// - every file model-manifests/runtime-sources.yaml pins with a sha256 (read by the app's validator, F-24): each engine
//   family's builds, the kiwix corresponding-source tarballs and the OCR data.
// Each goes to downloads/<host>/<the address's path> (the address's own layout, so a rebuild can serve the folder as a
// stand-in for the host). The two SHASUMS256.txt files are kept beside the files they list.
//
// The source (R10; ruling Q3): source/<tag>.bundle, a git bundle of the tag's ref alone, made by git from the checkout
// (the history the tag reaches; no other ref, nothing of the working tree), kept only when git reads it back: its one
// ref is the tag at the tag's own object, and it fetches into an empty repository (every object read, the history
// connected). A shallow clone is refused there: git bundles it without its missing history, and `git bundle verify`
// alone takes such a bundle. `git clone --branch <tag> <the bundle> <folder>` then gives the tag's tree, clean.
//
// What it copies, with their hashes (no pin covers them: "no pin: copied"): what the owner names: the electron-builder
// cache of each build leg of the release run (--electron-builder-cache-win, -mac and -linux, each a regular file named
// exactly electron-builder-cache-<leg>.tar, the file of the run artifact electron-builder-cache-<leg>: each leg of
// release.yml packs its cache folder into it, in pax form, after its last build, since each leg's packaging fetches its
// own system's tools and a run artifact keeps neither file modes nor links; copied whole into electron-builder-cache/,
// its inside not read; T5.7 M-4), the release run's logs (--build-logs, a folder, into build-logs/) and the walk's
// test-key build (--walk-build, a folder, into walk-build/; optional until P11a builds it). A link inside a folder is
// refused (copy what it points to into the folder first). Every name in a copied folder must be one Windows and exFAT
// restore (T5.7 m-5): each 1 to 255 bytes of UTF-8, no control character, none of < > : " / \ | ? *, no trailing dot or
// space, no Windows device name alone or before a dot (spaces before the dot included, as writer-duties.mjs's
// install_as rule has them), and no two names of one folder equal after the A-Z fold; else the run is refused by flag
// and relative path, before any request. The downloads keep their own rule (isArchiveName), and the same fold rule over
// their places, every download against every other (two addresses one name after the fold, or one place, are refused by
// both addresses before any request; P5 exit review A L-3).
//
// The runner images (T5.7 M-2) are read from the logs in the forms GitHub writes them: a job's raw log (`<timestamp>
// <text>` lines) and `gh run view --log`'s (`<job>\t<step>\t<timestamp> <text>`), a byte-order mark at a log's start (in
// gh's form after the first line's job and step). Each "##[group]Runner Image" line of the "Set up job" block (that text
// exactly: never "Runner Image Provisioner", whose group holds a Version line of its own) opens a group whose `Image:` and
// `Version:` lines, of the same job and step, are read up to its "##[endgroup]"; a group without both, or without its end
// (a log cut short), names none.
//
// What it records: the action refs release.yml pins at the tag (`uses:` lines, each with its comment), the runner image
// versions, and every part missing by name: the walk build when not given, a lockfile entry without an address or an
// integrity, a runtime-sources.yaml pin without a sha256 (a placeholder), the npm package.json's packageManager names
// by version only (release.yml's SBOM step installs it; no hash pins it), a build leg's electron-builder cache not given,
// the runner image versions when no log names them, the Node version when no log shows it. All into toolchain-archive.json (one entry per file kept: path, size, sha256, source, the pin it matched
// or "no pin: copied"), written last.
//
// Any refusal (a hash mismatch, an answer other than HTTP 200, an answer longer than its cap, a download that fails on
// the way, named with its address and the reason, issue #1081, a file that cannot be written) removes everything this run
// wrote, the out folder included: nothing is left behind. The checks that need no download (the checkout, the pins, the
// folders, every address) run before the out folder is made.
//
// What it reaches: exactly the addresses the pins name (the lockfile's, the yaml's), Electron's release downloads on
// github.com and nodejs.org's dist folder, each an anonymous https GET (no credential, no cookie); a host's redirect is
// followed, as check-draft's fetches follow GitHub's to its asset host. No other request: no registry metadata, no update
// check. Limits: nodejs.org's SHASUMS256.txt is fetched from the host of the files it lists, so it proves the Node
// download against that host only (the Electron zips have the lockfile's pin too); the electron-builder cache and the
// logs have no pin; the npm the package.json's packageManager names is pinned by version only (named missing); the
// archive is not a rebuild (O16's yearly drill is).
//
// The validator of the engine pins is loaded through trust-core.mjs (Node 22.18 or later, type stripping; the tree's
// `npm ci` for the `yaml` package): run the tool from the tag checkout, as the other tools.
//
// Exit codes: 0 written · 1 refused or failed (one line; nothing left behind) · 2 usage.

import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { closeSync, copyFileSync, constants, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, realpathSync, rmdirSync, rmSync, unlinkSync, writeFileSync, writeSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import { loadRuntimeSourcesReader, TrustCoreError } from './trust-core.mjs'
import { GIT_ENV_DROPPED } from './walk-build.mjs'

const TOOL = 'archive-toolchain'

/** The archive's record, written last into the out folder. */
export const MANIFEST_NAME = 'toolchain-archive.json'
/** The record's format. */
export const MANIFEST_FORMAT = 1
/** The systems a release ships, as Electron names its zips (T5.5's SBOM names the same three). */
export const ELECTRON_PLATFORMS = Object.freeze(['win32-x64', 'darwin-arm64', 'linux-x64'])
/** The Electron zips of a version. */
export const electronFiles = (version) => ELECTRON_PLATFORMS.map((p) => `electron-v${version}-${p}.zip`)
/** Node's files of a version for the release legs' systems: the Windows zip and installer, macOS arm64, Linux x64. */
export const nodeFiles = (version) => [`node-v${version}-win-x64.zip`, `node-v${version}-x64.msi`, `node-v${version}-darwin-arm64.tar.gz`, `node-v${version}.pkg`, `node-v${version}-linux-x64.tar.xz`]
/** Where Electron's and Node's files are downloaded from (Electron's own default, nodejs.org's dist folder). */
export const electronBase = (version) => `https://github.com/electron/electron/releases/download/v${version}/`
export const nodeBase = (version) => `https://nodejs.org/dist/v${version}/`
/** The hash lists beside Electron's and Node's files. */
export const HASH_LIST = 'SHASUMS256.txt'
/** The folders of the archive. */
export const ARCHIVE_FOLDERS = Object.freeze({ source: 'source', downloads: 'downloads', electronBuilderCache: 'electron-builder-cache', buildLogs: 'build-logs', walkBuild: 'walk-build' })
/**
 * The build legs whose electron-builder cache the archive copies (record §9.9; T5.7 M-4): each its leg, its job in
 * release.yml and the option of its folder; its flag is --electron-builder-cache-<leg> and its run artifact
 * electron-builder-cache-<leg>.
 */
export const CACHE_LEGS = Object.freeze([
  Object.freeze({ leg: 'win', job: 'build-win', option: 'electronBuilderCacheWin' }),
  Object.freeze({ leg: 'mac', job: 'build-mac', option: 'electronBuilderCacheMac' }),
  Object.freeze({ leg: 'linux', job: 'build-linux', option: 'electronBuilderCacheLinux' })
])
const cacheFlag = (leg) => `--electron-builder-cache-${leg}`
const cacheArtifact = (leg) => `electron-builder-cache-${leg}`
/** A leg's artifact file: the tar of its cache folder, in pax form (release.yml packs it; a run artifact keeps no file mode or link). */
export const cacheTarName = (leg) => `${cacheArtifact(leg)}.tar`
/** The pin of a copied file (no pin covers it). */
export const NO_PIN_COPIED = 'no pin: copied'
/** The pin of a hash list (the files beside it are checked against it). */
export const NO_PIN_HASH_LIST = 'no pin: the hash list the files beside it are checked against'
/** The caps: a download is read no further than past them (a hash list is read into memory). */
export const DOWNLOAD_CAP = 4_294_967_296
export const HASH_LIST_CAP = 1_048_576
/** The most an npm tarball the tool reads a file from may unpack to, and the most that file (checksums.json) may hold. */
export const TARBALL_UNPACKED_CAP = 268_435_456
export const TARBALL_MEMBER_CAP = 1_048_576
/** The electron package's list of its zips' sha256 (ruling Q6), inside its npm tarball. */
const ELECTRON_CHECKSUMS = 'package/checksums.json'

const LOCKFILE = 'package-lock.json'
const ROOT_PACKAGE = 'package.json'
const WORKFLOW = '.github/workflows/release.yml'
const ENGINE_PINS = 'model-manifests/runtime-sources.yaml'
const ELECTRON_ENTRY = 'node_modules/electron'
/** The algorithms of an npm integrity this tool checks (SRI, as npm writes them). */
const SRI_ALGORITHMS = Object.freeze(['sha512', 'sha384', 'sha256', 'sha1'])
/** A path segment the archive keeps: ASCII letters, digits and `._@+~-`, not starting with `.`, not ending with `.`. */
const SEGMENT = /^[A-Za-z0-9_@+~-][A-Za-z0-9._@+~-]*$/
/** A Windows device name, alone or before a `.`, which no file of the archive may take (folded to lower case). */
const DEVICE_NAME = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/

/** A refusal of this tool: its message is the line's text; `left` the paths it could not remove (empty: none). */
export class ArchiveRefusal extends Error {
  constructor(message, left = []) {
    super(message)
    this.left = left
  }
}
function refuse(message) {
  throw new ArchiveRefusal(message)
}

function codeOf(err) {
  return typeof err?.code === 'string' ? err.code : (err?.name ?? 'error')
}
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const byPath = (a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)

// ---- git ------------------------------------------------------------------------------------------------------------

function gitEnv() {
  return { ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !GIT_ENV_DROPPED.includes(name.toUpperCase()))), GIT_NO_LAZY_FETCH: '1' }
}
function git(checkout, args, encoding, timeout = 30_000) {
  return execFileSync('git', ['--no-replace-objects', '-C', checkout, ...args], { encoding, env: gitEnv(), stdio: ['ignore', 'pipe', 'ignore'], timeout, windowsHide: true, maxBuffer: 268_435_456 })
}
function commitOf(checkout, rev) {
  try {
    return git(checkout, ['rev-parse', '--verify', '--quiet', `${rev}^{commit}`], 'utf8').trim()
  } catch {
    return null
  }
}
/** The file `path` at `commit` (git's object, never the working tree), or refused by name when the tree has none. */
function fileAt(checkout, commit, tag, path) {
  try {
    return git(checkout, ['cat-file', 'blob', `${commit}:${path}`])
  } catch (err) {
    if (err?.status === 128) refuse(`the tag ${tag} holds no ${path}`)
    refuse(`${path} cannot be read from the checkout at ${tag} (${codeOf(err)})`)
  }
}

/**
 * The checkout: a git checkout whose HEAD is the tag's commit, with no tracked change (`git status --porcelain
 * --untracked-files=no`, as the build legs print it, record §5.10) and no entry whose change git is told to hide
 * (assume-unchanged, skip-worktree; as make-payload and the signer refuse). The tag's commit.
 */
function checkCheckout(checkout, tag) {
  const head = commitOf(checkout, 'HEAD')
  if (head === null) refuse(`the checkout ${checkout} is no git checkout at a commit`)
  const tagCommit = commitOf(checkout, `refs/tags/${tag}`)
  if (tagCommit === null) refuse(`the checkout holds no tag ${tag}: fetch every tag (git fetch --tags) first`)
  if (tagCommit !== head) refuse(`the checkout's HEAD ${head} is not the commit ${tagCommit} of the tag ${tag}: check the tag out first (git checkout ${tag})`)
  let status
  let entries
  try {
    status = git(checkout, ['-c', 'core.fsmonitor=false', '--no-optional-locks', 'status', '--porcelain', '--untracked-files=no'], 'utf8')
    entries = git(checkout, ['ls-files', '-v', '-z'], 'latin1')
  } catch (err) {
    refuse(`the checkout ${checkout}'s files could not be listed (${codeOf(err)})`)
  }
  if (status.trim() !== '') refuse(`the checkout ${checkout} has tracked changes (git status): the archive is made at the tag with a clean tree (record §5.10, §9.9)`)
  if (entries.split('\0').some((entry) => /^(?:[a-z]|S) /.test(entry))) refuse(`the checkout ${checkout} holds an assume-unchanged or skip-worktree entry (git ls-files -v), which hides a change from git: use a fresh clone`)
  return tagCommit
}

// ---- the addresses ------------------------------------------------------------------------------------------------------

/**
 * An address the archive downloads: an https URL with no credential, port, query or fragment, whose host and path
 * segments, decoded, are names a folder may take on every system (`SEGMENT`, no Windows device name; a `..` or `.`
 * segment, plain or %2e-encoded, the URL parser has resolved already, as fetch resolves it); its place in the archive,
 * downloads/<host>/<segments>. `what` names where it comes from.
 */
function placeOf(url, what) {
  let u
  try {
    u = new URL(url)
  } catch {
    refuse(`${what} names ${JSON.stringify(url)}, which is no URL`)
  }
  const no = (why) => refuse(`${what} names ${url}, which is no anonymous https download this tool keeps (${why})`)
  if (u.protocol !== 'https:') no('not https')
  if (u.username !== '' || u.password !== '') no('a credential')
  if (u.port !== '') no('a port')
  if (u.search !== '' || u.hash !== '') no('a query or a fragment')
  let segments
  try {
    segments = u.pathname.split('/').slice(1).map((s) => decodeURIComponent(s))
  } catch {
    no('a path that does not decode')
  }
  for (const s of [u.hostname, ...segments]) {
    if (!isArchiveName(s)) no(`the path segment ${JSON.stringify(s)}, which no file of the archive may take`)
  }
  return [ARCHIVE_FOLDERS.downloads, u.hostname, ...segments].join('/')
}

/** Whether a file or folder of the archive may take the name `s` on every system (`SEGMENT`, no Windows device name). */
function isArchiveName(s) {
  return SEGMENT.test(s) && !s.endsWith('.') && !DEVICE_NAME.test(s.toLowerCase())
}

/**
 * Every download's place against the others', before any request (P5 exit review A L-3): the copied folders' rule (T5.7
 * m-5), no two names of one folder equal after the A-Z fold, so no two downloads at one place either (two addresses
 * that decode to one path), and no file where another download's folder is. Refused by both addresses. `downloads`:
 * `[{ url, path }]`, each address once.
 */
function checkPlaces(downloads) {
  const names = new Map()
  for (const d of downloads) {
    const parts = d.path.split('/')
    for (let i = 0; i < parts.length; i++) {
      const file = i === parts.length - 1
      const key = `${parts.slice(0, i).join('/')}/${foldAz(parts[i])}`
      const known = names.get(key)
      if (known === undefined) names.set(key, { name: parts[i], file, url: d.url, place: parts.slice(0, i + 1).join('/') })
      else if (known.name !== parts[i] || known.file || file) {
        refuse(`the downloads ${known.url} and ${d.url} are ${known.place} and ${parts.slice(0, i + 1).join('/')} in the archive, one name after the A-Z fold: they cannot be restored on Windows or exFAT side by side`)
      }
    }
  }
}

// ---- the pins ------------------------------------------------------------------------------------------------------------

/** An npm integrity's recognised entries (`<algorithm>-<base64>`), or null when it names none this tool checks. */
function integrityEntries(sri) {
  const entries = []
  for (const part of String(sri).trim().split(/\s+/)) {
    const m = /^([a-z0-9]+)-([A-Za-z0-9+/]+={0,2})(?:\?.*)?$/.exec(part)
    if (m !== null && SRI_ALGORITHMS.includes(m[1])) entries.push({ algorithm: m[1], base64: m[2] })
  }
  return entries.length === 0 ? null : entries
}

/**
 * package-lock.json's downloads (lockfile version 2 or 3): one per `resolved` address of an installed package (a key
 * under node_modules/), checked against its `integrity`; a link (a workspace) and a bundled package (inside its parent's
 * tarball) need none. An entry without an address or a checkable integrity is a part missing. The electron version.
 */
function lockfilePins(bytes, tag) {
  let lock
  try {
    lock = JSON.parse(bytes.toString('utf8'))
  } catch {
    refuse(`${LOCKFILE} at ${tag} is no JSON`)
  }
  if (!isObject(lock) || ![2, 3].includes(lock.lockfileVersion) || !isObject(lock.packages)) refuse(`${LOCKFILE} at ${tag} is no lockfile of version 2 or 3 (a "packages" object)`)
  const electron = lock.packages[ELECTRON_ENTRY]
  const electronVersion = isObject(electron) && typeof electron.version === 'string' && /^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$/.test(electron.version) ? electron.version : refuse(`${LOCKFILE} at ${tag} locks no electron version (${ELECTRON_ENTRY})`)
  const downloads = new Map()
  const missing = []
  for (const [key, entry] of Object.entries(lock.packages)) {
    if (!/(?:^|\/)node_modules\//.test(key) || !isObject(entry) || entry.link === true || entry.inBundle === true) continue
    if (typeof entry.resolved !== 'string' || entry.resolved === '') {
      missing.push({ part: `${LOCKFILE} ${key}`, why: 'no resolved address: not downloaded' })
      continue
    }
    const entries = typeof entry.integrity === 'string' ? integrityEntries(entry.integrity) : null
    if (entries === null) {
      missing.push({ part: entry.resolved, why: `${LOCKFILE} gives ${key} no integrity this tool checks: not downloaded` })
      continue
    }
    const known = downloads.get(entry.resolved)
    if (known !== undefined) {
      if (known.integrity !== entry.integrity) refuse(`${LOCKFILE} at ${tag} pins ${entry.resolved} with two integrities`)
      continue
    }
    downloads.set(entry.resolved, { url: entry.resolved, path: placeOf(entry.resolved, `${LOCKFILE} at ${tag}`), integrity: entry.integrity, entries, pin: `${LOCKFILE}: ${entry.integrity}` })
  }
  // The electron package's own tarball carries the checksums.json the Electron zips are checked against (ruling Q6):
  // it must be a download this tool checks by its integrity.
  const electronTarball = typeof electron.resolved === 'string' ? downloads.get(electron.resolved) : undefined
  if (electronTarball === undefined) refuse(`${LOCKFILE} at ${tag} gives the electron package (${ELECTRON_ENTRY}) no address and integrity this tool checks: its checksums.json pins the Electron zips`)
  return { electronVersion, electronTarball, downloads: [...downloads.values()], missing }
}

/**
 * runtime-sources.yaml's downloads, through the app's validator: every engine family's builds, the kiwix corresponding-
 * source tarballs and the OCR files, each by its sha256; a pin that is no sha256 (a placeholder) is a part missing.
 */
function enginePins(reader, bytes, tag) {
  let sources
  try {
    sources = reader.validateRuntimeSources(reader.parseYaml(bytes.toString('utf8')))
  } catch (err) {
    refuse(`${ENGINE_PINS} at ${tag} does not read as YAML (${codeOf(err)})`)
  }
  if (!sources.ok) refuse(`${ENGINE_PINS} at ${tag} is refused by the app's validator: ${sources.errors[0] ?? 'no reason given'}`)
  const pinned = []
  for (const [family, value] of Object.entries(sources.families ?? {})) {
    for (const build of value.builds) pinned.push({ url: build.url, sha256: build.sha256, what: `${family} ${value.version} ${build.os}-${build.arch}-${build.backend}` })
    for (const file of value.sourceBundle?.files ?? []) pinned.push({ url: file.url, sha256: file.sha256, what: `${family} source ${file.name}` })
  }
  for (const file of sources.ocr?.files ?? []) pinned.push({ url: file.url, sha256: file.sha256, what: `ocr ${sources.ocr.version} ${file.lang}` })
  const downloads = new Map()
  const missing = []
  for (const p of pinned) {
    if (!/^[0-9a-f]{64}$/.test(p.sha256)) {
      missing.push({ part: p.url, why: `${ENGINE_PINS} gives ${p.what} no sha256 (a placeholder): not downloaded` })
      continue
    }
    const known = downloads.get(p.url)
    if (known !== undefined) {
      if (known.sha256 !== p.sha256) refuse(`${ENGINE_PINS} at ${tag} pins ${p.url} with two sha256 values`)
      continue
    }
    downloads.set(p.url, { url: p.url, path: placeOf(p.url, `${ENGINE_PINS} at ${tag}`), sha256: p.sha256, pin: `${ENGINE_PINS}: ${p.sha256}` })
  }
  return { downloads: [...downloads.values()], missing }
}

/** release.yml's `uses:` lines, each action and ref once, in the file's order, with the comment after it. */
function actionRefs(text) {
  const refs = []
  for (const line of text.split('\n')) {
    const m = /^\s*(?:-\s+)?uses:\s*([^\s@#]+)@([^\s#]+)\s*(?:#\s*(.*?))?\s*$/.exec(line.replace(/\r$/, ''))
    if (m === null || refs.some((r) => r.uses === m[1] && r.ref === m[2])) continue
    refs.push({ uses: m[1], ref: m[2], comment: m[3] === undefined || m[3] === '' ? null : m[3] })
  }
  return refs
}

/** Whether --node-version is what each of release.yml's `node-version` values asks for (a major, a major.minor or exact). */
function checkNodeVersion(text, version, tag) {
  const specs = [...text.matchAll(/node-version:\s*['"]?([^\s,'"}]+)/g)].map((m) => m[1])
  if (specs.length === 0) refuse(`${WORKFLOW} at ${tag} names no node-version`)
  const given = version.split('.')
  for (const spec of new Set(specs)) {
    // Each part as written, from the major on: `24` takes 24.x.y, `24.11` takes 24.11.y; any other spelling (`lts/*`,
    // `24.x`) is no version this tool can match.
    if (spec.split('.').some((part, i) => part !== given[i])) refuse(`${WORKFLOW} at ${tag} asks for Node ${spec}, which --node-version ${version} is not`)
  }
}

/** The npm package.json's packageManager names (release.yml's SBOM step installs it): a part missing, no hash pins it. */
function packageManagerMissing(bytes) {
  let pkg
  try {
    pkg = JSON.parse(bytes.toString('utf8'))
  } catch {
    return []
  }
  const pm = isObject(pkg) ? pkg.packageManager : undefined
  if (typeof pm !== 'string' || pm === '') return []
  return [{ part: `${pm} (${ROOT_PACKAGE} packageManager)`, why: 'pinned by version only, no hash at the tag: not downloaded (release.yml\'s SBOM step installs it)' }]
}

// ---- the files written ----------------------------------------------------------------------------------------------

/** What this run made, in order, to remove on a refusal: `{ path, folder }`. */
function makeLedger(out) {
  const made = []
  return {
    made,
    folder(path) {
      const missingParents = []
      for (let p = path; p !== out && p.startsWith(out); p = dirname(p)) {
        try {
          lstatSync(p)
          break
        } catch {
          missingParents.unshift(p)
        }
      }
      for (const p of missingParents) {
        mkdirSync(p)
        made.push({ path: p, folder: true })
      }
    },
    file(path) {
      this.folder(dirname(path))
      made.push({ path, folder: false })
    },
    /** Everything removed, the last made first; the paths that could not be. */
    removeAll() {
      const left = []
      for (const { path, folder } of [...made].reverse()) {
        try {
          if (folder) rmdirSync(path)
          else unlinkSync(path)
        } catch (err) {
          if (err?.code !== 'ENOENT') left.push(path)
        }
      }
      return left
    }
  }
}

/** A file's size and its sha256 (hex), with the base64 digests of `algorithms`, read once through one descriptor. */
function digestsOf(path, algorithms = []) {
  const fd = openSync(path, 'r')
  try {
    const sha256 = createHash('sha256')
    const others = algorithms.map((a) => [a, createHash(a)])
    const buffer = Buffer.allocUnsafe(1_048_576)
    let size = 0
    for (;;) {
      const n = readSync(fd, buffer, 0, buffer.length, null)
      if (n === 0) break
      sha256.update(buffer.subarray(0, n))
      for (const [, h] of others) h.update(buffer.subarray(0, n))
      size += n
    }
    return { size, sha256: sha256.digest('hex'), base64: Object.fromEntries(others.map(([a, h]) => [a, h.digest('base64')])) }
  } finally {
    closeSync(fd)
  }
}

/**
 * Why a download threw (issue #1081). node's fetch reports every network failure as a TypeError ("fetch failed", or
 * "terminated" in the middle of a body) whose `cause` holds the reason: its code, with the host a failed name lookup asked
 * for (a redirect's may be another than the pin's); of an AggregateError, which node gives when no address of a host
 * answers, each different reason; else its message, on one line, with no address's credential, query or fragment (the
 * file host GitHub redirects to takes a signed query, which is a secret while it holds).
 */
function downloadFault(err) {
  const reason = (e) => {
    if (Array.isArray(e?.errors) && e.errors.length > 0) return [...new Set(e.errors.map(reason))].join(', ')
    if (typeof e?.code === 'string') return typeof e.hostname === 'string' ? `${e.code} ${e.hostname}` : e.code
    const message = String(e?.message ?? '').replace(/\/\/[^/\s]*@/g, '//').replace(/[?#]\S*/g, '').replace(/\s+/g, ' ').trim()
    return message === '' ? codeOf(e) : message
  }
  return reason(err?.cause ?? err)
}

/** One download into the archive: HTTP 200, no longer than `cap`; its digests. */
async function fetchInto(io, ledger, out, d, cap, algorithms) {
  const path = join(out, ...d.path.split('/'))
  ledger.file(path)
  let got
  try {
    got = await io.download(d.url, path, cap)
  } catch (err) {
    // The pin's address holds no credential, query or fragment: placeOf refused any other before the first request.
    refuse(`${d.url} could not be downloaded (${downloadFault(err)})`)
  }
  if (got?.status !== 200) refuse(`${d.url} answers HTTP ${got?.status}: nothing is kept (run the tool again once the host answers)`)
  let digests
  try {
    digests = digestsOf(path, algorithms)
  } catch (err) {
    refuse(`${d.url} was not written into the archive (${codeOf(err)})`)
  }
  if (digests.size > cap) refuse(`${d.url} is larger than ${cap} bytes`)
  return digests
}

/** A hash list (SHASUMS256.txt): `Map<file name, sha256>`; a name listed twice with two hashes refused. */
function hashList(bytes, what) {
  const sums = new Map()
  for (const line of bytes.toString('utf8').split('\n')) {
    const m = /^([0-9a-f]{64}) [ *](\S.*?)\s*$/.exec(line.replace(/\r$/, ''))
    if (m === null) continue
    if (sums.has(m[2]) && sums.get(m[2]) !== m[1]) refuse(`${what} lists ${m[2]} twice, with two sha256 values`)
    sums.set(m[2], m[1])
  }
  return sums
}

/** A host's SHASUMS256.txt (`list`: `{ base, what }`) fetched into the archive, kept ("no pin"), and read. */
async function fetchHashList(io, ledger, out, list, keep) {
  const at = { url: `${list.base}${HASH_LIST}`, path: placeOf(`${list.base}${HASH_LIST}`, list.what) }
  keep(at, await fetchInto(io, ledger, out, at, HASH_LIST_CAP, []), NO_PIN_HASH_LIST)
  return hashList(readFileSync(join(out, ...at.path.split('/'))), list.what)
}

/**
 * One regular file of a gzipped ustar tarball (an npm package's), by its full name (the ustar prefix, `/`, the name):
 * the tarball unpacked to at most TARBALL_UNPACKED_CAP bytes, each header's checksum checked and no member past the end;
 * the file a regular file (type `0` or NUL) of at most TARBALL_MEMBER_CAP bytes, named once. Null when no member has the
 * name. `what` names the tarball in a refusal.
 */
function tarballMember(bytes, name, what) {
  let tar
  try {
    tar = gunzipSync(bytes, { maxOutputLength: TARBALL_UNPACKED_CAP })
  } catch (err) {
    refuse(`${what} cannot be read as a gzipped tarball (${codeOf(err)})`)
  }
  const text = (header, at, length) => {
    const field = header.subarray(at, at + length)
    const end = field.indexOf(0)
    return field.toString('latin1', 0, end < 0 ? length : end)
  }
  let found = null
  for (let at = 0; at + 512 <= tar.length; ) {
    const header = tar.subarray(at, at + 512)
    if (header.every((b) => b === 0)) break
    let sum = 0
    for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 0x20 : header[i]
    const size = text(header, 124, 12).trim()
    if (Number.parseInt(text(header, 148, 8).trim(), 8) !== sum || !/^[0-7]+$/.test(size)) refuse(`${what} cannot be read as a tarball (a damaged header at byte ${at})`)
    const length = Number.parseInt(size, 8)
    const prefix = text(header, 257, 6) === 'ustar' ? text(header, 345, 155) : ''
    const full = prefix === '' ? text(header, 0, 100) : `${prefix}/${text(header, 0, 100)}`
    if (at + 512 + length > tar.length) refuse(`${what} cannot be read as a tarball (the member ${full} runs past its end)`)
    if (full === name) {
      if (found !== null) refuse(`${what} holds ${name} twice`)
      if (header[156] !== 0x30 && header[156] !== 0) refuse(`${what}'s ${name} is no regular file`)
      if (length > TARBALL_MEMBER_CAP) refuse(`${what}'s ${name} is larger than ${TARBALL_MEMBER_CAP} bytes`)
      found = tar.subarray(at + 512, at + 512 + length)
    }
    at += 512 + Math.ceil(length / 512) * 512
  }
  return found
}

/** A git bundle's refs, from its header (`# v2 git bundle` or `# v3 git bundle`, then `<object> <ref>` lines): `[{ object, ref }]`. */
function bundleRefs(path) {
  const fd = openSync(path, 'r')
  let head
  try {
    const buffer = Buffer.alloc(65_536)
    head = buffer.toString('latin1', 0, readSync(fd, buffer, 0, buffer.length, 0))
  } finally {
    closeSync(fd)
  }
  const end = head.indexOf('\n\n')
  const lines = end < 0 ? [] : head.slice(0, end).split('\n')
  if (!/^# v[23] git bundle$/.test(lines[0] ?? '')) return []
  return lines.slice(1).flatMap((l) => {
    const m = /^([0-9a-f]{40,64}) (\S+)$/.exec(l)
    return m === null ? [] : [{ object: m[1], ref: m[2] }]
  })
}

/**
 * The source (record §9.9; R10; ruling Q3): a git bundle of the tag's ref alone (the history it reaches; nothing of the
 * working tree) at `path`, made by git from the checkout. Kept only when git itself reads it back: its one ref is the
 * tag, at the tag's own object (an annotated tag's object peels to `commit`), and it fetches into an empty repository
 * (git reads every object and checks the history is connected; `git bundle verify` alone takes a bundle made in a shallow
 * clone, whose history ends at the shallow commit). The empty repository is a temporary folder of this run, removed.
 */
function writeBundle(checkout, tag, commit, path, rel) {
  try {
    git(checkout, ['bundle', 'create', path, `refs/tags/${tag}`], undefined, 600_000)
  } catch (err) {
    refuse(`git could not write the bundle ${rel} of the tag ${tag} (${typeof err?.status === 'number' ? `git exit ${err.status}` : codeOf(err)}): its history cannot be read whole`)
  }
  const tagObject = git(checkout, ['rev-parse', '--verify', `refs/tags/${tag}`], 'utf8').trim()
  const refs = bundleRefs(path)
  if (refs.length !== 1 || refs[0].ref !== `refs/tags/${tag}` || refs[0].object !== tagObject) {
    refuse(`the bundle ${rel} is not the tag ${tag} alone at ${tagObject} (its refs: ${refs.map((r) => `${r.ref} ${r.object}`).join(', ') || 'none read'})`)
  }
  const empty = mkdtempSync(join(tmpdir(), 'archive-toolchain-'))
  try {
    git(empty, ['init', '--bare', '-q'])
    git(empty, ['fetch', '-q', '--no-tags', path, `refs/tags/${tag}:refs/tags/${tag}`], undefined, 600_000)
  } catch (err) {
    refuse(`the bundle ${rel} does not fetch into an empty repository (${typeof err?.status === 'number' ? `git exit ${err.status}` : codeOf(err)}): its history is not complete (a shallow clone?), so a clone could not be made from the archive`)
  } finally {
    rmSync(empty, { recursive: true, force: true })
  }
}

/** The Windows device names, alone or before a dot, spaces before the dot included (writer-duties.mjs's install_as rule). */
const COPY_DEVICE_NAME = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9]) *(?:\.|$)/
/** The A-Z fold (ASCII only, never a locale), as the member-name rule folds. */
const foldAz = (s) => s.replace(/[A-Z]/g, (c) => c.toLowerCase())

/**
 * Why Windows or exFAT cannot restore a copied file's or folder's name (T5.7 m-5; record §9.9), or null: 1 to 255 bytes
 * of UTF-8, no control character, none of < > : " / \ | ? *, no trailing dot or space, no Windows device name.
 */
function restoreFault(name) {
  const bytes = Buffer.byteLength(name, 'utf8')
  if (bytes < 1 || bytes > 255) return 'not 1 to 255 bytes of UTF-8'
  if (/[\u{0}-\u{1F}\u{7F}]/u.test(name)) return 'a control character'
  if (/[<>:"/\\|?*]/.test(name)) return 'one of < > : " / \\ | ? *'
  if (/[. ]$/.test(name)) return 'a trailing dot or space'
  if (COPY_DEVICE_NAME.test(foldAz(name))) return 'a Windows device name, alone or before a dot'
  return null
}

/**
 * The files of a folder the owner names, depth first by name: `[{ rel, path }]`. Every name must be one Windows and
 * exFAT restore (restoreFault), no two names of a folder equal after the A-Z fold (T5.7 m-5), and every entry a file or
 * a folder; else refused, by the flag and the relative path.
 */
function filesUnder(dir, flag) {
  const out = []
  const walk = (at, rel) => {
    const folded = new Map()
    for (const name of readdirSync(at).sort()) {
      const path = join(at, name)
      const r = rel === '' ? name : `${rel}/${name}`
      const fault = restoreFault(name)
      if (fault !== null) refuse(`${flag} holds ${r}, whose name ${JSON.stringify(name)} cannot be restored on Windows or exFAT (${fault}): rename it before the archive is made`)
      const twin = folded.get(foldAz(name))
      if (twin !== undefined) refuse(`${flag} holds ${twin} and ${r}, one name after the A-Z fold: they cannot be restored on Windows or exFAT side by side`)
      folded.set(foldAz(name), r)
      const stats = lstatSync(path)
      if (stats.isDirectory()) walk(path, r)
      else if (stats.isFile()) out.push({ rel: r, path })
      else refuse(`${flag} holds ${r}, which is no regular file or folder (a link?): copy what it points to into the folder first`)
    }
  }
  walk(dir, '')
  return out
}

/**
 * A log line in either form GitHub writes a job's log (T5.7 M-2): the raw job log's `<timestamp> <text>`, or `gh run view
 * --log`'s `<job>\t<step>\t<timestamp> <text>`; a byte-order mark may stand before the timestamp (a log's start; the raw
 * log's own mark at a file's start is cut before). `{ source, text }`: the job and step ('' in a raw log) and the text
 * after the timestamp; null for a line of neither form.
 */
const LOG_LINE = /^(?:([^\t]*\t[^\t]*)\t)?\u{FEFF}?[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]+)?Z ?(.*)$/u
function logLine(line) {
  const m = LOG_LINE.exec(line.replace(/\r$/, ''))
  return m === null ? null : { source: m[1] ?? '', text: m[2] }
}
/** The "Set up job" block's group of the runner image, exactly (never "Runner Image Provisioner"), and a group's end. */
const RUNNER_IMAGE_GROUP = '##[group]Runner Image'
const END_GROUP = '##[endgroup]'

/**
 * The runner image versions of the logs (T5.7 M-2): each "##[group]Runner Image" line opens a group whose `Image:` and
 * `Version:` lines (the first of each, of the same job and step) are read up to its "##[endgroup]"; a group without both,
 * or without its end, names none. Each pair once, with the first log that names it.
 */
function runnerImages(logs) {
  const images = []
  for (const { rel, text } of logs) {
    const lines = text.replace(/^\u{FEFF}/u, '').split('\n').map(logLine)
    for (let i = 0; i < lines.length; i++) {
      const start = lines[i]
      if (start === null || start.text !== RUNNER_IMAGE_GROUP) continue
      let image
      let version
      let ended = false
      for (let j = i + 1; j < lines.length; j++) {
        const line = lines[j]
        if (line === null || line.source !== start.source) continue
        if (line.text === END_GROUP) {
          ended = true
          break
        }
        const m = /^(Image|Version): (\S+)$/.exec(line.text)
        if (m?.[1] === 'Image') image ??= m[2]
        else if (m?.[1] === 'Version') version ??= m[2]
      }
      if (!ended || image === undefined || version === undefined || images.some((x) => x.image === image && x.version === version)) continue
      images.push({ image, version, log: `${ARCHIVE_FOLDERS.buildLogs}/${rel}` })
    }
  }
  return images
}

// ---- the archive ---------------------------------------------------------------------------------------------------------

const OPTION_KEYS = Object.freeze(['tag', 'checkout', 'nodeVersion', ...CACHE_LEGS.map((c) => c.option), 'buildLogs', 'walkBuild', 'out'])

function assertOptions(o) {
  if (!isObject(o) || !Object.keys(o).every((k) => OPTION_KEYS.includes(k) || o[k] === undefined)) throw new TypeError(`archiveToolchain takes ${OPTION_KEYS.join(', ')}`)
  for (const key of ['tag', 'checkout', 'buildLogs', 'out']) if (typeof o[key] !== 'string' || o[key] === '') throw new TypeError(`${key} is required`)
  if (o.tag.startsWith('-')) throw new TypeError('tag is a tag name')
  if (typeof o.nodeVersion !== 'string' || !/^[0-9]+\.[0-9]+\.[0-9]+$/.test(o.nodeVersion)) throw new TypeError('nodeVersion is the Node version the release run used, x.y.z')
  for (const key of ['walkBuild', ...CACHE_LEGS.map((c) => c.option)]) if (o[key] !== undefined && (typeof o[key] !== 'string' || o[key] === '')) throw new TypeError(`${key} is a folder`)
}

/** The logs' texts, each read once (the runner images and the Node version are read from them): `[{ rel, text }]`. */
const logTexts = (files) => files.map(({ rel, path }) => ({ rel, text: readFileSync(path, 'utf8') }))

/**
 * The first log that shows `version` exactly (T5.7 m-4): the x.y.z with no digit or `.` before it and no digit or
 * `.<digit>` after it, so no longer number holds it (`v24.13.0` and `node/24.13.0/x64` show 24.13.0; `24.13.01`,
 * `124.13.0` and `24.13.0.1` do not). Null when none does.
 */
function logShowing(logs, version) {
  const exact = new RegExp(`(?<![0-9.])${version.replace(/\./g, '\\.')}(?![0-9]|\\.[0-9])`)
  return logs.find((l) => exact.test(l.text)) ?? null
}

/**
 * A leg's electron-builder cache (T5.7 M-4, amended): a regular file (never a link or a folder) named exactly
 * electron-builder-cache-<leg>.tar, the file of that leg's run artifact; `{ rel, path }` for the copy. Its inside is not
 * read: it is copied whole.
 */
function cacheTar(path, leg) {
  const flag = cacheFlag(leg)
  let stats
  try {
    stats = lstatSync(path)
  } catch (err) {
    refuse(`${flag} ${path} cannot be read (${codeOf(err)})`)
  }
  if (!stats.isFile()) refuse(`${flag} ${path} is no regular file`)
  if (basename(path) !== cacheTarName(leg)) refuse(`${flag} ${path} is not the release run's artifact file ${cacheTarName(leg)} (its name is ${basename(path)})`)
  return { rel: cacheTarName(leg), path }
}

/** A folder the owner names: it must be a folder (never a link to one). */
function ownerFolder(path, flag) {
  let stats
  try {
    stats = lstatSync(path)
  } catch (err) {
    refuse(`${flag} ${path} cannot be read (${codeOf(err)})`)
  }
  if (!stats.isDirectory()) refuse(`${flag} ${path} is no folder`)
  return path
}

/**
 * The archive, as the header says. `options`: `{ tag, checkout, nodeVersion, electronBuilderCacheWin?,
 * electronBuilderCacheMac?, electronBuilderCacheLinux?, buildLogs, walkBuild?, out }` (T5.7 M-4: _Was:_ one
 * `electronBuilderCache`). `io`: `{ print(line), download(url, path, maxBytes) → Promise<{ status }> }` (writes the answer's body into
 * `path`, a new file whose folder exists, reading no further than past `maxBytes`; the CLI's: node's fetch, anonymous).
 * Resolves `{ manifest, files, missing }` once toolchain-archive.json is written; throws ArchiveRefusal (the line's text;
 * everything this run wrote removed) or TrustCoreError (the loader's line).
 */
export async function archiveToolchain(options, io) {
  assertOptions(options)
  const checkout = resolve(options.checkout)
  const out = resolve(options.out)
  const { tag, nodeVersion } = options
  const reader = await loadRuntimeSourcesReader(TOOL)

  // Everything that needs no download first: the out folder, the checkout, the pins, the owner's folders, the addresses.
  let outExists = true
  try {
    lstatSync(out)
  } catch {
    outExists = false
  }
  if (outExists) refuse(`the out folder ${out} exists already: name a new folder`)
  let parent
  try {
    parent = lstatSync(dirname(out))
  } catch {
    parent = null
  }
  if (parent === null || !parent.isDirectory()) refuse(`the out folder's parent ${dirname(out)} is no folder`)
  const commit = checkCheckout(checkout, tag)
  const lock = lockfilePins(fileAt(checkout, commit, tag, LOCKFILE), tag)
  const engines = enginePins(reader, fileAt(checkout, commit, tag, ENGINE_PINS), tag)
  const workflow = fileAt(checkout, commit, tag, WORKFLOW).toString('utf8')
  checkNodeVersion(workflow, nodeVersion, tag)
  const actions = actionRefs(workflow)
  const pmMissing = packageManagerMissing(fileAt(checkout, commit, tag, ROOT_PACKAGE))
  const copies = [
    // Each build leg's electron-builder cache: the tar of its run artifact, one file (T5.7 M-4, amended).
    ...CACHE_LEGS.filter((c) => options[c.option] !== undefined).map((c) => ({ flag: cacheFlag(c.leg), folder: ARCHIVE_FOLDERS.electronBuilderCache, files: [cacheTar(resolve(options[c.option]), c.leg)] })),
    { flag: '--build-logs', folder: ARCHIVE_FOLDERS.buildLogs, from: ownerFolder(resolve(options.buildLogs), '--build-logs') },
    ...(options.walkBuild === undefined ? [] : [{ flag: '--walk-build', folder: ARCHIVE_FOLDERS.walkBuild, from: ownerFolder(resolve(options.walkBuild), '--walk-build') }])
  ].map((c) => (c.files !== undefined ? c : { ...c, files: filesUnder(c.from, c.flag) }))
  // A leg's cache not given is a part missing (T5.7 M-4); a tar of an empty cache is that leg's fact.
  const cacheMissing = CACHE_LEGS.filter((c) => options[c.option] === undefined).map((c) => ({
    part: `the electron-builder cache of ${c.job} (${cacheFlag(c.leg)})`,
    why: `not given: give the release run's artifact ${cacheArtifact(c.leg)}, its file ${cacheTarName(c.leg)} (release.yml packs it after the leg's last build)`
  }))
  const electron = { base: electronBase(lock.electronVersion), files: electronFiles(lock.electronVersion), what: "Electron's SHASUMS256.txt" }
  const node = { base: nodeBase(nodeVersion), files: nodeFiles(nodeVersion), what: "nodejs.org's SHASUMS256.txt" }
  const listed = [electron, node].flatMap((list) => [HASH_LIST, ...list.files].map((name) => ({ url: `${list.base}${name}`, path: placeOf(`${list.base}${name}`, list.what) })))
  checkPlaces([...lock.downloads, ...engines.downloads, ...listed])
  const bundleRel = `${ARCHIVE_FOLDERS.source}/${tag}.bundle`
  if (!`${tag}.bundle`.split('/').every(isArchiveName)) refuse(`the tag ${tag} names no file the archive may take (${bundleRel})`)
  io.print(`${TOOL}: the checkout ${checkout} is at the tag ${tag} (${commit}), its tree clean; the pins are read from git at the tag`)

  const ledger = makeLedger(out)
  try {
    mkdirSync(out)
    ledger.made.push({ path: out, folder: true })
    const files = []
    const keep = (d, digests, pin) => files.push({ path: d.path, size: digests.size, sha256: digests.sha256, source: d.url, pin })

    // The source (R10; ruling Q3): a git bundle of the tag, kept only when git reads it back whole.
    const bundlePath = join(out, ...bundleRel.split('/'))
    ledger.file(bundlePath)
    ledger.file(`${bundlePath}.lock`)
    writeBundle(checkout, tag, commit, bundlePath, bundleRel)
    const bundleDigests = digestsOf(bundlePath)
    files.push({ path: bundleRel, size: bundleDigests.size, sha256: bundleDigests.sha256, source: `git bundle create of refs/tags/${tag} (--checkout)`, pin: `the tag ${tag} at ${commit}: a git bundle of that ref alone, fetched by git into an empty repository` })
    io.print(`${TOOL}: ${bundleRel}: a git bundle of the tag ${tag} (${commit}) alone, read back whole by git`)

    // An npm tarball, checked against its integrity (every entry of it).
    const fetchNpm = async (d) => {
      const algorithms = [...new Set(d.entries.map((e) => e.algorithm))]
      const got = await fetchInto(io, ledger, out, d, DOWNLOAD_CAP, algorithms)
      if (!d.entries.every((e) => got.base64[e.algorithm] === e.base64)) refuse(`${d.url} does not match its integrity in ${LOCKFILE} (${d.integrity}): a hash mismatch refuses the run`)
      keep(d, got, d.pin)
    }

    // Electron's zips (ruling Q6), each against the checksums.json inside the lockfile's own electron package (that
    // tarball checked by its integrity first) and against Electron's SHASUMS256.txt beside them: the two must agree.
    await fetchNpm(lock.electronTarball)
    const tarballWhat = `the electron package ${lock.electronTarball.url}`
    const checksumsBytes = tarballMember(readFileSync(join(out, ...lock.electronTarball.path.split('/'))), ELECTRON_CHECKSUMS, tarballWhat)
    if (checksumsBytes === null) refuse(`${tarballWhat} holds no ${ELECTRON_CHECKSUMS}`)
    let checksums
    try {
      checksums = JSON.parse(checksumsBytes.toString('utf8'))
    } catch {
      refuse(`the electron package's checksums.json is no JSON`)
    }
    const electronSums = await fetchHashList(io, ledger, out, electron, keep)
    // Both lists for every zip first, so no zip is fetched while a list lacks one or the two disagree.
    for (const name of electron.files) {
      const listed = isObject(checksums) ? checksums[name] : undefined
      if (typeof listed !== 'string' || !/^[0-9a-f]{64}$/.test(listed)) refuse(`the electron package's checksums.json lists no sha256 for ${name}`)
      const expected = electronSums.get(name)
      if (expected === undefined) refuse(`${electron.what} lists no ${name}`)
      if (expected !== listed) refuse(`the electron package's checksums.json and ${electron.what} disagree on ${name} (${listed}, ${expected})`)
    }
    for (const name of electron.files) {
      const expected = electronSums.get(name)
      const d = { url: `${electron.base}${name}`, path: placeOf(`${electron.base}${name}`, electron.what) }
      const got = await fetchInto(io, ledger, out, d, DOWNLOAD_CAP, [])
      if (got.sha256 !== expected) refuse(`${d.url} does not match the electron package's checksums.json and ${electron.what} (sha256 ${expected}): a hash mismatch refuses the run`)
      keep(d, got, `the electron package's checksums.json and ${electron.what}: ${expected}`)
    }
    io.print(`${TOOL}: Electron ${lock.electronVersion}: ${plural(electron.files.length, 'file')} (${electron.files.join(', ')}), each checked against the electron package's checksums.json (its tarball checked by its integrity) and ${HASH_LIST}, which agree`)

    // Node's files, against the hash list beside them (fetched first).
    const nodeSums = await fetchHashList(io, ledger, out, node, keep)
    for (const name of node.files) {
      const expected = nodeSums.get(name)
      if (expected === undefined) refuse(`${node.what} lists no ${name}`)
      const d = { url: `${node.base}${name}`, path: placeOf(`${node.base}${name}`, node.what) }
      const got = await fetchInto(io, ledger, out, d, DOWNLOAD_CAP, [])
      if (got.sha256 !== expected) refuse(`${d.url} does not match ${node.what} (sha256 ${expected}): a hash mismatch refuses the run`)
      keep(d, got, `${node.what}: ${expected}`)
    }
    io.print(`${TOOL}: Node ${nodeVersion}: ${HASH_LIST} and ${plural(node.files.length, 'file')} (${node.files.join(', ')}), each checked against it`)

    // The engine pins.
    for (const d of engines.downloads) {
      const got = await fetchInto(io, ledger, out, d, DOWNLOAD_CAP, [])
      if (got.sha256 !== d.sha256) refuse(`${d.url} does not match its sha256 in ${ENGINE_PINS} (${d.sha256}): a hash mismatch refuses the run`)
      keep(d, got, d.pin)
    }
    io.print(`${TOOL}: ${plural(engines.downloads.length, 'file')} ${ENGINE_PINS} pins (the engine builds, the kiwix source, the OCR data), each checked against its sha256`)

    // The npm tarballs (the electron package's is kept already).
    for (const d of lock.downloads) if (d !== lock.electronTarball) await fetchNpm(d)
    io.print(`${TOOL}: ${plural(lock.downloads.length, 'npm tarball')} of ${LOCKFILE}, each checked against its integrity`)

    // The owner's folders, copied with their hashes.
    for (const c of copies) {
      for (const f of c.files) {
        const rel = `${c.folder}/${f.rel}`
        const to = join(out, ...rel.split('/'))
        ledger.file(to)
        copyFileSync(f.path, to, constants.COPYFILE_EXCL)
        const got = digestsOf(to)
        files.push({ path: rel, size: got.size, sha256: got.sha256, source: `${c.flag} ${f.rel}`, pin: NO_PIN_COPIED })
      }
      io.print(`${TOOL}: copied ${plural(c.files.length, 'file')} from ${c.flag} into ${c.folder}/ (no pin)`)
    }

    const logs = logTexts(copies.find((c) => c.flag === '--build-logs').files)
    const images = runnerImages(logs)
    io.print(`${TOOL}: the runner images in the build logs: ${images.length === 0 ? 'none found' : images.map((x) => `${x.image} ${x.version}`).join(', ')}`)
    const nodeLog = logShowing(logs, nodeVersion)
    io.print(`${TOOL}: the Node version ${nodeVersion} is shown in ${nodeLog === null ? 'no file of --build-logs' : `${ARCHIVE_FOLDERS.buildLogs}/${nodeLog.rel}`}`)
    io.print(`${TOOL}: ${WORKFLOW} pins ${plural(actions.length, 'action ref')}: ${actions.map((a) => `${a.uses}@${a.ref}${a.comment === null ? '' : ` (${a.comment})`}`).join(', ')}`)

    const missing = [
      ...lock.missing,
      ...engines.missing,
      ...pmMissing,
      ...cacheMissing,
      ...(images.length === 0 ? [{ part: 'the runner image versions', why: 'no "Runner Image" group in --build-logs' }] : []),
      ...(nodeLog === null ? [{ part: `the Node version of the release run (--node-version ${nodeVersion})`, why: `no file of --build-logs shows ${nodeVersion}, the version setup-node prints ("node: v${nodeVersion}"): the Node files kept are of the version given, unconfirmed` }] : []),
      ...(options.walkBuild === undefined ? [{ part: "the walk's test-key build (--walk-build)", why: 'not given (P11a builds it)' }] : [])
    ]
    for (const m of missing) io.print(`${TOOL}: warning: missing: ${m.part}: ${m.why}`)

    const manifest = { format: MANIFEST_FORMAT, tool: TOOL, tag, commit, electron: lock.electronVersion, node: nodeVersion, actions, runner_images: images, files: files.sort(byPath), missing }
    const manifestPath = join(out, MANIFEST_NAME)
    ledger.file(manifestPath)
    writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, { flag: 'wx' })
    io.print(`${TOOL}: wrote ${manifestPath}: ${plural(files.length, 'file')} recorded, ${plural(missing.length, 'part')} missing`)
    return { manifest, files: files.length, missing: missing.length }
  } catch (err) {
    const left = ledger.removeAll()
    if (err instanceof ArchiveRefusal) throw new ArchiveRefusal(err.message, left)
    throw new ArchiveRefusal(`failed (${codeOf(err)})`, left)
  }
}

// ---- the command line -----------------------------------------------------------------------------------------------------

const USAGE = `${TOOL}: usage: node scripts/release/archive-toolchain.mjs --tag <the Kit tag> --checkout <its git checkout, HEAD at the tag, a clean tree> --node-version <x.y.z> [--electron-builder-cache-win <electron-builder-cache-win.tar>] [--electron-builder-cache-mac <electron-builder-cache-mac.tar>] [--electron-builder-cache-linux <electron-builder-cache-linux.tar>] --build-logs <folder> [--walk-build <folder>] --out <a new folder>`

export const HELP = `archive-toolchain: the toolchain archive of a Kit tag (docs/app-updates.md §9.9; W-60, O14, O16).

  node scripts/release/archive-toolchain.mjs --tag <the Kit tag> --checkout <checkout> --node-version <x.y.z>
      [--electron-builder-cache-win <file>] [--electron-builder-cache-mac <file>] [--electron-builder-cache-linux <file>]
      --build-logs <folder> [--walk-build <folder>] --out <a new folder>

--checkout       a git checkout of the Kit tag: HEAD at the tag, no tracked change; the pins are read from git at it
--node-version   the Node version the release run used (its log names it; release.yml pins it, an early tag's
                 names the major only); named missing unless a file of --build-logs shows that exact x.y.z
--electron-builder-cache-win, --electron-builder-cache-mac, --electron-builder-cache-linux
                 each build leg's electron-builder cache: the file electron-builder-cache-<leg>.tar of the release
                 run's artifact electron-builder-cache-<leg>, by that exact name (copied whole: no pin covers it); a
                 leg not given is named missing
--build-logs     the release run's logs (copied; the runner image versions are read from them)
--walk-build     the walk's test-key build (copied; optional until P11a builds it)

Every name in --build-logs and --walk-build must be one Windows and exFAT restore (no < > : " / \\ | ? * or control
character, no trailing dot or space, no device name, no two names of a folder equal after the A-Z fold).
--out            a new folder: source/<tag>.bundle, downloads/, the copied folders and ${MANIFEST_NAME}

Downloads only what the checkout pins to a hash (package-lock.json's integrity; the electron package's checksums.json
and Electron's SHASUMS256.txt, which must agree; nodejs.org's SHASUMS256.txt; runtime-sources.yaml's sha256), each an
anonymous https GET of the address the pin names, and keeps a file only when it matches. Writes a git bundle of the tag
that git reads back whole. A hash mismatch, or any other refusal, removes everything the run wrote.
Exit codes: 0 written, 1 refused (one line; nothing left behind), 2 usage.`

const FLAGS = Object.freeze({
  '--tag': 'tag',
  '--checkout': 'checkout',
  '--node-version': 'nodeVersion',
  ...Object.fromEntries(CACHE_LEGS.map((c) => [cacheFlag(c.leg), c.option])),
  '--build-logs': 'buildLogs',
  '--walk-build': 'walkBuild',
  '--out': 'out'
})

/** The options of `argv`, `'help'`, or null for a usage error. */
export function parseArgs(argv) {
  if (argv.length === 1 && (argv[0] === '--help' || argv[0] === '-h')) return 'help'
  const options = {}
  for (let i = 0; i < argv.length; i += 2) {
    const key = FLAGS[argv[i]]
    const value = argv[i + 1]
    if (key === undefined || value === undefined || value === '' || Object.hasOwn(options, key)) return null
    options[key] = value
  }
  try {
    assertOptions(options)
  } catch {
    return null
  }
  return options
}

/**
 * The CLI's io: node's fetch, anonymous (no credential, no cookie), a redirect followed; the body written into the new
 * file as it arrives and the read stopped past `maxBytes` (the stream cancelled), so a longer answer is kept longer than
 * the cap, which the tool refuses.
 */
function cliIo() {
  return {
    print: (line) => console.log(line),
    download: async (url, path, maxBytes) => {
      const response = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(3_600_000), headers: { 'user-agent': TOOL } })
      if (!response.ok || response.body === null) {
        await response.body?.cancel()
        return { status: response.status }
      }
      const fd = openSync(path, 'wx')
      try {
        let size = 0
        for await (const chunk of response.body) {
          const bytes = Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength)
          for (let at = 0; at < bytes.length; ) at += writeSync(fd, bytes, at, bytes.length - at)
          size += bytes.length
          if (size > maxBytes) break
        }
      } finally {
        closeSync(fd)
      }
      return { status: response.status }
    }
  }
}

async function main(argv) {
  const options = parseArgs(argv)
  if (options === 'help') {
    console.log(HELP)
    return 0
  }
  if (options === null) {
    console.error(USAGE)
    return 2
  }
  try {
    await archiveToolchain(options, cliIo())
    return 0
  } catch (err) {
    if (err instanceof TrustCoreError) console.error(err.message)
    else if (err instanceof ArchiveRefusal) {
      console.error(`${TOOL}: ${err.message}; ${err.left.length === 0 ? 'nothing left behind' : `removed what it wrote but ${err.left.join(', ')}, which could not be: remove them by hand`}`)
    } else console.error(`${TOOL}: failed (${codeOf(err)})`)
    return 1
  }
}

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
