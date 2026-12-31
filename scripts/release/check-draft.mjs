#!/usr/bin/env node
// The pre- and post-publish check of a GitHub release (app-update P5, T5.3; W-23, W-53, G-11 (a), G-22, G-24 (a),
// G-25, G-35 (a), GAP-38; plan Δ-79 rows 14, 15, 22, 23, 24, 38, Δ-81 R8, R9, R14; the T5.3 review's rulings F1-F14
// and its re-check's G1-G5;
// docs/app-updates.md §2.3, §2.4, §2.7, §3.2, §3.3, §4.3, §5.5 "Name tables", §9.3 steps 4 and 6). The owner runs it
// on any computer of theirs, with gh signed in to the repository; it calls gh to read only, and fetches the published
// files anonymously:
//
//   node scripts/release/check-draft.mjs pre --tag <tag> --kind kit|fix|diy --checkout <a clone holding every v* tag>
//     [--assets <a folder of every asset of the draft>] [--mirror-only <a folder of the update files for the mirror only>]
//     [--walk-waiver <reason>] [--confirm-engine-break <family> ...] [--throwaway-keys <keys.json of a throw-away key set>]
//   node scripts/release/check-draft.mjs post --tag <tag> --kind kit|fix|diy --checkout <the same clone>
//     [--assets <the folder the pre-publish check approved>] [--mirror <the mirror's https base address>]
//     [--mirror-only <the mirror-only folder the pre-publish check read>]
//   node scripts/release/check-draft.mjs --help
//
// The kinds: `kit`, a release of the newest line, offered to every Kit (published as Latest); `fix`, a fix release of
// an older Kit line (stable, never Latest; record §9.6); `diy`, a release without an envelope, which stays flagged
// pre-release and is never Latest (G-11 (a), G-22).
//
// Both checks first read the checkout's tags (record §9.3 step 4; T5.3 review B-1, m-5; its re-check, record gap 1, N-1
// to N-3): the checkout must hold the release tag; scripts/release/supported-tags.json (the supported Kit tags, G-25:
// `tag`, `first_kit_build`, `support_end`) is read from git at the release tag's commit, never HEAD's or the working
// tree's; the releases on GitHub are read (`gh api …/releases`); every v* tag's keys.json is read in one `git cat-file
// --batch`, a v* tag whose name is no v<version> and whose keys.json holds a key is refused, and release 1 is the lowest
// v<version> tag other than the release's own whose keys.json holds a key; a tag that holds a keys.json whose content the
// checkout lacks (a partial clone, or a damaged one) is refused, never read as a tag without one (issue #1076); the commit
// of every v* tag and of the release tag is compared with GitHub's (`gh api …/commits/refs/tags/<tag>`). Every check
// that runs per supported tag runs for the list as written (a warning names the published stable releases from release 1 on
// below its oldest tag: it does not verify under them) or, once release 1 exists, for an empty list, for every published
// stable release from release 1 on below the release (a line says so; if there is none, the checks run with no
// supported tag, as before release 1). Both hold only what GitHub flags published stable at the check: when release 1
// itself is not and lies below the release (an empty list: the list's line) or below the list's oldest tag (the left-out
// warning), the line names it, not verified under (T5.3 re-check 2, N-1). Every published v* tag must be in the checkout
// (pre: at the DIY approval and after the writer duties; post: at once), so a published tag the checkout lacks is
// refused, never skipped; a draft is no published release (its tag may not exist yet).
//
// The pre-publish check (record §9.3 step 4), in this order, the first refusal deciding (one line, exit 1):
// 1. the tags, as above; an entry past its support_end is a warning; then, for every kind (and in a dry run), the
//    addresses the tagged tree holds (record §3.3; O4, O15; the wave review's M-1): shared/update-address.ts is read from
//    git at the release tag's commit, and an UPDATE_ADDRESS, REGISTRATION_ADDRESS or SUPPORT_CONTACT with a host on the
//    reserved `.invalid` domain (the placeholder the app held before P11c), or one the tool cannot read there, is
//    refused; so is one of the three written twice, any other line but a `//` comment that holds such a host, and a
//    module the tagged tree lists but this checkout does not hold (a partial clone, or a damaged one). A tag whose tree
//    has no such file gets a line. Not checked: that a typed address answers;
// 2. the draft (`gh release view`): a draft of that tag, every asset uploaded with GitHub's sha256 (every kind, T5.3
//    review m-4); for `diy`, every published v* tag in the checkout (T5.3 re-check N-1), flagged pre-release, carrying
//    no envelope and no update file (each holds an envelope), then approved (CI's payload, which release.yml puts on
//    every draft, is neither required nor read: there is no envelope to hold it to); for `kit` and `fix`, not flagged
//    pre-release (G-11 (a): a Kit release still flagged pre-release is never approved), and each asset, byte for byte by
//    name, the file of the same name in --assets with that size and sha256 (and no other file there);
// 3. the envelope `hilbertraum-release.dsse.json` (at most 4 MiB): verified (release 1's verifyEnvelope) under the
//    keys.json of every supported tag and of every published stable v* release from the oldest supported tag up to (below)
//    the release, oldest first, each from the batch through readKeysFile and an empty set refused by name, so every set a
//    Kit may embed verifies at least one signature (the rotation and custody rule, record §2.2; a Kit may have updated to
//    an unlisted release, T5.3 review M-2); the sets used are named; with no supported tag (before release 1, or no
//    published stable release from release 1 on below the release) under the release tag's own keys.json, said in a
//    line; with --throwaway-keys under that file's set alone (below);
// 4. the payload: CI's payload on the draft, hilbertraum-release-payload.json (the payload job's, T5.5), is the
//    envelope's payload byte for byte, so the signer was handed CI's and no other (T5.7 m-3); the writer duties
//    (writer-duties.mjs, the published releases' versions for the case-only twin); the
//    24-byte version warning (never a refusal, R9); a warning when `issued` is more than a day after or more than a year
//    before this computer's clock (the reader's own bounds; T5.3 review m-9); the version is the tag's; every published
//    v* tag is in the checkout; for `fix` a supported tag of the version's line exists; `min_upgrade_from` is at or below
//    the oldest supported tag in scope (`kit`: every supported tag; `fix`: the line's); release 1's checkPayload on every
//    system, which the payload must all declare, running `min_upgrade_from` (or 0.0.0-0) and each supported tag in
//    scope; the kind against the published releases (T5.3 review M-1): a `kit` release is above Latest's version and
//    above every published stable v* release's, a `fix` release below Latest's, whose line is newer;
// 5. the asset names: every app of the payload is an asset of exactly its name, size and sha256, every other member that
//    is an asset has its size and sha256, and an asset whose name equals a member's in another letter case is refused;
// 6. the floors (G-24 (a), record §9.3 "Per release offered to Kits"): each system's `requires` against the floors the
//    supported tags in scope stated at sale (each tag's own published envelope, fetched anonymously, at most 4 MiB, of
//    that tag's version and verified under its keys.json), printed; a release that raises one is refused, with no
//    override: it goes to a floor line (G-25);
// 7. the engine fields (record §2.4 `engine_min`, "Later writers: the engine fields"; R14): release 1 as above; per
//    family, `engine_min` is not above any pin of that family in a tag from release 1 on (each tag's runtime-sources.yaml read
//    from git through the app's validator), in F-24's order (`compareEngineVersions`), and a pair that order cannot
//    compare is refused; a family that such a tag names and this release's `engines` lacks is refused unless the owner
//    confirms the break with --confirm-engine-break <family>, which prints a banner (a breaking release behind G-35);
// 8. the stand-in snapshot (W-53; no release-1 snapshot exists yet: HEAD's update reader through the loader, said in
//    the output; R8): every update file (an asset named `*.hrupdate`, outside the `HilbertRaum-*` prefix) is read by
//    readUpdateFile (updates/bundle.ts) on every system its apps are for, running each supported tag in scope (or
//    `min_upgrade_from`, or 0.0.0-0) under that tag's key set, with PayloadInput.now = the payload's `issued`; each
//    must answer "checked" on every system whose app it carries, carry an app of the payload's version, have the draft's
//    envelope as member 0 byte for byte, and its data pass stages every member into a temporary folder ("staged"); the
//    update files together carry every system's app (one full file does; T5.3 review m-1); then the name table of each
//    staged apply script equals the payload's `install_as` values, and every line that holds `hilbertraum-name-table:`
//    is of the table's form with its own script's comment sign (`rem`, `REM` or `::` in apply.cmd, `#` in apply.sh;
//    record §5.5 "Name tables"; T5.3 review m-2). With --mirror-only (below) the same reading runs over each file of that
//    folder; the rules of the draft's own update files stay as they are, so the option adds checks and lifts none;
// 9. every signed Windows asset (`*.exe`) carries a valid RFC 3161 timestamp countersignature (below);
// 10. for `kit` and `fix`: the tag's commit (compared with GitHub's above) has a green update-walk run (`gh run list
//    --workflow update-walk.yml`) of the workflow `update-walk` started by a push or a dispatch, its workflow name and
//    event printed (CF-92, P11a T11.1; T5.3 review m-5), or the owner types a reason with --walk-waiver, printed for the
//    release record; the verified link block the buyer email uses (record §3.2: `<address>/update/<version>`, the
//    address being `UPDATE_ADDRESS`, shared/update-address.ts); then the `make_latest` decision and the approval.
//
// The post-publish check (record §9.3 step 6), after every publish, a DIY one included (GAP-38): the tags as above; the
// release is published, with the pre-release flag of its kind; for `kit` and `fix`, each of its assets is the file of the
// same name in --assets, the folder the pre-publish check approved, with that size and sha256 (and no other file there;
// T5.3 review m-7); the Latest pointer (`gh api …/releases/latest`) is this release for `kit`, a newer line's release
// for `fix`, never a `diy` release; `releases/latest/download/hilbertraum-release.dsse.json` fetched anonymously answers
// (a 404 means every Kit's check reads 404 until Latest is re-pointed), verifies under the key sets of the pre-publish
// check's step 3 up to (below) Latest (no supported tag: Latest's own keys.json), and names Latest's version and the
// channel `stable`; its bytes are Latest's envelope asset; for `fix`, the release's own envelope, verified so up to the
// release, is of its version; every asset of the release, fetched anonymously, re-hashes to GitHub's sha256, and each
// payload member among them to the payload's; then the mirror step (record §9.9; O14; T5.12): with --mirror <base> (an
// https address without a credential, query or fragment: the owner's, the tool names none), every asset of the release
// is fetched anonymously from <base>/<tag>/<asset name> (each part URI-encoded), read no further than the asset's size,
// and its sha256 compared with GitHub's; a missing or different file is refused by name. Without --mirror a Kit or fix
// release is refused (its second home is not checked) and a DIY release gets a line; a files-only engine release (a tag
// that does not start with `v`) is checked as a DIY one, with --mirror. With --mirror-only, each file of that folder is
// fetched from <base>/<tag>/<file name> the same way and compared with the local file's size and sha256.
//
// The mirror-only folder (--mirror-only, for `kit` and `fix`; issue #1078): the update files at or above GitHub's 2 GiB
// per-asset limit, which build-hrupdate --mirror-only writes for the project's mirror alone (record §9.4), so GitHub's list
// names none of them. Both checks refuse an empty folder, a file that is no `*.hrupdate` or is named inside the
// `HilbertRaum-*` prefix, a name an asset of the release has too (in any letter case: the mirror holds both in one
// folder), and a file whose member 0 is not the release's envelope byte for byte, which is another release's or none. Both
// print each file's sha256: no digest of GitHub's holds the folder between the two checks, so compare the lines.
//
// The throw-away-key override (--throwaway-keys, for the dry run only; T5.8; plan Δ-79 row 23): the envelope is verified
// under the key set of the keys.json file given (read through readKeysFile) instead of any tag's; the tag need not be
// v<version>; a banner is printed first and last, and the check approves nothing for publishing: a dry run whose checks
// pass ends with exit code 3, never 0. Refused for every tag that starts with `v` (rule 6: a dry run's tag never does;
// T5.3 review m-6). It is in this help, never in the ritual's checklist.
//
// The RFC 3161 row (record §9.5; W-33; its reader is apps/desktop/src/main/services/updates/authenticode.ts, loaded
// through trust-core.mjs, the one the sell gate uses too: T5.10): the PE file's certificate table (the security directory), each WIN_CERTIFICATE
// a PKCS#7 SignedData with at least one signer; every signer, nested signatures included (1.3.6.1.4.1.311.2.4.1), must
// carry an RFC 3161 timestamp (1.3.6.1.4.1.311.3.3.1) whose TSTInfo's messageImprint is the hash of that signer's
// signature, whose signed attributes' messageDigest is the hash of the TSTInfo, signed by the certificate the token
// carries (its sid), with the timeStamping purpose, genTime inside that certificate's validity; a table that yields no
// timestamp is a fault, never "signed" (T5.3 review m-3). A legacy PKCS#9 countersignature is no RFC 3161 timestamp. An
// `.exe` without a certificate table (unsigned, no PE file, or one cut short before its security directory: P5 exit
// review B L-1) has nothing to check, said in a line. Not checked: which
// authority issued the token (any authority's passes), its chain to a root and revocation, the code-signing certificate
// and its chain, genTime against the code-signing certificate's validity, and the Authenticode digest of the file
// (Windows checks those when it runs the file).
//
// What it reads from GitHub: gh, to read only. isReadOnlyGh is an allow-list of exactly the calls the tool sends; every
// gh call names the host and the repository in its arguments (`gh api --hostname github.com` with a path under
// `repos/HilbertraumAI/HilbertRaum/`, no `.` or `..` segment and no `%`, `#`, `{` or `}` before its query; `--repo
// github.com/HilbertraumAI/HilbertRaum`) and runs with GH_HOST and GH_REPO cleared (T5.3 review m-8; its re-check N-4).
// gh's other settings (its configuration and stored sign-in, GH_TOKEN, a proxy) are the caller's: the tool does not
// clear them. The calls: `gh release view <tag> --repo github.com/… --json tagName,isDraft,isPrerelease,assets`, `gh api
// --hostname github.com --paginate repos/…/releases?per_page=100`, `gh api --hostname github.com repos/…/releases/latest`,
// `gh api --hostname github.com repos/…/commits/refs/tags/<tag>` (each tag read), `gh run list --repo github.com/…
// --workflow update-walk.yml --commit <sha> --json databaseId,status,conclusion,headSha,workflowName,event`. What it
// fetches anonymously (no credential; GitHub's redirect
// to its asset host followed), each answer read as a stream and never past its cap (T5.3 review m-10): pre, each
// supported tag in scope's `releases/download/<tag>/hilbertraum-release.dsse.json` (the floors stated at sale; 4 MiB);
// post, `releases/latest/download/hilbertraum-release.dsse.json` (4 MiB), for `fix` the release's own
// `releases/download/<tag>/hilbertraum-release.dsse.json` (4 MiB), and every asset of the release at
// `releases/download/<tag>/<name>` (the size GitHub states for it); with --mirror, every asset again at
// `<base>/<tag>/<name>` (the same cap), and with --mirror-only each file of that folder there (the local file's size).
//
// What it does not check: what a release-1 snapshot would answer (none exists before T11.14; the stand-in is HEAD's
// code); that the files in --assets are the ones the owner smoke-tested (it checks they are the draft's); the
// make_latest tick box at the publish click (the post-publish check reads its result); the fix line's closing date
// (G-25's six months: the ritual's, T5.6); the payload's engines against the tag's yaml (the signer's, T5.2); a
// mirror-only file it was not given (nothing on GitHub names one). It writes nothing to GitHub, and nothing on disk but the
// stand-in's temporary folder, which it removes.
//
// The trust core is loaded through trust-core.mjs (Node 22.18 or later; `node --no-warnings` silences the harmless
// MODULE_TYPELESS_PACKAGE_JSON warning); the engine check needs the tool's tree's `npm ci` (the `yaml` package).
//
// Exit codes: 0 approved (pre) or passed (post) · 1 refused or failed (one line) · 2 usage · 3 a dry run's checks passed
// (--throwaway-keys: nothing is approved).

import { createHash } from 'node:crypto'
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
/** The supported Kit tags (G-25), read from git at the release tag's commit (T5.3 review B-1). */
export const SUPPORTED_TAGS_FILE = 'scripts/release/supported-tags.json'
/** An entry's keys, exactly (G-25; plan T5.3: the tag, the first Kit build date, the latest support_end of its Kits). */
export const SUPPORTED_TAG_KEYS = Object.freeze(['tag', 'first_kit_build', 'support_end'])
/** The update walk's workflow (W-35; P11a T11.1 built it): its file, the name it gives itself, and the events of a run
 *  that counts (CF-92): a push (its trigger names walk/** only) and a dispatch (T11.15's, on master's head). A run of any
 *  other event never counts: a pull request's run, above all, ran the workflow text of another commit than the one it
 *  names. update-walk-workflow.test.ts holds the file's name and triggers to these. Never rename the workflow (P11a
 *  T11.1 review S3-7): the name pin can fire only after a rename, and then it refuses real walks of earlier tags (gh's
 *  run list may name a past run by the workflow's name of the day, not verified); the --workflow filter already picks
 *  the file, and the event pin does the work. */
export const UPDATE_WALK_WORKFLOW = 'update-walk.yml'
export const UPDATE_WALK_NAME = 'update-walk'
export const UPDATE_WALK_EVENTS = Object.freeze(['push', 'workflow_dispatch'])
/** An update file's extension (record §4.2). */
export const UPDATE_FILE_EXTENSION = '.hrupdate'
/** CI's payload on every draft (release.yml's payload job; T5.5), which a Kit or fix release's signed payload is (T5.7 m-3). */
export const PAYLOAD_ASSET = 'hilbertraum-release-payload.json'
/** The kinds of release. */
export const KINDS = Object.freeze(['kit', 'fix', 'diy'])
/** One name-table line of an apply script (record §5.5 "Name tables"): a comment of either shell, the member, its install_as. */
export const NAME_TABLE_LINE = /^(?:rem|REM|::|#) hilbertraum-name-table: ([^=\r\n]+)=([^\r\n]*)$/
/** The comment signs a name-table line takes in each apply script (T5.3 review m-2): cmd's in apply.cmd, `#` in apply.sh. */
export const NAME_TABLE_SIGNS = Object.freeze({ 'apply.cmd': Object.freeze(['rem', 'REM', '::']), 'apply.sh': Object.freeze(['#']) })
/** The mark every name-table line holds; a line holding it in any other form is refused. */
const NAME_TABLE_MARK = 'hilbertraum-name-table:'
/** The environment variables gh would take a host or a repository from instead of the arguments: cleared for every call. */
export const GH_ENV_CLEARED = Object.freeze(['GH_HOST', 'GH_REPO'])
/** The exit code of a dry run whose checks passed (--throwaway-keys): never 0, the code of an approval (T5.3 review m-6). */
export const DRY_RUN_EXIT = 3

const RELEASE_VIEW_FIELDS = 'tagName,isDraft,isPrerelease,assets'
const RUN_LIST_FIELDS = 'databaseId,status,conclusion,headSha,workflowName,event'
const API_PREFIX = `repos/${REPOSITORY}/`
/** The host every gh call names in its arguments (`api --hostname`, `--repo <host>/<owner>/<repo>`; T5.3 re-check N-4). */
const GH_HOSTNAME = 'github.com'
const GH_REPO_ARG = `${GH_HOSTNAME}/${REPOSITORY}`
/** A `gh api` GET of `path` as the tool sends it: the host named, no other flag. */
const apiArgs = (path) => ['api', '--hostname', GH_HOSTNAME, path]
/** The refusal of a published release tag the checkout does not hold. */
const publishedMissing = (tag) => `the checkout lacks the release tag ${tag}, which is published: fetch every tag (git fetch --tags) first`
const RUNTIME_SOURCES_FILE = 'model-manifests/runtime-sources.yaml'
const UPDATE_ADDRESS_MODULE = 'apps/desktop/src/shared/update-address.ts'
/** The module's constants the owner typed in P11c, placeholders before that (record §3.3; O4, O15). */
const TYPED_ADDRESSES = Object.freeze(['UPDATE_ADDRESS', 'REGISTRATION_ADDRESS', 'SUPPORT_CONTACT'])
/** A host on the reserved `.invalid` domain, in a web address, an email address or plain text (the contact may be any). */
const PLACEHOLDER_HOST = /\.invalid\.?(?![a-z0-9.-])/i
/** The update address's placeholder, as it stood before P11c (record §3.3). */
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
 * An `api` path under the repository's: the prefix, then segments none of which is `.` or `..`, no space or control, and
 * no `%` before the query (a percent-encoded dot segment or slash; T5.3 re-check N-4), nor `#` (a fragment) or `{`, `}`
 * (gh replaces `{owner}`, `{repo}` and `{branch}` in an endpoint; a name-only tag may hold them; T5.3 re-check 2, N-3).
 */
const isRepositoryPath = (path) => {
  const beforeQuery = path.split('?')[0]
  return path.startsWith(API_PREFIX) && !/[\s\p{Cc}]/u.test(path) && !/[%#{}]/.test(beforeQuery) && !beforeQuery.split('/').some((s) => s === '.' || s === '..')
}

/**
 * Whether a gh call is one of the read-only calls the tool sends (an allow-list, T5.3 review m-8), each naming the host
 * and the repository in its arguments (T5.3 re-check N-4): `gh api --hostname github.com <path>` or `gh api --hostname
 * github.com --paginate <path>` with a path under `repos/HilbertraumAI/HilbertRaum/` and nothing else (a GET with no
 * body); `gh release view <tag> --repo github.com/HilbertraumAI/HilbertRaum --json tagName,isDraft,isPrerelease,assets`,
 * the tag no flag; and `gh run list --repo github.com/HilbertraumAI/HilbertRaum --workflow update-walk.yml --commit
 * <40 hex> --json databaseId,status,conclusion,headSha,workflowName,event`. Every other argument list is refused, the
 * same calls without the host included.
 */
export function isReadOnlyGh(args) {
  if (!Array.isArray(args) || !args.every((a) => typeof a === 'string')) return false
  if (args[0] === 'api') {
    if (args[1] !== '--hostname' || args[2] !== GH_HOSTNAME) return false
    const path = args.length === 4 ? args[3] : args.length === 5 && args[3] === '--paginate' ? args[4] : null
    return path !== null && isRepositoryPath(path)
  }
  if (args[0] === 'release' && args[1] === 'view') {
    return args.length === 7 && args[2] !== '' && !args[2].startsWith('-') && args[3] === '--repo' && args[4] === GH_REPO_ARG && args[5] === '--json' && args[6] === RELEASE_VIEW_FIELDS
  }
  if (args[0] === 'run' && args[1] === 'list') {
    return (
      args.length === 10 &&
      args[2] === '--repo' &&
      args[3] === GH_REPO_ARG &&
      args[4] === '--workflow' &&
      args[5] === UPDATE_WALK_WORKFLOW &&
      args[6] === '--commit' &&
      /^[0-9a-f]{40}$/.test(args[7]) &&
      args[8] === '--json' &&
      args[9] === RUN_LIST_FIELDS
    )
  }
  return false
}

/**
 * One gh call's JSON answer, the call checked by isReadOnlyGh first; a failed call is refused, or answered by `failed`
 * (given gh's answer) where the caller takes a failure as an answer (the update walk's missing workflow).
 */
function ghJson(io, args, what, failed = (r) => refuse(`gh could not read ${what} (exit ${r.status})`)) {
  if (!isReadOnlyGh(args)) refuse(`the tool would call gh ${args.join(' ')}, which is no read-only call`)
  const r = io.gh(args)
  if (r.status !== 0) return failed(r)
  try {
    return JSON.parse(r.stdout)
  } catch {
    refuse(`gh's answer for ${what} is no JSON`)
  }
}

/** gh api --paginate's answer: the pages' arrays, which gh writes one after another. */
function paginated(io, path, what) {
  const args = ['api', '--hostname', GH_HOSTNAME, '--paginate', path]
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
  const v = ghJson(io, ['release', 'view', tag, '--repo', GH_REPO_ARG, '--json', RELEASE_VIEW_FIELDS], `the release ${tag}`)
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
/**
 * The blob `path` at the commit `commit`, or null where the tree there lists no such file. git ends with 128 for a file
 * the clone lacks too (GIT_NO_LAZY_FETCH): that is refused (notInClone). `where` names the file and the tag.
 */
function blobAt(checkout, commit, path, where) {
  try {
    return git(checkout, ['cat-file', 'blob', `${commit}:${path}`])
  } catch (err) {
    if (err?.status !== 128) refuse(`${where} cannot be read from the checkout (${gitFault(err)})`)
    if (treeLists(checkout, commit, path, where)) refuse(notInClone(where))
    return null
  }
}
/**
 * Whether the tree at the commit `commit` lists `path`, whether or not the clone holds its content. git ends with a code
 * of its own where the clone lacks a tree on the way (`git clone --filter=tree:<n>`: 128 for the first, 1 for a folder's).
 */
function treeLists(checkout, commit, path, where) {
  try {
    return git(checkout, ['ls-tree', '--full-tree', '--name-only', commit, '--', path]).length > 0
  } catch (err) {
    if (typeof err?.status === 'number') refuse(`${where}: the checkout does not hold the tag's file list (a partial clone, or a damaged one): run the check from a full clone`)
    refuse(`${where} cannot be read from the checkout (${gitFault(err)})`)
  }
}
/** The refusal of a file (`where`) that the tag's tree lists and the clone does not hold: a partial or a damaged clone. */
const notInClone = (where) => `${where}: the tag holds this file, but the checkout does not hold its content (a partial clone, or a damaged one): run the check from a full clone`
/** What `git cat-file <mode>` answers for `names`, one name a line on its input (no shell). */
function catFile(checkout, mode, names) {
  try {
    return execFileSync('git', ['--no-replace-objects', '-C', checkout, 'cat-file', mode], {
      env: gitEnv(),
      input: names.map((name) => `${name}\n`).join(''),
      stdio: ['pipe', 'pipe', 'ignore'],
      timeout: 60_000,
      windowsHide: true,
      maxBuffer: 268_435_456
    })
  } catch (err) {
    refuse(`the release tags' files could not be read from the checkout (${gitFault(err)})`)
  }
}
/**
 * The blobs `<rev>:<path>` of `specs` in one `git cat-file --batch`, each rev a tag's `refs/tags/<tag>`: each a Buffer,
 * or null where the tag's tree lists no such file. git answers `missing` for a file the clone lacks too: that is refused
 * (refuseNotInClone).
 */
function blobsAt(checkout, specs) {
  if (specs.length === 0) return []
  const out = catFile(checkout, '--batch', specs.map(([rev, path]) => `${rev}:${path}`))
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
  refuseNotInClone(checkout, specs.filter((_, i) => blobs[i] === null))
  return blobs
}
/**
 * Refuses the first of `specs`, each answered `missing`, whose tag's tree lists the file: the tag holds it and the clone
 * does not (issue #1076), whatever the cause (`git clone --filter`, a lost object). The clone's settings are not asked:
 * they may name no filter, or name one in a clone that holds every file. Tags of one tree are asked once.
 */
function refuseNotInClone(checkout, specs) {
  if (specs.length === 0) return
  const trees = catFile(checkout, '--batch-check=%(objectname)', specs.map(([rev]) => `${rev}^{tree}`)).toString('utf8').split('\n')
  const asked = new Set()
  for (const [i, [rev, path]] of specs.entries()) {
    const at = `${trees[i]}:${path}`
    if (asked.has(at)) continue
    asked.add(at)
    const where = `${path} at ${rev.replace('refs/tags/', '')}`
    if (treeLists(checkout, rev, path, where)) refuse(notInClone(where))
  }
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

/**
 * Every asset (gh's list for `of`, the draft or the published release) is the assets folder's file of exactly its name,
 * with GitHub's size and sha256, and the folder holds no other file; `differs(name)` is the refusal of a file that differs.
 */
function sameAsFolder(assets, local, of, differs) {
  for (const asset of assets) {
    const digest = digestOf(asset, of)
    const file = local.get(asset.name)
    if (file === undefined) refuse(`the assets folder holds no file named exactly ${asset.name}, an asset of ${of}`)
    if (file.size !== asset.size || file.sha256 !== digest) refuse(differs(asset.name))
  }
  for (const name of local.keys()) if (!assets.some((a) => a.name === name)) refuse(`the assets folder holds ${name}, which is no asset of ${of}`)
}

/** The files of the assets folder, or of the `folder` folder, by their exact names: `Map<name, { path, size, sha256 }>`. */
function localAssets(dir, folder = 'assets') {
  let names
  try {
    names = readdirSync(dir)
  } catch (err) {
    refuse(`the ${folder} folder ${dir} cannot be listed (${codeOf(err)})`)
  }
  const out = new Map()
  for (const name of names) {
    const path = join(dir, name)
    if (!lstatSync(path).isFile()) refuse(`the ${folder} folder ${dir} holds ${name}, which is not a regular file`)
    out.set(name, { path, ...measure(path) })
  }
  return out
}

/** An update file's name (record §4.2): the extension in its own letter case, outside the HilbertRaum-* prefix; `where` holds it. */
function checkUpdateFileName(core, name, where) {
  if (!name.endsWith(UPDATE_FILE_EXTENSION)) refuse(`${where}'s ${name} ends with ${UPDATE_FILE_EXTENSION} in another letter case`)
  if (core.memberName.foldMemberName(name).startsWith(RELEASE_PREFIX)) refuse(`the update file ${name} is named inside the HilbertRaum-* prefix that the start files and the sell gate scan (record §4.2)`)
}

/** Whether the file at `path` begins as an update file whose member 0 is `envelope` (record §4.3): the header's name, then the bytes. */
function hasMemberZero(path, name, envelope) {
  const head = Buffer.alloc(512 + envelope.length)
  const fd = openSync(path, 'r')
  try {
    for (let got = 0; got < head.length; ) {
      const n = readSync(fd, head, got, head.length - got, got)
      if (n === 0) return false
      got += n
    }
  } finally {
    closeSync(fd)
  }
  return head.toString('latin1', 0, name.length + 1) === `${name}\0` && head.subarray(512).equals(envelope)
}

/**
 * The files of the mirror-only folder (--mirror-only; issue #1078; the header): each an update file of this release, whose
 * envelope is `envelope`, under a name no asset of `assets` (gh's list for `of`) has; an empty folder is refused.
 */
function mirrorOnlyFiles(core, dir, envelope, assets, of) {
  const fold = core.memberName.foldMemberName
  const envelopeName = core.memberName.ENVELOPE_MEMBER_NAME
  const files = localAssets(dir, 'mirror-only')
  if (files.size === 0) refuse(`the mirror-only folder ${dir} is empty: it holds the update files for the mirror only (record §9.4); leave --mirror-only out when the release has none`)
  for (const [name, file] of files) {
    if (!fold(name).endsWith(UPDATE_FILE_EXTENSION)) refuse(`the mirror-only folder holds ${name}, which is no update file (*${UPDATE_FILE_EXTENSION})`)
    checkUpdateFileName(core, name, 'the mirror-only folder')
    const asset = assets.find((a) => fold(a.name) === fold(name))
    if (asset !== undefined) refuse(`the mirror-only folder holds ${name}, and ${of} carries the asset ${asset.name}: a mirror-only file is on no GitHub release (record §9.4)`)
    if (!hasMemberZero(file.path, envelopeName, envelope)) refuse(`the mirror-only folder's ${name} is no update file of this release: its member 0 is not the release's ${envelopeName} byte for byte`)
  }
  return files
}

// ---- the trust core's answers ----------------------------------------------------------------------------------------

/** A keys.json's bytes read through readKeysFile; unreadable refused by name; `{ keys }` (an empty set allowed here). */
function readKeySet(core, tag, bytes) {
  const read = core.bundleCheck.readKeysFile(bytes)
  if (!read.valid) refuse(`the keys.json of ${tag} does not read (${read.fault})`)
  return read.keys
}

/**
 * The key set git holds at the tag `tag` (refs/tags/ only), through readKeysFile; absent, unreadable or empty refused
 * by name. A v* tag's keys.json comes from the tags' one `cat-file --batch` (`facts`); another tag's (a release tag that
 * is no v* tag) is read on its own.
 */
function keySetAtTag(core, facts, tag, missing = `the checkout holds no tag ${tag}: fetch every tag (git fetch --tags) first`) {
  let bytes
  const at = facts.tags.findIndex((t) => t.tag === tag)
  if (at >= 0) bytes = facts.keyFiles[at]
  else {
    const commit = commitOf(facts.checkout, `refs/tags/${tag}`)
    if (commit === null) refuse(missing)
    bytes = blobAt(facts.checkout, commit, KEYS_JSON, `${KEYS_JSON} at ${tag}`)
  }
  if (bytes === null) refuse(`the keys.json of ${tag} is absent at the tag`)
  const keys = readKeySet(core, tag, bytes)
  if (keys.length === 0) refuse(`the keys.json of ${tag} holds no key (an empty key set): the key ceremony comes first`)
  return keys
}

/** `bytes` (an envelope) verified under each key set of `sets`; every one must verify; the payload's bytes. */
function verifiedUnderEach(core, bytes, sets, what) {
  let payload = null
  for (const set of sets) {
    const verified = core.envelope.verifyEnvelope(bytes, set.keys, set.running)
    if (!verified.verified) {
      const why =
        set.standFor === true
          ? 'the empty list stands for every published stable release from release 1 on, each a release Kits may run (record §9.3 step 4)'
          : set.listed === false
            ? 'a Kit may have updated to that published stable release and embeds its key set (record §9.3 step 4)'
            : "every supported tag's key set must verify one of its signatures (record §2.2)"
      refuse(`${what} verifies under no key of ${set.name} (${verified.refusal.code}): ${why}`)
    }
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

/**
 * The owner's addresses in the tagged tree (step 1), read as text at `commit`, the release tag's: never the tool's own
 * tree's, which may be newer. A tag from before the module holds no address, said in a line; a module the tree lists and
 * this checkout does not hold is refused, not taken for one. The text is not parsed, so what could hide an address from
 * the three reads is refused too: a constant's line written twice (one of them in a block comment, say), and a
 * placeholder host on any other line but a `//` comment (a fourth address).
 */
function checkTypedAddresses(io, checkout, commit, tag) {
  const where = `${UPDATE_ADDRESS_MODULE} at ${tag}`
  const untyped = "no release of any kind ships before the owner's addresses are typed (record §3.3; O4, O15)"
  const bytes = blobAt(checkout, commit, UPDATE_ADDRESS_MODULE, where)
  if (bytes === null) {
    io.print(`${TOOL}: ${where}: no such file, so no address to check`)
    return
  }
  const text = bytes.toString('utf8')
  const typed = TYPED_ADDRESSES.map((name) => {
    const found = [...text.matchAll(new RegExp(`^export const ${name}(?:: string)? = (['"])(.+)\\1;?$`, 'gm'))]
    if (found.length === 0) refuse(`${where}: ${name} cannot be read (the tool reads one line: export const ${name} = '<address>')`)
    if (found.length > 1) refuse(`${where}: ${name} is written ${found.length} times, and the tool cannot tell which one the app holds: write it once`)
    const value = found[0][2]
    if (PLACEHOLDER_HOST.test(value)) refuse(`${where}: ${name} is still the placeholder ${value}: ${untyped}`)
    return `${name} ${value}`
  })
  const other = text.split('\n').find((line) => !/^\s*\/\//.test(line) && PLACEHOLDER_HOST.test(line))
  if (other !== undefined) refuse(`${where}: a placeholder still stands in the line ${other.trim()}: ${untyped}`)
  io.print(`${TOOL}: ${where}: ${typed.join(', ')}`)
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
 * The supported Kit tags (G-25): a JSON array in git at the release tag's commit (T5.3 review B-1), each entry an object
 * of exactly `tag` (a release tag `v<version>`, its version keeping the writer duties), `first_kit_build` (`YYYY-MM-DD`)
 * and `support_end` (`YYYY-MM`, the latest `config/kit-support.txt` month of any Kit built from the tag); no tag twice
 * (after the A-Z fold). Sorted oldest first (SemVer).
 */
function supportedTags(core, duties, checkout, commit, releaseTag) {
  const bytes = blobAt(checkout, commit, SUPPORTED_TAGS_FILE, `${SUPPORTED_TAGS_FILE} at ${releaseTag}`)
  if (bytes === null) refuse(`the release tag ${releaseTag} holds no ${SUPPORTED_TAGS_FILE}`)
  return readSupportedTags(core, duties, bytes, releaseTag)
}

/**
 * The pure reading of supported-tags.json's `bytes` (the list's form above; T5.7 m-6: exported, so a row reads the
 * committed file through it on every PR): the entries oldest first, or a CheckRefusal naming the file `at` the tag (or
 * the place) the bytes come from.
 */
export function readSupportedTags(core, duties, bytes, at) {
  const fail = (why) => refuse(`${SUPPORTED_TAGS_FILE} at ${at} ${why}`)
  // readStrictJson reads an object: the list is read inside one, after the byte-order mark is looked for at its start.
  // That object must hold `list` alone, so the file is one JSON value and nothing more: members after it (`[] , "x": 1`)
  // would be keys of their own (P5 exit review A L-1).
  const bom = bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf
  const read = bom ? { ok: false, refusal: { duty: 'byte-order-mark' } } : readStrictJson(Buffer.concat([Buffer.from('{"list":'), bytes, Buffer.from('}')]))
  if (!read.ok) fail(`does not read as JSON a writer writes (${read.refusal.duty})`)
  const list = read.value.list
  if (Object.keys(read.value).length !== 1 || !Array.isArray(list)) fail('is no JSON array')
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

// ---- the stand-in snapshot -----------------------------------------------------------------------------------------------

const UPDATE_FS = Object.freeze({ open: (path, flags) => fsp.open(path, flags), rename: (from, to) => fsp.rename(from, to), unlink: (path) => fsp.unlink(path) })

/** A folder this tool made, its files unlinked by name, then the folder removed (it holds regular files only). */
function removeOwnFolder(dir) {
  for (const name of readdirSync(dir)) unlinkSync(join(dir, name))
  rmdirSync(dir)
}

/**
 * An apply script's name table (record §5.5): `Map<member, install_as>` from the lines of the form with the script's own
 * comment sign (`script`: `apply.cmd` or `apply.sh`, NAME_TABLE_SIGNS); a line that holds `hilbertraum-name-table:` in
 * any other form, or with the other script's sign, and a member named twice, are refused (T5.3 review m-2).
 */
export function nameTableOf(text, script) {
  const signs = NAME_TABLE_SIGNS[script]
  if (signs === undefined) throw new TypeError(`nameTableOf reads ${Object.keys(NAME_TABLE_SIGNS).join(' or ')}`)
  const table = new Map()
  for (const [i, raw] of text.split('\n').entries()) {
    const line = raw.replace(/\r$/, '')
    if (!line.includes(NAME_TABLE_MARK)) continue
    const m = NAME_TABLE_LINE.exec(line)
    if (m === null) return { fault: `has a line not of the form at line ${i + 1}` }
    if (!signs.includes(line.slice(0, line.indexOf(' ')))) return { fault: `has a line with the other script's comment sign at line ${i + 1}` }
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
  if (carried.size === 0) {
    await checked.close()
    refuse(`the update file ${name} carries no app of ${payload.version}`)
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
    const read = nameTableOf(text, script)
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
/**
 * Whether the parsed version `a`'s line (major.minor) is newer than `b`'s: a fix release's Latest is a newer line's
 * release (record §9.3 steps 4 and 6, §9.6). The one test of the kind check before the publish and of post's after it
 * (P5 exit review A L-2).
 */
function newerLine(core, a, b) {
  const { parseSemver, compareSemver } = core.version
  const line = (s) => parseSemver(`${s.major}.${s.minor}.0`)
  return compareSemver(line(a), line(b)) > 0
}

/** The make_latest decision for the kind (G-11 (a), record §9.3 step 5). */
function makeLatestLine(kind, latest) {
  if (kind === 'kit') return `${TOOL}: make_latest: publish with pre-release unticked and "Set as latest" ticked (a Kit release; G-11 (a))`
  if (kind === 'fix') return `${TOOL}: make_latest: publish with pre-release unticked and "Set as latest" unticked: Latest stays ${latest ?? 'the newer line'} (an older line's fix release; record §9.6)`
  return `${TOOL}: make_latest: publish with pre-release ticked: a DIY release never becomes Latest (G-11 (a); GAP-38)`
}

/**
 * The releases on GitHub (gh api …/releases, every page; drafts included, which gh lists to the repository's writers):
 * `{ tag, draft, prerelease, stable, version, semver }`, `stable` for a published v* release not flagged pre-release.
 */
function publishedReleases(core, io) {
  const list = paginated(io, `repos/${REPOSITORY}/releases?per_page=100`, 'the published releases')
  if (!list.every((r) => isObject(r) && typeof r.tag_name === 'string')) refuse("gh's answer for the published releases lists a release without a tag")
  if (!list.every((r) => typeof r.draft === 'boolean' && typeof r.prerelease === 'boolean')) refuse("gh's answer for the published releases lists a release without its draft and pre-release flags")
  return list.map((r) => {
    const version = versionOfTag(r.tag_name)
    const semver = version === null ? null : core.version.parseSemver(version)
    return { tag: r.tag_name, draft: r.draft, prerelease: r.prerelease, stable: !r.draft && !r.prerelease && semver !== null, version, semver }
  })
}

/** GitHub's commit of the tag `tag` compared with the checkout's (T5.3 review m-5); GitHub's commit. */
function compareTagCommit(io, checkout, tag) {
  const remote = ghJson(io, apiArgs(`repos/${REPOSITORY}/commits/refs/tags/${tag}`), `the commit of the tag ${tag}`)
  const sha = isObject(remote) && typeof remote.sha === 'string' && /^[0-9a-f]{40}$/.test(remote.sha) ? remote.sha : refuse(`gh's answer for the commit of the tag ${tag} names no commit`)
  const local = commitOf(checkout, `refs/tags/${tag}`)
  if (local !== sha) refuse(`the checkout's tag ${tag} is the commit ${local}, the published tag the commit ${sha}`)
  return sha
}

/**
 * The checkout's tags, read the same way by both checks (record §9.3 step 4; T5.3 review B-1, M-2, m-5; its re-check,
 * record gap 1, N-3): the release tag's commit (the checkout must hold it), supported-tags.json at that commit, the
 * releases on GitHub, every v* tag's keys.json in one `cat-file --batch` (a v* tag whose name is no v<version> and whose
 * keys.json holds a key refused), release 1 (the lowest v<version> tag other than the release's own whose keys.json
 * holds a key), every v* tag compared with GitHub's commit, and the supported tags the checks run for: the list as
 * written, or, once release 1 exists, an empty list standing for every published stable release from release 1 on below
 * the release (none: the checks run with no supported tag). Prints the list's line (a non-empty list's published stable
 * releases from release 1 on below its oldest tag named in a warning) and the tags' line. `supported`: the tags the
 * checks that run per supported tag run for (`standFor` on each member an empty list stands for); `list`: as written.
 */
function readTags(core, duties, io, checkout, releaseTag) {
  const { parseSemver, compareSemver } = core.version
  const tagCommit = commitOf(checkout, `refs/tags/${releaseTag}`)
  if (tagCommit === null) refuse(`the checkout holds no tag ${releaseTag}, the release's tag: fetch every tag (git fetch --tags) first`)
  const list = supportedTags(core, duties, checkout, tagCommit, releaseTag)
  const published = publishedReleases(core, io)
  const vTags = releaseTags(checkout)
  const tags = vTags
    .map((tag) => ({ tag, semver: parseSemver(tag.slice(1)) }))
    .filter((t) => t.semver !== null)
    .sort((a, b) => compareSemver(a.semver, b.semver))
  // The v* tags whose name is no v<version>, which the release-1 search does not read: their keys.json is read in the
  // same batch, and one that holds a key is refused (T5.3 re-check N-3).
  const nameOnly = vTags.filter((tag) => parseSemver(tag.slice(1)) === null)
  const blobs = blobsAt(checkout, [...tags.map((t) => t.tag), ...nameOnly].map((tag) => [`refs/tags/${tag}`, KEYS_JSON]))
  const keyFiles = blobs.slice(0, tags.length)
  for (const [i, tag] of nameOnly.entries()) {
    const bytes = blobs[tags.length + i]
    if (bytes !== null && readKeySet(core, tag, bytes).length > 0) refuse(`the tag ${tag}'s keys.json holds a key, but ${tag} is no release tag v<version>: release 1 and the key sets are looked for among v<version> tags only (record §9.3 step 4)`)
  }
  // Release 1: the lowest v* tag whose keys.json at the tag holds a key (no earlier build embeds the production keys);
  // the record's release 1 is one other than the release's own. A keys.json that does not read stops the search.
  let first = -1
  let firstOther = -1
  for (let i = 0; i < tags.length && (first < 0 || firstOther < 0); i++) {
    if (keyFiles[i] === null) continue
    if (readKeySet(core, tags[i].tag, keyFiles[i]).length === 0) continue
    if (first < 0) first = i
    if (firstOther < 0 && tags[i].tag !== releaseTag) firstOther = i
  }
  const read = [releaseTag, ...[...tags.map((t) => t.tag), ...nameOnly].filter((t) => t !== releaseTag)]
  let tagSha = null
  for (const tag of read) {
    const sha = compareTagCommit(io, checkout, tag)
    if (tag === releaseTag) tagSha = sha
  }
  const release1 = firstOther < 0 ? null : tags[firstOther]
  const at = `${TOOL}: ${SUPPORTED_TAGS_FILE} at ${releaseTag} (${tagCommit})`
  // The published stable releases from release 1 on below `bound` (null: no bound), oldest first.
  const fromRelease1 = (bound) =>
    published
      .filter((r) => r.stable && compareSemver(r.semver, release1.semver) >= 0 && (bound === null || compareSemver(r.semver, bound) < 0))
      .sort((a, b) => compareSemver(a.semver, b.semver))
  // Both sets below hold only what GitHub flags published stable at the check (T5.3 re-check 2, N-1; record §9.3 step
  // 4): when release 1 itself is not (a first keyed tag that was a DIY release, or a Kit release changed after its Kits
  // were built, which the tool cannot tell apart) and lies below where the set starts, the line printed names it.
  const release1Stable = release1 !== null && published.some((r) => r.stable && r.tag === release1.tag)
  const release1Outside = release1 === null ? '' : `; release 1 (${release1.tag}) is no published stable release on GitHub (a pre-release, a draft or no release): not verified under`
  let supported = list
  if (list.length === 0 && release1 !== null) {
    // Record §9.3 step 4 (T5.3 re-check, record gap 1): once release 1 exists, an empty list stands for every published
    // stable release from release 1 on below the release; every check that runs per supported tag runs for each.
    const bound = parseSemver(versionOfTag(releaseTag) ?? '')
    const below = bound === null ? '' : ` below ${releaseTag}`
    supported = fromRelease1(bound).map((r) => ({ tag: r.tag, version: r.version, semver: r.semver, standFor: true }))
    const outside = !release1Stable && (bound === null || compareSemver(release1.semver, bound) < 0) ? release1Outside : ''
    io.print(
      supported.length > 0
        ? `${at}: no supported tag listed, and release 1 (${release1.tag}) exists: the empty list stands for every published stable release from release 1 on${below}: ${supported.map((t) => t.tag).join(', ')} (record §9.3 step 4: no Kit batch built yet, or a list left empty by mistake)${outside}`
        : `${at}: no supported tag listed, and release 1 (${release1.tag}) exists: no published stable release from release 1 on ${bound === null ? 'exists' : `lies${below}`}, so the checks run with no supported tag (record §9.3 step 4)${outside}`
    )
  } else {
    io.print(list.length === 0
      ? `${at}: no supported tag yet`
      : `${at}: ${plural(list.length, 'supported tag')}, oldest first: ${list.map((t) => `${t.tag} (first Kit ${t.firstKitBuild}, support_end ${t.supportEnd})`).join(', ')}`)
    // A non-empty list is taken as written; the left-out warning names the published stable releases from release 1 on
    // below its oldest tag, the releases it does not verify under (T5.3 re-check N-3), and release 1 when it lies below
    // that tag and is no published stable release (T5.3 re-check 2, N-1).
    const left = list.length === 0 || release1 === null ? [] : fromRelease1(list[0].semver).map((r) => r.tag)
    const outside = list.length > 0 && release1 !== null && !release1Stable && compareSemver(release1.semver, list[0].semver) < 0 ? release1Outside : ''
    if (left.length > 0) {
      io.print(`${TOOL}: warning: ${SUPPORTED_TAGS_FILE} at ${releaseTag} leaves out ${left.join(', ')}, ${left.length === 1 ? 'a published stable release' : 'published stable releases'} from release 1 on below its oldest tag ${list[0].tag}: not verified under (a support that ended at its support_end, G-25, or a forgotten entry: the tool cannot tell which; record §9.3 step 4)${outside}`)
    } else if (outside !== '') {
      io.print(`${TOOL}: warning: ${SUPPORTED_TAGS_FILE} at ${releaseTag} starts at ${list[0].tag}${outside}`)
    }
  }
  // "release 1 is this release" when the release's own tag is the lowest keyed one (T5.3 re-check 2, N-2): the lines
  // above name release 1 among the other tags.
  io.print(`${TOOL}: the checkout's tags read are GitHub's commits (${plural(read.length, 'tag')}, ${releaseTag} first); release 1 is ${first < 0 ? 'none yet' : tags[first].tag === releaseTag ? `this release, ${releaseTag}` : tags[first].tag}`)
  return { checkout, releaseTag, tagSha, list, supported, release1: release1 === null ? null : release1.tag, published, tags, keyFiles, first }
}

/**
 * Every published v* tag is in the checkout: a release the checkout lacks is refused, never skipped. A draft is no
 * published release: its tag may not exist yet (GitHub makes it at the publish click; T5.3 re-check N-2).
 */
function requirePublishedTags(facts) {
  const local = new Set(facts.tags.map((t) => t.tag))
  for (const r of facts.published) {
    if (!r.draft && r.tag.startsWith('v') && !local.has(r.tag) && commitOf(facts.checkout, `refs/tags/${r.tag}`) === null) refuse(publishedMissing(r.tag))
  }
}

/**
 * The key sets an envelope must verify under (record §9.3 step 4; T5.3 review M-2): every supported tag's (the list's,
 * or the published releases an empty list stands for after release 1), and every published stable v* release's from the
 * oldest supported tag up to (below) `below` (the release's version; null: no bound), oldest first; with no supported
 * tag (before release 1, or no published stable release from release 1 on below the release) the release tag's own; or
 * the throw-away set alone.
 */
function verificationSets(core, facts, below, throwaway) {
  if (throwaway !== null) return [throwaway]
  const { supported } = facts
  if (supported.length === 0) {
    const tag = facts.releaseTag
    return [{ name: `the keys.json of ${tag} (${facts.release1 === null ? 'no supported tag yet' : 'no supported tag'})`, keys: keySetAtTag(core, facts, tag), running: versionOfTag(tag) ?? LOWEST_VERSION, tag, listed: true }]
  }
  const { compareSemver, parseSemver } = core.version
  const bound = below === null ? null : parseSemver(below)
  const listed = supported.map((t) => ({ tag: t.tag, version: t.version, semver: t.semver, listed: true, standFor: t.standFor === true }))
  const between = facts.published
    .filter((r) => r.stable && !supported.some((t) => t.tag === r.tag) && compareSemver(r.semver, supported[0].semver) >= 0 && (bound === null || compareSemver(r.semver, bound) < 0))
    .map((r) => ({ tag: r.tag, version: r.version, semver: r.semver, listed: false, standFor: false }))
  return [...listed, ...between]
    .sort((a, b) => compareSemver(a.semver, b.semver))
    .map((t) => ({
      name: t.standFor ? `the keys.json of ${t.tag} (a published release, for the empty list)` : t.listed ? `the keys.json of ${t.tag}` : `the keys.json of ${t.tag} (a published release)`,
      keys: keySetAtTag(core, facts, t.tag, t.listed && !t.standFor ? undefined : publishedMissing(t.tag)),
      running: t.version,
      tag: t.tag,
      listed: t.listed,
      standFor: t.standFor
    }))
}

/** The kind against the published releases (record §9.3 step 4; T5.3 review M-1); its line. */
function checkKind(core, kind, version, latestTag, published) {
  const { parseSemver, compareSemver } = core.version
  const v = parseSemver(version)
  const latest = parseSemver(versionOfTag(latestTag) ?? '')
  if (latest === null) refuse(`Latest is ${latestTag}, which names no version: the kind cannot be checked against it`)
  const kitRule = "a Kit release is above Latest and every published stable release (record §9.3 step 4); an older line's release is a fix release (--kind fix)"
  const fixRule = "a fix release is below Latest, whose line is newer (record §9.3 step 4, §9.6); the newest line's release is a Kit release (--kind kit)"
  if (kind === 'kit') {
    if (compareSemver(v, latest) <= 0) refuse(`the Kit release ${version} is not above Latest (${latestTag}): ${kitRule}`)
    for (const r of published) if (r.stable && compareSemver(v, r.semver) <= 0) refuse(`the Kit release ${version} is not above the published stable release ${r.tag}: ${kitRule}`)
    return `${TOOL}: the kind: a Kit release, above Latest (${latestTag}) and every published stable release`
  }
  if (compareSemver(v, latest) >= 0) refuse(`the fix release ${version} is not below Latest (${latestTag}): ${fixRule}`)
  if (!newerLine(core, latest, v)) refuse(`the fix release ${version} is of the line ${lineOf(v)}, and so is Latest (${latestTag}): ${fixRule}`)
  return `${TOOL}: the kind: a fix release, below Latest (${latestTag}), whose line ${lineOf(latest)} is newer than ${lineOf(v)}`
}

/**
 * A warning, never a refusal, when `issued` is further from this computer's clock than the reader's own bounds (more than
 * ISSUED_FUTURE_MS ahead, more than ISSUED_OLD_MS behind; T5.3 review m-9): the stand-in runs with its clock at `issued`
 * (R8), which hides what a Kit importing the file today would show.
 */
function printClockWarning(core, io, issued) {
  const at = core.payload.parseIssued(issued)
  if (at === null) return // the writer duties refused it already
  const now = Date.now()
  const clock = new Date(Math.floor(now / 1000) * 1000).toISOString().replace('.000Z', 'Z')
  if (at - now > core.payload.ISSUED_FUTURE_MS) io.print(`${TOOL}: warning: the payload's issued ${issued} is more than one day after this computer's clock (${clock}): a Kit that imports it before then shows UPD-ISSUED-IN-FUTURE`)
  else if (now - at > core.payload.ISSUED_OLD_MS) io.print(`${TOOL}: warning: the payload's issued ${issued} is more than one year before this computer's clock (${clock}): a Kit that imports it now shows UPD-OLD-FILE`)
}

/** One anonymous fetch read no further than `cap` bytes (T5.3 review m-10); refused when the answer is longer. */
async function fetchCapped(io, url, cap, what) {
  const got = await io.fetch(url, cap)
  if (got.status === 200 && got.bytes.length > cap) refuse(`${what} is larger than ${cap} bytes`)
  return got
}

/** The floors a supported tag stated at sale: its own published envelope's `requires`, verified under its keys.json. */
async function floorsStatedAtSale(core, io, set) {
  const url = `https://github.com/${REPOSITORY}/releases/download/${set.tag}/${core.memberName.ENVELOPE_MEMBER_NAME}`
  const got = await fetchCapped(io, url, core.envelope.ENVELOPE_MAX_BYTES, `the published envelope of the supported tag ${set.tag}`)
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
async function checkEngines(core, io, facts, payload, confirmed) {
  const yamlReader = await loadRuntimeSourcesReader(TOOL)
  // Release 1 (the tags' batch, readTags): the lowest v* tag whose keys.json holds a key, the release's own included.
  const fromRelease1 = facts.first < 0 ? [] : facts.tags.slice(facts.first)
  const pins = new Map()
  const yamls = blobsAt(facts.checkout, fromRelease1.map((t) => [`refs/tags/${t.tag}`, RUNTIME_SOURCES_FILE]))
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

/**
 * The update-walk gate (W-35): a green run on the tag's commit (`sha`, GitHub's, compared with the checkout's by readTags)
 * of the workflow UPDATE_WALK_NAME started by one of UPDATE_WALK_EVENTS (CF-92), or the owner's typed reason. The run's
 * workflow name and event are printed; a green run of another name or event is named in the refusal, never counted.
 */
function checkWalk(io, sha, waiver) {
  let failed = null
  const runs = ghJson(io, ['run', 'list', '--repo', GH_REPO_ARG, '--workflow', UPDATE_WALK_WORKFLOW, '--commit', sha, '--json', RUN_LIST_FIELDS], `the ${UPDATE_WALK_WORKFLOW} runs`, (r) => {
    failed = r.status
    return []
  })
  const greens = Array.isArray(runs) ? runs.filter((run) => isObject(run) && run.headSha === sha && run.status === 'completed' && run.conclusion === 'success') : []
  const green = greens.find((run) => run.workflowName === UPDATE_WALK_NAME && UPDATE_WALK_EVENTS.includes(run.event))
  if (green !== undefined) {
    io.print(`${TOOL}: update walk: run ${green.databaseId} of ${UPDATE_WALK_WORKFLOW} (workflow ${JSON.stringify(green.workflowName)}, event ${JSON.stringify(green.event)}) on ${sha} is green`)
    return
  }
  const others = greens.map((run) => `run ${run.databaseId}, workflow ${JSON.stringify(run.workflowName)}, event ${JSON.stringify(run.event)}`)
  const why =
    failed !== null
      ? `no ${UPDATE_WALK_WORKFLOW} run could be read for ${sha} (gh exit ${failed})`
      : others.length === 0
        ? `no green ${UPDATE_WALK_WORKFLOW} run on ${sha}`
        : `no green ${UPDATE_WALK_WORKFLOW} run on ${sha} of the workflow ${JSON.stringify(UPDATE_WALK_NAME)} started by ${UPDATE_WALK_EVENTS.join(' or ')} (not counted: ${others.join('; ')})`
  if (waiver === undefined) refuse(`${why}: a release offered to Kits needs a green update walk on the tag's commit, or the owner's reason with --walk-waiver`)
  io.print(`${TOOL}: WALK WAIVED: ${why}; the owner's reason, for the release record: ${JSON.stringify(waiver)}`)
}

/** The pre-publish check (record §9.3 step 4). */
async function checkPre(core, duties, options, io) {
  const checkout = resolve(options.checkout)
  const throwawayFile = options.throwawayKeys
  // The throw-away override's rule (rule 6): a dry run's tag never starts with v (T5.3 review m-6).
  if (throwawayFile !== undefined && options.tag.startsWith('v')) refuse(`--throwaway-keys is refused for the tag ${options.tag}: a dry run's tag never starts with v (rule 6); a v* release is verified under its tags' keys only`)
  if (commitOf(checkout, 'HEAD') === null) refuse(`the checkout ${checkout} is no git checkout at a commit`)
  // 1. The tags: the list at the release tag, release 1, every tag read against GitHub's.
  const facts = readTags(core, duties, io, checkout, options.tag)
  const { supported } = facts
  // The list's entries only: support_end is no fact of a release an empty list stands for.
  const month = new Date().toISOString().slice(0, 7)
  for (const t of facts.list) if (t.supportEnd < month) io.print(`${TOOL}: warning: the supported tag ${t.tag} is past its support_end ${t.supportEnd}: it may leave ${SUPPORTED_TAGS_FILE} (G-25)`)
  // The addresses the tag ships with, whatever the kind: a DIY release's app shows them too.
  checkTypedAddresses(io, checkout, facts.tagSha, options.tag)

  // 2. The draft: every asset uploaded with GitHub's sha256, whatever the kind (T5.3 review m-4).
  const draft = releaseView(io, options.tag)
  if (!draft.isDraft) refuse(`the release ${options.tag} is published already, no draft: run the post-publish check (post)`)
  for (const asset of draft.assets) {
    if (asset.state !== 'uploaded') refuse(`the draft's asset ${asset.name} is not uploaded (${asset.state})`)
    digestOf(asset, 'the draft')
  }
  const envelopeName = core.memberName.ENVELOPE_MEMBER_NAME
  const fold = core.memberName.foldMemberName
  if (options.kind === 'diy') {
    // Every published v* tag is in the checkout, before a DIY approval too (T5.3 re-check N-1).
    requirePublishedTags(facts)
    if (!draft.isPrerelease) refuse(`the DIY release ${options.tag} is not flagged pre-release: published so, it would become Latest, which serves no envelope (G-11 (a); GAP-38)`)
    const envelopeAsset = draft.assets.find((a) => fold(a.name) === fold(envelopeName))
    if (envelopeAsset !== undefined) refuse(`the DIY release ${options.tag} carries ${envelopeAsset.name}: only Kit and fix releases carry an envelope (G-22); check it with --kind kit or --kind fix`)
    const updateFile = draft.assets.find((a) => fold(a.name).endsWith(UPDATE_FILE_EXTENSION))
    if (updateFile !== undefined) refuse(`the DIY release ${options.tag} carries ${updateFile.name}: an update file holds an envelope as its member 0, and only Kit and fix releases carry one (G-22)`)
    io.print(makeLatestLine('diy'))
    io.print(`${TOOL}: approved for publishing: ${options.tag} (diy)`)
    return
  }
  if (draft.isPrerelease) refuse(`the ${options.kind === 'kit' ? 'Kit' : 'fix'} release ${options.tag} is still flagged pre-release: untick it on the draft first; Kits take stable releases only (G-11 (a))`)
  const local = localAssets(resolve(options.assets))
  sameAsFolder(draft.assets, local, 'the draft', (name) => `the assets folder's ${name} is not the draft's asset (its size or sha256 differs)`)
  io.print(`${TOOL}: the draft ${options.tag}: ${plural(draft.assets.length, 'asset')}, each the assets folder's file of that name, size and sha256`)

  // 3. The envelope under every key set a Kit may embed (or the tag's own before release 1, or the throw-away set).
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
  const sets = verificationSets(core, facts, versionOfTag(options.tag), throwaway)
  const payloadBytes = verifiedUnderEach(core, envelope, sets, `the draft's ${envelopeName}`)
  io.print(`${TOOL}: the envelope verifies under ${sets.map((s) => `${s.name} (${plural(s.keys.length, 'key')})`).join(', ')}`)

  // 4. The payload: first CI's on the draft, byte for byte (T5.7 m-3).
  const ciPayload = local.get(PAYLOAD_ASSET)
  if (ciPayload === undefined) refuse(`the draft carries no ${PAYLOAD_ASSET}, CI's payload, which release.yml's payload job puts on every draft: a Kit or fix release's signed payload is held to CI's (record §9.3 step 4)`)
  if (ciPayload.size !== payloadBytes.length || !readFileSync(ciPayload.path).equals(payloadBytes)) {
    refuse(`the draft's ${PAYLOAD_ASSET} is not the envelope's payload byte for byte: the release was signed over another payload than CI's (the signer's --payload is the draft's ${PAYLOAD_ASSET}, record §9.3 step 2)`)
  }
  io.print(`${TOOL}: the draft's ${PAYLOAD_ASSET} (CI's payload) is the envelope's payload byte for byte`)
  const otherVersions = facts.published.map((r) => r.version).filter((v) => v !== null)
  const duty = duties.payloadDuties(payloadBytes, { otherVersions })
  if (duty !== null) refuse(`the envelope's payload breaks a writer duty: ${duty.duty}: ${duty.message}`)
  const payload = JSON.parse(payloadBytes.toString('utf8'))
  io.print(`${TOOL}: the payload keeps the writer duties; its version was compared with ${plural(otherVersions.length, 'published release')} for a case-only twin`)
  const warning = duties.versionLogWarning(payload.version)
  if (warning !== null) io.print(`${TOOL}: warning: ${warning.message}`)
  printClockWarning(core, io, payload.issued)
  if (throwaway === null && payload.version !== versionOfTag(options.tag)) refuse(`the envelope's payload is the version ${payload.version}, not the release tag ${options.tag}'s`)
  if (throwaway !== null) io.print(`${TOOL}: the payload's version ${payload.version}; the release tag ${options.tag} (a dry run: not compared)`)
  requirePublishedTags(facts)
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
  const latest = ghJson(io, apiArgs(`repos/${REPOSITORY}/releases/latest`), 'the Latest release')
  const latestTag = isObject(latest) && typeof latest.tag_name === 'string' ? latest.tag_name : refuse("gh's answer for the Latest release names no tag")
  io.print(checkKind(core, options.kind, payload.version, latestTag, facts.published))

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
  await checkEngines(core, io, facts, payload, options.confirmEngineBreak ?? [])

  // 8. The stand-in snapshot over every update file.
  const updateFiles = [...local.keys()].filter((n) => fold(n).endsWith(UPDATE_FILE_EXTENSION))
  for (const n of updateFiles) checkUpdateFileName(core, n, 'the draft')
  if (updateFiles.length === 0) refuse(`the draft carries no update file (*${UPDATE_FILE_EXTENSION})`)
  const runs = scopeSets.length > 0
    ? scopeSets.map((s) => ({ keys: s.keys, running: s.running }))
    : [{ keys: sets[0].keys, running: typeof payload.min_upgrade_from === 'string' ? payload.min_upgrade_from : LOWEST_VERSION }]
  const readUpdateFile = async (n, path) => {
    const read = await standIn(core, duties, n, path, envelope, payload, runs)
    io.print(`${TOOL}: ${n}: the stand-in snapshot (HEAD's update reader; no release-1 snapshot yet) checks it on ${read.systems.join(', ')} running ${runs.map((r) => r.running).join(', ')} and stages every member; the name table of ${read.scripts.join(' and ')} is the payload's install_as; the reader's notices, its clock at the payload's issued: ${read.notices.length === 0 ? 'none' : read.notices.join(', ')}`)
    return read.systems
  }
  const carried = new Set()
  for (const n of updateFiles) for (const system of await readUpdateFile(n, local.get(n).path)) carried.add(system)
  // Together the update files carry every system's app (one full file does; T5.3 review m-1).
  const uncarried = SYSTEMS.filter((s) => !carried.has(s))
  if (uncarried.length > 0) refuse(`no update file carries the ${uncarried.join(', ')} app: together the update files carry every system's (one full file does)`)
  // The update files for the mirror only (issue #1078), which no draft lists: the same reading.
  if (options.mirrorOnly !== undefined) {
    for (const [n, file] of mirrorOnlyFiles(core, resolve(options.mirrorOnly), envelope, draft.assets, 'the draft')) {
      io.print(`${TOOL}: ${n}: for the mirror only, on no GitHub release (record §9.4): ${file.size} bytes, sha256 ${file.sha256}`)
      await readUpdateFile(n, file.path)
    }
  }

  // 9. RFC 3161 timestamps on every signed Windows asset.
  for (const [n, file] of local) {
    if (!fold(n).endsWith('.exe')) continue
    const answer = core.authenticode.authenticodeTimestamps(readFileSync(file.path))
    if (answer.fault) refuse(`the Windows asset ${n}: ${answer.fault}: without a valid RFC 3161 timestamp its signature dies with its certificate`)
    if (!answer.signed) io.print(`${TOOL}: ${n}: ${answer.why}: no Authenticode signature, so no timestamp to check`)
    else io.print(`${TOOL}: ${n}: RFC 3161 timestamp${answer.stamps.length === 1 ? '' : 's'} ${answer.stamps.map((s) => `${s.genTime} by ${s.tsa}`).join(', ')}`)
  }

  // 10. The update walk, the link block, the decision.
  checkWalk(io, facts.tagSha, options.walkWaiver)
  const address = await loadUpdateAddress()
  io.print(`${TOOL}: the link block for the buyer email (record §3.2, §3.3; C-18), the per-version page, never a raw asset:`)
  io.print(`${TOOL}:   ${address}/update/${payload.version}`)
  if (PLACEHOLDER_ADDRESS.test(new URL(address).hostname)) io.print(`${TOOL}: warning: the update address is still the placeholder ${address} (P11c types the real one, O15)`)
  io.print(makeLatestLine(options.kind, latestTag))
  if (throwaway !== null) {
    io.print(BANNER_END)
    return
  }
  io.print(`${TOOL}: approved for publishing: ${options.tag} (${options.kind})`)
}

/** The post-publish check (record §9.3 step 6; GAP-38). */
async function checkPost(core, duties, options, io) {
  const checkout = resolve(options.checkout)
  if (commitOf(checkout, 'HEAD') === null) refuse(`the checkout ${checkout} is no git checkout at a commit`)
  const facts = readTags(core, duties, io, checkout, options.tag)
  requirePublishedTags(facts)
  const release = releaseView(io, options.tag)
  if (release.isDraft) refuse(`the release ${options.tag} is still a draft: publish it first`)
  if (options.kind === 'diy' && !release.isPrerelease) refuse(`the DIY release ${options.tag} was published without pre-release: it is Latest or may become it, and serves no envelope; every Kit's check reads 404 until Latest is re-pointed at a Kit release (GAP-38)`)
  if (options.kind !== 'diy' && release.isPrerelease) refuse(`the ${options.kind} release ${options.tag} is flagged pre-release: Kits take stable releases only (G-11 (a))`)
  // The published assets against the folder the pre-publish check approved (T5.3 review m-7).
  if (options.kind !== 'diy') {
    sameAsFolder(release.assets, localAssets(resolve(options.assets)), 'the published release', (name) => `the published asset ${name} is not the assets folder's (its size or sha256 differs): the folder is what the pre-publish check approved`)
    io.print(`${TOOL}: the release ${options.tag}: ${plural(release.assets.length, 'asset')}, each the assets folder's file of that name, size and sha256 (the folder the pre-publish check approved)`)
  }
  const latestRelease = ghJson(io, apiArgs(`repos/${REPOSITORY}/releases/latest`), 'the Latest release')
  const latest = isObject(latestRelease) && typeof latestRelease.tag_name === 'string' ? latestRelease.tag_name : refuse("gh's answer for the Latest release names no tag")
  const { parseSemver } = core.version
  if (options.kind === 'kit' && latest !== options.tag) refuse(`Latest is ${latest}, not the Kit release ${options.tag}: set it as latest (G-11 (a))`)
  if (options.kind === 'diy' && latest === options.tag) refuse(`Latest is the DIY release ${options.tag}, which serves no envelope: every Kit's check reads 404 until Latest is re-pointed at a Kit release (GAP-38)`)
  if (options.kind === 'fix') {
    // Latest is a newer line's release, the kind check's line test (P5 exit review A L-2; _Was:_ only above the release,
    // so a later release of the fix's own line passed).
    const l = parseSemver(versionOfTag(latest))
    const t = parseSemver(versionOfTag(options.tag))
    if (latest === options.tag || l === null || t === null || !newerLine(core, l, t)) refuse(`Latest is ${latest}: an older line's fix release never becomes Latest; re-point Latest at the newer line's release (record §9.6)`)
  }
  io.print(`${TOOL}: ${options.tag} is published (${release.isPrerelease ? 'pre-release' : 'stable'}); Latest is ${latest}`)

  // Latest's envelope, fetched anonymously as every Kit's online check will.
  const envelopeName = core.memberName.ENVELOPE_MEMBER_NAME
  const cap = core.envelope.ENVELOPE_MAX_BYTES
  const got = await fetchCapped(io, `https://github.com/${REPOSITORY}/releases/latest/download/${envelopeName}`, cap, `Latest's ${envelopeName}`)
  if (got.status !== 200) refuse(`releases/latest/download/${envelopeName} answers HTTP ${got.status}: Latest (${latest}) serves no envelope, so every Kit's check fails until Latest is re-pointed at a Kit release (GAP-38)`)
  // Before release 1 the key set is Latest's own; from release 1 on, those of step 3 up to (below) Latest.
  const sets = facts.supported.length === 0 ? verificationSets(core, { ...facts, releaseTag: latest }, null, null) : verificationSets(core, facts, versionOfTag(latest), null)
  const latestPayload = core.envelope.readJsonObject(verifiedUnderEach(core, got.bytes, sets, `Latest's ${envelopeName}`))
  if (latestPayload === null || latestPayload.version !== versionOfTag(latest)) refuse(`Latest's ${envelopeName} is not ${latest}'s: its payload names the version ${JSON.stringify(latestPayload?.version)}`)
  if (latestPayload.channel !== core.payload.STABLE_CHANNEL) refuse(`Latest's ${envelopeName} names the channel ${JSON.stringify(latestPayload.channel)}, not ${core.payload.STABLE_CHANNEL}`)
  const latestAsset = Array.isArray(latestRelease.assets) ? latestRelease.assets.find((a) => isObject(a) && a.name === envelopeName) : undefined
  if (latestAsset === undefined || digestOf(latestAsset, 'Latest') !== sha256(got.bytes)) refuse(`what releases/latest/download serves is not ${latest}'s ${envelopeName} asset`)
  io.print(`${TOOL}: Latest serves its envelope: version ${latestPayload.version}, channel ${latestPayload.channel}, verified under ${sets.map((s) => s.name).join(', ')}`)

  // The release's own payload (for kit, Latest's), and every asset re-hashed from its public address.
  let payload = null
  let envelope = got.bytes
  if (options.kind !== 'diy') {
    if (latest === options.tag) payload = latestPayload
    else {
      const own = await fetchCapped(io, `https://github.com/${REPOSITORY}/releases/download/${options.tag}/${envelopeName}`, cap, `${options.tag}'s ${envelopeName}`)
      if (own.status !== 200) refuse(`the release ${options.tag}'s ${envelopeName} answers HTTP ${own.status}`)
      const ownSets = facts.supported.length === 0 ? sets : verificationSets(core, facts, versionOfTag(options.tag), null)
      payload = core.envelope.readJsonObject(verifiedUnderEach(core, own.bytes, ownSets, `${options.tag}'s ${envelopeName}`))
      if (payload === null || payload.version !== versionOfTag(options.tag)) refuse(`${options.tag}'s ${envelopeName} is not that release's`)
      envelope = own.bytes
    }
  }
  const mirrorOnly = options.mirrorOnly === undefined ? null : mirrorOnlyFiles(core, resolve(options.mirrorOnly), envelope, release.assets, 'the published release')
  for (const asset of release.assets) {
    const digest = digestOf(asset, options.tag)
    // Hashed as a stream, read no further than the size GitHub states (T5.3 review m-10).
    const got = await io.hashUrl(`https://github.com/${REPOSITORY}/releases/download/${options.tag}/${encodeURIComponent(asset.name)}`, asset.size)
    if (got.status !== 200) refuse(`the published asset ${asset.name} answers HTTP ${got.status}`)
    if (got.size !== asset.size || got.sha256 !== digest) refuse(`the published asset ${asset.name} does not re-hash to GitHub's sha256 ${digest}`)
    const member = payload?.files?.find((f) => f.name === asset.name)
    if (member !== undefined && (member.size !== got.size || String(member.sha256).toLowerCase() !== got.sha256)) refuse(`the published asset ${asset.name} is not the payload's ${member.name}`)
  }
  if (payload !== null) for (const member of payload.files ?? []) if (member.role === 'app' && !release.assets.some((a) => a.name === member.name)) refuse(`the published release carries no asset named exactly ${member.name}, an app of its payload`)
  io.print(`${TOOL}: ${plural(release.assets.length, 'published asset')} re-hashed from their public addresses: each GitHub's sha256${payload === null ? '' : ", each payload member the payload's"}`)

  // The second home (record §9.9; O14; T5.12): every asset of the release at <mirror>/<tag>/<asset name>, fetched
  // anonymously and read no further than its size, is GitHub's; a missing or different file is refused by name.
  if (options.mirror === undefined) {
    if (options.kind !== 'diy') refuse(`no mirror given (--mirror): the release's second home is not checked (record §9.9; O14)`)
    io.print(`${TOOL}: no mirror given (--mirror): the DIY release's second home is not checked (record §9.9)`)
  } else {
    const base = mirrorBase(options.mirror)
    const atMirror = async (name, size, digest, differs) => {
      const url = `${base}/${encodeURIComponent(options.tag)}/${encodeURIComponent(name)}`
      const got = await io.hashUrl(url, size)
      if (got.status !== 200) refuse(`the mirror has no ${name} at ${url} (HTTP ${got.status}): the release's second home lacks it (record §9.9; O14)`)
      if (got.size !== size || got.sha256 !== digest) refuse(`the mirror's ${name} at ${url} is not ${differs} ${digest})`)
    }
    for (const asset of release.assets) await atMirror(asset.name, asset.size, digestOf(asset, options.tag), "the published asset (its size or sha256 differs from GitHub's")
    io.print(`${TOOL}: the mirror ${base}: ${plural(release.assets.length, 'asset')} of ${options.tag}, each the published asset's size and GitHub's sha256 (record §9.9; O14)`)
    // The files for the mirror only (issue #1078): GitHub states no sha256 for them, so the local file's is the measure.
    for (const [n, file] of mirrorOnly ?? []) {
      await atMirror(n, file.size, file.sha256, "the mirror-only folder's file (its size or sha256 differs from the local file's")
      io.print(`${TOOL}: the mirror ${base}: ${n}, for the mirror only (record §9.4): the local file's ${file.size} bytes and sha256 ${file.sha256}`)
    }
  }
  io.print(`${TOOL}: post-publish check passed: ${options.tag} (${options.kind})`)
}

/** The mirror's base address as given (an https URL without a credential, a query or a fragment), no trailing `/`. */
function isMirrorBase(text) {
  if (typeof text !== 'string' || /[\s\p{Cc}]/u.test(text)) return false
  let u
  try {
    u = new URL(text)
  } catch {
    return false
  }
  // `?` and `#` in the text, not only a non-empty query or fragment: an empty one (`…/x?`) is refused too.
  return u.protocol === 'https:' && u.username === '' && u.password === '' && !text.includes('?') && !text.includes('#')
}
const mirrorBase = (text) => new URL(text).href.replace(/\/+$/, '')

const OPTION_KEYS = Object.freeze(['stage', 'tag', 'kind', 'checkout', 'assets', 'walkWaiver', 'confirmEngineBreak', 'throwawayKeys', 'mirror', 'mirrorOnly'])

function assertOptions(o) {
  if (!isObject(o) || !Object.keys(o).every((k) => OPTION_KEYS.includes(k) || o[k] === undefined)) throw new TypeError(`checkDraft takes ${OPTION_KEYS.join(', ')}`)
  if (o.stage !== 'pre' && o.stage !== 'post') throw new TypeError('stage is pre or post')
  if (typeof o.tag !== 'string' || o.tag === '' || !KINDS.includes(o.kind) || typeof o.checkout !== 'string') throw new TypeError('tag, kind and checkout are required')
  if (o.kind !== 'diy' && typeof o.assets !== 'string') throw new TypeError('assets is required for a kit or fix check (post: the folder the pre-publish check approved)')
  if (o.stage === 'post' && o.kind === 'diy' && o.assets !== undefined) throw new TypeError('the post-publish check of a DIY release takes no assets folder')
  if (o.walkWaiver !== undefined && (typeof o.walkWaiver !== 'string' || o.walkWaiver.trim() === '' || /[\p{Cc}\u{2028}\u{2029}]/u.test(o.walkWaiver))) throw new TypeError('walkWaiver is one line of text')
  if (o.confirmEngineBreak !== undefined && (!Array.isArray(o.confirmEngineBreak) || !o.confirmEngineBreak.every((f) => typeof f === 'string'))) throw new TypeError('confirmEngineBreak is a list of engine families')
  if (o.throwawayKeys !== undefined && (typeof o.throwawayKeys !== 'string' || o.stage !== 'pre' || o.kind === 'diy')) throw new TypeError('throwawayKeys is a file, for a kit or fix pre-publish check only')
  if (o.stage === 'post' && (o.walkWaiver !== undefined || o.confirmEngineBreak !== undefined)) throw new TypeError('the post-publish check takes tag, kind, checkout, assets, mirror and mirrorOnly only')
  if (o.mirror !== undefined && (o.stage !== 'post' || !isMirrorBase(o.mirror))) throw new TypeError('mirror is the https base address of the release mirror (no credential, query or fragment), for the post-publish check only')
  if (o.mirrorOnly !== undefined && (typeof o.mirrorOnly !== 'string' || o.kind === 'diy')) throw new TypeError('mirrorOnly is the folder of the update files for the mirror only, for a kit or fix check only')
}

/**
 * The check, as the header says. `options`: `{ stage: 'pre'|'post', tag, kind: 'kit'|'fix'|'diy', checkout, assets?,
 * walkWaiver?, confirmEngineBreak?, throwawayKeys?, mirror?, mirrorOnly? }` (assets: required for kit and fix, pre and
 * post; mirror: post only, refused at its step for kit and fix when absent; mirrorOnly: kit and fix, pre and post). `io`:
 * `{ print(line), gh(args) → { status, stdout, stderr }, fetch(url, maxBytes) → Promise<{ status, bytes }>,
 * hashUrl(url, maxBytes) → Promise<{ status, size, sha256 }> }` (fetch and hashUrl anonymous, reading no further than
 * past `maxBytes`; the CLI's run gh and node's fetch). Resolves when approved (pre), passed (post) or, with
 * throwawayKeys, when the dry run's checks passed (nothing approved; the CLI's exit code 3); throws CheckRefusal (the
 * line's text) or TrustCoreError (the loader's line).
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
  `${TOOL}: usage: node scripts/release/check-draft.mjs pre --tag <tag> --kind kit|fix|diy --checkout <clone with every v* tag> [--assets <folder of every draft asset>] [--mirror-only <folder of the update files for the mirror only>] [--walk-waiver <reason>] [--confirm-engine-break <family> ...] [--throwaway-keys <keys.json>]`,
  `${TOOL}: usage: node scripts/release/check-draft.mjs post --tag <tag> --kind kit|fix|diy --checkout <clone with every v* tag> [--assets <the folder the pre-publish check approved>] [--mirror <the mirror's https base address>] [--mirror-only <the mirror-only folder the pre-publish check read>]`,
  `${TOOL}: usage: node scripts/release/check-draft.mjs --help`
].join('\n')

export const HELP = `check-draft: the pre- and post-publish check of a GitHub release (docs/app-updates.md §9.3 steps 4 and 6).

  node scripts/release/check-draft.mjs pre --tag <tag> --kind kit|fix|diy --checkout <clone> [--assets <folder>]
      [--mirror-only <folder>] [--walk-waiver <reason>] [--confirm-engine-break <family> ...]
      [--throwaway-keys <keys.json>]
  node scripts/release/check-draft.mjs post --tag <tag> --kind kit|fix|diy --checkout <clone> [--assets <folder>]
      [--mirror <base>] [--mirror-only <folder>]

pre    before the publish click: the checkout's tags against GitHub's, the owner's three addresses in the tagged tree
       (every kind: none may be a placeholder), the draft, its assets (--assets: a folder holding every asset of the
       draft, the envelope and the update files included), the envelope under every key set a Kit may embed, CI's
       payload on the draft (kit and fix: the envelope's payload byte for byte), the payload and its kind, the
       floors, the engine fields, the stand-in snapshot over every update file, the RFC 3161 timestamps, the update
       walk, the link block and the make_latest decision.
post   after every publish, a DIY one included: the checkout's tags against GitHub's, every published asset against
       the folder the pre-publish check approved (--assets, kit and fix), the Latest pointer, what
       releases/latest/download serves, every published asset re-hashed from its public address, and the mirror.

--kind kit       a release of the newest line, offered to every Kit (pre-release unticked, "Set as latest" ticked)
--kind fix       an older Kit line's fix release (pre-release unticked, "Set as latest" unticked)
--kind diy       a release without an envelope (pre-release ticked; never Latest)
--checkout       a full git clone of the repository holding the release tag and every v* tag (git fetch --tags); the
                 scripts/release/supported-tags.json committed at the release tag is the list of supported Kit tags
                 (left empty after release 1, it stands for every published stable release from release 1 on below
                 the release)
--walk-waiver    the owner's reason for a release offered to Kits without a green update-walk run on its commit;
                 printed for the release record
--confirm-engine-break <family>
                 the owner confirms a breaking release that drops (or re-keys) an engine family a release tag from
                 release 1 on names (G-35); prints a banner; once per family
--mirror <base>  post only: the release's second home (record §9.9, O14), an https base address; every asset of the
                 release is fetched anonymously from <base>/<tag>/<asset name> and compared with GitHub's sha256.
                 Required for a Kit or fix release (refused without it); a DIY release without it gets a line; a
                 files-only engine release (a tag that does not start with v) is checked as a DIY one with it
--mirror-only <folder>
                 kit and fix only: a folder holding the update files at or above GitHub's 2 GiB limit, which go to the
                 mirror alone (record §9.4), and nothing else. pre reads each as it reads the draft's update files;
                 post compares the mirror's copy at <base>/<tag>/<file name> with the local file's sha256. Pass the
                 same folder to both, and compare the sha256 both print: GitHub holds none for these files. An empty
                 folder, a name the release's assets have too and a file of another release are refused

--throwaway-keys <keys.json>
                 FOR THE DRY RUN ONLY: verifies the envelope under the key set of this keys.json file (a throw-away
                 key's public half) instead of any tag's, does not require the tag to be v<version>, prints a banner
                 first and last, and approves nothing for publishing.
                 Refused for every tag that starts with v (a dry run's tag never does, rule 6).
                 A dry run that passes ends with exit code 3. Not part of the release ritual.

gh is called to read only: exactly gh release view and gh run list with --repo ${GH_REPO_ARG}, and gh api GETs
with --hostname ${GH_HOSTNAME} under repos/${REPOSITORY}/, each with GH_HOST and GH_REPO cleared; the published
files are fetched anonymously from github.com (and with --mirror from the mirror), each no further than its cap.
Exit codes: 0 approved or passed, 1 refused (one line), 2 usage, 3 a dry run passed (nothing approved).`

const FLAGS = Object.freeze({
  '--tag': 'tag',
  '--kind': 'kind',
  '--checkout': 'checkout',
  '--assets': 'assets',
  '--walk-waiver': 'walkWaiver',
  '--confirm-engine-break': 'confirmEngineBreak',
  '--throwaway-keys': 'throwawayKeys',
  '--mirror': 'mirror',
  '--mirror-only': 'mirrorOnly'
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

/** gh's environment: the caller's without GH_ENV_CLEARED (by name in any letter case: Windows ignores the case). */
function ghEnv() {
  return Object.fromEntries(Object.entries(process.env).filter(([name]) => !GH_ENV_CLEARED.includes(name.toUpperCase())))
}

/**
 * The CLI's io: gh by its arguments (no shell, GH_HOST and GH_REPO cleared), node's fetch with no credentials, each
 * answer read as a stream and no further than its cap: past `maxBytes` the read stops and the stream is cancelled, so a
 * longer answer comes back longer than the cap (fetch: its first bytes; hashUrl: the size read), which the checks refuse.
 */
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
        return { status: 0, stdout: execFileSync('gh', args, { encoding: 'utf8', env: ghEnv(), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, timeout: 120_000, maxBuffer: 67_108_864 }), stderr: '' }
      } catch (err) {
        return { status: typeof err?.status === 'number' ? err.status : 1, stdout: String(err?.stdout ?? ''), stderr: String(err?.stderr ?? '') }
      }
    },
    fetch: async (url, maxBytes) => {
      const response = await ask(url)
      if (!response.ok || response.body === null) {
        await response.body?.cancel()
        return { status: response.status, bytes: Buffer.alloc(0) }
      }
      const chunks = []
      let size = 0
      for await (const chunk of response.body) {
        chunks.push(chunk)
        size += chunk.length
        if (size > maxBytes) break
      }
      return { status: response.status, bytes: Buffer.concat(chunks) }
    },
    hashUrl: async (url, maxBytes) => {
      const response = await ask(url)
      if (!response.ok || response.body === null) {
        await response.body?.cancel()
        return { status: response.status, size: 0, sha256: '' }
      }
      const hash = createHash('sha256')
      let size = 0
      for await (const chunk of response.body) {
        hash.update(chunk)
        size += chunk.length
        if (size > maxBytes) break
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
    // A dry run approves nothing: its passing checks end with their own code, which no script takes for an approval.
    return options.throwawayKeys !== undefined ? DRY_RUN_EXIT : 0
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
