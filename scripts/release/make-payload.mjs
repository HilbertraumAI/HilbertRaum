#!/usr/bin/env node
// Writes the signed payload of a release (app-update P5, T5.1; W-23, W-2; plan Δ-79 rows 12, 13, 19, 28, 32, Δ-81 R6;
// docs/app-updates.md §2.4, the payload table, which is the authority for every field written here), run in CI after
// the three build legs and again by the signer's rebuild (T5.2), which signs only when both are byte-identical:
//
//   node scripts/release/make-payload.mjs --checkout <the release commit's checkout> --artifacts <folder of the three
//     apps> --apply <folder of apply.cmd and apply.sh> --inputs <the release's inputs file> --out <new payload file>
//
// What goes in, and from where:
// - `format`, `product`, `kind`, `channel`: release 1's constants (payload.ts), never an input (`channel` is `stable`:
//   record §2.6, §2.4 "Later writers: the fixed values").
// - `version`: the checkout's apps/desktop/package.json `version` (release.yml's tag check reads the same field), held
//   to the writer duties (writer-duties.mjs), its case-only twin looked for among the checkout's `v*` tags and
//   `min_upgrade_from`, which is held to the same duties with its twin looked for among the tags and `version` (T5.1
//   re-check, N-7).
// - `issued`: the build-date step's own reading of the checkout (apps/desktop/build-date-plugin.ts, `commitDate`;
//   record §5.10), so it is the text the build of that commit embeds: the release commit's committer date in UTC to the
//   second. That reading refuses what the step refuses (no git, no checkout of this repository, a HEAD without the app,
//   tracked changes), so a source archive or a changed tree gives no payload; a checkout with an entry whose change git
//   is told to hide (`git ls-files -v`: assume-unchanged or skip-worktree), which that reading does not see, is refused
//   too (T5.2 fix round 1, S1; the signer refuses the same). Git runs there by its arguments, without a shell, with
//   --no-replace-objects (and --no-show-signature for the date), without the variables that name another repository
//   and with GIT_NO_LAZY_FETCH=1; this tool's other git calls, the entry list and the tag list, run the same way.
// - `min_upgrade_from`, `requires`, `summary`, `engine_min`: the release's inputs file, a JSON object with only these
//   keys (each optional but `engine_min`), the owner's decisions, which no other file holds; the tool writes them as
//   given, after the duties. No text a user sees is made here.
// - `engines`: the checkout's model-manifests/runtime-sources.yaml, read by the app's own validator (F-24): each engine
//   family's pinned version (record §2.4 `engines`). One printed line names the yaml's top-level keys it does not take
//   (`ocr`, and any key the validator does not read as an engine family; T5.1 review, F9).
// - `files[]`: one entry per member of the update file but member 0, sorted by name: the three apps under their
//   canonical names (`APP_MEMBER_NAMES`, KIT_PLATFORM_SPECS.artifact's spellings, each read back by release 1's
//   `rootArtifactOf` as that system and version) from the artifacts folder; apply.cmd and apply.sh (bundle.ts's
//   APPLY_SCRIPT_NAMES) from the apply folder; the start files and READ ME FIRST.txt (drive-release.ts's
//   START_FILE_NAMES) from the checkout's launchers/, each whose root name is no member name under a member name with
//   `install_as`. Each with its size, sha256, `group` (its system's; `posix` for apply.sh, which macOS and Linux share;
//   none for READ ME FIRST.txt, which every file holds) and `role` (record §2.4, the members' row). A file is found by
//   its exact name in its folder's listing, so a name in another letter case is refused, never matched.
//
// The bytes: UTF-8 without a byte-order mark, one line, no space, keys in the record's order, strings as JSON.stringify
// writes them, no clock read (only git's date): the same inputs give the same bytes. Before writing, the tool runs the
// writer duties over the bytes and release 1's checkPayload on every system the payload declares, with the payload's
// own floors as the host values, `min_upgrade_from` (or 0.0.0-0) as the running version and `issued` as the clock.
//
// What it does not check: that the artifacts are the ones the release built and the owner tested (the signer's rebuild
// from the smoke-tested files does: sign-release.mjs, T5.2); that `engine_min` is not above the lowest of its family's pins over
// every release tag from release 1 on, nor a pair F-24 cannot order against them, that `engines` names every family
// release 1 or a later release tag names unless the owner confirms the break, and `min_upgrade_from` at most the oldest
// supported tag (check-draft.mjs does, T5.3); a release published under a case-only twin of the version or of
// `min_upgrade_from` that is no tag of the checkout (CI's checkout may hold no tags: check-draft compares the published
// releases); untracked files, as the build-date step does not. It never writes over a file.
//
// The trust core is loaded through trust-core.mjs (Node 22.18 or later, type stripping; one line otherwise). Node may
// print a MODULE_TYPELESS_PACKAGE_JSON warning when it loads the modules: harmless; `node --no-warnings` silences it.
//
// Exit codes: 0 written · 1 refused or failed (one line; nothing written) · 2 usage.

import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { closeSync, fstatSync, lstatSync, openSync, readdirSync, readFileSync, readSync, realpathSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadBuildDate, loadRuntimeSourcesReader, loadTrustCore, TrustCoreError } from './trust-core.mjs'
import { ENGINE_FAMILIES, makeWriterDuties, readStrictJson, RELEASE1_SUMMARY_CODES } from './writer-duties.mjs'
import { GIT_ENV_DROPPED } from './walk-build.mjs'

const TOOL = 'make-payload'
const USAGE = `${TOOL}: usage: node scripts/release/make-payload.mjs --checkout <the release commit's checkout> --artifacts <folder of the three apps> --apply <folder of apply.cmd and apply.sh> --inputs <the release's inputs file> --out <new payload file>`

/** The systems a release ships, in the payload's order (record §2.10's). */
export const SYSTEMS = Object.freeze(['win32', 'darwin', 'linux'])

/**
 * Each system's app artifact for a version, its canonical spelling: commercial-drive.ts's KIT_PLATFORM_SPECS.artifact
 * (which a tool cannot load; release-tooling-payload.test.ts holds the two equal), the names release.yml uploads.
 */
export const APP_MEMBER_NAMES = Object.freeze({
  win32: (v) => `HilbertRaum-${v}-portable.exe`,
  darwin: (v) => `HilbertRaum-${v}-mac-arm64.app.zip`,
  linux: (v) => `HilbertRaum-${v}.AppImage`
})

/** The group of a member the macOS and the Linux file both hold (apply.sh). */
export const POSIX_GROUP = 'posix'
const POSIX_SYSTEMS = Object.freeze(['darwin', 'linux'])

/**
 * The start files and READ ME FIRST.txt (drive-release.ts's START_FILE_NAMES, in its order): the root name, the member
 * name (the root name itself when it is a member name), the group (null: in every file) and the role.
 */
export const START_MEMBERS = Object.freeze([
  Object.freeze({ root: 'Start HilbertRaum.cmd', name: 'start-hilbertraum.cmd', group: 'win32', role: 'start' }),
  Object.freeze({ root: 'Start HilbertRaum.command', name: 'start-hilbertraum.command', group: 'darwin', role: 'start' }),
  Object.freeze({ root: 'start-hilbertraum.sh', name: 'start-hilbertraum.sh', group: 'linux', role: 'start' }),
  Object.freeze({ root: 'READ ME FIRST.txt', name: 'read-me-first.txt', group: null, role: 'doc' })
])

/** The keys of the release's inputs file. */
export const INPUT_KEYS = Object.freeze(['min_upgrade_from', 'requires', 'summary', 'engine_min'])

/** The floors' systems, in the payload's order. */
const FLOOR_SYSTEMS = SYSTEMS

/** The running version of the self-check when the payload names no `min_upgrade_from`: the lowest SemVer version. */
const LOWEST_VERSION = '0.0.0-0'

/**
 * The groups a file for `systems` keeps whole (T5.4 drops every other group whole): each system's own, and `posix` when
 * it carries macOS or Linux. So each such file holds its systems' apply scripts (record §4.4, `UPD-NO-HELPER`).
 */
export function groupsForSystems(systems) {
  const kept = SYSTEMS.filter((system) => systems.includes(system))
  return kept.some((system) => POSIX_SYSTEMS.includes(system)) ? [...kept, POSIX_GROUP] : kept
}

/** A refusal of this tool: its message is the line's text. */
export class PayloadRefusal extends Error {}
function refuse(message) {
  throw new PayloadRefusal(message)
}
/** A writer duty's refusal as the line's text. */
function keep(refusalOrNull, where = '') {
  if (refusalOrNull !== null) refuse(`${where}${refusalOrNull.duty}: ${refusalOrNull.message}`)
}

/** The thrown error's code, for a line: never its message. */
function codeOf(err) {
  return typeof err?.code === 'string' ? err.code : (err?.name ?? 'error')
}

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)

// ---- files

/** A small regular file's bytes (a link or a folder at the path is refused). */
function readRegular(path, what) {
  let stats
  try {
    stats = lstatSync(path)
  } catch (err) {
    refuse(`${what} ${path} cannot be read (${codeOf(err)})`)
  }
  if (!stats.isFile()) refuse(`${what} ${path} is not a regular file`)
  return readFileSync(path)
}

/** `name` in `dir` by its exact spelling in the folder's listing (never matched in another letter case). */
function exactly(dir, name, what) {
  let names
  try {
    names = readdirSync(dir)
  } catch (err) {
    refuse(`the ${what} folder ${dir} cannot be listed (${codeOf(err)})`)
  }
  if (!names.includes(name)) refuse(`the ${what} folder ${dir} holds no file named exactly ${name}`)
  return join(dir, name)
}

/** A member's size and sha256 (lower-case hex), read once through one descriptor; it must be a regular file. */
function measure(path, maxSize) {
  if (!lstatSync(path).isFile()) refuse(`${path} is not a regular file`)
  const fd = openSync(path, 'r')
  try {
    const stats = fstatSync(fd)
    if (!stats.isFile()) refuse(`${path} is not a regular file`)
    if (stats.size > maxSize) refuse(`${path} is larger than a member may be (${maxSize} bytes)`)
    const hash = createHash('sha256')
    const buffer = Buffer.allocUnsafe(1_048_576)
    let size = 0
    for (;;) {
      const n = readSync(fd, buffer, 0, buffer.length, null)
      if (n === 0) break
      hash.update(buffer.subarray(0, n))
      size += n
    }
    if (size !== stats.size) refuse(`${path} changed while it was read`)
    return { size, sha256: hash.digest('hex') }
  } finally {
    closeSync(fd)
  }
}

// ---- git

/** git's environment: the caller's without the variables that name another repository (GIT_ENV_DROPPED), no lazy fetch. */
function gitEnv() {
  return { ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !GIT_ENV_DROPPED.includes(name.toUpperCase()))), GIT_NO_LAZY_FETCH: '1' }
}

/**
 * Whether git is told to hide a change in the checkout: an entry `git ls-files -v` tags with a lower-case letter
 * (assume-unchanged) or `S` (skip-worktree), which git status and so the build-date step do not show (T5.2 fix round 1,
 * S1; the signer refuses the same).
 */
function hidesChanges(checkout) {
  let out
  try {
    out = execFileSync('git', ['--no-replace-objects', '-C', checkout, 'ls-files', '-v', '-z'], { encoding: 'latin1', env: gitEnv(), stdio: ['ignore', 'pipe', 'ignore'], timeout: 30_000, windowsHide: true, maxBuffer: 16_777_216 })
  } catch (err) {
    refuse(`the checkout's files could not be listed (${codeOf(err)})`)
  }
  return out.split('\0').some((entry) => /^(?:[a-z]|S) /.test(entry))
}

/**
 * The release tags' versions of the checkout (`v*`, without the `v`), for the case-only twin duty: `git for-each-ref
 * --format=%(refname) refs/tags/`, plumbing, so no column or other display setting of the clone reshapes the list (T5.2
 * review m-1, ruling F2; the signer reads them the same way).
 */
function releaseTagVersions(checkout) {
  let out
  try {
    out = execFileSync('git', ['--no-replace-objects', '-C', checkout, 'for-each-ref', '--format=%(refname)', 'refs/tags/'], { encoding: 'utf8', env: gitEnv(), stdio: ['ignore', 'pipe', 'ignore'], timeout: 30_000, windowsHide: true, maxBuffer: 16_777_216 })
  } catch (err) {
    refuse(`the checkout's release tags could not be listed (${codeOf(err)})`)
  }
  return out
    .split('\n')
    .map((line) => line.replace(/\r$/, ''))
    .filter((line) => line.startsWith('refs/tags/v'))
    .map((line) => line.slice('refs/tags/v'.length))
}

// ---- the payload

/**
 * The payload's text, key by key in the record's order (record §2.4): one line, no space. An object field that is no
 * object is refused, never written as `{}` (T5.1 review, F4): the duties refuse it first, so this refusal means one did
 * not run.
 */
function serialize(p) {
  const s = JSON.stringify
  const map = (field, object, order) => {
    if (!isObject(object)) refuse(`the payload's ${field} is no JSON object when it is written (a writer duty did not run)`)
    return `{${order.filter((key) => Object.hasOwn(object, key)).map((key) => `${s(key)}:${s(object[key])}`).join(',')}}`
  }
  const entry = (e) =>
    `{"name":${s(e.name)},"size":${e.size},"sha256":${s(e.sha256)}` +
    (e.group === null ? '' : `,"group":${s(e.group)}`) +
    `,"role":${s(e.role)}` +
    (e.installAs === null ? '' : `,"install_as":${s(e.installAs)}`) +
    '}'
  const parts = [`"format":${s(p.format)}`, `"product":${s(p.product)}`, `"kind":${s(p.kind)}`, `"channel":${s(p.channel)}`, `"version":${s(p.version)}`, `"issued":${s(p.issued)}`]
  if (p.minUpgradeFrom !== undefined) parts.push(`"min_upgrade_from":${s(p.minUpgradeFrom)}`)
  if (p.requires !== undefined) parts.push(`"requires":${map('requires', p.requires, FLOOR_SYSTEMS)}`)
  if (p.summary !== undefined) parts.push(`"summary":${map('summary', p.summary, RELEASE1_SUMMARY_CODES)}`)
  parts.push(`"engines":${map('engines', p.engines, ENGINE_FAMILIES)}`, `"engine_min":${map('engine_min', p.engineMin, ENGINE_FAMILIES)}`, `"files":[${p.files.map(entry).join(',')}]`)
  return Buffer.from(`{${parts.join(',')}}`, 'utf8')
}

/**
 * The payload of the release at `checkout` (see the header): `{ bytes, version, issued, engines, yamlKeysNotTaken,
 * members, tags, warnings }`. Throws PayloadRefusal (a writer duty, a file, the checkout) or TrustCoreError (the loader's line). The
 * signer's rebuild (T5.2) calls it with the smoke-tested files.
 */
export async function makePayload({ checkout, artifacts, apply, inputs }) {
  const core = await loadTrustCore(TOOL)
  const { commitDate } = await loadBuildDate(TOOL)
  const yamlReader = await loadRuntimeSourcesReader(TOOL)
  const duties = makeWriterDuties(core)
  const { isMemberName } = core.memberName
  const { rootArtifactOf, START_FILE_NAMES } = core.driveRelease
  const { MEMBER_SIZE_MAX, PAYLOAD_FORMAT, PAYLOAD_PRODUCT, RELEASE_KIND, STABLE_CHANNEL } = core.payload
  const { APPLY_SCRIPT_NAMES } = core.bundle
  const root = resolve(checkout)

  // `issued`: the build-date step's reading of this checkout (record §5.10), null for whatever the step refuses.
  const issued = commitDate(join(root, 'apps', 'desktop'))
  if (issued === null) {
    refuse(`the checkout ${root} has no release date as the build-date step reads it (git missing, no checkout of this repository at a commit, or tracked changes; record §5.10)`)
  }
  keep(duties.issuedDuty(issued))
  // No change git is told to hide: the step's reading does not see one, and the start files are read from the working
  // tree below (T5.2 fix round 1, S1).
  if (hidesChanges(root)) refuse(`the checkout ${root} holds an assume-unchanged or skip-worktree entry (git ls-files -v), which hides a change from git: use a fresh clone`)

  // `version` and the checkout's release tags; held to the duties below, once the inputs name `min_upgrade_from`.
  const desktopPackage = readStrictJson(readRegular(join(root, 'apps', 'desktop', 'package.json'), 'the app package file'))
  if (!desktopPackage.ok) keep(desktopPackage.refusal, 'apps/desktop/package.json: ')
  const version = Object.hasOwn(desktopPackage.value, 'version') ? desktopPackage.value.version : undefined
  const tags = releaseTagVersions(root)

  // The release's inputs: the owner's decisions, as given.
  const read = readStrictJson(readRegular(resolve(inputs), 'the inputs file'))
  if (!read.ok) keep(read.refusal, 'the inputs file: ')
  const given = read.value
  for (const key of Object.keys(given)) if (!INPUT_KEYS.includes(key)) refuse(`the inputs file names ${JSON.stringify(key)}, which is none of ${INPUT_KEYS.join(', ')}`)
  const minUpgradeFrom = given.min_upgrade_from
  // `version` and `min_upgrade_from`, the case-only twin of each looked for among the release tags and the other of the
  // two (T5.1 re-check, N-7).
  keep(duties.versionDuty(version, [minUpgradeFrom, ...tags]))
  keep(duties.minUpgradeFromDuty(minUpgradeFrom, [version, ...tags]))
  const requires = given.requires
  keep(duties.requiresDuty(requires))
  if (requires !== undefined) for (const key of Object.keys(requires)) if (!FLOOR_SYSTEMS.includes(key)) refuse(`the inputs file's requires names ${JSON.stringify(key)}, which is none of ${FLOOR_SYSTEMS.join(', ')}`)
  const summary = given.summary
  keep(duties.summaryDuty(summary))

  // `engines`: the checkout's engine pins, read by the app's own validator.
  const yamlPath = join(root, 'model-manifests', 'runtime-sources.yaml')
  let parsedYaml
  let sources
  try {
    parsedYaml = yamlReader.parseYaml(readRegular(yamlPath, 'the engine pins file').toString('utf8'))
    sources = yamlReader.validateRuntimeSources(parsedYaml)
  } catch (err) {
    if (err instanceof PayloadRefusal) throw err
    refuse(`model-manifests/runtime-sources.yaml does not read as YAML (${codeOf(err)})`)
  }
  if (!sources.ok) refuse(`model-manifests/runtime-sources.yaml is refused by the app's validator: ${sources.errors[0] ?? 'no reason given'}`)
  const families = sources.families ?? {}
  for (const family of Object.keys(families)) if (!ENGINE_FAMILIES.includes(family)) refuse(`runtime-sources.yaml declares the engine family ${family}, which this tool does not name`)
  const engines = Object.fromEntries(ENGINE_FAMILIES.filter((family) => families[family] !== undefined).map((family) => [family, families[family].version]))
  // The yaml's top-level keys not taken as an engine family (`ocr`, and any the validator does not read), for one line.
  const yamlKeysNotTaken = Object.keys(parsedYaml).filter((key) => !Object.hasOwn(engines, key))
  const engineMin = given.engine_min
  keep(duties.engineDuty(engines, engineMin))

  // `files[]`: the apps, the apply scripts, the start files.
  const members = []
  const add = (path, name, group, role, installAs) => members.push({ name, ...measure(path, MEMBER_SIZE_MAX), group, role, installAs })
  for (const system of SYSTEMS) {
    const name = APP_MEMBER_NAMES[system](version)
    const artifact = rootArtifactOf(name, 'file')
    if (!isMemberName(name) || artifact === null || artifact.system !== system || artifact.version !== version) refuse(`${name} is not the ${system} app of ${version} by release 1's root globs and member names`)
    add(exactly(resolve(artifacts), name, 'artifacts'), name, system, 'app', null)
  }
  for (const name of [...new Set(Object.values(APPLY_SCRIPT_NAMES))]) {
    const systems = SYSTEMS.filter((system) => APPLY_SCRIPT_NAMES[system] === name)
    const group = systems.length === 1 ? systems[0] : systems.join(',') === POSIX_SYSTEMS.join(',') ? POSIX_GROUP : null
    if (group === null) refuse(`the apply script ${name} serves ${systems.join(', ')}, which no group of this tool names`)
    add(exactly(resolve(apply), name, 'apply'), name, group, 'apply', null)
  }
  if (START_MEMBERS.map((m) => m.root).join('\n') !== START_FILE_NAMES.join('\n')) refuse("the tool's start files differ from drive-release.ts's START_FILE_NAMES")
  for (const m of START_MEMBERS) {
    const installAs = isMemberName(m.root) ? null : m.root
    if (!isMemberName(m.name) || (installAs === null && m.name !== m.root)) refuse(`the start file ${m.root} has no member name of the member-name rule`)
    add(exactly(join(root, 'launchers'), m.root, 'launchers'), m.name, m.group, m.role, installAs)
  }
  members.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))

  const bytes = serialize({
    format: PAYLOAD_FORMAT,
    product: PAYLOAD_PRODUCT,
    kind: RELEASE_KIND,
    channel: STABLE_CHANNEL,
    version,
    issued,
    minUpgradeFrom,
    requires,
    summary,
    engines,
    engineMin,
    files: members
  })

  // The bytes about to be written, held to every duty, then read by release 1's checkPayload on each declared system.
  keep(duties.payloadDuties(bytes, { otherVersions: tags }))
  const payload = JSON.parse(bytes.toString('utf8'))
  const inputsPerSystem = duties.payloadInputsFor(payload, minUpgradeFrom ?? LOWEST_VERSION)
  if (inputsPerSystem.map((input) => input.os).join(',') !== SYSTEMS.join(',')) refuse('the payload does not declare the app of every system')
  for (const input of inputsPerSystem) {
    const checked = core.payload.checkPayload({ verified: true, payload: bytes }, input)
    if (!checked.accepted) refuse(`release 1's reader refuses the payload on ${input.os} (${checked.refusal.code})`)
  }
  const warnings = [duties.versionLogWarning(version)].filter((w) => w !== null)
  return { bytes, version, issued, engines, yamlKeysNotTaken, members: members.length, tags: tags.length, warnings }
}

// ---- the command line

function parseArgs(argv) {
  const flags = { '--checkout': 'checkout', '--artifacts': 'artifacts', '--apply': 'apply', '--inputs': 'inputs', '--out': 'out' }
  const args = {}
  for (let i = 0; i < argv.length; i += 2) {
    const key = flags[argv[i]]
    const value = argv[i + 1]
    if (key === undefined || value === undefined || value === '' || Object.hasOwn(args, key)) return null
    args[key] = value
  }
  return Object.values(flags).every((key) => Object.hasOwn(args, key)) ? args : null
}

async function main(argv) {
  const args = parseArgs(argv)
  if (args === null) {
    console.error(USAGE)
    return 2
  }
  try {
    const result = await makePayload(args)
    const out = resolve(args.out)
    try {
      writeFileSync(out, result.bytes, { flag: 'wx' })
    } catch (err) {
      refuse(err?.code === 'EEXIST' ? `the out file ${out} exists already` : `the out file ${out} could not be written (${codeOf(err)})`)
    }
    const sha256 = createHash('sha256').update(result.bytes).digest('hex')
    console.log(`${TOOL}: wrote ${out}: ${result.bytes.length} bytes, sha256 ${sha256}`)
    console.log(`${TOOL}: version ${result.version}, issued ${result.issued}, ${result.members} members; engines ${Object.entries(result.engines).map(([f, v]) => `${f} ${v}`).join(', ')}`)
    console.log(`${TOOL}: runtime-sources.yaml's top-level keys not taken as an engine family: ${result.yamlKeysNotTaken.length > 0 ? result.yamlKeysNotTaken.join(', ') : 'none'}`)
    console.log(`${TOOL}: the version was compared with ${result.tags} release tags of the checkout for a case-only twin`)
    for (const warning of result.warnings) console.log(`${TOOL}: warning: ${warning.message}`)
    return 0
  } catch (err) {
    if (err instanceof TrustCoreError) console.error(err.message)
    else if (err instanceof PayloadRefusal) console.error(`${TOOL}: ${err.message}; nothing written`)
    else console.error(`${TOOL}: failed (${codeOf(err)}); nothing written`)
    return 1
  }
}

/** Whether node's program is this file (argv[1] and this module compared as real paths, as walk-build.mjs does). */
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
