#!/usr/bin/env node
// Does every download address of the model catalog still serve the file its manifest pins? (#1087; docs/model-policy.md
// "Re-verifying the catalog against upstream (the drift check)".)
//
// A maintainer runs this by hand, online, before every release tag. It is no part of the app, the build, `npm test` or
// CI (the tests give it a stand-in `fetch`):
//
//   node --no-warnings scripts/check-catalog-drift.mjs
//
// What it reads: this checkout's model-manifests/, through the app's own validators (shared/manifest.ts,
// shared/runtime-sources.ts; the way scripts/release/ loads them): for every manifest the weight, the projector
// (`mmproj`) and each `files:` entry that has a `download` block, and every address of runtime-sources.yaml.
//
// What it sends: one HEAD request per address on huggingface.co, redirects NOT followed, nothing downloaded, no header
// that names anyone. The publisher's SHA-256 and size stand on the first answer itself (`x-linked-etag`,
// `x-linked-size`); the CDN behind the redirect has an ETag of its own that is never the file's hash. An address that
// names a fixed revision gets a second HEAD, for the same file on `main`, as information only. A request that gets no
// answer, HTTP 429 or a server error is sent again, ATTEMPTS times in all. It contacts no other host: Hugging Face's is the
// only answer it can judge, so each engine, knowledge-pack and OCR file (GitHub, Kiwix, jsDelivr) is listed as not checked.
//
// One line per file:
//   ok           the address serves the pinned file
//   REPLACED     it serves another file: every download of it is refused at its end
//   WRONG SIZE   it serves the pinned file, and the manifest's size_bytes is not its size
//   GONE         no file there any more (Hugging Face answers 401 for a repository that was deleted, made private or gated)
//   withdrawn    the manifest records the address as withdrawn (`download.withdrawn`), so nothing downloads from it
//   NOT CHECKED  nothing is known about it: no usable answer, no hash to compare, or a manifest the app cannot read
//   other host   an address of runtime-sources.yaml that is not on Hugging Face
//
// Exit codes: 0 every live model address serves its pinned file · 1 at least one is replaced, gone or has a wrong
// size (whatever else was not checked) · 2 usage · 3 none of those, but at least one was not checked: run it again.
// `other host` lines do not count. A weight on another host does (NOT CHECKED): this tool must not pass over it.

import { readFileSync, readdirSync, realpathSync } from 'node:fs'
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { registerTsSiblingImports } from './lib/ts-sibling-imports.mjs'

const TOOL = 'check-catalog-drift'
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const USAGE = `usage: node --no-warnings scripts/${TOOL}.mjs   (no arguments; needs the internet; see the top of the file)`

const HUGGING_FACE = 'huggingface.co'
const PARALLEL = 6
const ATTEMPTS = 3
const TIMEOUT_MS = 20_000

const SHA256 = /^[0-9a-f]{64}$/
/** Hugging Face's `/<owner>/<repo>/resolve/<40-hex commit>/<file>`: an address that names a fixed revision. */
const FIXED_REVISION = /^(https:\/\/huggingface\.co\/[^/]+\/[^/]+\/resolve\/)([0-9a-f]{40})(\/.+)$/i
/** 401: what Hugging Face answers a request without credentials for a repository that is deleted, private or gated. */
const NO_FILE = new Set([401, 404, 410, 451])
const DRIFT = new Set(['REPLACED', 'WRONG SIZE', 'GONE'])

/** The app's validators and the yaml package, or an Error whose message is the tool's one line. */
async function loadReaders() {
  if (!process.features?.typescript) throw new Error(`this Node (${process.version}) cannot load the app's TypeScript; use Node 22.18 or later`)
  registerTsSiblingImports()
  const shared = (name) => import(pathToFileURL(join(REPO_ROOT, 'apps', 'desktop', 'src', 'shared', name)).href)
  const [{ validateManifest }, { validateRuntimeSources }, { parse }] = await Promise.all([
    shared('manifest.ts'),
    shared('runtime-sources.ts'),
    import('yaml')
  ])
  return { validateManifest, validateRuntimeSources, parse }
}

/** Every `.yaml` / `.yml` under `dir`, at any depth: the app's own rule (services/models.ts). */
function yamlFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return yamlFiles(path)
    return ['.yaml', '.yml'].includes(extname(entry.name).toLowerCase()) ? [path] : []
  })
}

/** `loadReaders`' one answer: a second check in the same process does not register the import hook again. */
let readers

/** The catalog as a flat list: `{ yaml, url, sha256, size, withdrawn, engine }`, or `{ yaml, unread }` for a file the app refuses. */
function readCatalog(dir, { validateManifest, validateRuntimeSources, parse }) {
  const entries = yamlFiles(dir).sort().flatMap((path) => {
    const yaml = relative(dir, path).split(sep).join('/')
    const engine = /^runtime-sources\.ya?ml$/i.test(basename(path))
    const entry = (d) => ({ yaml, url: d.url, sha256: d.sha256, size: d.sizeBytes ?? null, withdrawn: d.withdrawn !== undefined, engine })
    let raw
    try {
      raw = parse(readFileSync(path, 'utf8'))
    } catch {
      return [{ yaml, unread: 'the file cannot be read as YAML' }]
    }
    const read = engine ? validateRuntimeSources(raw) : validateManifest(raw)
    if (!read.ok) return [{ yaml, unread: `the app refuses the file: ${read.errors[0]}` }]
    if (engine) {
      const families = Object.values(read.families ?? {})
      return [...families.flatMap((f) => [...f.builds, ...(f.sourceBundle?.files ?? [])]), ...(read.ocr?.files ?? [])].map(entry)
    }
    const m = read.manifest
    return [m.download, m.mmproj?.download, ...(m.files ?? []).map((f) => f.download)].filter((d) => d !== undefined).map(entry)
  })
  // The other hosts' lines last, below everything that was judged.
  return [...entries.filter((e) => !e.engine), ...entries.filter((e) => e.engine)]
}

/** An answer's status with Hugging Face's own word for an error beside it, when there is one: `HTTP 404 (EntryNotFound)`. */
function statusText(response) {
  const code = (response.headers.get('x-error-code') ?? '').replace(/[^A-Za-z0-9]/g, '')
  return `HTTP ${response.status}${code === '' ? '' : ` (${code})`}`
}

/** `{ status, said, sha256, size, location }` of the address's own answer, or `{ failure }` when there was none to judge. */
async function head(io, url) {
  let failure
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    if (attempt > 1) await io.wait(1000 * (attempt - 1))
    try {
      const response = await io.fetch(url, {
        method: 'HEAD',
        redirect: 'manual',
        headers: { 'user-agent': TOOL },
        signal: AbortSignal.timeout(TIMEOUT_MS)
      })
      if (response.status === 429 || response.status >= 500) {
        failure = statusText(response)
        continue
      }
      const tag = (response.headers.get('x-linked-etag') ?? '').replace(/^W\//, '').replaceAll('"', '').toLowerCase()
      const size = response.headers.get('x-linked-size') ?? ''
      return {
        status: response.status,
        said: statusText(response),
        sha256: SHA256.test(tag) ? tag : null,
        size: /^\d+$/.test(size) ? Number(size) : null,
        location: response.headers.get('location')
      }
    } catch (err) {
      failure = `no answer (${err?.cause?.code ?? err?.name ?? 'error'})`
    }
  }
  return { failure }
}

/** Where a redirect that states no hash points, without its query (a CDN address carries a signature there). */
function redirectTarget(location, from) {
  if (location === null || !URL.canParse(location, from)) return ''
  const to = new URL(location, from)
  return `, a redirect to ${to.origin}${to.pathname}`
}

const bytes = (n) => (n === null ? 'size not given' : `${n.toLocaleString('en-US')} bytes`)

/** One catalog entry's state and what to say about it. */
async function judge(entry, io) {
  if (entry.unread !== undefined) return { state: 'NOT CHECKED', detail: entry.unread }
  const host = new URL(entry.url).host
  if (host !== HUGGING_FACE) {
    const where = `it is on ${host}, not on ${HUGGING_FACE}`
    return entry.engine ? { state: 'other host', detail: `not checked, ${where}` } : { state: 'NOT CHECKED', detail: where }
  }
  if (!SHA256.test(entry.sha256)) return { state: 'NOT CHECKED', detail: 'the manifest pins no real SHA-256' }

  const got = await head(io, entry.url)
  if (got.failure !== undefined) return { state: 'NOT CHECKED', detail: got.failure }
  if (NO_FILE.has(got.status)) return { state: entry.withdrawn ? 'withdrawn' : 'GONE', detail: got.said }
  if (got.status >= 400) return { state: 'NOT CHECKED', detail: got.said }
  if (got.sha256 === null) return { state: 'NOT CHECKED', detail: `${got.said} without a SHA-256${redirectTarget(got.location, entry.url)}` }
  const same = got.sha256 === entry.sha256
  if (entry.withdrawn) return { state: 'withdrawn', detail: `but the address answers again, with ${same ? 'the pinned' : 'another'} file` }
  if (!same) {
    return { state: 'REPLACED', detail: `now ${got.sha256} (${bytes(got.size)}), pinned ${entry.sha256} (${bytes(entry.size)})` }
  }
  if (entry.size !== null) {
    if (got.size === null) return { state: 'NOT CHECKED', detail: 'the SHA-256 matches, but the answer states no size' }
    if (got.size !== entry.size) return { state: 'WRONG SIZE', detail: `the file is ${bytes(got.size)}, the manifest says ${bytes(entry.size)}` }
  }
  return { state: 'ok', detail: await mainToday(entry, io) }
}

/** For an address that names a fixed revision: what `main` serves under the same name today. Never changes a verdict. */
async function mainToday(entry, io) {
  const fixed = FIXED_REVISION.exec(entry.url)
  if (fixed === null) return ''
  const main = await head(io, `${fixed[1]}main${fixed[3]}`)
  let news = 'main could not be read'
  if (NO_FILE.has(main.status)) news = 'main no longer has this file'
  else if (main.sha256) news = main.sha256 === entry.sha256 ? 'main still serves the same file' : 'main has moved on to another file'
  return `revision ${fixed[2].slice(0, 10)}; ${news}`
}

/** `work` over `items`, at most PARALLEL at once; the results in the items' order. */
async function inParallel(items, work) {
  const results = new Array(items.length)
  let next = 0
  const lane = async () => {
    while (next < items.length) {
      const i = next++
      results[i] = await work(items[i])
    }
  }
  await Promise.all(Array.from({ length: Math.min(PARALLEL, items.length) }, lane))
  return results
}

/**
 * The check over the manifests folder `dir`: prints one line per file and a summary, resolves to the exit code (0, 1 or 3).
 * `io` is `{ fetch, print(line), wait(ms) }`. Throws for a folder that cannot be read.
 */
export async function checkCatalogDrift(dir, io) {
  const entries = readCatalog(dir, await (readers ??= loadReaders()))
  const results = await inParallel(entries, async (entry) => ({ entry, ...(await judge(entry, io)) }))
  for (const { entry, state, detail } of results) {
    const name = entry.url === undefined ? '' : `  ${basename(new URL(entry.url).pathname)}`
    io.print(`${state.padEnd(11)}  ${entry.yaml}${name}${detail === '' ? '' : `: ${detail}`}`)
  }
  const count = (state) => results.filter((r) => r.state === state).length
  const judged = results.length - count('other host')
  io.print(
    `${judged} model files: ${count('ok')} ok, ${count('REPLACED')} replaced, ${count('WRONG SIZE')} wrong size, ${count('GONE')} gone, ` +
      `${count('withdrawn')} withdrawn, ${count('NOT CHECKED')} not checked. ${count('other host')} engine and tool files on other hosts were not checked.`
  )
  if (results.some((r) => DRIFT.has(r.state))) {
    io.print('DRIFT: see docs/model-policy.md "Re-verifying the catalog against upstream (the drift check)".')
    return 1
  }
  if (judged === 0 || count('NOT CHECKED') > 0) {
    io.print('INCOMPLETE: this run says nothing about the files marked NOT CHECKED. Run it again, or check those by hand.')
    return 3
  }
  io.print('OK: every live model address serves the file its manifest pins.')
  return 0
}

async function main(argv) {
  if (argv.length > 0) {
    const help = argv.length === 1 && (argv[0] === '--help' || argv[0] === '-h')
    console[help ? 'log' : 'error'](USAGE)
    return help ? 0 : 2
  }
  try {
    return await checkCatalogDrift(join(REPO_ROOT, 'model-manifests'), {
      fetch,
      print: (line) => console.log(line),
      wait: (ms) => new Promise((done) => setTimeout(done, ms))
    })
  } catch (err) {
    console.error(`${TOOL}: nothing was checked: ${err?.message ?? err}`)
    return 3
  }
}

/** Run as a program, not imported by a test (compared by real path: a lower-case drive letter names the same file). */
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
