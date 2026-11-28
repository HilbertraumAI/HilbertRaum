#!/usr/bin/env node
// The owner's offline signer of a release (app-update P5, T5.2; W-23, K1-K3; plan Δ-79 rows 10, 11, 21, 24, 28;
// docs/app-updates.md §2.2 custody, §2.3 the envelope's writer rows, §2.4 the payload, §2.7 the keys, §2.8 the key proof,
// §9.3 step 2). Run on the owner's computer, offline ("sign what you tested"):
//
//   node scripts/release/sign-release.mjs --checkout <the tag checkout> --artifacts <the smoke-tested apps> --apply
//     <the apply scripts> --inputs <the release's inputs file> --payload <CI's payload> --key <encrypted PKCS#8 PEM>
//     --out <new envelope file> [--running <a supported tag's version> ...] [--keys-of <an older release tag>]
//   node scripts/release/sign-release.mjs ... the same ... --add-to <the first session's envelope> --out <new file>
//   node scripts/release/sign-release.mjs --key-proof 0.0.0-keyproof.<n> --checkout <the candidate's checkout> --key
//     <encrypted PKCS#8 PEM> --out <new envelope file>
//
// The release mode, in this order (the first refusal decides; nothing is written before the last step):
// 1. the tag's keys.json, read as a file through readKeysFile (trust-core.mjs's readKeysJsonFile; record §2.7 "The
//    file readers"): one that does not read is refused with its fault, an empty key set by name;
// 2. the key file's form: an encrypted PKCS#8 PEM (`ENCRYPTED PRIVATE KEY`), never an unencrypted key (§2.2);
// 3. CI's payload, read once: the writer duties of writer-duties.mjs (payloadDuties, with the tag clone's `v*` tags for
//    the case-only twin: the three CF-52 versions, the floors as the record has them, `issued`, `summary`, `group`, a
//    duplicate key, the form, the engine fields' definition); a version of the key proof's form is refused (it is
//    signed in the key-proof mode only);
// 4. the engine entries against the tag's model-manifests/runtime-sources.yaml, read as a file through the app's own
//    validator (shared/runtime-sources.ts) and the installed `yaml` package: `engines` names exactly the families the
//    yaml declares, each with that family's pinned `version` (record §2.4 `engines`; Δ-79 row 28);
// 5. the rebuild: make-payload's makePayload from the tag checkout (a real git checkout with a clean tree: the
//    build-date step's reading, record §5.10) and the smoke-tested files, compared with CI's payload byte for byte;
//    any difference is refused with the first differing field named (`version`, `requires.win32`,
//    `files[apply.cmd].sha256`, … or the bytes' form), and only the rebuild's bytes are ever signed;
//    With --keys-of <tag> (the custody rule, the orchestrator's T5.2 ruling Q1): the signing key is looked up instead in
//    the keys.json of that older release tag, read from the clone at the tag (`git cat-file` of the tag's commit, never
//    the working tree) through readKeysFile; the tag is a `v*` tag of the clone and not the release's own (`v<version>`),
//    and its set reads and is not empty. Without it, the release's own keys.json, as Δ-79 row 24 (1) says;
// 6. with --add-to (a second offline session, the rotation rule): the existing envelope in the writer form, its payload
//    CI's byte for byte, each of its signatures verifying, alone, under the key its `keyid` names in the tag's keys.json
//    (or, with --keys-of, in the named tag's) (release 1's verifyEnvelope);
// 7. release 1's checkPayload on every system the payload declares, with the payload's own floors as the host values
//    and each running version: `min_upgrade_from` (or 0.0.0-0 without one) and every --running version (the supported
//    tags of the release's line, record §9.3 step 4; Δ-79 row 24 (2));
// 8. the key set the signing key is looked up in, printed (the tag's, or --keys-of's), the printed version, channel and
//    `min_upgrade_from`, and the typed confirmation: the version, exactly;
// 9. the passphrase, read without echo from the terminal (its bytes zeroed once the key is read; never printed, logged
//    or written), the key decrypted through node:crypto (an Ed25519 key only), and found in that key set by its public
//    half's SPKI bytes: a key that is not there is refused; the signature's `keyid` is that entry's `id` (parseKeySet's,
//    CF-46), never a hash this tool computes;
// 10. the signature (`crypto.sign(null, …)` over DSSE's PAE, envelope.ts's `pae`), the envelope in the writer form
//    (UTF-8 without a byte-order mark, standard base64 with padding, at most 4,194,304 bytes and 64 signatures), read
//    back by release 1's verifyEnvelope under that key set (its `.keys`) and by checkPayload as in 7, then written as a
//    new file (`wx`) and compared with the bytes meant.
//
// The key-proof mode (record §2.8; Δ-79 row 21) builds the proof payload itself: release 1's fixed values, the version
// 0.0.0-keyproof.<n> (n a number of 1 to 9 digits without a leading zero; any other version is refused), no member, no
// engine field (no release payload); it prints a banner, reads the candidate's version from its clean checkout, and
// signs only when release 1's checkPayload answers the proof with UPD-SAME-OR-OLDER on every system running the
// candidate's version (which a Kit reaches only after the signature verified). build-hrupdate.mjs (T5.4) packs it.
//
// What it does not check: that the files given are the ones the owner smoke-tested (it signs the hashes of the files in
// the folders it is given, as read once by the rebuild: pass the very files you tested); that the checkout is the
// tag's commit (the rebuild's byte identity ties its committer date, version, engine pins and start files to CI's
// commit; keys.json is read from the checkout as it is: clone the tag); that the key set of every supported tag
// verifies at least one signature (with or without --keys-of), the `engine_min` rule over the release tags, the
// case-only twin against the published releases and the 24-byte version warning (check-draft, T5.3, is the authority);
// that a --keys-of tag is still supported (the owner names it from the supported tags); that the computer is offline (it
// cannot tell: run it offline). The decrypted private key stays in this process's memory until it ends (node:crypto
// gives no way to wipe a KeyObject); the passphrase's bytes are zeroed after use.
//
// The confirmation and the passphrase are read from a terminal only (a pipe is refused, so neither comes from a file
// or a script). The trust core is loaded through trust-core.mjs (Node 22.18 or later; `node --no-warnings` silences the
// harmless MODULE_TYPELESS_PACKAGE_JSON warning); the engine check needs the checkout's `npm ci` (the `yaml` package).
//
// Exit codes: 0 written · 1 refused or failed (one line; nothing written) · 2 usage.

import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { KEYS_JSON, loadBuildDate, loadRuntimeSourcesReader, loadTrustCore, readKeysJsonFile, TrustCoreError } from './trust-core.mjs'
import { makeWriterDuties, readStrictJson } from './writer-duties.mjs'
import { makePayload, PayloadRefusal } from './make-payload.mjs'
import { GIT_ENV_DROPPED } from './walk-build.mjs'

const TOOL = 'sign-release'
const USAGE = [
  `${TOOL}: usage: node scripts/release/sign-release.mjs --checkout <the tag checkout> --artifacts <the smoke-tested apps> --apply <the apply scripts> --inputs <the release's inputs file> --payload <CI's payload> --key <encrypted PKCS#8 PEM> --out <new envelope file> [--add-to <the envelope to add a signature to>] [--running <a supported tag's version> ...] [--keys-of <an older release tag whose keys.json holds the signing key>]`,
  `${TOOL}: usage: node scripts/release/sign-release.mjs --key-proof 0.0.0-keyproof.<n> --checkout <the candidate's checkout> --key <encrypted PKCS#8 PEM> --out <new envelope file>`
].join('\n')

/** A key proof's version (record §2.8): 0.0.0-keyproof.<n>, n a SemVer numeric identifier of 1 to 9 digits. */
export const KEY_PROOF_VERSION = /^0\.0\.0-keyproof\.(?:0|[1-9][0-9]{0,8})$/

/** The PEM label of an encrypted PKCS#8 key (RFC 5958, RFC 7468 §11). */
const PEM_LABEL = 'ENCRYPTED PRIVATE KEY'
const PEM_FORM = new RegExp(`^-----BEGIN ${PEM_LABEL}-----\\r?\\n[A-Za-z0-9+/=\\r\\n]+-----END ${PEM_LABEL}-----\\s*$`)
/** A key file is a few hundred bytes; more is no key file. */
const KEY_FILE_MAX_BYTES = 16_384

/** The running version of the reader check when the payload names no `min_upgrade_from`: the lowest SemVer version. */
const LOWEST_VERSION = '0.0.0-0'

/** The systems release 1 knows, in its order. */
const SYSTEMS = Object.freeze(['win32', 'darwin', 'linux'])

/** The refusal named when every field's text is the rebuild's and only the bytes between them differ. */
const FORM_DIFFERENCE = "the bytes' form (key order, spacing or a key's escapes; every field's text is the rebuild's)"

const BANNER = `${TOOL}: KEY PROOF: this file proves one signing key on the release candidate (record §2.8); it installs nothing: never upload or publish it`
const BANNER_END = `${TOOL}: KEY PROOF: written; the candidate must answer it "same or older" (UPD-SAME-OR-OLDER); never upload or publish it`

/** A refusal of this tool: its message is the line's text. */
export class SignRefusal extends Error {}
function refuse(message) {
  throw new SignRefusal(message)
}

/** The thrown error's code, for a line: never its message (which may quote input). */
function codeOf(err) {
  return typeof err?.code === 'string' ? err.code : (err?.name ?? 'error')
}

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)
const own = (object, key) => (Object.hasOwn(object, key) ? object[key] : undefined)
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex')
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

/** A regular file's bytes, at most `max` (a link or a folder at the path is refused). */
function readRegular(path, what, max) {
  let stats
  try {
    stats = lstatSync(path)
  } catch (err) {
    refuse(`${what} ${path} cannot be read (${codeOf(err)})`)
  }
  if (!stats.isFile()) refuse(`${what} ${path} is not a regular file`)
  if (stats.size > max) refuse(`${what} ${path} is larger than ${max} bytes`)
  return readFileSync(path)
}

// ---- git -------------------------------------------------------------------------------------------------------------

/** git's environment: the caller's without the variables that name another repository (GIT_ENV_DROPPED), no lazy fetch. */
function gitEnv() {
  return { ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !GIT_ENV_DROPPED.includes(name.toUpperCase()))), GIT_NO_LAZY_FETCH: '1' }
}

/** A failed git call, for a line: the spawn's code, or git's exit status. */
const gitFault = (err) => (typeof err?.code === 'string' ? err.code : typeof err?.status === 'number' ? `git exit ${err.status}` : codeOf(err))

/** The release tags' versions of the checkout (`v*`, without the `v`), for the case-only twin duty (as make-payload). */
function releaseTags(checkout) {
  let out
  try {
    out = execFileSync('git', ['--no-replace-objects', '-C', checkout, 'tag', '--list', 'v*'], { encoding: 'utf8', env: gitEnv(), stdio: ['ignore', 'pipe', 'ignore'], timeout: 30_000, windowsHide: true })
  } catch (err) {
    refuse(`the checkout's release tags could not be listed (${codeOf(err)})`)
  }
  return out
    .split('\n')
    .map((line) => line.replace(/\r$/, ''))
    .filter((line) => line.startsWith('v'))
    .map((line) => line.slice(1))
}

/**
 * The key set of an older release tag of the clone (--keys-of; the orchestrator's T5.2 ruling Q1): `tagName` a `v*` tag
 * of the clone (`tags`, without their `v`) and not the release's own `v<version>`; its keys.json the bytes git holds at
 * the tag's commit (`git cat-file blob refs/tags/<tag>^{commit}:<keys.json>`: no working-tree file, no filter), read
 * through readKeysFile; refused when it does not read or is empty. `{ keys, name }`, `name` for the lines.
 */
function namedTagKeySet(core, checkout, tagName, tags, version) {
  if (!tagName.startsWith('v')) refuse(`--keys-of ${tagName} is no release tag (a v* tag of the checkout)`)
  if (tagName === `v${version}`) refuse(`--keys-of ${tagName} is the release's own tag: its keys.json is the one used without --keys-of`)
  if (!tags.includes(tagName.slice(1))) refuse(`--keys-of ${tagName} is no release tag of the checkout`)
  let bytes
  try {
    bytes = execFileSync('git', ['--no-replace-objects', '-C', checkout, 'cat-file', 'blob', `refs/tags/${tagName}^{commit}:${KEYS_JSON}`], { env: gitEnv(), stdio: ['ignore', 'pipe', 'ignore'], timeout: 30_000, windowsHide: true, maxBuffer: 1_048_576 })
  } catch (err) {
    refuse(`the keys.json of tag ${tagName} cannot be read from the checkout (${gitFault(err)})`)
  }
  const read = core.bundleCheck.readKeysFile(bytes)
  if (!read.valid) refuse(`the keys.json of tag ${tagName} does not read (${read.fault})`)
  if (read.keys.length === 0) refuse(`the keys.json of tag ${tagName} holds no key (an empty key set)`)
  return { keys: read.keys, name: `the keys.json of tag ${tagName}` }
}

// ---- the first difference ---------------------------------------------------------------------------------------------
// The two texts are JSON a writer duty read (CI's payload, an envelope's payload) and make-payload's own: no duplicate
// key, at most 64 levels. Each value is compared by its text as written, so a value that JSON reads the same but writes
// otherwise (`1.0` for `1`, an escape) is a difference of that field.

const SPACE = new Set([' ', '\t', '\n', '\r'])
function skipSpace(text, i) {
  while (i < text.length && SPACE.has(text[i])) i++
  return i
}
/** The index after the string that opens at `i`. */
function stringEnd(text, i) {
  i++
  while (text[i] !== '"') i += text[i] === '\\' ? 2 : 1
  return i + 1
}
/** The index after the value that starts at `i` (no space before it). */
function valueEnd(text, i) {
  const c = text[i]
  if (c === '"') return stringEnd(text, i)
  if (c === '{' || c === '[') {
    const close = c === '{' ? '}' : ']'
    i = skipSpace(text, i + 1)
    if (text[i] === close) return i + 1
    for (;;) {
      if (c === '{') i = skipSpace(text, skipSpace(text, stringEnd(text, i)) + 1)
      i = skipSpace(text, valueEnd(text, i))
      if (text[i] === ',') {
        i = skipSpace(text, i + 1)
        continue
      }
      return i + 1
    }
  }
  let j = i
  while (j < text.length && !SPACE.has(text[j]) && text[j] !== ',' && text[j] !== '}' && text[j] !== ']') j++
  return j
}
/** An object's members as `{ key, text }`: the key decoded, the value's text as written. */
function membersOf(text) {
  const out = []
  let i = skipSpace(text, 1)
  if (text[i] === '}') return out
  for (;;) {
    const keyEnd = stringEnd(text, i)
    const key = JSON.parse(text.slice(i, keyEnd))
    i = skipSpace(text, skipSpace(text, keyEnd) + 1)
    const end = valueEnd(text, i)
    out.push({ key, text: text.slice(i, end) })
    i = skipSpace(text, end)
    if (text[i] !== ',') return out
    i = skipSpace(text, i + 1)
  }
}
/** An array's elements' texts as written. */
function elementsOf(text) {
  const out = []
  let i = skipSpace(text, 1)
  if (text[i] === ']') return out
  for (;;) {
    const end = valueEnd(text, i)
    out.push(text.slice(i, end))
    i = skipSpace(text, end)
    if (text[i] !== ',') return out
    i = skipSpace(text, i + 1)
  }
}
const fieldName = (prefix, key) => {
  const name = /^[A-Za-z_][A-Za-z0-9_]*$/.test(key) ? key : JSON.stringify(key)
  return prefix === '' ? name : `${prefix}.${name}`
}
/** The first of the rebuild's fields, in its order, whose text `given` does not have, then `given`'s extra fields; or null. */
function objectDifference(givenText, rebuiltText, prefix, givenName) {
  const given = membersOf(givenText)
  const rebuilt = membersOf(rebuiltText)
  for (const r of rebuilt) {
    const g = given.find((m) => m.key === r.key)
    const path = fieldName(prefix, r.key)
    if (g === undefined) return `${path} (absent from ${givenName})`
    if (g.text !== r.text) return valueDifference(g.text, r.text, path, givenName)
  }
  const extra = given.find((g) => !rebuilt.some((r) => r.key === g.key))
  return extra === undefined ? null : `${fieldName(prefix, extra.key)} (not in the rebuild)`
}
function valueDifference(givenText, rebuiltText, path, givenName) {
  if (givenText[0] === '{' && rebuiltText[0] === '{') return objectDifference(givenText, rebuiltText, path, givenName) ?? `${path} (its form)`
  if (givenText[0] === '[' && rebuiltText[0] === '[') {
    const given = elementsOf(givenText)
    const rebuilt = elementsOf(rebuiltText)
    for (let i = 0; i < Math.min(given.length, rebuilt.length); i++) {
      if (given[i] === rebuilt[i]) continue
      // A files[] entry is named by the rebuild's member name; any other element by its index.
      const name = rebuilt[i][0] === '{' ? membersOf(rebuilt[i]).find((m) => m.key === 'name') : undefined
      const at = name === undefined ? `${path}[${i}]` : `${path}[${JSON.parse(name.text)}]`
      if (rebuilt[i][0] !== '{' || given[i][0] !== '{') return at
      return objectDifference(given[i], rebuilt[i], at, givenName) ?? `${at} (its form)`
    }
    if (given.length === rebuilt.length) return `${path} (its form)`
    return `${path} (${givenName} has ${given.length} ${given.length === 1 ? 'entry' : 'entries'}, the rebuild ${rebuilt.length})`
  }
  return path
}

/**
 * The first difference between a payload `given` (CI's, or an envelope's: a JSON object a writer duty read) and the
 * rebuild `rebuilt`, named as a field path (`version`, `requires.win32`, `files[apply.cmd].sha256`, `note (not in the
 * rebuild)`), or the bytes' form when every field's text is equal; null when the bytes are equal. `givenName` names
 * `given` in the answer.
 */
export function firstDifference(given, rebuilt, givenName = "CI's payload") {
  if (Buffer.from(given).equals(Buffer.from(rebuilt))) return null
  const a = Buffer.from(given).toString('utf8')
  const b = Buffer.from(rebuilt).toString('utf8')
  return objectDifference(a.slice(skipSpace(a, 0)), b.slice(skipSpace(b, 0)), '', givenName) ?? FORM_DIFFERENCE
}

// ---- the envelope -----------------------------------------------------------------------------------------------------

/**
 * The envelope's bytes in the writer form (record §2.3 "Writers: the form", "Writers: the caps and the signer"): one
 * line, `payloadType` (the release type), `payload` (standard base64 with padding, never base64url) and `signatures`
 * (`keyid`, `sig`, in the order given), UTF-8 without a byte-order mark. Refuses more than 64 signatures and more than
 * 4,194,304 bytes. `core` is the trust core (loadTrustCore's, or the same modules as a test loads them).
 */
export function envelopeBytes(core, payload, signatures) {
  const { RELEASE_PAYLOAD_TYPE, ENVELOPE_MAX_BYTES, ENVELOPE_MAX_SIGNATURES } = core.envelope
  if (signatures.length > ENVELOPE_MAX_SIGNATURES) refuse(`the envelope would carry ${signatures.length} signatures, more than ${ENVELOPE_MAX_SIGNATURES}`)
  const s = JSON.stringify
  const entries = signatures.map((entry) => `{"keyid":${s(entry.keyid)},"sig":${s(entry.sig)}}`).join(',')
  const bytes = Buffer.from(`{"payloadType":${s(RELEASE_PAYLOAD_TYPE)},"payload":${s(Buffer.from(payload).toString('base64'))},"signatures":[${entries}]}`, 'utf8')
  if (bytes.length > ENVELOPE_MAX_BYTES) refuse(`the envelope would be ${bytes.length} bytes, more than ${ENVELOPE_MAX_BYTES}`)
  return bytes
}

/** The bytes of `text` when it is standard base64 with padding, written as this tool writes it; else null. */
function canonicalBase64(text) {
  if (typeof text !== 'string' || text.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) return null
  const bytes = Buffer.from(text, 'base64')
  return bytes.toString('base64') === text ? bytes : null
}

/** An existing envelope in the writer form: `{ payload, signatures }`, or a refusal naming what is not. */
function envelopeWriterForm(core, bytes, path) {
  const bad = (reason) => refuse(`the envelope ${path} is not in the writer form: ${reason}`)
  const read = readStrictJson(bytes)
  if (!read.ok) bad(`${read.refusal.duty}: ${read.refusal.message}`)
  const e = read.value
  if (Object.keys(e).join(',') !== 'payloadType,payload,signatures') bad('its fields are not exactly payloadType, payload and signatures, in that order')
  if (e.payloadType !== core.envelope.RELEASE_PAYLOAD_TYPE) bad(`payloadType is not ${core.envelope.RELEASE_PAYLOAD_TYPE}`)
  const payload = canonicalBase64(e.payload)
  if (payload === null) bad('payload is no standard base64 with padding')
  if (!Array.isArray(e.signatures) || e.signatures.length === 0) bad('signatures is no list of at least one signature')
  const signatures = e.signatures.map((entry, i) => {
    if (!isObject(entry) || Object.keys(entry).join(',') !== 'keyid,sig') bad(`signature ${i + 1} is not exactly keyid and sig`)
    if (typeof entry.keyid !== 'string' || !/^[0-9a-f]{64}$/.test(entry.keyid)) bad(`signature ${i + 1}'s keyid is no key id (64 lower-case hex characters)`)
    if (canonicalBase64(entry.sig)?.length !== 64) bad(`signature ${i + 1}'s sig is no Ed25519 signature in standard base64 with padding`)
    return Object.freeze({ keyid: entry.keyid, sig: entry.sig })
  })
  if (new Set(signatures.map((entry) => entry.keyid)).size !== signatures.length) bad('two signatures name one key')
  return { payload, signatures }
}

/** Whether `signature` alone verifies over `payload` under `key` (one of parseKeySet's entries), by release 1's reader. */
function verifiesAlone(core, payload, signature, key, runningVersion) {
  return core.envelope.verifyEnvelope(envelopeBytes(core, payload, [signature]), [key], runningVersion).verified === true
}

// ---- the keys ---------------------------------------------------------------------------------------------------------

/** The tag's key set: readKeysFile's answer for the checkout's keys.json; refused when it does not read or is empty. */
function tagKeySet(core, checkout) {
  const file = join(checkout, ...KEYS_JSON.split('/'))
  let read
  try {
    read = readKeysJsonFile(core, file)
  } catch (err) {
    refuse(`the tag's keys.json ${file} cannot be read (${codeOf(err)})`)
  }
  if (!read.valid) refuse(`the tag's keys.json ${file} does not read (${read.fault})`)
  if (read.keys.length === 0) refuse(`the tag's keys.json ${file} holds no key (an empty key set): the key ceremony comes first`)
  return read
}

/** The key file's text, when it is an encrypted PKCS#8 PEM; never decrypted here. */
function readKeyFile(path) {
  const text = readRegular(path, 'the key file', KEY_FILE_MAX_BYTES).toString('latin1')
  if (!PEM_FORM.test(text)) refuse(`the key file ${path} is no encrypted PKCS#8 PEM (-----BEGIN ${PEM_LABEL}-----): an unencrypted key is never used`)
  return text
}

/** The Ed25519 private key of `pem`, decrypted with `passphrase` (bytes, zeroed by the caller). */
function decryptKey(pem, passphrase) {
  let key
  try {
    key = createPrivateKey({ key: pem, format: 'pem', passphrase })
  } catch (err) {
    refuse(`the key file does not decrypt with the passphrase given (${codeOf(err)})`)
  }
  if (key.asymmetricKeyType !== 'ed25519') refuse(`the key is no Ed25519 key (${key.asymmetricKeyType})`)
  return key
}

/** The entry of the key set `set` whose SPKI bytes are `privateKey`'s public half (Δ-79 row 24 (1)), and its place. */
function findKey(set, privateKey) {
  const { keys } = set
  const spki = createPublicKey(privateKey).export({ type: 'spki', format: 'der' })
  const index = keys.findIndex((entry) => entry.key.export({ type: 'spki', format: 'der' }).equals(spki))
  if (index < 0) refuse(`the key's public half ${spki.toString('base64')} is not in ${set.name} (${plural(keys.length, 'key')}): it signs nothing for this release`)
  return { entry: keys[index], index }
}

/** The release's own key set, as the lines name it. */
const OWN_SET_NAME = "the tag's keys.json"

// ---- release 1's reader -----------------------------------------------------------------------------------------------

/** checkPayload on every declared system for each running version; refused at the first answer but acceptance. */
function readerAccepts(core, duties, verified, payload, runningVersions) {
  for (const running of runningVersions) {
    const inputs = duties.payloadInputsFor(payload, running)
    if (inputs.length === 0) refuse(`the payload declares no system: no files[] app of the version ${payload.version}`)
    for (const input of inputs) {
      const checked = core.payload.checkPayload(verified, input)
      if (!checked.accepted) refuse(`release 1's reader refuses the payload on ${input.os} running ${running} (${checked.refusal.code})`)
    }
  }
}

/** The key proof's answer on every system running the candidate: UPD-SAME-OR-OLDER, else refused. */
function readerAnswersSameOrOlder(core, verified, candidate) {
  const common = { runningVersion: core.version.parseSemver(candidate), driveAppVersion: null, rootApps: [], maxVersion: null, now: 0, uiLanguage: 'en' }
  for (const os of SYSTEMS) {
    const input = os === 'linux' ? { ...common, os, osVersion: null, glibc: null } : { ...common, os, osVersion: '0', glibc: null }
    const checked = core.payload.checkPayload(verified, input)
    const code = checked.accepted ? 'accepted' : checked.refusal.code
    if (code !== 'UPD-SAME-OR-OLDER') refuse(`release 1's reader answers the key proof on ${os} running the candidate ${candidate} with ${code}, not UPD-SAME-OR-OLDER: a key proof's version is below the candidate's`)
  }
}

/** The running versions of the reader check: `min_upgrade_from` (or the lowest version) and each --running, once. */
function runningVersionsOf(core, payload, running) {
  for (const version of running) if (typeof version !== 'string' || core.version.parseSemver(version) === null) refuse(`--running ${JSON.stringify(version)} is no SemVer 2.0.0 version`)
  return [...new Set([typeof payload.min_upgrade_from === 'string' ? payload.min_upgrade_from : LOWEST_VERSION, ...running])]
}

// ---- the two modes' payloads ------------------------------------------------------------------------------------------

/** Steps 3 to 7 of the release mode: the bytes to sign (the rebuild's), with what the later steps need. */
async function prepareRelease(core, duties, options, checkout, tag, io) {
  const { foldMemberName } = core.memberName
  const yamlReader = await loadRuntimeSourcesReader(TOOL)
  const ciPath = resolve(options.payload)
  const ci = readRegular(ciPath, "CI's payload", core.envelope.ENVELOPE_MAX_BYTES)
  io.print(`${TOOL}: CI's payload ${ciPath}: ${ci.length} bytes, sha256 ${sha256(ci)}`)

  // 3. The writer duties, the case-only twin looked for among the tag clone's release tags.
  const tags = releaseTags(checkout)
  const duty = duties.payloadDuties(ci, { otherVersions: tags })
  if (duty !== null) refuse(`CI's payload breaks a writer duty: ${duty.duty}: ${duty.message}`)
  const payload = JSON.parse(ci.toString('utf8'))
  if (foldMemberName(payload.version).startsWith('0.0.0-keyproof')) refuse(`the version ${payload.version} is a key proof's: it is signed in the key-proof mode (--key-proof) only`)
  // The key set the signing key is looked up in: the release's own, or (--keys-of) an older release tag's, read at it.
  const signingSet = options.keysOf === undefined ? { keys: tag.keys, name: OWN_SET_NAME } : namedTagKeySet(core, checkout, options.keysOf, tags, payload.version)

  // 4. The engine entries against the tag's runtime-sources.yaml.
  const yamlPath = join(checkout, 'model-manifests', 'runtime-sources.yaml')
  let sources
  try {
    sources = yamlReader.validateRuntimeSources(yamlReader.parseYaml(readRegular(yamlPath, "the tag's runtime-sources.yaml", 16_777_216).toString('utf8')))
  } catch (err) {
    if (err instanceof SignRefusal) throw err
    refuse(`the tag's runtime-sources.yaml does not read as YAML (${codeOf(err)})`)
  }
  if (!sources.ok) refuse(`the tag's runtime-sources.yaml is refused by the app's validator: ${sources.errors[0] ?? 'no reason given'}`)
  const families = sources.families ?? {}
  for (const [family, version] of Object.entries(payload.engines)) {
    if (!Object.hasOwn(families, family)) refuse(`the payload's engines names ${family}, which the tag's runtime-sources.yaml does not declare`)
    if (version !== families[family].version) refuse(`the payload's engines.${family} ${version} is not the tag's runtime-sources.yaml ${family} version ${families[family].version}`)
  }
  for (const family of Object.keys(families)) {
    if (!Object.hasOwn(payload.engines, family)) refuse(`the payload's engines lacks ${family}, which the tag's runtime-sources.yaml pins at ${families[family].version}`)
  }
  io.print(`${TOOL}: engines ${Object.entries(payload.engines).map(([family, version]) => `${family} ${version}`).join(', ')}: each the tag's runtime-sources.yaml pin`)

  // 5. The rebuild from the tested files and the tag checkout, byte for byte.
  let rebuilt
  try {
    rebuilt = await makePayload({ checkout, artifacts: options.artifacts, apply: options.apply, inputs: options.inputs })
  } catch (err) {
    if (err instanceof PayloadRefusal) refuse(`the rebuild from the tested files and the tag checkout refuses: ${err.message}`)
    throw err
  }
  const difference = firstDifference(ci, rebuilt.bytes)
  if (difference !== null) refuse(`the payload rebuilt from the tested files and the tag checkout differs from CI's payload: the first difference is at ${difference}`)
  const bytes = rebuilt.bytes
  io.print(`${TOOL}: the payload rebuilt from the tested files and the tag checkout is CI's payload byte for byte; its ${plural(payload.files.length, 'member')}:`)
  for (const member of payload.files) io.print(`${TOOL}:   ${member.name}  ${member.size} bytes  sha256 ${member.sha256}`)
  for (const warning of rebuilt.warnings) io.print(`${TOOL}: warning: ${warning.message}`)

  // 6. A second session: the existing envelope over the same bytes, each of its signatures verifying alone.
  let signatures = []
  if (options.addTo !== undefined) {
    const path = resolve(options.addTo)
    const existing = envelopeWriterForm(core, readRegular(path, 'the envelope', core.envelope.ENVELOPE_MAX_BYTES), path)
    const form = readStrictJson(existing.payload)
    if (!form.ok) refuse(`the envelope's payload is not CI's payload: ${form.refusal.duty}: ${form.refusal.message}`)
    const envelopeDifference = firstDifference(existing.payload, bytes, "the envelope's payload")
    if (envelopeDifference !== null) refuse(`the envelope's payload is not CI's payload byte for byte: the first difference is at ${envelopeDifference}`)
    // Each signature's key in the release's own key set, or (--keys-of) in the named tag's.
    const holders = options.keysOf === undefined ? OWN_SET_NAME : `${OWN_SET_NAME} or ${signingSet.name}`
    for (const [i, signature] of existing.signatures.entries()) {
      const byId = (entry) => entry.id === signature.keyid
      const key = tag.keys.find(byId) ?? (options.keysOf === undefined ? undefined : signingSet.keys.find(byId))
      if (key === undefined) {
        refuse(options.keysOf === undefined
          ? `the envelope's signature ${i + 1} names the key ${signature.keyid}, which the tag's keys.json does not hold`
          : `the envelope's signature ${i + 1} names the key ${signature.keyid}, which neither the tag's keys.json nor ${signingSet.name} holds`)
      }
      if (!verifiesAlone(core, bytes, signature, key, payload.version)) refuse(`the envelope's signature ${i + 1} (key ${signature.keyid}) does not verify over this payload`)
    }
    signatures = existing.signatures
    io.print(`${TOOL}: the envelope ${path} carries ${plural(signatures.length, 'signature')}, each verified under its key of ${holders}: ${signatures.map((entry) => entry.keyid).join(', ')}`)
  }

  // 7. Release 1's reader on every declared system, for each running version.
  const runningVersions = runningVersionsOf(core, payload, options.running ?? [])
  readerAccepts(core, duties, { verified: true, payload: bytes }, payload, runningVersions)
  io.print(`${TOOL}: release 1's reader accepts the payload on ${duties.payloadInputsFor(payload, runningVersions[0]).map((input) => input.os).join(', ')} running ${runningVersions.join(', ')}`)
  io.print(`${TOOL}: the signing key is looked up in ${signingSet.name} (${plural(signingSet.keys.length, 'key')})${options.keysOf === undefined ? '' : ", not the release's own (--keys-of)"}`)
  io.print(`${TOOL}: version ${payload.version}, channel ${payload.channel}, min_upgrade_from ${payload.min_upgrade_from ?? 'none'}`)
  return { bytes, payload, version: payload.version, signatures, runningVersions, proof: null, signingSet }
}

/** The key-proof mode's payload: built here, for the candidate of the checkout. */
async function prepareKeyProof(core, duties, options, checkout, io) {
  const version = options.keyProof
  if (typeof version !== 'string' || !KEY_PROOF_VERSION.test(version)) refuse(`a key proof's version is 0.0.0-keyproof.<n> (n a number of 1 to 9 digits without a leading zero), never ${JSON.stringify(version)}`)
  const { commitDate } = await loadBuildDate(TOOL)
  if (commitDate(join(checkout, 'apps', 'desktop')) === null) refuse(`the candidate's checkout ${checkout} is no clean git checkout of this repository at a commit (record §5.10)`)
  const app = readStrictJson(readRegular(join(checkout, 'apps', 'desktop', 'package.json'), "the candidate's app package file", 1_048_576))
  if (!app.ok) refuse(`the candidate's apps/desktop/package.json: ${app.refusal.duty}: ${app.refusal.message}`)
  const candidate = own(app.value, 'version')
  const candidateDuty = duties.versionDuty(candidate)
  if (candidateDuty !== null) refuse(`the candidate's version: ${candidateDuty.duty}: ${candidateDuty.message}`)
  const { PAYLOAD_FORMAT, PAYLOAD_PRODUCT, RELEASE_KIND, STABLE_CHANNEL } = core.payload
  const bytes = Buffer.from(JSON.stringify({ format: PAYLOAD_FORMAT, product: PAYLOAD_PRODUCT, kind: RELEASE_KIND, channel: STABLE_CHANNEL, version, files: [] }), 'utf8')
  // The duties a key proof keeps (no release payload: no `issued`, no engine fields).
  const proofDuty = duties.fixedValuesDuty(JSON.parse(bytes.toString('utf8'))) ?? duties.versionDuty(version) ?? duties.filesDuty([])
  if (proofDuty !== null) refuse(`the key proof's payload breaks a writer duty: ${proofDuty.duty}: ${proofDuty.message}`)
  readerAnswersSameOrOlder(core, { verified: true, payload: bytes }, candidate)
  io.print(`${TOOL}: key proof ${version} for the candidate ${candidate}: release 1's reader answers UPD-SAME-OR-OLDER on ${SYSTEMS.join(', ')}`)
  return { bytes, payload: null, version, signatures: [], runningVersions: [candidate], proof: candidate, signingSet: null }
}

// ---- the signer -------------------------------------------------------------------------------------------------------

const RELEASE_OPTIONS = Object.freeze(['checkout', 'artifacts', 'apply', 'inputs', 'payload', 'key', 'out'])
const RELEASE_OPTIONAL = Object.freeze(['addTo', 'running', 'keysOf'])
const PROOF_OPTIONS = Object.freeze(['keyProof', 'checkout', 'key', 'out'])

function assertOptions(options) {
  const given = Object.keys(options).filter((key) => options[key] !== undefined)
  const proof = options.keyProof !== undefined
  const required = proof ? PROOF_OPTIONS : RELEASE_OPTIONS
  const allowed = proof ? PROOF_OPTIONS : [...RELEASE_OPTIONS, ...RELEASE_OPTIONAL]
  if (!required.every((key) => typeof options[key] === 'string') || !given.every((key) => allowed.includes(key))) {
    throw new TypeError(`signRelease takes ${required.join(', ')}${proof ? '' : ` (and ${RELEASE_OPTIONAL.join(', ')})`}`)
  }
  if (options.running !== undefined && !Array.isArray(options.running)) throw new TypeError('running is a list of versions')
  if (options.keysOf !== undefined && typeof options.keysOf !== 'string') throw new TypeError('keysOf is a tag name')
}

/**
 * Signs a release (or, with `keyProof`, the key proof) as the header says, and writes the envelope to `options.out`, a
 * new file. `options`: `{ checkout, artifacts, apply, inputs, payload, key, out, addTo?, running?, keysOf? }` or `{ keyProof,
 * checkout, key, out }`. `io`: `{ print(line), confirm(prompt) → the text typed, passphrase(prompt) → its bytes (a
 * Buffer, zeroed here after use) }`; the CLI's reads a terminal only. Returns `{ out, bytes, keyid, signatures }`;
 * throws SignRefusal (the line's text) or TrustCoreError (the loader's line), with nothing written.
 */
export async function signRelease(options, io) {
  assertOptions(options)
  const proof = options.keyProof !== undefined
  if (proof) io.print(BANNER)
  const core = await loadTrustCore(TOOL)
  const duties = makeWriterDuties(core)
  const checkout = resolve(options.checkout)
  const out = resolve(options.out)
  if (existsSync(out)) refuse(`the out file ${out} exists already`)

  // 1, 2. The tag's key set and the key file's form, before any other work.
  const tag = tagKeySet(core, checkout)
  io.print(`${TOOL}: the tag's keys.json holds ${plural(tag.keys.length, 'key')}`)
  const keyPath = resolve(options.key)
  const pem = readKeyFile(keyPath)

  const prepared = proof ? await prepareKeyProof(core, duties, options, checkout, io) : await prepareRelease(core, duties, options, checkout, tag, io)

  // 8. The typed confirmation, before the key is decrypted.
  const typed = await io.confirm(`${TOOL}: type the version ${prepared.version} to sign it: `)
  if (typed !== prepared.version) refuse(`not confirmed: the text typed is not the version ${prepared.version}`)

  // 9. The passphrase and the key.
  const passphrase = await io.passphrase(`${TOOL}: the passphrase of ${keyPath}: `)
  if (!Buffer.isBuffer(passphrase)) throw new TypeError('the passphrase is handed as bytes (a Buffer)')
  let privateKey
  try {
    privateKey = decryptKey(pem, passphrase)
  } finally {
    passphrase.fill(0)
  }
  // The release's own key set, or (release mode, --keys-of) the named older tag's: the lookup, the keyid, the read-back.
  const signingSet = prepared.signingSet ?? { keys: tag.keys, name: OWN_SET_NAME }
  const { entry, index } = findKey(signingSet, privateKey)
  if (prepared.signatures.some((signature) => signature.keyid === entry.id)) refuse(`the envelope already carries a signature of key ${entry.id}`)

  // 10. The signature, the envelope, release 1's reader over it, then the file.
  const signature = Object.freeze({ keyid: entry.id, sig: sign(null, core.envelope.pae(core.envelope.RELEASE_PAYLOAD_TYPE, prepared.bytes), privateKey).toString('base64') })
  const signatures = [...prepared.signatures, signature]
  const bytes = envelopeBytes(core, prepared.bytes, signatures)
  if (!verifiesAlone(core, prepared.bytes, signature, entry, prepared.version)) refuse('the new signature does not verify under its own key')
  for (const running of prepared.runningVersions) {
    const verified = core.envelope.verifyEnvelope(bytes, signingSet.keys, running)
    if (!verified.verified || !verified.payload.equals(prepared.bytes)) refuse(`release 1's reader does not verify the envelope under ${signingSet.name} (${verified.verified ? 'another payload' : verified.refusal.code})`)
    if (proof) readerAnswersSameOrOlder(core, verified, prepared.proof)
    else readerAccepts(core, duties, verified, prepared.payload, [running])
  }
  try {
    writeFileSync(out, bytes, { flag: 'wx' })
  } catch (err) {
    refuse(err?.code === 'EEXIST' ? `the out file ${out} exists already` : `the out file ${out} could not be written (${codeOf(err)})`)
  }
  if (!readFileSync(out).equals(bytes)) {
    unlinkSync(out) // this tool's own new file: what it holds is not what was meant
    refuse(`the out file ${out} does not hold the bytes written`)
  }
  io.print(`${TOOL}: signed with the key ${entry.id} (${signingSet.name}, key ${index + 1} of ${signingSet.keys.length})`)
  io.print(`${TOOL}: wrote ${out}: ${bytes.length} bytes, ${plural(signatures.length, 'signature')}, sha256 ${sha256(bytes)}; release 1's reader verifies it under ${signingSet.name}`)
  if (proof) io.print(BANNER_END)
  return Object.freeze({ out, bytes, keyid: entry.id, signatures: signatures.length })
}

// ---- the terminal -----------------------------------------------------------------------------------------------------

/** The longest text read (a passphrase or the typed version). */
const TERMINAL_MAX_BYTES = 1024

/**
 * One line typed at a terminal, as bytes: `input` in raw mode, so nothing is echoed unless `echo` (the confirmation);
 * Enter ends it, Backspace removes the last character, an escape sequence (an arrow key) is dropped, another control
 * character is ignored, Ctrl-C or Ctrl-D cancels. `what` names the line in a refusal. A stream that is no terminal is
 * refused before anything is read. The read text is copied out and the working buffer zeroed.
 */
export function readFromTerminal(input, output, prompt, { echo, what }) {
  return new Promise((resolveRead, rejectRead) => {
    if (input?.isTTY !== true || typeof input.setRawMode !== 'function') {
      rejectRead(new SignRefusal(`${what} is read from a terminal only (standard input is no terminal)`))
      return
    }
    const buffer = Buffer.alloc(TERMINAL_MAX_BYTES)
    let length = 0
    let escape = 0 // 1: after ESC; 2: inside a CSI or SS3 sequence
    let done = false
    const finish = (error) => {
      done = true
      input.removeListener('data', onData)
      input.removeListener('end', onEnd)
      input.setRawMode(false)
      input.pause()
      output.write('\n')
      const typed = error === null ? Buffer.from(buffer.subarray(0, length)) : null
      buffer.fill(0)
      if (error === null) resolveRead(typed)
      else rejectRead(error)
    }
    const onEnd = () => finish(new SignRefusal(`${what} was not typed (the terminal's input ended)`))
    const onData = (chunk) => {
      for (const b of typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk) {
        if (done) return
        if (escape === 1) {
          escape = b === 0x5b || b === 0x4f ? 2 : 0
          continue
        }
        if (escape === 2) {
          if (b >= 0x40 && b <= 0x7e) escape = 0
          continue
        }
        if (b === 0x0d || b === 0x0a) finish(null)
        else if (b === 0x03 || b === 0x04) finish(new SignRefusal(`${what} was cancelled at the terminal`))
        else if (b === 0x1b) escape = 1
        else if (b === 0x08 || b === 0x7f) {
          if (length === 0) continue
          do length--
          while (length > 0 && (buffer[length] & 0xc0) === 0x80)
          buffer.fill(0, length)
          if (echo) output.write('\b \b')
        } else if (b >= 0x20) {
          if (length === TERMINAL_MAX_BYTES) finish(new SignRefusal(`${what} is longer than ${TERMINAL_MAX_BYTES} bytes`))
          else {
            buffer[length++] = b
            if (echo) output.write(Buffer.from([b]))
          }
        }
      }
    }
    output.write(prompt)
    input.setRawMode(true)
    input.on('data', onData)
    input.once('end', onEnd)
    input.resume()
  })
}

/** The CLI's io: lines on stdout; the prompts on stderr; the confirmation echoed, the passphrase not, both from stdin's terminal. */
function terminalIo() {
  return {
    print: (line) => void process.stdout.write(`${line}\n`),
    confirm: async (prompt) => (await readFromTerminal(process.stdin, process.stderr, prompt, { echo: true, what: 'the confirmation' })).toString('utf8'),
    passphrase: (prompt) => readFromTerminal(process.stdin, process.stderr, prompt, { echo: false, what: 'the passphrase' })
  }
}

// ---- the command line -------------------------------------------------------------------------------------------------

const FLAGS = Object.freeze({
  '--checkout': 'checkout',
  '--artifacts': 'artifacts',
  '--apply': 'apply',
  '--inputs': 'inputs',
  '--payload': 'payload',
  '--key': 'key',
  '--out': 'out',
  '--add-to': 'addTo',
  '--running': 'running',
  '--key-proof': 'keyProof',
  '--keys-of': 'keysOf'
})

/** The options of `argv`, or null for a usage error (an unknown flag, one without its value, one given twice, a flag the mode does not take, a missing one). */
function parseArgs(argv) {
  const args = {}
  const running = []
  for (let i = 0; i < argv.length; i += 2) {
    const key = FLAGS[argv[i]]
    const value = argv[i + 1]
    if (key === undefined || value === undefined || value === '') return null
    if (key === 'running') running.push(value)
    else if (Object.hasOwn(args, key)) return null
    else args[key] = value
  }
  if (running.length > 0) args.running = running
  const proof = Object.hasOwn(args, 'keyProof')
  const required = proof ? PROOF_OPTIONS : RELEASE_OPTIONS
  const allowed = proof ? PROOF_OPTIONS : [...RELEASE_OPTIONS, ...RELEASE_OPTIONAL]
  const given = Object.keys(args)
  return required.every((key) => given.includes(key)) && given.every((key) => allowed.includes(key)) ? args : null
}

async function main(argv) {
  const args = parseArgs(argv)
  if (args === null) {
    console.error(USAGE)
    return 2
  }
  try {
    await signRelease(args, terminalIo())
    return 0
  } catch (err) {
    if (err instanceof TrustCoreError) console.error(err.message)
    else if (err instanceof SignRefusal) console.error(`${TOOL}: ${err.message}; nothing written`)
    else console.error(`${TOOL}: failed (${codeOf(err)}); nothing written`)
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
