#!/usr/bin/env node
// The pre- and post-publish check of a GitHub release (app-update P5, T5.3; W-23, W-53, G-11 (a), G-22, G-24 (a),
// G-25, G-35 (a), GAP-38; plan Δ-79 rows 14, 15, 22, 23, 24, 38, Δ-81 R8, R9, R14; docs/app-updates.md §2.3, §2.4,
// §2.7, §3.2, §3.3, §4.3, §5.5 "Name tables", §9.3 steps 4 and 6). The owner runs it on any computer of theirs, with
// gh signed in to the repository; it calls gh to read only, and fetches the published files anonymously:
//
//   node scripts/release/check-draft.mjs pre --tag <tag> --kind kit|fix|diy --checkout <a clone holding every v* tag>
//     [--assets <a folder of every asset of the draft>] [--walk-waiver <reason>] [--confirm-engine-break <family> ...]
//     [--throwaway-keys <keys.json of a throw-away key set>]
//   node scripts/release/check-draft.mjs post --tag <tag> --kind kit|fix|diy --checkout <the same clone>
//   node scripts/release/check-draft.mjs --help
//
// The kinds: `kit`, a release of the newest line, offered to every Kit (published as Latest); `fix`, a fix release of
// an older Kit line (stable, never Latest; record §9.6); `diy`, a release without an envelope, which stays flagged
// pre-release and is never Latest (G-11 (a), G-22).
//
// The pre-publish check (record §9.3 step 4), in this order, the first refusal deciding (one line, exit 1):
// 1. the checkout's HEAD: its scripts/release/supported-tags.json (the supported Kit tags, G-25: `tag`,
//    `first_kit_build`, `support_end`; read from git at HEAD, so a committed list) and its apps/desktop/package.json
//    version (the throw-away override's rule); an entry past its support_end is a warning;
// 2. the draft (`gh release view`): a draft of that tag; for `diy`, flagged pre-release and carrying no envelope, then
//    approved; for `kit` and `fix`, not flagged pre-release (G-11 (a): a Kit release still flagged pre-release is never
//    approved), every asset uploaded with GitHub's sha256, and each one, byte for byte by name, the file of the same
//    name in --assets with that size and sha256 (and no other file there);
// 3. the envelope `hilbertraum-release.dsse.json`: verified (release 1's verifyEnvelope) under the keys.json of every
//    supported tag, oldest first, each read from git at the tag through readKeysFile and an empty set refused by name,
//    so every supported tag's key set verifies at least one signature (the rotation and custody rule, record §2.2);
//    before release 1 (no supported tag) under the release tag's own keys.json, said in a line; with
//    --throwaway-keys under that file's set alone (below);
// 4. the payload: the writer duties (writer-duties.mjs, the published releases' versions for the case-only twin, read
//    with `gh api …/releases`); the 24-byte version warning (never a refusal, R9); the version is the tag's; for `fix`
//    a supported tag of the version's line exists; `min_upgrade_from` is at or below the oldest supported tag in scope
//    (`kit`: every supported tag; `fix`: the line's); release 1's checkPayload on every system, which the payload must
//    all declare, running `min_upgrade_from` (or 0.0.0-0) and each supported tag in scope;
// 5. the asset names: every app of the payload is an asset of exactly its name, size and sha256, every other member that
//    is an asset has its size and sha256, and an asset whose name equals a member's in another letter case is refused;
// 6. the floors (G-24 (a), record §9.3 "Per release offered to Kits"): each system's `requires` against the floors the
//    supported tags in scope stated at sale (each tag's own published envelope, fetched anonymously and verified under
//    its keys.json), printed; a release that raises one is refused, with no override: it goes to a floor line (G-25);
// 7. the engine fields (record §2.4 `engine_min`, "Later writers: the engine fields"; R14): every published release tag
//    is in the checkout; release 1 is the lowest `v*` tag whose keys.json (at the tag) holds a key; per family,
//    `engine_min` is not above any pin of that family in a tag from release 1 on (each tag's runtime-sources.yaml read
//    from git through the app's validator), in F-24's order (`compareEngineVersions`), and a pair that order cannot
//    compare is refused; a family that such a tag names and this release's `engines` lacks is refused unless the owner
//    confirms the break with --confirm-engine-break <family>, which prints a banner (a breaking release behind G-35);
// 8. the stand-in snapshot (W-53; no release-1 snapshot exists yet: HEAD's update reader through the loader, said in
//    the output; R8): every update file (an asset named `*.hrupdate`, outside the `HilbertRaum-*` prefix) is read by
//    readUpdateFile (updates/bundle.ts) on every system its apps are for, running each supported tag in scope (or
//    `min_upgrade_from`, or 0.0.0-0) under that tag's key set, with PayloadInput.now = the payload's `issued`; each
//    must answer "checked", its member 0 is the draft's envelope byte for byte, and its data pass stages every member
//    into a temporary folder ("staged"); then the name table of each staged apply script equals the payload's
//    `install_as` values (record §5.5 "Name tables");
// 9. every signed Windows asset (`*.exe`) carries a valid RFC 3161 timestamp countersignature (below);
// 10. for `kit` and `fix`: the tag's commit (the checkout's and GitHub's must agree) has a green update-walk run
//    (`gh run list --workflow update-walk.yml`), or the owner types a reason with --walk-waiver, printed for the release
//    record; the verified link block the buyer email uses (record §3.2: `<address>/update/<version>`, the address being
//    `UPDATE_ADDRESS`, shared/update-address.ts); then the `make_latest` decision and the approval.
//
// The post-publish check (record §9.3 step 6), after every publish, a DIY one included (GAP-38): the release is
// published, with the pre-release flag of its kind; the Latest pointer (`gh api …/releases/latest`) is this release for
// `kit`, a newer line's release for `fix`, never a `diy` release; `releases/latest/download/hilbertraum-release.dsse.json`
// fetched anonymously answers (a 404 means every Kit's check reads 404 until Latest is re-pointed), verifies under every
// supported tag's key set (none yet: Latest's own keys.json), and names Latest's version and the channel `stable`; its
// bytes are Latest's envelope asset; every asset of the release, fetched anonymously, re-hashes to GitHub's sha256, and
// each payload member among them to the payload's.
//
// The throw-away-key override (--throwaway-keys, for the dry run only; T5.8; plan Δ-79 row 23): the envelope is verified
// under the key set of the keys.json file given (read through readKeysFile) instead of any tag's; the tag need not be
// v<version>; a banner is printed first and last, and the check approves nothing for publishing. Refused when the release
// tag is `v` followed by the version of apps/desktop/package.json at the checkout's HEAD. It is in this help, never in
// the ritual's checklist.
//
// The RFC 3161 row (record §9.5; W-33): the PE file's certificate table (the security directory), each WIN_CERTIFICATE
// a PKCS#7 SignedData; every signer, nested signatures included (1.3.6.1.4.1.311.2.4.1), must carry an RFC 3161
// timestamp (1.3.6.1.4.1.311.3.3.1) whose TSTInfo's messageImprint is the hash of that signer's signature, whose signed
// attributes' messageDigest is the hash of the TSTInfo, signed by the certificate the token carries (its sid), with the
// timeStamping purpose, genTime inside that certificate's validity. A legacy PKCS#9 countersignature is no RFC 3161
// timestamp. An `.exe` without a certificate table (unsigned, or no PE file) has nothing to check, said in a line. Not
// checked: the timestamp authority's chain to a root and revocation, the code-signing certificate and its chain, and the
// Authenticode digest of the file (Windows checks those when it runs the file).
//
// What it does not check: what a release-1 snapshot would answer (none exists before T11.14; the stand-in is HEAD's
// code); that the files in --assets are the ones the owner smoke-tested (it checks they are the draft's); the
// make_latest tick box at the publish click (the post-publish check reads its result); the fix line's closing date
// (G-25's six months: the ritual's, T5.6); the payload's engines against the tag's yaml (the signer's, T5.2). It writes
// nothing to GitHub, and nothing on disk but the stand-in's temporary folder, which it removes.
//
// The trust core is loaded through trust-core.mjs (Node 22.18 or later; `node --no-warnings` silences the harmless
// MODULE_TYPELESS_PACKAGE_JSON warning); the engine check needs the tool's tree's `npm ci` (the `yaml` package).
//
// Exit codes: 0 approved (pre) or passed (post) · 1 refused or failed (one line) · 2 usage.

import { constants as cryptoConstants, createHash, verify as verifySignature, X509Certificate } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { closeSync, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, realpathSync, rmdirSync, unlinkSync } from 'node:fs'
import * as fsp from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { KEYS_JSON, loadRuntimeSourcesReader, loadTrustCore, readKeysJsonFile, REPO_ROOT, TrustCoreError } from './trust-core.mjs'
import { compareEngineVersions, makeWriterDuties, readStrictJson } from './writer-duties.mjs'
import { GIT_ENV_DROPPED } from './walk-build.mjs'

const TOOL = 'check-draft'

/** The repository whose releases the tool reads (every gh call names it). */
export const REPOSITORY = 'HilbertraumAI/HilbertRaum'
/** The supported Kit tags (G-25), read from git at the checkout's HEAD. */
export const SUPPORTED_TAGS_FILE = 'scripts/release/supported-tags.json'
/** An entry's keys, exactly (G-25; plan T5.3: the tag, the first Kit build date, the latest support_end of its Kits). */
export const SUPPORTED_TAG_KEYS = Object.freeze(['tag', 'first_kit_build', 'support_end'])
/** The update walk's workflow (W-35; P11a builds it). */
export const UPDATE_WALK_WORKFLOW = 'update-walk.yml'
/** An update file's extension (record §4.2). */
export const UPDATE_FILE_EXTENSION = '.hrupdate'
/** The kinds of release. */
export const KINDS = Object.freeze(['kit', 'fix', 'diy'])
/** One name-table line of an apply script (record §5.5 "Name tables"): a comment of either shell, the member, its install_as. */
export const NAME_TABLE_LINE = /^(?:rem|REM|::|#) hilbertraum-name-table: ([^=\r\n]+)=([^\r\n]*)$/

const PACKAGE_FILE = 'apps/desktop/package.json'
const RUNTIME_SOURCES_FILE = 'model-manifests/runtime-sources.yaml'
const UPDATE_ADDRESS_MODULE = 'apps/desktop/src/shared/update-address.ts'
/** The update address's placeholder until P11c types the real one (record §3.3). */
const PLACEHOLDER_ADDRESS = /\.invalid$/
const LOWEST_VERSION = '0.0.0-0'
const SYSTEMS = Object.freeze(['win32', 'darwin', 'linux'])
const RELEASE_PREFIX = 'hilbertraum-'

const BANNER = `${TOOL}: THROW-AWAY KEY: the envelope is verified under a throw-away key set, for a dry run only; this run approves nothing for publishing`
const BANNER_END = `${TOOL}: THROW-AWAY KEY: the dry run's checks passed; nothing is approved for publishing`

/** A refusal of this tool: its message is the line's text. */
export class CheckRefusal extends Error {}
function refuse(message) {
  throw new CheckRefusal(message)
}

function codeOf(err) {
  return typeof err?.code === 'string' ? err.code : (err?.name ?? 'error')
}
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

// ---- gh, read only ---------------------------------------------------------------------------------------------------

/**
 * Whether a gh call only reads (the brief's rule): `gh release view`, `gh run list`, or `gh api <path>` with no method
 * other than GET and no field or input (each of which makes gh send a request body). Every call the tool makes passes it.
 */
export function isReadOnlyGh(args) {
  if (!Array.isArray(args) || !args.every((a) => typeof a === 'string')) return false
  if (args[0] === 'release' && args[1] === 'view') return true
  if (args[0] === 'run' && args[1] === 'list') return true
  if (args[0] !== 'api') return false
  for (let i = 1; i < args.length; i++) {
    const a = args[i]
    if (/^(?:-f|-F|--field|--raw-field|--input)(?:=|$)/.test(a)) return false
    if (a === '-X' || a === '--method') {
      if (args[i + 1] !== 'GET') return false
      i++
    } else if (/^(?:-X|--method=)/.test(a) && !/^(?:-XGET|--method=GET)$/.test(a)) return false
  }
  return true
}

/** One gh call's JSON answer; refused when gh fails or answers no JSON. */
function ghJson(io, args, what) {
  if (!isReadOnlyGh(args)) refuse(`the tool would call gh ${args.join(' ')}, which is no read-only call`)
  const r = io.gh(args)
  if (r.status !== 0) refuse(`gh could not read ${what} (exit ${r.status})`)
  try {
    return JSON.parse(r.stdout)
  } catch {
    refuse(`gh's answer for ${what} is no JSON`)
  }
}

/** gh api --paginate's answer: the pages' arrays, which gh writes one after another. */
function paginated(io, path, what) {
  const args = ['api', '--paginate', path]
  if (!isReadOnlyGh(args)) refuse(`the tool would call gh ${args.join(' ')}, which is no read-only call`)
  const r = io.gh(args)
  if (r.status !== 0) refuse(`gh could not read ${what} (exit ${r.status})`)
  try {
    return JSON.parse(`[${r.stdout.trim().replace(/\]\s*\[/g, '],[')}]`).flat()
  } catch {
    refuse(`gh's answer for ${what} is no JSON`)
  }
}

/** A release as `gh release view --json` answers it, checked for the fields the tool reads. */
function releaseView(io, tag) {
  const v = ghJson(io, ['release', 'view', tag, '--repo', REPOSITORY, '--json', 'tagName,isDraft,isPrerelease,assets'], `the release ${tag}`)
  if (!isObject(v) || v.tagName !== tag || typeof v.isDraft !== 'boolean' || typeof v.isPrerelease !== 'boolean' || !Array.isArray(v.assets)) {
    refuse(`gh's answer for the release ${tag} is not a release of that tag`)
  }
  for (const a of v.assets) if (!isObject(a) || typeof a.name !== 'string' || typeof a.size !== 'number') refuse(`gh's answer for the release ${tag} lists an asset without a name and a size`)
  return v
}

/** An asset's sha256 as GitHub states it (`sha256:<hex>`), or refused. */
function digestOf(asset, where) {
  const m = typeof asset.digest === 'string' ? /^sha256:([0-9a-f]{64})$/.exec(asset.digest) : null
  if (m === null) refuse(`${where}: GitHub states no sha256 for the asset ${asset.name}`)
  return m[1]
}

// ---- git ---------------------------------------------------------------------------------------------------------------

function gitEnv() {
  return { ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !GIT_ENV_DROPPED.includes(name.toUpperCase()))), GIT_NO_LAZY_FETCH: '1' }
}
const gitFault = (err) => (typeof err?.code === 'string' ? err.code : typeof err?.status === 'number' ? `git exit ${err.status}` : codeOf(err))
function git(checkout, args, maxBuffer = 16_777_216) {
  return execFileSync('git', ['--no-replace-objects', '-C', checkout, ...args], { env: gitEnv(), stdio: ['ignore', 'pipe', 'ignore'], timeout: 30_000, windowsHide: true, maxBuffer })
}
/** The commit `rev` names, or null. */
function commitOf(checkout, rev) {
  try {
    return git(checkout, ['rev-parse', '--verify', '--quiet', `${rev}^{commit}`]).toString('utf8').trim()
  } catch {
    return null
  }
}
/** The blob `path` at the commit `commit`, or null when the tree there holds no such file (git exit 128). */
function blobAt(checkout, commit, path, what) {
  try {
    return git(checkout, ['cat-file', 'blob', `${commit}:${path}`])
  } catch (err) {
    if (err?.status === 128) return null
    refuse(`${what} cannot be read from the checkout (${gitFault(err)})`)
  }
}
/**
 * The blobs `<rev>:<path>` of `specs` in one `git cat-file --batch` (the revs and paths given on its input, no shell):
 * each a Buffer, or null where git answers `missing` (no such file at that rev).
 */
function blobsAt(checkout, specs) {
  if (specs.length === 0) return []
  let out
  try {
    out = execFileSync('git', ['--no-replace-objects', '-C', checkout, 'cat-file', '--batch'], {
      env: gitEnv(),
      input: specs.map(([rev, path]) => `${rev}:${path}\n`).join(''),
      stdio: ['pipe', 'pipe', 'ignore'],
      timeout: 60_000,
      windowsHide: true,
      maxBuffer: 268_435_456
    })
  } catch (err) {
    refuse(`the release tags' files could not be read from the checkout (${gitFault(err)})`)
  }
  const blobs = []
  let at = 0
  for (const [rev, path] of specs) {
    const eol = out.indexOf(0x0a, at)
    const head = out.toString('utf8', at, eol)
    if (head.endsWith(' missing')) {
      blobs.push(null)
      at = eol + 1
      continue
    }
    const m = /^[0-9a-f]{40,64} blob ([0-9]+)$/.exec(head)
    if (m === null) refuse(`git cannot read ${rev}:${path} as a file (${head})`)
    const size = Number(m[1])
    blobs.push(out.subarray(eol + 1, eol + 1 + size))
    at = eol + 1 + size + 1
  }
  return blobs
}

/** The checkout's release tags: every `refs/tags/v*` name, by git for-each-ref (plumbing; T5.2 review m-1). */
function releaseTags(checkout) {
  let out
  try {
    out = git(checkout, ['for-each-ref', '--format=%(refname)', 'refs/tags/'])
  } catch (err) {
    refuse(`the checkout's release tags could not be listed (${gitFault(err)})`)
  }
  return out.toString('utf8').split('\n').map((l) => l.replace(/\r$/, '')).filter((l) => l.startsWith('refs/tags/v')).map((l) => l.slice('refs/tags/'.length))
}

// ---- files -------------------------------------------------------------------------------------------------------------

/** A regular file's size and sha256, read once through one descriptor. */
function measure(path) {
  if (!lstatSync(path).isFile()) refuse(`${path} is not a regular file`)
  const fd = openSync(path, 'r')
  try {
    const size = fstatSync(fd).size
    const hash = createHash('sha256')
    const buffer = Buffer.allocUnsafe(1_048_576)
    let read = 0
    for (;;) {
      const n = readSync(fd, buffer, 0, buffer.length, null)
      if (n === 0) break
      hash.update(buffer.subarray(0, n))
      read += n
    }
    if (read !== size) refuse(`${path} changed while it was read`)
    return { size, sha256: hash.digest('hex') }
  } finally {
    closeSync(fd)
  }
}

/** The files of the assets folder by their exact names: `Map<name, { path, size, sha256 }>`. */
function localAssets(dir) {
  let names
  try {
    names = readdirSync(dir)
  } catch (err) {
    refuse(`the assets folder ${dir} cannot be listed (${codeOf(err)})`)
  }
  const out = new Map()
  for (const name of names) {
    const path = join(dir, name)
    if (!lstatSync(path).isFile()) refuse(`the assets folder ${dir} holds ${name}, which is not a regular file`)
    out.set(name, { path, ...measure(path) })
  }
  return out
}

// ---- the trust core's answers ----------------------------------------------------------------------------------------

/** The key set git holds at the tag `tag` (refs/tags/ only), through readKeysFile; absent, unreadable or empty refused by name. */
function keySetAtTag(core, checkout, tag) {
  const commit = commitOf(checkout, `refs/tags/${tag}`)
  if (commit === null) refuse(`the checkout holds no tag ${tag}: fetch every tag (git fetch --tags) first`)
  const bytes = blobAt(checkout, commit, KEYS_JSON, `the keys.json of ${tag}`)
  if (bytes === null) refuse(`the keys.json of ${tag} is absent at the tag`)
  const read = core.bundleCheck.readKeysFile(bytes)
  if (!read.valid) refuse(`the keys.json of ${tag} does not read (${read.fault})`)
  if (read.keys.length === 0) refuse(`the keys.json of ${tag} holds no key (an empty key set): the key ceremony comes first`)
  return read.keys
}

/** `bytes` (an envelope) verified under each key set of `sets`; every one must verify; the payload's bytes. */
function verifiedUnderEach(core, bytes, sets, what) {
  let payload = null
  for (const set of sets) {
    const verified = core.envelope.verifyEnvelope(bytes, set.keys, set.running)
    if (!verified.verified) refuse(`${what} verifies under no key of ${set.name} (${verified.refusal.code}): every supported tag's key set must verify one of its signatures (record §2.2)`)
    if (payload !== null && !payload.equals(verified.payload)) refuse(`${what} gives two payloads`)
    payload = verified.payload
  }
  return payload
}

/** The update address's module (shared/update-address.ts), after the trust core loaded (its hook registered). */
async function loadUpdateAddress() {
  try {
    return (await import(pathToFileURL(join(REPO_ROOT, ...UPDATE_ADDRESS_MODULE.split('/'))).href)).UPDATE_ADDRESS
  } catch (err) {
    throw new TrustCoreError(`${TOOL}: the update address could not be loaded (${codeOf(err)})`)
  }
}

// ---- supported-tags.json ---------------------------------------------------------------------------------------------

/** A real calendar date `YYYY-MM-DD` (2000 to 9999). */
function isDay(text) {
  const m = typeof text === 'string' ? /^([2-9][0-9]{3})-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/.exec(text) : null
  if (m === null) return false
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  return d.getUTCDate() === Number(m[3])
}
/** A month `YYYY-MM` (kit-support.txt's form, record §8.4). */
const isMonth = (text) => typeof text === 'string' && /^[2-9][0-9]{3}-(?:0[1-9]|1[0-2])$/.test(text)

/**
 * The supported Kit tags (G-25): a JSON array in git at the checkout's HEAD, each entry an object of exactly `tag` (a
 * release tag `v<version>`, its version keeping the writer duties), `first_kit_build` (`YYYY-MM-DD`) and `support_end`
 * (`YYYY-MM`, the latest `config/kit-support.txt` month of any Kit built from the tag); no tag twice (after the A-Z
 * fold). Sorted oldest first (SemVer).
 */
function supportedTags(core, duties, checkout, head) {
  const bytes = blobAt(checkout, head, SUPPORTED_TAGS_FILE, SUPPORTED_TAGS_FILE)
  if (bytes === null) refuse(`the checkout's HEAD holds no ${SUPPORTED_TAGS_FILE}`)
  const fail = (why) => refuse(`${SUPPORTED_TAGS_FILE} at HEAD ${why}`)
  // readStrictJson reads an object: the list is read inside one, after the byte-order mark is looked for at its start.
  const bom = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
  const read = bom ? { ok: false, refusal: { duty: 'byte-order-mark' } } : readStrictJson(Buffer.concat([Buffer.from('{"list":'), bytes, Buffer.from('}')]))
  if (!read.ok) fail(`does not read as JSON a writer writes (${read.refusal.duty})`)
  const list = read.value.list
  if (!Array.isArray(list)) fail('is no JSON array')
  const seen = new Map()
  const entries = list.map((entry, i) => {
    if (!isObject(entry) || Object.keys(entry).sort().join(',') !== [...SUPPORTED_TAG_KEYS].sort().join(',')) fail(`entry ${i + 1} is not an object of exactly ${SUPPORTED_TAG_KEYS.join(', ')}`)
    const { tag } = entry
    const version = typeof tag === 'string' && tag.startsWith('v') ? tag.slice(1) : null
    if (version === null || duties.versionDuty(version) !== null) fail(`entry ${i + 1}'s tag ${JSON.stringify(tag)} is no release tag v<version>`)
    if (!isDay(entry.first_kit_build)) fail(`entry ${i + 1}'s first_kit_build ${JSON.stringify(entry.first_kit_build)} is no date YYYY-MM-DD`)
    if (!isMonth(entry.support_end)) fail(`entry ${i + 1}'s support_end ${JSON.stringify(entry.support_end)} is no month YYYY-MM`)
    const folded = core.memberName.foldMemberName(tag)
    if (seen.has(folded)) fail(`names ${seen.get(folded)} and ${tag}, one tag`)
    seen.set(folded, tag)
    return { tag, version, semver: core.version.parseSemver(version), firstKitBuild: entry.first_kit_build, supportEnd: entry.support_end }
  })
  return entries.sort((a, b) => core.version.compareSemver(a.semver, b.semver))
}

// ---- the RFC 3161 row --------------------------------------------------------------------------------------------------

const OID = Object.freeze({
  signedData: '2a864886f70d010702',
  rfc3161: '2b060104018237030301',
  nested: '2b060104018237020401',
  pkcs9CounterSignature: '2a864886f70d010906',
  tstInfo: '2a864886f70d0109100104',
  messageDigest: '2a864886f70d010904',
  contentType: '2a864886f70d010903',
  subjectKeyIdentifier: '551d0e'
})
const DIGESTS = Object.freeze({ '2b0e03021a': 'sha1', '608648016503040201': 'sha256', '608648016503040202': 'sha384', '608648016503040203': 'sha512' })
const SIGNATURE_ALGORITHMS = Object.freeze({
  '2a864886f70d010101': { kind: 'rsa', hash: null },
  '2a864886f70d010105': { kind: 'rsa', hash: 'sha1' },
  '2a864886f70d01010b': { kind: 'rsa', hash: 'sha256' },
  '2a864886f70d01010c': { kind: 'rsa', hash: 'sha384' },
  '2a864886f70d01010d': { kind: 'rsa', hash: 'sha512' },
  '2a8648ce3d040302': { kind: 'ecdsa', hash: 'sha256' },
  '2a8648ce3d040303': { kind: 'ecdsa', hash: 'sha384' },
  '2a8648ce3d040304': { kind: 'ecdsa', hash: 'sha512' }
})
const TIME_STAMPING = '1.3.6.1.5.5.7.3.8'

class DerFault extends Error {}
const derFault = (why) => {
  throw new DerFault(why)
}
/** One DER element at `at` inside `[at, end)`: `{ tag, at, start, end }` (definite lengths of at most 4 bytes). */
function der(buf, at, end) {
  if (at + 2 > end) derFault('a DER element runs past its parent')
  const tag = buf[at]
  let length = buf[at + 1]
  let start = at + 2
  if (length & 0x80) {
    const n = length & 0x7f
    if (n === 0 || n > 4 || start + n > end) derFault('a DER length does not read')
    length = 0
    for (let i = 0; i < n; i++) length = length * 256 + buf[start + i]
    start += n
  }
  if (start + length > end) derFault('a DER element runs past its parent')
  return { tag, at, start, end: start + length }
}
function kids(buf, el) {
  const out = []
  for (let p = el.start; p < el.end; ) {
    const c = der(buf, p, el.end)
    out.push(c)
    p = c.end
  }
  return out
}
const hexOf = (buf, el) => buf.toString('hex', el.start, el.end)
function expectTag(el, tag, what) {
  if (el?.tag !== tag) derFault(`${what} is not where the structure has it`)
  return el
}

/** The SignedData of a ContentInfo element (OID signedData, [0] EXPLICIT SignedData). */
function signedDataOf(buf, contentInfo) {
  const [type, wrapped] = kids(buf, expectTag(contentInfo, 0x30, 'a ContentInfo'))
  if (hexOf(buf, expectTag(type, 0x06, "a ContentInfo's type")) !== OID.signedData) derFault('a ContentInfo is no SignedData')
  const [sd] = kids(buf, expectTag(wrapped, 0xa0, "a ContentInfo's content"))
  const parts = kids(buf, expectTag(sd, 0x30, 'a SignedData'))
  const signerInfos = expectTag(parts[parts.length - 1], 0x31, "a SignedData's signer infos")
  return { encap: expectTag(parts[2], 0x30, "a SignedData's content"), certificates: parts.find((p) => p.tag === 0xa0) ?? null, signers: kids(buf, signerInfos) }
}

/** A SignerInfo's parts: sid, digest algorithm, signed and unsigned attributes, signature algorithm, signature. */
function signerParts(buf, signer) {
  const p = kids(buf, expectTag(signer, 0x30, 'a SignerInfo'))
  let i = 1
  const sid = p[i++]
  const digestAlgorithm = p[i++]
  const signedAttrs = p[i]?.tag === 0xa0 ? p[i++] : null
  const signatureAlgorithm = expectTag(p[i++], 0x30, "a SignerInfo's signature algorithm")
  const signature = expectTag(p[i++], 0x04, "a SignerInfo's signature")
  const unsignedAttrs = p[i]?.tag === 0xa1 ? p[i] : null
  return { sid, digestAlgorithm, signedAttrs, signatureAlgorithm, signature, unsignedAttrs }
}
/** An attribute list's `{ type (hex), values: [element] }`. */
function attributes(buf, el) {
  return kids(buf, el).map((attr) => {
    const [type, values] = kids(buf, expectTag(attr, 0x30, 'an attribute'))
    return { type: hexOf(buf, expectTag(type, 0x06, "an attribute's type")), values: kids(buf, expectTag(values, 0x31, "an attribute's values")) }
  })
}
const algorithmOf = (buf, el) => hexOf(buf, expectTag(kids(buf, expectTag(el, 0x30, 'an algorithm'))[0], 0x06, "an algorithm's identifier"))

/** A certificate's serial number and issuer bytes, and its subject key identifier (or null), from its DER. */
function certificateIds(buf, cert) {
  const [tbs] = kids(buf, cert)
  const t = kids(buf, expectTag(tbs, 0x30, 'a TBSCertificate'))
  let i = t[0].tag === 0xa0 ? 1 : 0
  const serial = buf.subarray(t[i].start, t[i].end)
  const issuer = buf.subarray(t[i + 2].at, t[i + 2].end)
  let ski = null
  const extensions = t.find((e) => e.tag === 0xa3)
  if (extensions) {
    for (const ext of kids(buf, kids(buf, extensions)[0])) {
      const e = kids(buf, ext)
      if (hexOf(buf, e[0]) === OID.subjectKeyIdentifier) {
        const inner = der(buf, e[e.length - 1].start, e[e.length - 1].end)
        ski = buf.subarray(inner.start, inner.end)
      }
    }
  }
  return { serial, issuer, ski }
}

/** A GeneralizedTime's instant (UTC, `YYYYMMDDHHMMSS[.f]Z`). */
function generalizedTime(text) {
  const m = /^([0-9]{4})([0-9]{2})([0-9]{2})([0-9]{2})([0-9]{2})([0-9]{2})(?:\.[0-9]+)?Z$/.exec(text)
  if (m === null) derFault('genTime is no GeneralizedTime in UTC')
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6])))
}

/** One RFC 3161 token (a ContentInfo element) checked against the signature value it countersigns: `{ genTime, tsa }`. */
function checkTimestampToken(buf, token, countersigned) {
  const sd = signedDataOf(buf, token)
  const [eContentType, wrapped] = kids(buf, sd.encap)
  if (hexOf(buf, expectTag(eContentType, 0x06, "the token's content type")) !== OID.tstInfo) derFault("the token's content is no TSTInfo")
  const [octets] = kids(buf, expectTag(wrapped, 0xa0, "the token's content"))
  expectTag(octets, 0x04, "the token's TSTInfo")
  const tstInfoBytes = buf.subarray(octets.start, octets.end)
  const tst = kids(buf, expectTag(der(buf, octets.start, octets.end), 0x30, 'the TSTInfo'))
  const [imprintAlgorithm, hashed] = kids(buf, expectTag(tst[2], 0x30, "the TSTInfo's messageImprint"))
  const imprintHash = DIGESTS[algorithmOf(buf, imprintAlgorithm)]
  if (imprintHash === undefined) derFault("the messageImprint's hash is none this check reads")
  if (!createHash(imprintHash).update(countersigned).digest().equals(buf.subarray(expectTag(hashed, 0x04, 'the messageImprint').start, hashed.end))) {
    derFault('its messageImprint is not the hash of the signature it countersigns')
  }
  const genTime = generalizedTime(buf.toString('latin1', expectTag(tst[4], 0x18, "the TSTInfo's genTime").start, tst[4].end))
  if (sd.signers.length === 0) derFault('the token has no signer')
  const s = signerParts(buf, sd.signers[0])
  const digest = DIGESTS[algorithmOf(buf, s.digestAlgorithm)]
  if (digest === undefined) derFault("the token signer's digest is none this check reads")
  if (s.signedAttrs === null) derFault('the token signer has no signed attributes')
  const attrs = attributes(buf, s.signedAttrs)
  const type = attrs.find((a) => a.type === OID.contentType)
  if (type === undefined || hexOf(buf, type.values[0]) !== OID.tstInfo) derFault("the token's signed content type is no TSTInfo")
  const md = attrs.find((a) => a.type === OID.messageDigest)
  if (md === undefined || !createHash(digest).update(tstInfoBytes).digest().equals(buf.subarray(md.values[0].start, md.values[0].end))) derFault("the token's messageDigest is not the hash of its TSTInfo")
  // The signer's certificate among the token's (its sid: issuer and serial number, or [0] subject key identifier).
  if (sd.certificates === null) derFault('the token carries no certificate')
  let cert = null
  for (const c of kids(buf, sd.certificates)) {
    if (c.tag !== 0x30) continue
    const ids = certificateIds(buf, c)
    const match =
      s.sid.tag === 0x30
        ? (() => {
            const [issuer, serial] = kids(buf, s.sid)
            return ids.issuer.equals(buf.subarray(issuer.at, issuer.end)) && ids.serial.equals(buf.subarray(serial.start, serial.end))
          })()
        : s.sid.tag === 0x80 && ids.ski !== null && ids.ski.equals(buf.subarray(s.sid.start, s.sid.end))
    if (match) cert = new X509Certificate(buf.subarray(c.at, c.end))
  }
  if (cert === null) derFault("the token does not carry its signer's certificate")
  const algorithm = SIGNATURE_ALGORITHMS[algorithmOf(buf, s.signatureAlgorithm)]
  if (algorithm === undefined) derFault("the token's signature algorithm is none this check reads")
  const signedBytes = Buffer.concat([Buffer.from([0x31]), buf.subarray(s.signedAttrs.at + 1, s.signedAttrs.end)])
  const key = algorithm.kind === 'rsa' ? { key: cert.publicKey, padding: cryptoConstants.RSA_PKCS1_PADDING } : cert.publicKey
  let good = false
  try {
    good = verifySignature(algorithm.hash ?? digest, signedBytes, key, buf.subarray(s.signature.start, s.signature.end))
  } catch {
    good = false
  }
  if (!good) derFault("the token's signature does not verify under its signer's certificate")
  const purposes = cert.keyUsage ?? []
  if (!purposes.includes(TIME_STAMPING)) derFault("the token's certificate has no timeStamping purpose")
  if (genTime < new Date(cert.validFrom) || genTime > new Date(cert.validTo)) derFault("its genTime is outside the token certificate's validity")
  return { genTime: genTime.toISOString().replace('.000Z', 'Z'), tsa: cert.subject.split('\n').find((l) => l.startsWith('CN=')) ?? cert.subject.split('\n')[0] }
}

/** Every signer of a SignedData (nested signatures included) and its RFC 3161 tokens' answers. */
function timestampsOfSignedData(buf, contentInfo, depth = 0) {
  if (depth > 4) derFault('the signatures nest too deep')
  const out = []
  for (const signer of signedDataOf(buf, contentInfo).signers) {
    const s = signerParts(buf, signer)
    const attrs = s.unsignedAttrs === null ? [] : attributes(buf, s.unsignedAttrs)
    const tokens = attrs.filter((a) => a.type === OID.rfc3161).flatMap((a) => a.values)
    if (tokens.length === 0) {
      derFault(attrs.some((a) => a.type === OID.pkcs9CounterSignature) ? 'a signature carries a legacy countersignature, no RFC 3161 timestamp' : 'a signature carries no RFC 3161 timestamp')
    }
    const countersigned = buf.subarray(s.signature.start, s.signature.end)
    out.push(...tokens.map((t) => checkTimestampToken(buf, t, countersigned)))
    for (const nested of attrs.filter((a) => a.type === OID.nested).flatMap((a) => a.values)) out.push(...timestampsOfSignedData(buf, nested, depth + 1))
  }
  return out
}

/**
 * A Windows program's RFC 3161 timestamps (the row's rules, in the header): `{ signed: false, why }` for a file without
 * a certificate table, `{ signed: true, stamps: [{ genTime, tsa }] }`, or `{ fault }` naming what does not hold.
 */
export function authenticodeTimestamps(file) {
  const b = Buffer.from(file)
  if (b.length < 0x40 || b.toString('latin1', 0, 2) !== 'MZ') return { signed: false, why: 'no PE file' }
  const pe = b.readUInt32LE(0x3c)
  if (pe + 24 > b.length || b.toString('latin1', pe, pe + 4) !== 'PE\u{0}\u{0}') return { signed: false, why: 'no PE file' }
  const optional = pe + 24
  if (optional + 2 > b.length) return { fault: 'its PE optional header is cut short' }
  const magic = b.readUInt16LE(optional)
  const directories = optional + (magic === 0x20b ? 112 : magic === 0x10b ? 96 : NaN)
  if (Number.isNaN(directories)) return { fault: 'its PE optional header has no known magic' }
  const count = b.readUInt32LE(directories - 4)
  if (count < 5 || directories + 40 > b.length) return { signed: false, why: 'no certificate table' }
  const offset = b.readUInt32LE(directories + 32)
  const size = b.readUInt32LE(directories + 36)
  if (offset === 0 && size === 0) return { signed: false, why: 'no certificate table' }
  if (offset + size > b.length || size < 8) return { fault: 'its certificate table runs past the file' }
  const stamps = []
  try {
    for (let at = offset; at < offset + size; ) {
      const length = b.readUInt32LE(at)
      if (length < 8 || at + length > offset + size) return { fault: 'a WIN_CERTIFICATE entry runs past the table' }
      if (b.readUInt16LE(at + 4) !== 0x0200 || b.readUInt16LE(at + 6) !== 0x0002) return { fault: 'a WIN_CERTIFICATE entry is no PKCS#7 SignedData (revision 2.0, type 2)' }
      stamps.push(...timestampsOfSignedData(b, der(b, at + 8, at + length)))
      at += Math.ceil(length / 8) * 8
    }
  } catch (err) {
    if (err instanceof DerFault) return { fault: err.message }
    return { fault: `its signature does not read (${codeOf(err)})` }
  }
  return { signed: true, stamps }
}

// ---- the stand-in snapshot -----------------------------------------------------------------------------------------------

const UPDATE_FS = Object.freeze({ open: (path, flags) => fsp.open(path, flags), rename: (from, to) => fsp.rename(from, to), unlink: (path) => fsp.unlink(path) })

/** A folder this tool made, its files unlinked by name, then the folder removed (it holds regular files only). */
function removeOwnFolder(dir) {
  for (const name of readdirSync(dir)) unlinkSync(join(dir, name))
  rmdirSync(dir)
}

/** An apply script's name table (record §5.5): `Map<member, install_as>`; a member named twice is refused. */
export function nameTableOf(text) {
  const table = new Map()
  for (const line of text.split('\n')) {
    const m = NAME_TABLE_LINE.exec(line.replace(/\r$/, ''))
    if (m === null) continue
    if (table.has(m[1])) return { fault: `names ${m[1]} twice` }
    table.set(m[1], m[2])
  }
  return { table }
}

/**
 * The stand-in snapshot over one update file (Δ-79 row 24 (4), R8): readUpdateFile on each system for each run
 * (`{ keys, running }`), the data pass once into a temporary folder, the name tables of its apply scripts. The printed
 * line's facts.
 */
async function standIn(core, duties, name, path, envelope, payload, runs) {
  const { rootArtifactOf } = core.driveRelease
  const carried = new Set()
  const notices = new Set()
  let checked = null
  const answers = []
  for (const run of runs) {
    for (const input of duties.payloadInputsFor(payload, run.running)) {
      const read = await core.bundle.readUpdateFile(path, { keys: run.keys, input, fs: UPDATE_FS, cancelled: () => false })
      if (read.kind !== 'checked') {
        answers.push({ os: input.os, running: run.running, code: read.kind === 'refused' ? read.refusal.code : read.kind })
        continue
      }
      const systems = read.file.present.map((f) => rootArtifactOf(f.name, 'file')).filter((a) => a !== null && a.version === payload.version).map((a) => a.system)
      for (const system of systems) carried.add(system)
      const flags = read.file.payload.flags
      if (flags.issuedInFuture) notices.add('UPD-ISSUED-IN-FUTURE')
      if (flags.oldFile) notices.add('UPD-OLD-FILE')
      if (flags.otherSystemFloors.length > 0) notices.add('UPD-OTHER-SYSTEM-FLOOR')
      answers.push({ os: input.os, running: run.running, code: 'checked', systems })
      if (!read.file.envelope.equals(envelope)) {
        await read.file.close()
        if (checked !== null) await checked.close()
        refuse(`the update file ${name}'s member 0 is not the draft's envelope byte for byte`)
      }
      if (checked === null) checked = read.file
      else await read.file.close()
    }
  }
  if (checked === null) refuse(`the update file ${name} is refused by the stand-in snapshot on every system (${answers.map((a) => `${a.os} running ${a.running}: ${a.code}`).join('; ')})`)
  for (const a of answers) {
    if (carried.has(a.os) && a.code !== 'checked') {
      await checked.close()
      refuse(`the update file ${name} carries the ${a.os} app but the stand-in snapshot refuses it on ${a.os} running ${a.running} (${a.code})`)
    }
  }
  // The data pass, once: every member written, hashed and moved, as a buyer's import stages it.
  const root = mkdtempSync(join(tmpdir(), 'check-draft-'))
  const incomingDir = join(root, 'incoming')
  const filesDir = join(root, 'files')
  mkdirSync(incomingDir)
  mkdirSync(filesDir)
  let tables
  try {
    const staged = await checked.stage({ incomingDir, filesDir, cancelled: () => false, progress: () => {} })
    if (staged.kind !== 'staged') refuse(`the update file ${name}'s data pass ends ${staged.kind === 'refused' ? staged.refusal.code : staged.kind}, not staged`)
    tables = []
    for (const script of [...new Set(Object.values(core.bundle.APPLY_SCRIPT_NAMES))]) {
      if (!staged.files.some((f) => f.name === script)) continue
      tables.push({ script, text: readFileSync(join(filesDir, script), 'latin1') })
    }
  } finally {
    await checked.close()
    removeOwnFolder(incomingDir)
    removeOwnFolder(filesDir)
    rmdirSync(root)
  }
  // The name tables (record §5.5 "Name tables"): each apply script's equals the payload's install_as values.
  const wanted = new Map(payload.files.filter((f) => Object.hasOwn(f, 'install_as')).map((f) => [f.name, f.install_as]))
  for (const { script, text } of tables) {
    const read = nameTableOf(text)
    if (read.fault) refuse(`the update file ${name}'s ${script} ${read.fault} in its name table`)
    if (read.table.size === 0) refuse(`the update file ${name}'s ${script} holds no name table (record §5.5 "Name tables")`)
    for (const [member, installAs] of wanted) {
      if (!read.table.has(member)) refuse(`the update file ${name}'s ${script} name table lacks ${member} (the payload's install_as ${JSON.stringify(installAs)})`)
      if (read.table.get(member) !== installAs) refuse(`the update file ${name}'s ${script} name table gives ${member} ${JSON.stringify(read.table.get(member))}, the payload's install_as is ${JSON.stringify(installAs)}`)
    }
    for (const member of read.table.keys()) if (!wanted.has(member)) refuse(`the update file ${name}'s ${script} name table names ${member}, which has no install_as in the payload`)
  }
  return { systems: SYSTEMS.filter((s) => carried.has(s)), scripts: tables.map((t) => t.script), notices: [...notices].sort() }
}

// ---- the checks -------------------------------------------------------------------------------------------------------------

const lineOf = (v) => `${v.major}.${v.minor}`
const versionOfTag = (tag) => (typeof tag === 'string' && tag.startsWith('v') ? tag.slice(1) : null)

/** The make_latest decision for the kind (G-11 (a), record §9.3 step 5). */
function makeLatestLine(kind, latest) {
  if (kind === 'kit') return `${TOOL}: make_latest: publish with pre-release unticked and "Set as latest" ticked (a Kit release; G-11 (a))`
  if (kind === 'fix') return `${TOOL}: make_latest: publish with pre-release unticked and "Set as latest" unticked: Latest stays ${latest ?? 'the newer line'} (an older line's fix release; record §9.6)`
  return `${TOOL}: make_latest: publish with pre-release ticked: a DIY release never becomes Latest (G-11 (a); GAP-38)`
}

/** The published releases' tags (gh api …/releases, every page). */
function publishedTags(io) {
  const list = paginated(io, `repos/${REPOSITORY}/releases?per_page=100`, 'the published releases')
  if (!list.every((r) => isObject(r) && typeof r.tag_name === 'string')) refuse("gh's answer for the published releases lists a release without a tag")
  return list.map((r) => r.tag_name)
}

/** The key sets the envelope must verify under: the supported tags', else the release tag's own, or the throw-away set. */
function verificationSets(core, checkout, supported, tag, throwaway) {
  if (throwaway !== null) return [throwaway]
  if (supported.length > 0) return supported.map((t) => ({ name: `the keys.json of ${t.tag}`, keys: keySetAtTag(core, checkout, t.tag), running: t.version, tag: t.tag }))
  return [{ name: `the keys.json of ${tag} (no supported tag yet)`, keys: keySetAtTag(core, checkout, tag), running: versionOfTag(tag) ?? LOWEST_VERSION, tag }]
}

/** The floors a supported tag stated at sale: its own published envelope's `requires`, verified under its keys.json. */
async function floorsStatedAtSale(core, io, set) {
  const url = `https://github.com/${REPOSITORY}/releases/download/${set.tag}/${core.memberName.ENVELOPE_MEMBER_NAME}`
  const got = await io.fetch(url)
  if (got.status !== 200) refuse(`the published envelope of the supported tag ${set.tag} cannot be read (HTTP ${got.status}): the floors it stated at sale are unknown`)
  const verified = core.envelope.verifyEnvelope(got.bytes, set.keys, set.running)
  if (!verified.verified) refuse(`the published envelope of the supported tag ${set.tag} does not verify under its keys.json (${verified.refusal.code})`)
  const payload = core.envelope.readJsonObject(verified.payload)
  if (payload === null || payload.version !== set.running) refuse(`the published envelope of the supported tag ${set.tag} is not that release's`)
  return isObject(payload.requires) ? payload.requires : {}
}

/** The floor check (G-24 (a)): printed per system and tag; a raise refused. */
async function checkFloors(core, io, payload, scopeSets) {
  const { parseFloor, meetsFloor } = core.version
  const requires = isObject(payload.requires) ? payload.requires : {}
  if (scopeSets.length === 0) {
    io.print(`${TOOL}: requires ${SYSTEMS.map((os) => `${os} ${requires[os] ?? 'none'}`).join(', ')}: no supported Kit tag, so no floor stated at sale to compare`)
    return
  }
  for (const set of scopeSets) {
    const sale = await floorsStatedAtSale(core, io, set)
    io.print(`${TOOL}: requires against the floors ${set.tag} stated at sale: ${SYSTEMS.map((os) => `${os} ${requires[os] ?? 'none'} (${set.tag}: ${sale[os] ?? 'none'})`).join(', ')}`)
    for (const os of SYSTEMS) {
      if (typeof requires[os] !== 'string') continue
      const floor = parseFloor(requires[os])
      const stated = typeof sale[os] === 'string' ? parseFloor(sale[os]) : [0]
      if (floor === null) continue // the writer duties refused it already
      if (stated === null || !meetsFloor(stated, floor)) {
        refuse(`the release raises the ${os} floor to ${requires[os]} over ${sale[os] ?? 'none'}, the floor the supported Kit tag ${set.tag} stated at sale: such a release goes to a floor line, never to Kits on that tag (G-24 (a), G-25)`)
      }
    }
  }
}

/** The engine check (record §2.4 `engine_min`, "Later writers: the engine fields"; R14, N-1, N-3, N-6). */
async function checkEngines(core, io, checkout, payload, published, confirmed) {
  const { parseSemver, compareSemver } = core.version
  const yamlReader = await loadRuntimeSourcesReader(TOOL)
  const local = releaseTags(checkout)
  for (const tag of published) if (tag.startsWith('v') && !local.includes(tag)) refuse(`the checkout lacks the release tag ${tag}, which is published: fetch every tag (git fetch --tags) first`)
  const tags = local.map((tag) => ({ tag, semver: parseSemver(tag.slice(1)) })).filter((t) => t.semver !== null).sort((a, b) => compareSemver(a.semver, b.semver))
  // Release 1: the lowest v* tag whose keys.json at the tag holds a key (no earlier build embeds the production keys).
  let first = -1
  const keyFiles = blobsAt(checkout, tags.map((t) => [`refs/tags/${t.tag}`, KEYS_JSON]))
  for (let i = 0; i < tags.length && first < 0; i++) {
    if (keyFiles[i] === null) continue
    const read = core.bundleCheck.readKeysFile(keyFiles[i])
    if (!read.valid) refuse(`the keys.json of ${tags[i].tag} does not read (${read.fault}): release 1 cannot be told among the tags`)
    if (read.keys.length > 0) first = i
  }
  const fromRelease1 = first < 0 ? [] : tags.slice(first)
  const pins = new Map()
  const yamls = blobsAt(checkout, fromRelease1.map((t) => [`refs/tags/${t.tag}`, RUNTIME_SOURCES_FILE]))
  for (const [i, { tag }] of fromRelease1.entries()) {
    const bytes = yamls[i]
    if (bytes === null) refuse(`the release tag ${tag} holds no ${RUNTIME_SOURCES_FILE}`)
    let sources
    try {
      sources = yamlReader.validateRuntimeSources(yamlReader.parseYaml(bytes.toString('utf8')))
    } catch (err) {
      refuse(`the runtime-sources.yaml of ${tag} does not read as YAML (${codeOf(err)})`)
    }
    if (!sources.ok) refuse(`the runtime-sources.yaml of ${tag} is refused by the app's validator: ${sources.errors[0] ?? 'no reason given'}`)
    for (const [family, value] of Object.entries(sources.families ?? {})) {
      if (!pins.has(family)) pins.set(family, [])
      pins.get(family).push({ tag, pin: value.version })
    }
  }
  if (fromRelease1.length === 0) io.print(`${TOOL}: engine_min: no release tag from release 1 on yet (no v* tag's keys.json holds a key), so no earlier pin to stay at or below`)
  else io.print(`${TOOL}: engine_min: compared with the pins of ${plural(fromRelease1.length, 'release tag')} from release 1 (${fromRelease1[0].tag}) on`)
  for (const [family, min] of Object.entries(payload.engine_min)) {
    const of = pins.get(family) ?? []
    for (const { tag, pin } of of) {
      const order = compareEngineVersions(min, pin)
      if (order === null) refuse(`engine_min ${family} ${min} and the pin ${pin} of ${tag} are in two tag shapes, which F-24's order cannot compare (a family keeps its shape; record §2.4)`)
      if (order > 0) refuse(`engine_min ${family} ${min} is above the pin ${pin} of ${tag}, a release a Kit may run: it is never above the lowest pin of its family from release 1 on (G-35 (a); record §2.4 engine_min)`)
    }
    if (of.length > 0) {
      const lowest = of.reduce((a, b) => (compareEngineVersions(b.pin, a.pin) < 0 ? b : a))
      io.print(`${TOOL}: engine_min ${family} ${min}: at or below ${lowest.pin} (${lowest.tag}), the lowest of the family's pins`)
    }
  }
  const dropped = [...pins.keys()].filter((family) => !Object.hasOwn(payload.engines, family)).sort()
  for (const family of confirmed) if (!dropped.includes(family)) refuse(`--confirm-engine-break names ${family}, which this release does not drop`)
  for (const family of dropped) {
    const by = pins.get(family).map((p) => p.tag)
    if (!confirmed.includes(family)) refuse(`the release's engines lack ${family}, which ${by.join(', ')} name: a dropped or re-keyed family is a breaking release behind G-35; confirm it with --confirm-engine-break ${family}`)
    io.print(`${TOOL}: ENGINE BREAK CONFIRMED: the release drops the engine family ${family}, which ${by.join(', ')} name (a breaking release behind G-35, confirmed by the owner)`)
  }
}

/** The update-walk gate (W-35): a green run on the tag's commit, or the owner's typed reason. */
function checkWalk(io, checkout, tag, waiver) {
  const remote = ghJson(io, ['api', `repos/${REPOSITORY}/commits/refs/tags/${tag}`], `the commit of the tag ${tag}`)
  const sha = isObject(remote) && typeof remote.sha === 'string' && /^[0-9a-f]{40}$/.test(remote.sha) ? remote.sha : refuse(`gh's answer for the commit of the tag ${tag} names no commit`)
  const local = commitOf(checkout, `refs/tags/${tag}`)
  if (local !== null && local !== sha) refuse(`the checkout's tag ${tag} is the commit ${local}, the published tag the commit ${sha}`)
  const args = ['run', 'list', '--repo', REPOSITORY, '--workflow', UPDATE_WALK_WORKFLOW, '--commit', sha, '--json', 'databaseId,status,conclusion,headSha,workflowName,event']
  const r = io.gh(args)
  let runs = []
  if (r.status === 0) {
    try {
      runs = JSON.parse(r.stdout)
    } catch {
      refuse(`gh's answer for the ${UPDATE_WALK_WORKFLOW} runs is no JSON`)
    }
  }
  const green = Array.isArray(runs) ? runs.find((run) => isObject(run) && run.headSha === sha && run.status === 'completed' && run.conclusion === 'success') : undefined
  if (green !== undefined) {
    io.print(`${TOOL}: update walk: run ${green.databaseId} of ${UPDATE_WALK_WORKFLOW} on ${sha} is green`)
    return
  }
  const why = r.status === 0 ? `no green ${UPDATE_WALK_WORKFLOW} run on ${sha}` : `no ${UPDATE_WALK_WORKFLOW} run could be read for ${sha} (gh exit ${r.status})`
  if (waiver === undefined) refuse(`${why}: a release offered to Kits needs a green update walk on the tag's commit, or the owner's reason with --walk-waiver`)
  io.print(`${TOOL}: WALK WAIVED: ${why}; the owner's reason, for the release record: ${JSON.stringify(waiver)}`)
}

/** The pre-publish check (record §9.3 step 4). */
async function checkPre(core, duties, options, io) {
  const checkout = resolve(options.checkout)
  const throwawayFile = options.throwawayKeys
  const head = commitOf(checkout, 'HEAD')
  if (head === null) refuse(`the checkout ${checkout} is no git checkout at a commit`)
  // 1. HEAD: the package version (the override's rule) and the supported tags.
  const pkg = blobAt(checkout, head, PACKAGE_FILE, PACKAGE_FILE)
  const pkgRead = pkg === null ? null : readStrictJson(pkg)
  const headVersion = pkgRead?.ok ? pkgRead.value.version : undefined
  if (throwawayFile !== undefined) {
    if (typeof headVersion !== 'string') refuse(`the checkout's HEAD holds no readable ${PACKAGE_FILE}, which the throw-away override's rule reads`)
    if (options.tag === `v${headVersion}`) refuse(`--throwaway-keys is refused for the release ${options.tag}: it is the v* tag of ${PACKAGE_FILE}'s version ${headVersion} (a real release is verified under its tags' keys only)`)
  }
  const supported = supportedTags(core, duties, checkout, head)
  io.print(supported.length === 0
    ? `${TOOL}: ${SUPPORTED_TAGS_FILE} at HEAD ${head}: no supported tag yet`
    : `${TOOL}: ${SUPPORTED_TAGS_FILE} at HEAD ${head}: ${plural(supported.length, 'supported tag')}, oldest first: ${supported.map((t) => `${t.tag} (first Kit ${t.firstKitBuild}, support_end ${t.supportEnd})`).join(', ')}`)
  const month = new Date().toISOString().slice(0, 7)
  for (const t of supported) if (t.supportEnd < month) io.print(`${TOOL}: warning: the supported tag ${t.tag} is past its support_end ${t.supportEnd}: it may leave ${SUPPORTED_TAGS_FILE} (G-25)`)

  // 2. The draft.
  const draft = releaseView(io, options.tag)
  if (!draft.isDraft) refuse(`the release ${options.tag} is published already, no draft: run the post-publish check (post)`)
  const envelopeName = core.memberName.ENVELOPE_MEMBER_NAME
  const fold = core.memberName.foldMemberName
  if (options.kind === 'diy') {
    if (!draft.isPrerelease) refuse(`the DIY release ${options.tag} is not flagged pre-release: published so, it would become Latest, which serves no envelope (G-11 (a); GAP-38)`)
    const envelopeAsset = draft.assets.find((a) => fold(a.name) === fold(envelopeName))
    if (envelopeAsset !== undefined) refuse(`the DIY release ${options.tag} carries ${envelopeAsset.name}: only Kit and fix releases carry an envelope (G-22); check it with --kind kit or --kind fix`)
    io.print(makeLatestLine('diy'))
    io.print(`${TOOL}: approved for publishing: ${options.tag} (diy)`)
    return
  }
  if (draft.isPrerelease) refuse(`the ${options.kind === 'kit' ? 'Kit' : 'fix'} release ${options.tag} is still flagged pre-release: untick it on the draft first; Kits take stable releases only (G-11 (a))`)
  const local = localAssets(resolve(options.assets))
  for (const asset of draft.assets) {
    if (asset.state !== 'uploaded') refuse(`the draft's asset ${asset.name} is not uploaded (${asset.state})`)
    const digest = digestOf(asset, 'the draft')
    const file = local.get(asset.name)
    if (file === undefined) refuse(`the assets folder holds no file named exactly ${asset.name}, an asset of the draft`)
    if (file.size !== asset.size || file.sha256 !== digest) refuse(`the assets folder's ${asset.name} is not the draft's asset (its size or sha256 differs)`)
  }
  for (const name of local.keys()) if (!draft.assets.some((a) => a.name === name)) refuse(`the assets folder holds ${name}, which is no asset of the draft`)
  io.print(`${TOOL}: the draft ${options.tag}: ${plural(draft.assets.length, 'asset')}, each the assets folder's file of that name, size and sha256`)

  // 3. The envelope under every supported tag's key set (or the tag's own, or the throw-away set).
  if (!local.has(envelopeName)) {
    const variant = [...local.keys()].find((n) => fold(n) === fold(envelopeName))
    refuse(variant === undefined ? `the draft carries no ${envelopeName}` : `the draft's ${variant} is ${envelopeName} in another letter case`)
  }
  const envelopeFile = local.get(envelopeName)
  if (envelopeFile.size > core.envelope.ENVELOPE_MAX_BYTES) refuse(`the draft's ${envelopeName} is larger than ${core.envelope.ENVELOPE_MAX_BYTES} bytes`)
  const envelope = readFileSync(envelopeFile.path)
  let throwaway = null
  if (throwawayFile !== undefined) {
    const read = readKeysJsonFile(core, resolve(throwawayFile))
    if (!read.valid) refuse(`the throw-away keys.json ${throwawayFile} does not read (${read.fault})`)
    if (read.keys.length === 0) refuse(`the throw-away keys.json ${throwawayFile} holds no key`)
    throwaway = { name: `the throw-away keys.json ${throwawayFile}`, keys: read.keys, running: LOWEST_VERSION, tag: null }
  }
  const sets = verificationSets(core, checkout, supported, options.tag, throwaway)
  const payloadBytes = verifiedUnderEach(core, envelope, sets, `the draft's ${envelopeName}`)
  io.print(`${TOOL}: the envelope verifies under ${sets.map((s) => `${s.name} (${plural(s.keys.length, 'key')})`).join(', ')}`)

  // 4. The payload.
  const published = publishedTags(io)
  const otherVersions = published.map(versionOfTag).filter((v) => v !== null)
  const duty = duties.payloadDuties(payloadBytes, { otherVersions })
  if (duty !== null) refuse(`the envelope's payload breaks a writer duty: ${duty.duty}: ${duty.message}`)
  const payload = JSON.parse(payloadBytes.toString('utf8'))
  io.print(`${TOOL}: the payload keeps the writer duties; its version was compared with ${plural(otherVersions.length, 'published release')} for a case-only twin`)
  const warning = duties.versionLogWarning(payload.version)
  if (warning !== null) io.print(`${TOOL}: warning: ${warning.message}`)
  if (throwaway === null && payload.version !== versionOfTag(options.tag)) refuse(`the envelope's payload is the version ${payload.version}, not the release tag ${options.tag}'s`)
  if (throwaway !== null) io.print(`${TOOL}: the payload's version ${payload.version}; the release tag ${options.tag} (a dry run: not compared)`)
  const v = core.version.parseSemver(payload.version)
  const scope = options.kind === 'kit' ? supported : supported.filter((t) => lineOf(t.semver) === lineOf(v))
  if (options.kind === 'fix' && scope.length === 0) refuse(`no supported tag is of the line ${lineOf(v)}: a fix release is for a line whose Kits are supported`)
  if (scope.length > 0 && typeof payload.min_upgrade_from === 'string' && core.version.compareSemver(core.version.parseSemver(payload.min_upgrade_from), scope[0].semver) > 0) {
    refuse(`min_upgrade_from ${payload.min_upgrade_from} is above the oldest supported tag ${scope[0].tag}${options.kind === 'fix' ? ` of the line ${lineOf(v)}` : ''}: its Kits would need an in-between update`)
  }
  io.print(`${TOOL}: min_upgrade_from ${payload.min_upgrade_from ?? 'none'}${scope.length > 0 ? `: at or below the oldest supported tag in scope, ${scope[0].tag}` : ''}`)
  const runningVersions = [...new Set([typeof payload.min_upgrade_from === 'string' ? payload.min_upgrade_from : LOWEST_VERSION, ...scope.map((t) => t.version)])]
  for (const running of runningVersions) {
    const inputs = duties.payloadInputsFor(payload, running)
    if (inputs.map((i) => i.os).join(',') !== SYSTEMS.join(',')) refuse('the payload does not declare the app of every system (a Kit carries all three)')
    for (const input of inputs) {
      const checked = core.payload.checkPayload({ verified: true, payload: payloadBytes }, input)
      if (!checked.accepted) refuse(`release 1's reader refuses the payload on ${input.os} running ${running} (${checked.refusal.code})`)
    }
  }
  io.print(`${TOOL}: release 1's reader accepts the payload on ${SYSTEMS.join(', ')} running ${runningVersions.join(', ')}`)

  // 5. The asset names against the payload's, byte for byte.
  for (const member of payload.files) {
    const variant = draft.assets.find((a) => a.name !== member.name && fold(a.name) === fold(member.name))
    if (variant !== undefined) refuse(`the draft's asset ${variant.name} is the payload's ${member.name} in another letter case`)
    const asset = draft.assets.find((a) => a.name === member.name)
    if (asset === undefined) {
      if (member.role === 'app') refuse(`the draft carries no asset named exactly ${member.name}, an app of the payload`)
      continue
    }
    if (asset.size !== member.size || digestOf(asset, 'the draft') !== member.sha256.toLowerCase()) refuse(`the draft's ${member.name} is not the payload's (its size or sha256 differs)`)
  }
  io.print(`${TOOL}: the payload's apps are the draft's assets of exactly their names, sizes and sha256`)

  // 6. The floors stated at sale (G-24 (a)).
  const scopeSets = throwaway === null ? sets.filter((s) => scope.some((t) => t.tag === s.tag)) : []
  await checkFloors(core, io, payload, scopeSets)

  // 7. The engine fields over the release tags from release 1 on.
  await checkEngines(core, io, checkout, payload, published, options.confirmEngineBreak ?? [])

  // 8. The stand-in snapshot over every update file.
  const updateFiles = [...local.keys()].filter((n) => fold(n).endsWith(UPDATE_FILE_EXTENSION))
  for (const n of updateFiles) {
    if (!n.endsWith(UPDATE_FILE_EXTENSION)) refuse(`the draft's ${n} ends with ${UPDATE_FILE_EXTENSION} in another letter case`)
    if (fold(n).startsWith(RELEASE_PREFIX)) refuse(`the update file ${n} is named inside the HilbertRaum-* prefix that the start files and the sell gate scan (record §4.2)`)
  }
  if (updateFiles.length === 0) refuse(`the draft carries no update file (*${UPDATE_FILE_EXTENSION})`)
  const runs = scopeSets.length > 0
    ? scopeSets.map((s) => ({ keys: s.keys, running: s.running }))
    : [{ keys: sets[0].keys, running: typeof payload.min_upgrade_from === 'string' ? payload.min_upgrade_from : LOWEST_VERSION }]
  for (const n of updateFiles) {
    const facts = await standIn(core, duties, n, local.get(n).path, envelope, payload, runs)
    io.print(`${TOOL}: ${n}: the stand-in snapshot (HEAD's update reader; no release-1 snapshot yet) checks it on ${facts.systems.join(', ')} running ${runs.map((r) => r.running).join(', ')} and stages every member; the name table of ${facts.scripts.join(' and ')} is the payload's install_as; the reader's notices, its clock at the payload's issued: ${facts.notices.length === 0 ? 'none' : facts.notices.join(', ')}`)
  }

  // 9. RFC 3161 timestamps on every signed Windows asset.
  for (const [n, file] of local) {
    if (!fold(n).endsWith('.exe')) continue
    const answer = authenticodeTimestamps(readFileSync(file.path))
    if (answer.fault) refuse(`the Windows asset ${n}: ${answer.fault}: without a valid RFC 3161 timestamp its signature dies with its certificate`)
    if (!answer.signed) io.print(`${TOOL}: ${n}: ${answer.why}: no Authenticode signature, so no timestamp to check`)
    else io.print(`${TOOL}: ${n}: RFC 3161 timestamp${answer.stamps.length === 1 ? '' : 's'} ${answer.stamps.map((s) => `${s.genTime} by ${s.tsa}`).join(', ')}`)
  }

  // 10. The update walk, the link block, the decision.
  checkWalk(io, checkout, options.tag, options.walkWaiver)
  const address = await loadUpdateAddress()
  io.print(`${TOOL}: the link block for the buyer email (record §3.2, §3.3; C-18), the per-version page, never a raw asset:`)
  io.print(`${TOOL}:   ${address}/update/${payload.version}`)
  if (PLACEHOLDER_ADDRESS.test(new URL(address).hostname)) io.print(`${TOOL}: warning: the update address is still the placeholder ${address} (P11c types the real one, O15)`)
  const latest = ghJson(io, ['api', `repos/${REPOSITORY}/releases/latest`], 'the Latest release')
  io.print(makeLatestLine(options.kind, isObject(latest) ? latest.tag_name : null))
  if (throwaway !== null) {
    io.print(BANNER_END)
    return
  }
  io.print(`${TOOL}: approved for publishing: ${options.tag} (${options.kind})`)
}

/** The post-publish check (record §9.3 step 6; GAP-38). */
async function checkPost(core, duties, options, io) {
  const checkout = resolve(options.checkout)
  const head = commitOf(checkout, 'HEAD')
  if (head === null) refuse(`the checkout ${checkout} is no git checkout at a commit`)
  const supported = supportedTags(core, duties, checkout, head)
  const release = releaseView(io, options.tag)
  if (release.isDraft) refuse(`the release ${options.tag} is still a draft: publish it first`)
  if (options.kind === 'diy' && !release.isPrerelease) refuse(`the DIY release ${options.tag} was published without pre-release: it is Latest or may become it, and serves no envelope; every Kit's check reads 404 until Latest is re-pointed at a Kit release (GAP-38)`)
  if (options.kind !== 'diy' && release.isPrerelease) refuse(`the ${options.kind} release ${options.tag} is flagged pre-release: Kits take stable releases only (G-11 (a))`)
  const latestRelease = ghJson(io, ['api', `repos/${REPOSITORY}/releases/latest`], 'the Latest release')
  const latest = isObject(latestRelease) && typeof latestRelease.tag_name === 'string' ? latestRelease.tag_name : refuse("gh's answer for the Latest release names no tag")
  const { parseSemver, compareSemver } = core.version
  if (options.kind === 'kit' && latest !== options.tag) refuse(`Latest is ${latest}, not the Kit release ${options.tag}: set it as latest (G-11 (a))`)
  if (options.kind === 'diy' && latest === options.tag) refuse(`Latest is the DIY release ${options.tag}, which serves no envelope: every Kit's check reads 404 until Latest is re-pointed at a Kit release (GAP-38)`)
  if (options.kind === 'fix') {
    const l = parseSemver(versionOfTag(latest))
    const t = parseSemver(versionOfTag(options.tag))
    if (latest === options.tag || l === null || t === null || compareSemver(l, t) <= 0) refuse(`Latest is ${latest}: an older line's fix release never becomes Latest; re-point Latest at the newer line's release (record §9.6)`)
  }
  io.print(`${TOOL}: ${options.tag} is published (${release.isPrerelease ? 'pre-release' : 'stable'}); Latest is ${latest}`)

  // Latest's envelope, fetched anonymously as every Kit's online check will.
  const envelopeName = core.memberName.ENVELOPE_MEMBER_NAME
  const got = await io.fetch(`https://github.com/${REPOSITORY}/releases/latest/download/${envelopeName}`)
  if (got.status !== 200) refuse(`releases/latest/download/${envelopeName} answers HTTP ${got.status}: Latest (${latest}) serves no envelope, so every Kit's check fails until Latest is re-pointed at a Kit release (GAP-38)`)
  if (got.bytes.length > core.envelope.ENVELOPE_MAX_BYTES) refuse(`Latest's ${envelopeName} is larger than ${core.envelope.ENVELOPE_MAX_BYTES} bytes`)
  const sets = verificationSets(core, checkout, supported, latest, null)
  const latestPayload = core.envelope.readJsonObject(verifiedUnderEach(core, got.bytes, sets, `Latest's ${envelopeName}`))
  if (latestPayload === null || latestPayload.version !== versionOfTag(latest)) refuse(`Latest's ${envelopeName} is not ${latest}'s: its payload names the version ${JSON.stringify(latestPayload?.version)}`)
  if (latestPayload.channel !== core.payload.STABLE_CHANNEL) refuse(`Latest's ${envelopeName} names the channel ${JSON.stringify(latestPayload.channel)}, not ${core.payload.STABLE_CHANNEL}`)
  const latestAsset = Array.isArray(latestRelease.assets) ? latestRelease.assets.find((a) => isObject(a) && a.name === envelopeName) : undefined
  if (latestAsset === undefined || digestOf(latestAsset, 'Latest') !== sha256(got.bytes)) refuse(`what releases/latest/download serves is not ${latest}'s ${envelopeName} asset`)
  io.print(`${TOOL}: Latest serves its envelope: version ${latestPayload.version}, channel ${latestPayload.channel}, verified under ${sets.map((s) => s.name).join(', ')}`)

  // The release's own payload (for kit, Latest's), and every asset re-hashed from its public address.
  let payload = null
  if (options.kind !== 'diy') {
    if (latest === options.tag) payload = latestPayload
    else {
      const own = await io.fetch(`https://github.com/${REPOSITORY}/releases/download/${options.tag}/${envelopeName}`)
      if (own.status !== 200) refuse(`the release ${options.tag}'s ${envelopeName} answers HTTP ${own.status}`)
      payload = core.envelope.readJsonObject(verifiedUnderEach(core, own.bytes, sets, `${options.tag}'s ${envelopeName}`))
      if (payload === null || payload.version !== versionOfTag(options.tag)) refuse(`${options.tag}'s ${envelopeName} is not that release's`)
    }
  }
  for (const asset of release.assets) {
    const digest = digestOf(asset, options.tag)
    const got = await io.hashUrl(`https://github.com/${REPOSITORY}/releases/download/${options.tag}/${encodeURIComponent(asset.name)}`)
    if (got.status !== 200) refuse(`the published asset ${asset.name} answers HTTP ${got.status}`)
    if (got.size !== asset.size || got.sha256 !== digest) refuse(`the published asset ${asset.name} does not re-hash to GitHub's sha256 ${digest}`)
    const member = payload?.files?.find((f) => f.name === asset.name)
    if (member !== undefined && (member.size !== got.size || String(member.sha256).toLowerCase() !== got.sha256)) refuse(`the published asset ${asset.name} is not the payload's ${member.name}`)
  }
  if (payload !== null) for (const member of payload.files ?? []) if (member.role === 'app' && !release.assets.some((a) => a.name === member.name)) refuse(`the published release carries no asset named exactly ${member.name}, an app of its payload`)
  io.print(`${TOOL}: ${plural(release.assets.length, 'published asset')} re-hashed from their public addresses: each GitHub's sha256${payload === null ? '' : ", each payload member the payload's"}`)
  io.print(`${TOOL}: post-publish check passed: ${options.tag} (${options.kind})`)
}

const OPTION_KEYS = Object.freeze(['stage', 'tag', 'kind', 'checkout', 'assets', 'walkWaiver', 'confirmEngineBreak', 'throwawayKeys'])

function assertOptions(o) {
  if (!isObject(o) || !Object.keys(o).every((k) => OPTION_KEYS.includes(k) || o[k] === undefined)) throw new TypeError(`checkDraft takes ${OPTION_KEYS.join(', ')}`)
  if (o.stage !== 'pre' && o.stage !== 'post') throw new TypeError('stage is pre or post')
  if (typeof o.tag !== 'string' || o.tag === '' || !KINDS.includes(o.kind) || typeof o.checkout !== 'string') throw new TypeError('tag, kind and checkout are required')
  if (o.stage === 'pre' && o.kind !== 'diy' && typeof o.assets !== 'string') throw new TypeError('assets is required for a kit or fix pre-publish check')
  if (o.walkWaiver !== undefined && (typeof o.walkWaiver !== 'string' || o.walkWaiver.trim() === '' || /[\p{Cc}\u{2028}\u{2029}]/u.test(o.walkWaiver))) throw new TypeError('walkWaiver is one line of text')
  if (o.confirmEngineBreak !== undefined && (!Array.isArray(o.confirmEngineBreak) || !o.confirmEngineBreak.every((f) => typeof f === 'string'))) throw new TypeError('confirmEngineBreak is a list of engine families')
  if (o.throwawayKeys !== undefined && (typeof o.throwawayKeys !== 'string' || o.stage !== 'pre' || o.kind === 'diy')) throw new TypeError('throwawayKeys is a file, for a kit or fix pre-publish check only')
  if (o.stage === 'post' && (o.assets !== undefined || o.walkWaiver !== undefined || o.confirmEngineBreak !== undefined)) throw new TypeError('the post-publish check takes tag, kind and checkout only')
}

/**
 * The check, as the header says. `options`: `{ stage: 'pre'|'post', tag, kind: 'kit'|'fix'|'diy', checkout, assets?,
 * walkWaiver?, confirmEngineBreak?, throwawayKeys? }`. `io`: `{ print(line), gh(args) → { status, stdout, stderr },
 * fetch(url) → Promise<{ status, bytes }>, hashUrl(url) → Promise<{ status, size, sha256 }> }` (fetch and hashUrl
 * anonymous; the CLI's run gh and node's fetch). Resolves when approved (pre) or passed (post); throws CheckRefusal
 * (the line's text) or TrustCoreError (the loader's line).
 */
export async function checkDraft(options, io) {
  assertOptions(options)
  if (options.throwawayKeys !== undefined) io.print(BANNER)
  const core = await loadTrustCore(TOOL)
  const duties = makeWriterDuties(core)
  if (options.stage === 'pre') await checkPre(core, duties, options, io)
  else await checkPost(core, duties, options, io)
}

// ---- the command line -----------------------------------------------------------------------------------------------------

const USAGE = [
  `${TOOL}: usage: node scripts/release/check-draft.mjs pre --tag <tag> --kind kit|fix|diy --checkout <clone with every v* tag> [--assets <folder of every draft asset>] [--walk-waiver <reason>] [--confirm-engine-break <family> ...] [--throwaway-keys <keys.json>]`,
  `${TOOL}: usage: node scripts/release/check-draft.mjs post --tag <tag> --kind kit|fix|diy --checkout <clone with every v* tag>`,
  `${TOOL}: usage: node scripts/release/check-draft.mjs --help`
].join('\n')

export const HELP = `check-draft: the pre- and post-publish check of a GitHub release (docs/app-updates.md §9.3 steps 4 and 6).

  node scripts/release/check-draft.mjs pre --tag <tag> --kind kit|fix|diy --checkout <clone> [--assets <folder>]
      [--walk-waiver <reason>] [--confirm-engine-break <family> ...] [--throwaway-keys <keys.json>]
  node scripts/release/check-draft.mjs post --tag <tag> --kind kit|fix|diy --checkout <clone>

pre    before the publish click: the draft, its assets (--assets: a folder holding every asset of the draft, the
       envelope and the update files included), the envelope under every supported tag's key set, the payload, the
       floors, the engine fields, the stand-in snapshot over every update file, the RFC 3161 timestamps, the update
       walk, the link block and the make_latest decision.
post   after every publish, a DIY one included: the Latest pointer, what releases/latest/download serves, and every
       published asset re-hashed from its public address.

--kind kit       a release of the newest line, offered to every Kit (pre-release unticked, "Set as latest" ticked)
--kind fix       an older Kit line's fix release (pre-release unticked, "Set as latest" unticked)
--kind diy       a release without an envelope (pre-release ticked; never Latest)
--checkout       a git clone of the repository holding every v* tag (git fetch --tags); its HEAD's
                 scripts/release/supported-tags.json is the list of supported Kit tags
--walk-waiver    the owner's reason for a release offered to Kits without a green update-walk run on its commit;
                 printed for the release record
--confirm-engine-break <family>
                 the owner confirms a breaking release that drops (or re-keys) an engine family a release tag from
                 release 1 on names (G-35); prints a banner; once per family

--throwaway-keys <keys.json>
                 FOR THE DRY RUN ONLY: verifies the envelope under the key set of this keys.json file (a throw-away
                 key's public half) instead of any tag's, does not require the tag to be v<version>, prints a banner
                 first and last, and approves nothing for publishing. Refused when the release tag is v followed by the
                 version of apps/desktop/package.json at the checkout's HEAD. Not part of the release ritual.

gh is called to read only (gh release view, gh run list, gh api GETs, with --repo ${REPOSITORY}); the published
files are fetched anonymously from github.com. Exit codes: 0 approved or passed, 1 refused (one line), 2 usage.`

const FLAGS = Object.freeze({
  '--tag': 'tag',
  '--kind': 'kind',
  '--checkout': 'checkout',
  '--assets': 'assets',
  '--walk-waiver': 'walkWaiver',
  '--confirm-engine-break': 'confirmEngineBreak',
  '--throwaway-keys': 'throwawayKeys'
})

/** The options of `argv`, `'help'`, or null for a usage error. */
export function parseArgs(argv) {
  if (argv.length === 1 && (argv[0] === '--help' || argv[0] === '-h')) return 'help'
  const stage = argv[0]
  if (stage !== 'pre' && stage !== 'post') return null
  const options = { stage }
  const breaks = []
  for (let i = 1; i < argv.length; i += 2) {
    const key = FLAGS[argv[i]]
    const value = argv[i + 1]
    if (key === undefined || value === undefined || value === '') return null
    if (key === 'confirmEngineBreak') breaks.push(value)
    else if (Object.hasOwn(options, key)) return null
    else options[key] = value
  }
  if (breaks.length > 0) options.confirmEngineBreak = breaks
  try {
    assertOptions(options)
  } catch {
    return null
  }
  return options
}

/** The CLI's io: gh by its arguments (no shell), node's fetch with no credentials, its answers streamed. */
function cliIo() {
  const ask = async (url) => {
    const response = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(1_800_000), headers: { 'user-agent': TOOL } })
    return response
  }
  return {
    print: (line) => console.log(line),
    gh: (args) => {
      if (!isReadOnlyGh(args)) throw new Error('not a read-only gh call')
      try {
        return { status: 0, stdout: execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, timeout: 120_000, maxBuffer: 67_108_864 }), stderr: '' }
      } catch (err) {
        return { status: typeof err?.status === 'number' ? err.status : 1, stdout: String(err?.stdout ?? ''), stderr: String(err?.stderr ?? '') }
      }
    },
    fetch: async (url) => {
      const response = await ask(url)
      if (!response.ok) return { status: response.status, bytes: Buffer.alloc(0) }
      return { status: response.status, bytes: Buffer.from(await response.arrayBuffer()) }
    },
    hashUrl: async (url) => {
      const response = await ask(url)
      if (!response.ok || response.body === null) return { status: response.status, size: 0, sha256: '' }
      const hash = createHash('sha256')
      let size = 0
      for await (const chunk of response.body) {
        hash.update(chunk)
        size += chunk.length
      }
      return { status: response.status, size, sha256: hash.digest('hex') }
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
    await checkDraft(options, cliIo())
    return 0
  } catch (err) {
    if (err instanceof TrustCoreError) console.error(err.message)
    else if (err instanceof CheckRefusal) console.error(`${TOOL}: ${err.message}; ${options.stage === 'pre' ? 'not approved' : 'the post-publish check fails'}`)
    else console.error(`${TOOL}: failed (${codeOf(err)})`)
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
