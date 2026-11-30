#!/usr/bin/env node
// The re-hosted engine files of the files-only engine release (app-update T5.14, W-78, decision D8; docs/app-updates.md
// §6.8, §9.7). The project's engine release carries, beside the voice engines it builds, the upstream macOS and Linux
// archives of kiwix-tools byte for byte, and the kiwix corresponding-source tarballs beside the kiwix programs (GPL
// §6(d); not legal advice). .github/workflows/voice-engines.yml runs this in its `rehost` job, so nobody retypes or
// re-downloads a file by hand.
//
// Until T5.14b changes the job, it also downloads upstream's macOS and Linux llama.cpp archives (REHOSTED_FAMILIES): the
// input T5.14b re-makes without `llama-connect` (plan Δ-85). They are never attached to an engine release (record §6.8,
// §9.7): the owner attaches every other file of one run's `engine-release` artifact, each checked against its
// voice-engines-pins.json first (P5 exit review B L-4; _Was:_ "upstream's archives of llama.cpp and kiwix-tools byte for
// byte", "the owner takes every file of the release from one run's artifacts").
//
// Each file is fetched from its yaml entry's `url`, which for an entry already re-hosted is the project's own copy: the
// kiwix entries name `engines-1`, so a run at a commit whose yaml names it fetches the kiwix files back from `engines-1`,
// and info/rehost.json and the pins file record that address as each file's `url`. A kiwix bump first points `url` at
// upstream's new addresses (docs/model-policy.md, the kiwix bump; _Was:_ "at the commit whose runtime-sources.yaml still
// names the upstream addresses").
//
//   node scripts/release/rehost-engines.mjs --checkout <a checkout of this repository> --out <a new folder>
//
// What it takes, read from <checkout>/model-manifests/runtime-sources.yaml through the app's own validator (F-24; loaded
// through trust-core.mjs, as archive-toolchain.mjs loads it): every `os: mac` and `os: linux` build of `llama_cpp` and
// `kiwix_tools`, and every file of `kiwix_tools`'s `source_bundle` (at the committed yaml of T5.14's commit A: 3 + 3 + 5 =
// 11 files). The Windows builds, `whisper_cpp` and the OCR data are left where they are.
//
// What it keeps: each file under the last segment of its address (its upstream name; an archive name a file of every
// system may take, the rule of archive-toolchain.mjs's isArchiveName, ending .tar.gz, .tgz, .tar.xz or .zip; a source
// file's name must be its `name` in the yaml), only when its sha256 is the yaml's pin and, where the yaml gives a
// size_bytes, its size is that size: the download is read no further than past the pinned size (else past
// DOWNLOAD_CAP). Into <out>/files/<name>, with <out>/info/rehost.json (one entry per file: name, size, sha256, the url
// it came from, the pin it matched), which the workflow's pins job reads.
//
// What it reaches: the addresses the yaml names, each an anonymous https GET; a host's redirect is followed by hand, at
// most MAX_REDIRECTS hops, and every hop must be https with no credential or port (each hop is printed, so the run's log
// names every host the bytes came from). Nothing else: no listing, no API call, no other host.
//
// Any refusal (no pin or a placeholder pin, an address or a name this tool does not keep, two pins under one name, an
// answer other than HTTP 200 at the end of its redirects, a hop that is not https, an answer longer than its pin, a size
// or sha256 that is not the pin, a file that cannot be written) removes everything this run wrote, the out folder
// included: nothing is left behind. The checks that need no download (the yaml, every pin, every address and name) run
// before the out folder is made.
//
// What it does not check: that the yaml is the one of the commit being released (it reads the checkout's working tree:
// the workflow runs it on a fresh checkout); that the upstream bytes are what upstream meant to publish (the pins are
// the record of that, docs/model-policy.md).
//
// Exit codes: 0 written · 1 refused or failed (one line; nothing left behind) · 2 usage.

import { createHash } from 'node:crypto'
import { closeSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, rmdirSync, unlinkSync, writeFileSync, writeSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadRuntimeSourcesReader, TrustCoreError } from './trust-core.mjs'

const TOOL = 'rehost-engines'

/** The engine pins, '/'-separated from the checkout's top. */
export const SOURCES_FILE = 'model-manifests/runtime-sources.yaml'
/** The families whose macOS and Linux files the engine release re-hosts (decision D8), and those systems. */
export const REHOSTED_FAMILIES = Object.freeze(['llama_cpp', 'kiwix_tools'])
export const REHOSTED_SYSTEMS = Object.freeze(['mac', 'linux'])
/** The family whose corresponding source goes beside its re-hosted programs (decision D9). */
export const SOURCE_FAMILY = 'kiwix_tools'
/** The out folder's two folders and the list the pins job reads. */
export const FILES_FOLDER = 'files'
export const INFO_FOLDER = 'info'
export const LIST_NAME = 'rehost.json'
export const LIST_FORMAT = 1
/** A host's redirects followed, at most (the app's own downloader's limit, assets.ts MAX_REDIRECTS). */
export const MAX_REDIRECTS = 5
/** How far a download whose pin gives no size is read, at most. */
export const DOWNLOAD_CAP = 1_073_741_824
/** A file name the archive keeps (archive-toolchain.mjs's rule): ASCII letters, digits and `._@+~-`, not starting with `.`. */
const SEGMENT = /^[A-Za-z0-9_@+~-][A-Za-z0-9._@+~-]*$/
/** A Windows device name, alone or before a `.`, which no file may take (folded to lower case). */
const DEVICE_NAME = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/
/** The archive forms the engine installers read. */
const ARCHIVE_SUFFIX = /\.(?:tar\.gz|tgz|tar\.xz|zip)$/
const SHA256 = /^[0-9a-f]{64}$/
const REDIRECT_STATUS = Object.freeze([301, 302, 303, 307, 308])

/** A refusal of this tool: its message is the line's text; `left` the paths it could not remove (empty: none). */
export class RehostRefusal extends Error {
  constructor(message, left = []) {
    super(message)
    this.left = left
  }
}
function refuse(message) {
  throw new RehostRefusal(message)
}
function codeOf(err) {
  return typeof err?.code === 'string' ? err.code : (err?.name ?? 'error')
}
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

/** Whether a file may take the name `s` on every system (archive-toolchain.mjs's isArchiveName) and is an archive. */
function isKeptName(s) {
  return SEGMENT.test(s) && !s.endsWith('.') && !DEVICE_NAME.test(s.toLowerCase()) && ARCHIVE_SUFFIX.test(s)
}

/** A hop's address: https, no credential, no port; `what` names it in a refusal. The parsed URL. */
function httpsHop(url, what) {
  let u
  try {
    u = new URL(url)
  } catch {
    refuse(`${what} is no URL (${JSON.stringify(url)})`)
  }
  if (u.protocol !== 'https:') refuse(`${what} ${u.href} is not https: nothing is downloaded over another scheme`)
  if (u.username !== '' || u.password !== '') refuse(`${what} ${u.href} carries a credential`)
  if (u.port !== '') refuse(`${what} ${u.href} names a port`)
  return u
}

/**
 * The files the engine release re-hosts, from the validator's answer: `[{ name, url, sha256, size, what }]`, every pin
 * and address checked (see the header). Refused by name when one is not kept.
 */
function plan(sources) {
  const pins = []
  for (const family of REHOSTED_FAMILIES) {
    const block = sources.families?.[family]
    if (block === undefined) refuse(`${SOURCES_FILE} names no ${family} block`)
    for (const build of block.builds) {
      if (REHOSTED_SYSTEMS.includes(build.os)) pins.push({ url: build.url, sha256: build.sha256, size: build.sizeBytes ?? null, what: `${family} ${block.version} ${build.os}-${build.arch}-${build.backend}`, name: null })
    }
  }
  const kiwix = sources.families[SOURCE_FAMILY]
  const files = kiwix.sourceBundle?.files ?? []
  if (files.length === 0 && kiwix.builds.some((b) => REHOSTED_SYSTEMS.includes(b.os))) {
    refuse(`${SOURCES_FILE} gives ${SOURCE_FAMILY} no source_bundle: its programs are not re-hosted without their corresponding source`)
  }
  for (const file of files) pins.push({ url: file.url, sha256: file.sha256, size: file.sizeBytes ?? null, what: `${SOURCE_FAMILY} source ${file.component} ${file.version}`, name: file.name })

  const byName = new Map()
  for (const pin of pins) {
    if (typeof pin.sha256 !== 'string' || !SHA256.test(pin.sha256)) refuse(`${SOURCES_FILE} gives ${pin.what} no sha256 (a placeholder or a missing pin): nothing is re-hosted without its pin`)
    const u = httpsHop(pin.url, `${SOURCES_FILE} gives ${pin.what} the address`)
    if (u.search !== '' || u.hash !== '') refuse(`${SOURCES_FILE} gives ${pin.what} the address ${pin.url}, which carries a query or a fragment`)
    let name
    try {
      name = decodeURIComponent(u.pathname.split('/').pop() ?? '')
    } catch {
      refuse(`${SOURCES_FILE} gives ${pin.what} the address ${pin.url}, whose name does not decode`)
    }
    if (!isKeptName(name)) refuse(`${SOURCES_FILE} gives ${pin.what} the address ${pin.url}, whose last segment ${JSON.stringify(name)} is no archive name this tool keeps`)
    if (pin.name !== null && pin.name !== name) refuse(`${SOURCES_FILE} names the source file ${pin.name}, but its address ${pin.url} ends in ${name}`)
    const known = byName.get(name)
    if (known !== undefined) {
      if (known.url === u.href && known.sha256 === pin.sha256) continue
      refuse(`${SOURCES_FILE} names two files ${name} (${known.what}, ${pin.what}): one name, one file`)
    }
    byName.set(name, { name, url: u.href, sha256: pin.sha256, size: pin.size, what: pin.what })
  }
  return [...byName.values()]
}

/** What this run made, in order, to remove on a refusal. */
function makeLedger() {
  const made = []
  return {
    folder(path) {
      mkdirSync(path)
      made.push({ path, folder: true })
    },
    file(path) {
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

/** One answer's body dropped unread (a redirect's, a refused one's). */
async function drop(answer) {
  try {
    await answer?.cancel?.()
  } catch {
    // nothing kept of it either way
  }
}

/**
 * One file: the address requested, its redirects followed (each hop https, at most MAX_REDIRECTS), the final answer
 * HTTP 200, its body written into `path` (a new file) and read no further than one chunk past `cap`. Its size and sha256.
 */
async function download(io, entry, path, cap) {
  let url = entry.url
  let answer = null
  for (let hop = 0; ; hop++) {
    answer = await io.request(url)
    const status = answer?.status
    if (REDIRECT_STATUS.includes(status)) {
      await drop(answer)
      if (hop >= MAX_REDIRECTS) refuse(`${entry.url} redirects more than ${MAX_REDIRECTS} times`)
      if (typeof answer.location !== 'string' || answer.location === '') refuse(`${url} answers HTTP ${status} with no address`)
      let next
      try {
        next = new URL(answer.location, url).href
      } catch {
        refuse(`${url} redirects to ${JSON.stringify(answer.location)}, which is no URL`)
      }
      httpsHop(next, `${url} redirects to`)
      io.print(`${TOOL}:   ${entry.name}: ${new URL(url).host} redirects to ${new URL(next).host}`)
      url = next
      continue
    }
    if (status !== 200) {
      await drop(answer)
      refuse(`${url} answers HTTP ${status}: nothing is kept (run the job again once the host answers)`)
    }
    break
  }
  if (answer.body === null || answer.body === undefined) refuse(`${url} answers with no body`)
  const hash = createHash('sha256')
  let size = 0
  let over = false
  const fd = openSync(path, 'wx')
  try {
    for await (const chunk of answer.body) {
      const bytes = Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength)
      for (let at = 0; at < bytes.length; ) at += writeSync(fd, bytes, at, bytes.length - at)
      hash.update(bytes)
      size += bytes.length
      if (size > cap) {
        over = true
        break
      }
    }
  } finally {
    closeSync(fd)
  }
  if (over) refuse(`${entry.url} is larger than ${entry.size === null ? `${cap} bytes` : `its pinned size_bytes ${entry.size}`}: the read stopped there, nothing is kept`)
  return { size, sha256: hash.digest('hex') }
}

const OPTION_KEYS = Object.freeze(['checkout', 'out'])

function assertOptions(o) {
  if (!isObject(o) || !Object.keys(o).every((k) => OPTION_KEYS.includes(k) || o[k] === undefined)) throw new TypeError(`rehostEngines takes ${OPTION_KEYS.join(', ')}`)
  for (const key of OPTION_KEYS) if (typeof o[key] !== 'string' || o[key] === '') throw new TypeError(`${key} is required`)
}

/**
 * The re-hosted files, as the header says. `options`: `{ checkout, out }`. `io`: `{ print(line), request(url) →
 * Promise<{ status, location?, body?, cancel? }> }` (one GET, no redirect followed; `body` an async iterable of byte
 * chunks; the CLI's: node's fetch, anonymous, `redirect: 'manual'`). Resolves `{ files, list }` once info/rehost.json is
 * written; throws RehostRefusal (the line's text; everything this run wrote removed) or TrustCoreError (the loader's line).
 */
export async function rehostEngines(options, io) {
  assertOptions(options)
  const checkout = resolve(options.checkout)
  const out = resolve(options.out)
  const reader = await loadRuntimeSourcesReader(TOOL)

  // Everything that needs no download first: the out folder, the yaml, every pin, address and name.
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
  const yamlPath = join(checkout, ...SOURCES_FILE.split('/'))
  let bytes
  try {
    if (!lstatSync(yamlPath).isFile()) refuse(`${yamlPath} is no regular file`)
    bytes = readFileSync(yamlPath)
  } catch (err) {
    if (err instanceof RehostRefusal) throw err
    refuse(`${yamlPath} cannot be read (${codeOf(err)})`)
  }
  let sources
  try {
    sources = reader.validateRuntimeSources(reader.parseYaml(bytes.toString('utf8')))
  } catch (err) {
    refuse(`${SOURCES_FILE} does not read as YAML (${codeOf(err)})`)
  }
  if (!sources.ok) refuse(`${SOURCES_FILE} is refused by the app's validator: ${sources.errors[0] ?? 'no reason given'}`)
  const entries = plan(sources)
  const hosts = [...new Set(entries.map((e) => new URL(e.url).host))]
  io.print(`${TOOL}: ${plural(entries.length, 'file')} to re-host from ${SOURCES_FILE} (${entries.map((e) => e.name).join(', ')}), from ${hosts.join(', ')}`)

  const ledger = makeLedger()
  try {
    ledger.folder(out)
    const filesDir = join(out, FILES_FOLDER)
    const infoDir = join(out, INFO_FOLDER)
    ledger.folder(filesDir)
    ledger.folder(infoDir)
    const list = []
    for (const entry of entries) {
      const path = join(filesDir, entry.name)
      ledger.file(path)
      const got = await download(io, entry, path, entry.size ?? DOWNLOAD_CAP)
      if (entry.size !== null && got.size !== entry.size) refuse(`${entry.url} is ${got.size} bytes, not its pinned size_bytes ${entry.size}: nothing is kept`)
      if (got.sha256 !== entry.sha256) refuse(`${entry.url} does not match its sha256 in ${SOURCES_FILE} (${entry.sha256}; it is ${got.sha256}): a mismatch refuses the run, nothing is kept`)
      list.push({ name: entry.name, size: got.size, sha256: got.sha256, url: entry.url, pin: `${SOURCES_FILE}: ${entry.what}` })
      io.print(`${TOOL}: ${entry.name}: ${got.size} bytes, sha256 ${got.sha256}, the pin of ${entry.what}`)
    }
    list.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    const listPath = join(infoDir, LIST_NAME)
    ledger.file(listPath)
    writeFileSync(listPath, `${JSON.stringify({ format: LIST_FORMAT, tool: TOOL, sources: SOURCES_FILE, files: list }, null, 2)}\n`, { flag: 'wx' })
    io.print(`${TOOL}: wrote ${plural(list.length, 'file')} into ${filesDir} and the list ${listPath}`)
    return { files: list.length, list }
  } catch (err) {
    const left = ledger.removeAll()
    if (err instanceof RehostRefusal) throw new RehostRefusal(err.message, left)
    throw new RehostRefusal(`failed (${codeOf(err)})`, left)
  }
}

// ---- the command line -----------------------------------------------------------------------------------------------------

const USAGE = `${TOOL}: usage: node scripts/release/rehost-engines.mjs --checkout <a checkout of this repository> --out <a new folder>`

export const HELP = `rehost-engines: the macOS and Linux engine files of the engine release's rehost job (docs/app-updates.md §6.8, §9.7).

  node scripts/release/rehost-engines.mjs --checkout <checkout> --out <a new folder>

--checkout   a checkout of this repository: its ${SOURCES_FILE} names the files and their pins
--out        a new folder: ${FILES_FOLDER}/<each file under the last segment of its address> and ${INFO_FOLDER}/${LIST_NAME}

Downloads every macOS and Linux build of ${REHOSTED_FAMILIES.join(' and ')} and every ${SOURCE_FAMILY} source_bundle file,
each an anonymous https GET of the yaml's url (for an entry already re-hosted, the project's own copy; redirects
followed, each hop https), and keeps a file only at its pinned sha256 and size. Any refusal removes everything the run
wrote. The llama.cpp archives are the input of their re-make without llama-connect (T5.14b) and are never attached to
an engine release; the owner attaches the files record §9.7 names.
Exit codes: 0 written, 1 refused (one line; nothing left behind), 2 usage.`

const FLAGS = Object.freeze({ '--checkout': 'checkout', '--out': 'out' })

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

/** The CLI's io: node's fetch, anonymous (no credential, no cookie), one hop per request (`redirect: 'manual'`). */
function cliIo() {
  return {
    print: (line) => console.log(line),
    request: async (url) => {
      const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(3_600_000), headers: { 'user-agent': TOOL } })
      return { status: response.status, location: response.headers.get('location'), body: response.body, cancel: () => response.body?.cancel() }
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
    await rehostEngines(options, cliIo())
    return 0
  } catch (err) {
    if (err instanceof TrustCoreError) console.error(err.message)
    else if (err instanceof RehostRefusal) {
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
