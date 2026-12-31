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
// The CLI first refuses to run when NODE_OPTIONS, NODE_PATH, NODE_COMPILE_CACHE, OPENSSL_CONF or OPENSSL_MODULES is set
// (and not empty) or node was started with any option but --no-warnings and --experimental-strip-types (each can bring
// other code or other answers into the process that holds the passphrase and the key; T5.2 review m-5, ruling F6;
// re-check N-4), then reads its arguments, then holds the terminal in raw mode from there to its end (below). That check
// runs once the program's modules are loaded: it stops a setting left in the shell by mistake, and it cannot see what a
// module loaded before it did (a limit; record §9.3 step 2: start it with a plain `node` from a clean shell).
//
// The release mode, in this order (the first refusal decides; nothing is written before the last step):
// 1. the key file's form: an encrypted PKCS#8 PEM (`ENCRYPTED PRIVATE KEY`), never an unencrypted key (§2.2), whose
//    encryption, read from the file's DER, is PBES2 with PBKDF2 and AES-256 in CBC or GCM mode; PBKDF2's PRF HMAC-SHA-256,
//    -384 or -512 (an absent PRF means HMAC-SHA-1: refused), its iteration count a positive INTEGER of at most 4 bytes
//    from 2,048 (Node's own export's count) to 2,147,483,647, so no reader takes another count from it (record §2.2;
//    T5.2 review m-2, ruling F3; re-check N-2, N-6);
// 2. CI's payload, read once; the checkout holds no entry whose change git is told to hide (`git ls-files -v`: an
//    assume-unchanged or skip-worktree entry; the rebuild and the engine check read the start files, the app's package
//    file and runtime-sources.yaml from the working tree; T5.2 fix round 1, S1); the writer duties of writer-duties.mjs
//    (payloadDuties, with the tag clone's `v*` tags for the case-only twin: the three CF-52 versions, the floors as the
//    record has them, `issued`, `summary`, `group`, a duplicate key, the form, the engine fields' definition); a version
//    of the key proof's form is refused (it is signed in the key-proof mode only). The release tags are read with `git
//    for-each-ref --format=%(refname) refs/tags/` (plumbing: no column or other display setting of the clone reshapes
//    it; T5.2 review m-1, ruling F2); a tag whose name does not start with `v` is no release tag. With --keys-of <tag>
//    (the custody rule, the orchestrator's T5.2 ruling Q1): the signing key is looked up instead in the keys.json of that
//    older release tag, read from the clone at the tag's commit (the tag resolved once to its commit id, the blob read at
//    that id: `git cat-file`, never the working tree) through readKeysFile; the tag is a `v*` tag of the clone and not the
//    release's own (`v<version>`), and its set reads and is not empty. Without it, the release's own keys.json (step 5),
//    as Δ-79 row 24 (1) says;
// 3. the engine entries against the tag's model-manifests/runtime-sources.yaml, read as a file through the app's own
//    validator (shared/runtime-sources.ts) and the installed `yaml` package: `engines` names exactly the families the
//    yaml declares, each with that family's pinned `version` (record §2.4 `engines`; Δ-79 row 28);
// 4. the rebuild: make-payload's makePayload from the tag checkout (a real git checkout with a clean tree: the
//    build-date step's reading, record §5.10) and the smoke-tested files, compared with CI's payload byte for byte;
//    any difference is refused with the first differing field named (`version`, `requires.win32`,
//    `files[apply.cmd].sha256`, … or the bytes' form), and only the rebuild's bytes are ever signed;
// 5. the release's own tag and key set (record §9.3 step 2; T5.2 review M-1, ruling F1): the clone holds the tag
//    `refs/tags/v<version>`, resolved once to its commit id (`git rev-parse --verify refs/tags/v<version>^{commit}`) and
//    used by that id from then on (T5.2 re-check N-5): HEAD is that commit, and the release's key set is the keys.json
//    blob git holds at it, read through readKeysFile, never the working tree's file; one that does not read is refused
//    with its fault, an empty key set by name (record §2.7 "The file readers");
// 6. with --add-to (a second offline session, the rotation rule): the existing envelope in the writer form, its payload
//    CI's byte for byte, each of its signatures verifying, alone, under the key its `keyid` names in the tag's keys.json
//    (or, with --keys-of, in the named tag's) (release 1's verifyEnvelope);
// 7. release 1's checkPayload on every system the payload declares, with the payload's own floors as the host values
//    and each running version: `min_upgrade_from` (or 0.0.0-0 without one) and every --running version (the supported
//    tags of the release's line, record §9.3 step 4; Δ-79 row 24 (2));
// 8. the key set the signing key is looked up in, printed (the tag's, or --keys-of's), the printed version, channel,
//    `min_upgrade_from`, `requires`, `engine_min`, the summary's codes and its `en` text (T5.2 review m-4, ruling F5),
//    and the typed confirmation: the version, exactly;
// 9. the passphrase, read without echo from the terminal (an empty one refused, ruling F3; its bytes zeroed once the key
//    is read; never printed, logged or written), the key decrypted through node:crypto (an Ed25519 key only), and found
//    in that key set by its public half's SPKI bytes: a key that is not there is refused; the signature's `keyid` is
//    that entry's `id` (parseKeySet's, CF-46), never a hash this tool computes;
// 10. the signature (`crypto.sign(null, …)` over DSSE's PAE, envelope.ts's `pae`), the envelope in the writer form
//    (UTF-8 without a byte-order mark, standard base64 with padding, at most 4,194,304 bytes and 64 signatures), read
//    back by release 1's verifyEnvelope under that key set (its `.keys`) and by checkPayload as in 7, then written as a
//    new file (`wx`) and compared with the bytes meant.
//
// The key-proof mode (record §2.8; Δ-79 row 21) builds the proof payload itself: release 1's fixed values, the version
// 0.0.0-keyproof.<n> (n a number of 1 to 9 digits without a leading zero; any other version is refused), no member, no
// engine field (no release payload); it prints a banner, refuses a checkout with an entry whose change git is told to
// hide (as step 2), requires the candidate's HEAD to be the commit of exactly one `v*` tag of the clone (two or more:
// refused as ambiguous; T5.2 re-check N-3), prints that tag before the confirmation and reads its keys.json from git as
// step 5 does (ruling F1), reads the candidate's version from its clean checkout, and signs only when release 1's
// checkPayload answers the proof with UPD-SAME-OR-OLDER on every system running the candidate's version (which a Kit
// reaches only after the signature verified). build-hrupdate.mjs --key-proof (T5.4; T5.7 M-1) packs it: one file of
// member 0 alone, read back through release 1's reader, which must answer the same.
//
// What it does not check: that the files given are the ones the owner smoke-tested (it signs the hashes of the files in
// the folders it is given, as read once by the rebuild: pass the very files you tested); that the release tag is the one
// published (a tag of the clone; check-draft compares the published releases); untracked files of the checkout (as the
// build-date step does not); that the key set of every supported tag verifies at least one signature (with or without
// --keys-of), the `engine_min` rule over the release tags, the case-only twin against the published releases and the
// 24-byte version warning (check-draft, T5.3, is the authority); that a --keys-of tag is still supported (the owner names
// it from the supported tags); that the computer is offline (it cannot tell: run it offline); what code the tree it runs
// from holds (run it from the tag's own checkout); which `git` it runs (the first on PATH) and that git's own settings.
// The decrypted private key stays in this process's memory until it ends (node:crypto gives no way to wipe a
// KeyObject); the copies of the passphrase this tool holds (each chunk the terminal delivered, the line's working buffer,
// the bytes handed on) are zeroed after use, OpenSSL's own copy is outside its reach.
//
// The confirmation and the passphrase are read from a terminal only (a pipe is refused, so neither comes from a file
// or a script). The CLI sets the terminal to raw mode (no echo) when it starts, before any prompt, and reads it from then
// on. A terminal's keys reach the program only when its event loop turns, which none of the checks does (git and the
// hashing run synchronously), so keys typed while the checks run arrive only once the tool waits for input. Before each
// prompt the reader therefore lets the event loop deliver what waits, until no key has arrived for a quiet time
// (TERMINAL_QUIET_MS, counted as two quiet halves in a row, so that a pause of the program itself right after it began
// to wait cannot end the wait before it has looked for input: T5.2 re-check 2, m-1), and discards it; only then does it
// print the prompt and take keys: input typed before a prompt is printed is never taken as an answer (T5.2 review m-3,
// ruling F4; re-check N-1). An escape sequence begun before a prompt (an Esc pressed while the checks ran) is not carried
// into it (re-check 2, m-2). Ctrl-C, whenever the tool reads it, ends the tool, also when it arrives together with the
// Enter that ends the passphrase (re-check 2, m-3): every buffer the reader holds zeroed and the terminal restored first,
// then one fixed line and exit 130 (the orchestrator's ruling Q3). The limits of these rules (re-check 2):
// - "before a prompt is printed" is the program's moment, not the owner's. The prompt follows the quiet time after the
//   checks end, and a key that arrives after it is an answer though no person can have read the prompt yet; to be taken
//   as the confirmation, the whole version and its Enter must arrive after the prompt (text begun earlier loses its head
//   and is refused). Keys that reach the program more than the quiet time after they were typed (a remote terminal that
//   holds them back) cannot be told from keys typed later.
// - Ctrl-C acts only where the tool reads. During the checks it acts once they end (exit 130 before any prompt; a check
//   that refuses first wins, exit 1). After the passphrase's Enter the tool reads nothing more: a Ctrl-C typed after it
//   does not stop the signature or the file.
// - The passphrase prompt comes a quiet time or more after the confirmation's Enter. Keys typed in that gap are dropped,
//   so a passphrase begun at once is read as wrong ("does not decrypt"), never as a shorter right one.
// The trust core is loaded through trust-core.mjs (Node 22.18 or later; `node
// --no-warnings` silences the harmless MODULE_TYPELESS_PACKAGE_JSON warning); the engine check needs the checkout's `npm
// ci` (the `yaml` package).
//
// Exit codes: 0 written · 1 refused or failed (one line; nothing written) · 2 usage · 130 Ctrl-C (one line; nothing
// written).

import { createHash, createPrivateKey, createPublicKey, sign } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync, lstatSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { KEYS_JSON, loadBuildDate, loadRuntimeSourcesReader, loadTrustCore, TrustCoreError } from './trust-core.mjs'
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

/**
 * A key proof's payload (record §2.8), the one form this tool signs and build-hrupdate.mjs --key-proof packs (T5.7 M-1):
 * release 1's fixed values, the version, no member (`files: []`); no `issued`, no engine field (no release payload).
 */
export function keyProofPayload(core, version) {
  const { PAYLOAD_FORMAT, PAYLOAD_PRODUCT, RELEASE_KIND, STABLE_CHANNEL } = core.payload
  return Buffer.from(JSON.stringify({ format: PAYLOAD_FORMAT, product: PAYLOAD_PRODUCT, kind: RELEASE_KIND, channel: STABLE_CHANNEL, version, files: [] }), 'utf8')
}

/**
 * The host a key proof is checked on (record §2.8), one input per system release 1 knows, running the candidate: no drive
 * version, no root app, no clock (the proof has no `issued`), and no OS value a floor could hold (the proof names none).
 * The signer's checkPayload and build-hrupdate.mjs --key-proof's read-back both run on these (T5.7 M-1).
 */
export function keyProofInputs(core, candidate) {
  const common = { runningVersion: core.version.parseSemver(candidate), driveAppVersion: null, rootApps: [], maxVersion: null, now: 0, uiLanguage: 'en' }
  return SYSTEMS.map((os) => (os === 'linux' ? { ...common, os, osVersion: null, glibc: null } : { ...common, os, osVersion: '0', glibc: null }))
}

/** The PEM label of an encrypted PKCS#8 key (RFC 5958, RFC 7468 §11). */
const PEM_LABEL = 'ENCRYPTED PRIVATE KEY'
const PEM_FORM = new RegExp(`^-----BEGIN ${PEM_LABEL}-----\\r?\\n[A-Za-z0-9+/=\\r\\n]+-----END ${PEM_LABEL}-----\\s*$`)
/** A key file is a few hundred bytes; more is no key file. */
const KEY_FILE_MAX_BYTES = 16_384
/**
 * The encryption a key file must use (record §2.2; T5.2 review m-2, ruling F3; re-check N-6), as DER object
 * identifiers: PBES2 (RFC 8018 1.2.840.113549.1.5.13) with PBKDF2 (1.2.840.113549.1.5.12), whose PRF is HMAC-SHA-256,
 * -384 or -512 (1.2.840.113549.2.9, .10, .11), and AES-256-CBC (2.16.840.1.101.3.4.1.42) or AES-256-GCM
 * (2.16.840.1.101.3.4.1.46).
 */
const PBES2_OID = '2a864886f70d01050d'
const PBKDF2_OID = '2a864886f70d01050c'
const PRF_OIDS = Object.freeze(['2a864886f70d0209', '2a864886f70d020a', '2a864886f70d020b'])
const AES_256_OIDS = Object.freeze(['60864801650304012a', '60864801650304012e'])
/** The fewest PBKDF2 iterations a key file may use: Node's own export's count (the ceremony may choose more). */
const KEY_FILE_MIN_ITERATIONS = 2048n
/** The most: a positive INTEGER of at most 4 bytes, which every reader takes whole (T5.2 re-check N-2). */
const KEY_FILE_MAX_ITERATIONS = 2_147_483_647n
const KEY_FILE_RULE = `PBES2, PBKDF2 with HMAC-SHA-256, -384 or -512 and ${KEY_FILE_MIN_ITERATIONS} to ${KEY_FILE_MAX_ITERATIONS} iterations, AES-256`

/** The only node options the CLI runs with (T5.2 review m-5, ruling F6). */
const ALLOWED_NODE_OPTIONS = Object.freeze(['--no-warnings', '--experimental-strip-types'])
/**
 * The start settings under which the CLI refuses to run when set and not empty (ruling F6; T5.2 re-check N-4, record
 * §9.3 step 2): each can bring other code or other answers into the process.
 */
const REFUSED_START_SETTINGS = Object.freeze(['NODE_OPTIONS', 'NODE_PATH', 'NODE_COMPILE_CACHE', 'OPENSSL_CONF', 'OPENSSL_MODULES'])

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

/**
 * One git call in `checkout`: git run by its arguments (no shell), with --no-replace-objects (a replace ref never changes
 * what is read), gitEnv(), a time limit and no input; its standard output as bytes. Throws what execFileSync throws.
 */
function git(checkout, args, maxBuffer = 1_048_576) {
  return execFileSync('git', ['--no-replace-objects', '-C', checkout, ...args], { env: gitEnv(), stdio: ['ignore', 'pipe', 'ignore'], timeout: 30_000, windowsHide: true, maxBuffer })
}

/** The release tags among the lines of `git for-each-ref --format=%(refname) refs/tags/`: each `v*` tag's name. */
function releaseTagNames(out) {
  return out
    .toString('utf8')
    .split('\n')
    .map((line) => line.replace(/\r$/, ''))
    .filter((line) => line.startsWith('refs/tags/v'))
    .map((line) => line.slice('refs/tags/'.length))
}

/**
 * The release tags' versions of the checkout (`v*`, without the `v`), for the case-only twin duty and the tag checks:
 * `git for-each-ref --format=%(refname) refs/tags/`, plumbing, so no column or other display setting of the clone
 * reshapes the list (T5.2 review m-1, ruling F2; make-payload reads them the same way).
 */
export function releaseTags(checkout) {
  let out
  try {
    out = git(checkout, ['for-each-ref', '--format=%(refname)', 'refs/tags/'], 16_777_216)
  } catch (err) {
    refuse(`the checkout's release tags could not be listed (${codeOf(err)})`)
  }
  return releaseTagNames(out).map((name) => name.slice(1))
}

/** The commit `rev` names in the checkout (`git rev-parse --verify <rev>^{commit}`); refused, as `what`, when git names none. */
function commitOf(checkout, rev, what) {
  try {
    return git(checkout, ['rev-parse', '--verify', `${rev}^{commit}`]).toString('utf8').trim()
  } catch (err) {
    refuse(`${what} names no commit of the checkout (${gitFault(err)})`)
  }
}

/**
 * Refuses a checkout in which git is told to hide a change: an entry `git ls-files -v` tags with a lower-case letter
 * (assume-unchanged) or `S` (skip-worktree). git status shows no such change, while the rebuild, the engine check and the
 * key proof read files of the working tree (T5.2 fix round 1, S1; record §9.3 step 2; make-payload refuses the same).
 */
function refuseHiddenEntries(checkout) {
  let out
  try {
    out = git(checkout, ['ls-files', '-v', '-z'], 16_777_216)
  } catch (err) {
    refuse(`the checkout's files could not be listed (${gitFault(err)})`)
  }
  if (out.toString('latin1').split('\0').some((entry) => /^(?:[a-z]|S) /.test(entry))) {
    refuse(`the checkout ${checkout} holds an assume-unchanged or skip-worktree entry (git ls-files -v), which hides a change from git: use a fresh clone`)
  }
}

/**
 * readKeysFile's answer for the keys.json blob git holds at the commit `commit` (a commit id, the release tag's as
 * resolved once: `git cat-file blob <id>:<keys.json>`, never the working tree's file, no filter; T5.2 re-check N-5);
 * refused, as `name`, when git cannot read it, when it does not read, or when it is empty. `{ keys, name }`, `name` for
 * the lines. `empty` is the refusal's text after "holds no key".
 */
function keySetAt(core, checkout, commit, name, empty) {
  let bytes
  try {
    bytes = git(checkout, ['cat-file', 'blob', `${commit}:${KEYS_JSON}`])
  } catch (err) {
    refuse(`${name} cannot be read from the checkout (${gitFault(err)})`)
  }
  const read = core.bundleCheck.readKeysFile(bytes)
  if (!read.valid) refuse(`${name} does not read (${read.fault})`)
  if (read.keys.length === 0) refuse(`${name} holds no key ${empty}`)
  return { keys: read.keys, name }
}

/**
 * The release's own key set (record §9.3 step 2; T5.2 review M-1, ruling F1): the clone holds the release tag `tagName`
 * (`tags`, the release tags' versions), resolved once to its commit id (`refs/tags/` only, so no other ref of the same
 * short name answers) and used by that id from then on (T5.2 re-check N-5); HEAD (`headId`, a commit id, or HEAD
 * resolved here) is that commit, and the set is keySetAt's at it. `{ keys, name, head }`.
 */
function ownTagKeySet(core, checkout, tagName, tags, headId = null) {
  if (!tags.includes(tagName.slice(1))) refuse(`the checkout holds no release tag ${tagName}: sign in a clone of the release's tag`)
  const head = headId ?? commitOf(checkout, 'HEAD', "the checkout's HEAD")
  const tagged = commitOf(checkout, `refs/tags/${tagName}`, `the tag ${tagName}`)
  if (head !== tagged) refuse(`the checkout's HEAD ${head} is not the commit ${tagged} of the release's tag ${tagName}: check out the tag`)
  const set = keySetAt(core, checkout, tagged, `${OWN_SET_NAME} at ${tagName}`, '(an empty key set): the key ceremony comes first')
  return { keys: set.keys, name: OWN_SET_NAME, head }
}

/**
 * The key set of an older release tag of the clone (--keys-of; the orchestrator's T5.2 ruling Q1): `tagName` a `v*` tag
 * of the clone (`tags`, without their `v`) and not the release's own `v<version>`, resolved once to its commit id
 * (`refs/tags/` only); its keys.json keySetAt's at that id (T5.2 re-check N-5). `{ keys, name }`, `name` for the lines.
 * build-hrupdate.mjs's --keys-of reads the set through it too (issue #1074).
 */
export function namedTagKeySet(core, checkout, tagName, tags, version) {
  if (!tagName.startsWith('v')) refuse(`--keys-of ${tagName} is no release tag (a v* tag of the checkout)`)
  if (tagName === `v${version}`) refuse(`--keys-of ${tagName} is the release's own tag: its keys.json is the one used without --keys-of`)
  if (!tags.includes(tagName.slice(1))) refuse(`--keys-of ${tagName} is no release tag of the checkout`)
  const commit = commitOf(checkout, `refs/tags/${tagName}`, `the tag ${tagName}`)
  return keySetAt(core, checkout, commit, `the keys.json of tag ${tagName}`, '(an empty key set)')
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

/** One DER element of `der` at `at`, inside `[at, end)`: its tag and its content's `[start, end)`; null when it does not fit. */
function derElement(der, at, end) {
  if (at + 2 > end) return null
  let length = der[at + 1]
  let start = at + 2
  if (length & 0x80) {
    const n = length & 0x7f
    if (n === 0 || n > 4 || start + n > end) return null
    length = 0
    for (let i = 0; i < n; i++) length = length * 256 + der[start + i]
    start += n
  }
  return start + length > end ? null : { tag: der[at], start, end: start + length }
}
/** The elements a constructed DER element holds, in order; null when one does not fit. */
function derChildren(der, element) {
  const out = []
  for (let at = element.start; at < element.end; ) {
    const child = derElement(der, at, element.end)
    if (child === null) return null
    out.push(child)
    at = child.end
  }
  return out
}
const DER_SEQUENCE = 0x30
const DER_OID = 0x06
const DER_INTEGER = 0x02
/** An OBJECT IDENTIFIER element's content as hex (for the comparison) and dotted (for a line). */
function oidOf(der, element) {
  const bytes = der.subarray(element.start, element.end)
  const arcs = []
  let value = 0n
  for (const b of bytes) {
    value = value * 128n + BigInt(b & 0x7f)
    if ((b & 0x80) === 0) {
      arcs.push(value)
      value = 0n
    }
  }
  const dotted = arcs.length === 0 ? '(none)' : [...(arcs[0] < 80n ? [arcs[0] / 40n, arcs[0] % 40n] : [2n, arcs[0] - 80n]), ...arcs.slice(1)].join('.')
  return { hex: bytes.toString('hex'), dotted }
}

/**
 * Why the encrypted PKCS#8 key `der` (RFC 5958 EncryptedPrivateKeyInfo) is not encrypted as a signing key file must be
 * (record §2.2; T5.2 review m-2, ruling F3; re-check N-2, N-6): PBES2 (RFC 8018) whose key derivation is PBKDF2 with
 * HMAC-SHA-256, -384 or -512 and an iteration count from KEY_FILE_MIN_ITERATIONS to KEY_FILE_MAX_ITERATIONS, written as
 * a positive INTEGER of at most 4 bytes, and whose cipher is AES-256 (CBC or GCM); null when it is. Read from the DER
 * only: whether the passphrase decrypts it is node:crypto's answer later.
 */
function keyFileEncryptionFault(der) {
  const unread = 'its encryption does not read as PBES2 parameters'
  const top = derElement(der, 0, der.length)
  if (top === null || top.tag !== DER_SEQUENCE || top.end !== der.length) return unread
  const [algorithm] = derChildren(der, top) ?? []
  const [schemeOid, schemeParams] = algorithm?.tag === DER_SEQUENCE ? (derChildren(der, algorithm) ?? []) : []
  if (schemeOid?.tag !== DER_OID) return unread
  const scheme = oidOf(der, schemeOid)
  if (scheme.hex !== PBES2_OID) return `its scheme is ${scheme.dotted}, not PBES2`
  const [kdf, cipher] = schemeParams?.tag === DER_SEQUENCE ? (derChildren(der, schemeParams) ?? []) : []
  const [kdfOid, kdfParams] = kdf?.tag === DER_SEQUENCE ? (derChildren(der, kdf) ?? []) : []
  const [cipherOid] = cipher?.tag === DER_SEQUENCE ? (derChildren(der, cipher) ?? []) : []
  if (kdfOid?.tag !== DER_OID || cipherOid?.tag !== DER_OID) return unread
  const derivation = oidOf(der, kdfOid)
  if (derivation.hex !== PBKDF2_OID) return `its key derivation is ${derivation.dotted}, not PBKDF2`
  // PBKDF2-params (RFC 8018 A.2): the salt, the iteration count, an optional key length, the PRF (absent: HMAC-SHA-1).
  const [salt, count, ...rest] = kdfParams?.tag === DER_SEQUENCE ? (derChildren(der, kdfParams) ?? []) : []
  if (salt === undefined || count?.tag !== DER_INTEGER) return unread
  // The count a positive INTEGER of at most 4 bytes: a longer one some readers take only in part (T5.2 re-check N-2).
  const width = count.end - count.start
  if (width === 0 || width > 4 || (der[count.start] & 0x80) !== 0) return 'its PBKDF2 iteration count is no positive INTEGER of at most 4 bytes'
  const iterations = BigInt(`0x${der.subarray(count.start, count.end).toString('hex')}`)
  if (iterations < KEY_FILE_MIN_ITERATIONS) return `PBKDF2 runs ${iterations} iteration${iterations === 1n ? '' : 's'}`
  const [prf] = rest[0]?.tag === DER_INTEGER ? rest.slice(1) : rest
  if (prf === undefined) return 'its PBKDF2 PRF is absent (HMAC-SHA-1), not HMAC-SHA-256, -384 or -512'
  const [prfOid] = prf.tag === DER_SEQUENCE ? (derChildren(der, prf) ?? []) : []
  if (prfOid?.tag !== DER_OID) return unread
  const mac = oidOf(der, prfOid)
  if (!PRF_OIDS.includes(mac.hex)) return `its PBKDF2 PRF is ${mac.dotted}, not HMAC-SHA-256, -384 or -512`
  const encryption = oidOf(der, cipherOid)
  if (!AES_256_OIDS.includes(encryption.hex)) return `its cipher is ${encryption.dotted}, not AES-256 (CBC or GCM)`
  return null
}

/** The key file's text, when it is an encrypted PKCS#8 PEM encrypted as keyFileEncryptionFault requires; never decrypted here. */
function readKeyFile(path) {
  const text = readRegular(path, 'the key file', KEY_FILE_MAX_BYTES).toString('latin1')
  if (!PEM_FORM.test(text)) refuse(`the key file ${path} is no encrypted PKCS#8 PEM (-----BEGIN ${PEM_LABEL}-----): an unencrypted key is never used`)
  const body = text.slice(text.indexOf('\n') + 1, text.indexOf(`-----END ${PEM_LABEL}-----`)).replace(/[\r\n]/g, '')
  const fault = keyFileEncryptionFault(Buffer.from(body, 'base64'))
  if (fault !== null) refuse(`the key file ${path} is not encrypted as a signing key file must be (${KEY_FILE_RULE}): ${fault}`)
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
  for (const input of keyProofInputs(core, candidate)) {
    const checked = core.payload.checkPayload(verified, input)
    const code = checked.accepted ? 'accepted' : checked.refusal.code
    if (code !== 'UPD-SAME-OR-OLDER') refuse(`release 1's reader answers the key proof on ${input.os} running the candidate ${candidate} with ${code}, not UPD-SAME-OR-OLDER: a key proof's version is below the candidate's`)
  }
}

/** The running versions of the reader check: `min_upgrade_from` (or the lowest version) and each --running, once. */
function runningVersionsOf(core, payload, running) {
  for (const version of running) if (typeof version !== 'string' || core.version.parseSemver(version) === null) refuse(`--running ${JSON.stringify(version)} is no SemVer 2.0.0 version`)
  return [...new Set([typeof payload.min_upgrade_from === 'string' ? payload.min_upgrade_from : LOWEST_VERSION, ...running])]
}

// ---- the two modes' payloads ------------------------------------------------------------------------------------------

/** Steps 2 to 8 of the release mode: the bytes to sign (the rebuild's), with what the later steps need. */
async function prepareRelease(core, duties, options, checkout, io) {
  const { foldMemberName } = core.memberName
  const yamlReader = await loadRuntimeSourcesReader(TOOL)
  const ciPath = resolve(options.payload)
  const ci = readRegular(ciPath, "CI's payload", core.envelope.ENVELOPE_MAX_BYTES)
  io.print(`${TOOL}: CI's payload ${ciPath}: ${ci.length} bytes, sha256 ${sha256(ci)}`)

  // 2. No change git is told to hide (fix round 1, S1); the writer duties, the case-only twin looked for among the tag
  // clone's release tags.
  refuseHiddenEntries(checkout)
  const tags = releaseTags(checkout)
  const duty = duties.payloadDuties(ci, { otherVersions: tags })
  if (duty !== null) refuse(`CI's payload breaks a writer duty: ${duty.duty}: ${duty.message}`)
  const payload = JSON.parse(ci.toString('utf8'))
  if (foldMemberName(payload.version).startsWith('0.0.0-keyproof')) refuse(`the version ${payload.version} is a key proof's: it is signed in the key-proof mode (--key-proof) only`)
  // (--keys-of) An older release tag's key set, read at it; the release's own is read at step 5.
  const named = options.keysOf === undefined ? null : namedTagKeySet(core, checkout, options.keysOf, tags, payload.version)

  // 3. The engine entries against the tag's runtime-sources.yaml.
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

  // 4. The rebuild from the tested files and the tag checkout, byte for byte.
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

  // 5. The release's own tag: HEAD its commit, its key set the keys.json git holds at it. The signing key is looked up
  // there, or (--keys-of) in the older tag's.
  const tagName = `v${payload.version}`
  const ownSet = ownTagKeySet(core, checkout, tagName, tags)
  io.print(`${TOOL}: HEAD ${ownSet.head} is the commit of the release's tag ${tagName}; ${OWN_SET_NAME}, read from git at the tag, holds ${plural(ownSet.keys.length, 'key')}`)
  const signingSet = named ?? { keys: ownSet.keys, name: OWN_SET_NAME }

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
      const key = ownSet.keys.find(byId) ?? (options.keysOf === undefined ? undefined : signingSet.keys.find(byId))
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
  // 8. What every Kit is told and checks beside the version (T5.2 review m-4, ruling F5): the values are the rebuild's,
  // each held to its writer duty; the en summary quoted as JSON, so no character of it acts on the terminal.
  const pairs = (object) => Object.entries(object).map(([key, value]) => `${key} ${value}`).join(', ')
  io.print(`${TOOL}: version ${payload.version}, channel ${payload.channel}, min_upgrade_from ${payload.min_upgrade_from ?? 'none'}`)
  io.print(`${TOOL}: requires ${payload.requires === undefined ? 'none' : pairs(payload.requires)}`)
  io.print(`${TOOL}: engine_min ${pairs(payload.engine_min)}`)
  io.print(`${TOOL}: summary ${payload.summary === undefined ? 'none' : `codes ${Object.keys(payload.summary).join(', ')}; the en summary: ${JSON.stringify(payload.summary.en)}`}`)
  return { bytes, payload, version: payload.version, signatures, runningVersions, proof: null, signingSet }
}

/** The key-proof mode's payload: built here, for the candidate of the checkout. */
async function prepareKeyProof(core, duties, options, checkout, io) {
  const version = options.keyProof
  if (typeof version !== 'string' || !KEY_PROOF_VERSION.test(version)) refuse(`a key proof's version is 0.0.0-keyproof.<n> (n a number of 1 to 9 digits without a leading zero), never ${JSON.stringify(version)}`)
  // No change git is told to hide: the candidate's version is read from the working tree (fix round 1, S1).
  refuseHiddenEntries(checkout)
  // The candidate's HEAD is the commit of exactly one release tag (T5.2 re-check N-3); the key set the keys.json git
  // holds at that tag's commit (ruling F1; re-check N-5).
  const head = commitOf(checkout, 'HEAD', "the candidate's checkout's HEAD")
  let atHead
  try {
    atHead = releaseTagNames(git(checkout, ['for-each-ref', `--points-at=${head}`, '--format=%(refname)', 'refs/tags/'], 16_777_216))
  } catch (err) {
    refuse(`the checkout's release tags could not be listed (${codeOf(err)})`)
  }
  if (atHead.length === 0) refuse(`the candidate's checkout's HEAD ${head} is the commit of no release tag (v*): a key proof is signed at a release tag's commit`)
  if (atHead.length > 1) {
    refuse(`the candidate's checkout's HEAD ${head} is the commit of ${atHead.length} release tags (${atHead.join(', ')}): which one the key proof is for is ambiguous; a key proof is signed at the commit of exactly one release tag (v*)`)
  }
  const tagName = atHead[0]
  const ownSet = ownTagKeySet(core, checkout, tagName, releaseTags(checkout), head)
  io.print(`${TOOL}: HEAD ${ownSet.head} is the commit of the release tag ${tagName}; ${OWN_SET_NAME}, read from git at the tag, holds ${plural(ownSet.keys.length, 'key')}`)
  const { commitDate } = await loadBuildDate(TOOL)
  if (commitDate(join(checkout, 'apps', 'desktop')) === null) refuse(`the candidate's checkout ${checkout} is no clean git checkout of this repository at a commit (record §5.10)`)
  const app = readStrictJson(readRegular(join(checkout, 'apps', 'desktop', 'package.json'), "the candidate's app package file", 1_048_576))
  if (!app.ok) refuse(`the candidate's apps/desktop/package.json: ${app.refusal.duty}: ${app.refusal.message}`)
  const candidate = own(app.value, 'version')
  const candidateDuty = duties.versionDuty(candidate)
  if (candidateDuty !== null) refuse(`the candidate's version: ${candidateDuty.duty}: ${candidateDuty.message}`)
  const bytes = keyProofPayload(core, version)
  // The duties a key proof keeps (no release payload: no `issued`, no engine fields).
  const proofDuty = duties.fixedValuesDuty(JSON.parse(bytes.toString('utf8'))) ?? duties.versionDuty(version) ?? duties.filesDuty([])
  if (proofDuty !== null) refuse(`the key proof's payload breaks a writer duty: ${proofDuty.duty}: ${proofDuty.message}`)
  readerAnswersSameOrOlder(core, { verified: true, payload: bytes }, candidate)
  io.print(`${TOOL}: key proof ${version} for the candidate ${candidate}: release 1's reader answers UPD-SAME-OR-OLDER on ${SYSTEMS.join(', ')}`)
  return { bytes, payload: null, version, signatures: [], runningVersions: [candidate], proof: candidate, signingSet: { keys: ownSet.keys, name: OWN_SET_NAME } }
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

  // 1. The key file's form and its encryption, before any other work.
  const keyPath = resolve(options.key)
  const pem = readKeyFile(keyPath)

  const prepared = proof ? await prepareKeyProof(core, duties, options, checkout, io) : await prepareRelease(core, duties, options, checkout, io)

  // 8. The typed confirmation, before the key is decrypted.
  const typed = await io.confirm(`${TOOL}: type the version ${prepared.version} to sign it: `)
  if (typed !== prepared.version) refuse(`not confirmed: the text typed is not the version ${prepared.version}`)

  // 9. The passphrase (never an empty one: T5.2 review m-2, ruling F3) and the key.
  const passphrase = await io.passphrase(`${TOOL}: the passphrase of ${keyPath}: `)
  if (!Buffer.isBuffer(passphrase)) throw new TypeError('the passphrase is handed as bytes (a Buffer)')
  let privateKey
  try {
    if (passphrase.length === 0) refuse('the passphrase is empty: a signing key file is never decrypted without one')
    privateKey = decryptKey(pem, passphrase)
  } finally {
    passphrase.fill(0)
  }
  // The release's own key set, or (release mode, --keys-of) the named older tag's: the lookup, the keyid, the read-back.
  const signingSet = prepared.signingSet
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
 * The drain before a prompt ends once no key has arrived for this long, in milliseconds, counted as two quiet halves in a
 * row (T5.2 re-check N-1; re-check 2, m-1).
 */
const TERMINAL_QUIET_MS = 100

/** Ctrl-C's refusal: the CLI ends on it with this line and exit 130 (the orchestrator's T5.2 ruling Q3). */
const INTERRUPTED = 'cancelled at the terminal (Ctrl-C)'
class Interrupted extends SignRefusal {}

/**
 * The terminal the CLI reads its two answers from, opened when the program starts (T5.2 review m-3, ruling F4): `input`
 * is set to raw mode at once, so nothing typed is echoed before or between the prompts, and is read from then on.
 * `read(prompt, { echo, what })` first lets the event loop deliver what waits and discards it, until no chunk has arrived
 * for TERMINAL_QUIET_MS, two quiet halves in a row (the keys typed while the checks ran reach the program only now: no
 * check turns the loop; T5.2 re-check N-1; re-check 2, m-1), then prints the prompt and reads one line as bytes: Enter
 * ends it, Backspace removes the last character, an escape sequence (an arrow key) is dropped, another control character
 * is ignored, Ctrl-D cancels; the typed text is echoed only with `echo` (the confirmation); `what` names the line in a
 * refusal. An escape sequence begun before the prompt is not carried into it (re-check 2, m-2: its tail, should it come
 * later, is text there; a terminal sends a sequence in one write). What arrives while no prompt is printed and waiting
 * (typed ahead, during the drain, after a line's end) is discarded, Ctrl-D included. A line that ends is handed on once
 * its whole chunk is read (re-check 2, m-3). Ctrl-C, whenever it is read, a Ctrl-C after a line's end in the same chunk
 * included, zeroes the working buffer and the chunk, ends the raw mode and the reading, and rejects the waiting read (or
 * the next one, at once) with INTERRUPTED, on which the CLI exits 130 (the orchestrator's ruling Q3). Every chunk
 * received is zeroed once read, and the working buffer once a line is copied out (the copy is the caller's to zero).
 * `close()` ends the raw mode and the reading. A stream that is no terminal is never read: each `read` refuses.
 */
export function openTerminal(input, output) {
  if (input?.isTTY !== true || typeof input.setRawMode !== 'function') {
    return Object.freeze({
      read: (_prompt, { what }) => Promise.reject(new SignRefusal(`${what} is read from a terminal only (standard input is no terminal)`)),
      close: () => {}
    })
  }
  const buffer = Buffer.alloc(TERMINAL_MAX_BYTES)
  let length = 0
  let escape = 0 // 1: after ESC; 2: inside a CSI or SS3 sequence
  let pending = null // the prompt that waits: { echo, what, resolve, reject }
  let drain = null // the drain before a prompt: { chunks, timer, done }
  let ended = false
  let closed = false
  let interrupted = false
  /**
   * Ends the raw mode and the reading, zeroes the working buffer, ends a drain (a waiting prompt is the caller's). The
   * stream is paused here, or on the loop's next turn when `later` (from inside its own 'data' handler: a pipe paused
   * there keeps a Windows process from ending, seen with Node 24).
   */
  const stop = (later = false) => {
    if (closed) return
    closed = true
    input.removeListener('data', onData)
    input.removeListener('end', onEnd)
    input.setRawMode(false)
    if (later) setImmediate(() => input.pause())
    else input.pause()
    buffer.fill(0)
    length = 0
    drain?.done()
  }
  const finish = (error) => {
    const line = pending
    pending = null
    output.write('\n')
    const typed = error === null ? Buffer.from(buffer.subarray(0, length)) : null
    buffer.fill(0)
    length = 0
    if (error === null) line.resolve(typed)
    else line.reject(error)
  }
  const onData = (chunk) => {
    const bytes = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk
    let ctrlC = false
    // How the line ended in this chunk (null: Enter; a refusal: Ctrl-D, too long), handed on only once the whole chunk is
    // read, so a Ctrl-C after it in the same chunk still ends the tool (T5.2 re-check 2, m-3); undefined: it did not end.
    let lineEnd
    try {
      if (drain !== null) drain.chunks++
      for (const b of bytes) {
        // Ctrl-C at any moment, inside an escape sequence too (no sequence holds the byte 0x03): the rest is discarded.
        if (b === 0x03) {
          ctrlC = true
          break
        }
        if (lineEnd !== undefined) continue // after the line's end: discarded (only a Ctrl-C is still looked for)
        if (escape === 1) {
          escape = b === 0x5b || b === 0x4f ? 2 : 0
          continue
        }
        if (escape === 2) {
          if (b >= 0x40 && b <= 0x7e) escape = 0
          continue
        }
        if (b === 0x1b) escape = 1
        else if (pending === null) continue // no prompt printed and waiting (typed ahead, the drain): discarded
        else if (b === 0x0d || b === 0x0a) lineEnd = null
        else if (b === 0x04) lineEnd = new SignRefusal(`${pending.what} was cancelled at the terminal`)
        else if (b === 0x08 || b === 0x7f) {
          if (length === 0) continue
          do length--
          while (length > 0 && (buffer[length] & 0xc0) === 0x80)
          buffer.fill(0, length)
          if (pending.echo) output.write('\b \b')
        } else if (b >= 0x20) {
          if (length === TERMINAL_MAX_BYTES) lineEnd = new SignRefusal(`${pending.what} is longer than ${TERMINAL_MAX_BYTES} bytes`)
          else {
            buffer[length++] = b
            if (pending.echo) output.write(Buffer.from([b]))
          }
        }
      }
    } finally {
      bytes.fill(0)
    }
    if (ctrlC) {
      // Every buffer zeroed and the terminal restored before anything else (ruling Q3): the waiting read refused, a line
      // that ended earlier in the chunk included (its bytes are zeroed with the working buffer; no copy was made).
      interrupted = true
      if (pending !== null) finish(new Interrupted(INTERRUPTED))
      stop(true)
    } else if (lineEnd !== undefined) finish(lineEnd)
  }
  const onEnd = () => {
    ended = true
    if (pending !== null) finish(new SignRefusal(`${pending.what} was not typed (the terminal's input ended)`))
    drain?.done()
  }
  /**
   * Lets the event loop deliver what waits, until no chunk has arrived in two half-windows of TERMINAL_QUIET_MS in a row
   * (onData discards it). The loop runs a timer that has come due before it looks for input, so a single window could end
   * the drain without one look for input when the program did not run for the window's length once the read began. The
   * second half-window starts only once the first one's timer ran, and the loop looks for input before the second can
   * end (T5.2 re-check 2, m-1).
   */
  const drainInput = () =>
    new Promise((resolveDrain) => {
      const state = {
        chunks: 0,
        timer: null,
        done: () => {
          clearTimeout(state.timer)
          if (drain === state) drain = null
          resolveDrain()
        }
      }
      const wait = (quiet = 0) => {
        const seen = state.chunks
        state.timer = setTimeout(() => (state.chunks !== seen ? wait(0) : quiet === 1 ? state.done() : wait(1)), TERMINAL_QUIET_MS / 2)
      }
      drain = state
      wait()
    })
  input.setRawMode(true)
  input.on('data', onData)
  input.once('end', onEnd)
  input.resume()
  return Object.freeze({
    read: async (prompt, { echo, what }) => {
      if (interrupted) throw new Interrupted(INTERRUPTED)
      if (closed || pending !== null || drain !== null) throw new TypeError('the terminal is closed, or a line is being read')
      if (!ended) await drainInput()
      if (interrupted) throw new Interrupted(INTERRUPTED)
      if (closed) throw new SignRefusal(`${what} was not typed (the terminal was closed)`)
      if (ended) throw new SignRefusal(`${what} was not typed (the terminal's input ended)`)
      return new Promise((resolveRead, rejectRead) => {
        // An escape sequence begun before the prompt is not carried into it: it would eat the keys typed at it (a lone
        // Esc pressed while the checks ran, an unfinished `ESC [`; T5.2 re-check 2, m-2).
        escape = 0
        pending = { echo, what, resolve: resolveRead, reject: rejectRead }
        output.write(prompt)
      })
    },
    close: () => {
      const line = pending
      stop()
      if (line !== null && pending === line) finish(new SignRefusal(`${line.what} was not typed (the terminal was closed)`))
    }
  })
}

/** The CLI's io over `terminal`: lines on stdout; the prompts on stderr; the confirmation echoed, the passphrase not. */
function terminalIo(terminal) {
  return {
    print: (line) => void process.stdout.write(`${line}\n`),
    confirm: async (prompt) => {
      const typed = await terminal.read(prompt, { echo: true, what: 'the confirmation' })
      const text = typed.toString('utf8')
      typed.fill(0)
      return text
    },
    passphrase: (prompt) => terminal.read(prompt, { echo: false, what: 'the passphrase' })
  }
}

/** Why the CLI refuses to run with Node's start options and settings (T5.2 review m-5, ruling F6; re-check N-4), or null. */
function startOptionsRefusal() {
  for (const name of REFUSED_START_SETTINGS) {
    const value = process.env[name]
    if (typeof value === 'string' && value !== '') return `${name} is set: run the signer with ${name} unset, so no start option changes its code`
  }
  if (process.execArgv.some((option) => !ALLOWED_NODE_OPTIONS.includes(option))) {
    return `node was started with an option other than ${ALLOWED_NODE_OPTIONS.join(' and ')}: start it without, so no start option changes its code`
  }
  return null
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
  const startRefusal = startOptionsRefusal()
  if (startRefusal !== null) {
    console.error(`${TOOL}: ${startRefusal}; nothing written`)
    return 1
  }
  const args = parseArgs(argv)
  if (args === null) {
    console.error(USAGE)
    return 2
  }
  // The terminal in raw mode from here to the end: nothing typed before a prompt is echoed or taken (ruling F4; re-check
  // N-1); Ctrl-C ends the tool, the terminal restored first (ruling Q3).
  const terminal = openTerminal(process.stdin, process.stderr)
  try {
    await signRelease(args, terminalIo(terminal))
    return 0
  } catch (err) {
    if (err instanceof Interrupted) {
      console.error(`${TOOL}: ${INTERRUPTED}; nothing written`)
      return 130
    }
    if (err instanceof TrustCoreError) console.error(err.message)
    else if (err instanceof SignRefusal) console.error(`${TOOL}: ${err.message}; nothing written`)
    else console.error(`${TOOL}: failed (${codeOf(err)}); nothing written`)
    return 1
  } finally {
    terminal.close()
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
