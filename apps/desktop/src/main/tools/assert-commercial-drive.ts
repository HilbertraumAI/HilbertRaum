import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parse as parseYaml } from 'yaml'
import { assertCommercialDrive, type CommercialAssertion, type KitCopies, type KitDefinitions } from '../services/commercial-drive'
import { discoverManifests, setManifestAppVersion } from '../services/models'
import { embeddedKeySet } from '../services/updates/keys'
import { APP_SKILLS, DESKTOP_PACKAGE, MODEL_MANIFESTS } from './kit-copies'
import {
  isKitPlatform,
  KIT_PLATFORMS,
  validateRuntimeSources,
  type KitPlatform,
  type OcrSources,
  type RuntimeSources
} from '../../shared/runtime-sources'

// The one commercial gate, runnable from a shell (#233, #234). Built by
// `vite.tools.config.ts` into `out/tools/assert-commercial-drive.mjs` and called by
// `scripts/build-commercial-drive.{ps1,sh}` with plain `node`: the scripts print
// SELLABLE only from this verdict. Reads only the drive and the release envelope it is
// given (no network). Exit codes: 0 sellable (or `--help`) · 1 not sellable · 2 usage error,
// an unknown platform and a `--release-envelope` given twice included.
//
// What the build embeds from its checkout (T5.10, W-33's envelope half; docs/app-updates.md §9.5): the update key set
// (keys.ts's `embeddedKeySet`, keys.json; empty until the key ceremony, so no drive is sellable before it) and the two
// definitions the drive must carry byte for byte (D8), `model-manifests/runtime-sources.yaml` and `DRIVE-NOTICES.md`,
// taken in at build time through Vite's import.meta.glob (`?raw`: the file's text, embedded; nothing reads the repo at
// run time). So a tool judges with the keys and definitions of the commit it was built from: build it at the release tag.
// Since T8.9 (W-33's M2 half) it also carries, through kit-copies.ts's globs the same way, every file of the checkout's
// `model-manifests/` and `app-skills/` and the `version` of `apps/desktop/package.json`, which the gate holds the drive and
// `--app-version` to. The summary names the embedded keys (their count and each id's first 8 hex digits), so the operator
// sees which set judged. Of the update modules the bundle takes only keys.ts, keys.json and the trust core the gate imports (R11: never
// build-date.ts, service.ts or update-service-deps.ts).

const USAGE =
  'usage: node assert-commercial-drive.mjs --target <drive-root> ' +
  '--platforms <win-x64,mac-arm64,linux-x64> --app-version <version> ' +
  '[--release-envelope <hilbertraum-release.dsse.json>] [--json]'

/**
 * The one form of Vite's import.meta.glob used here: one file, eager, its text (the main tsconfig has no Vite types).
 * Vite rewrites only a call written `import.meta.glob(…)` with literal arguments, which the cast leaves once its types
 * are stripped (build-date.ts's form): the call is never taken apart or aliased.
 */
interface RawGlob {
  glob(pattern: string, options: { readonly eager: true; readonly import: 'default'; readonly query: '?raw' }): Readonly<Record<string, unknown>>
}
/** The one file a glob found, as its UTF-8 bytes; null when the checkout held none (the gate then names it). */
const carried = (files: Readonly<Record<string, unknown>>): Uint8Array | null => {
  const [text] = Object.values(files)
  return typeof text === 'string' ? Buffer.from(text, 'utf8') : null
}
/** The definitions this build carries (D8). Paths from this file to the checkout's top. */
const KIT_DEFINITIONS: KitDefinitions = {
  runtimeSources: carried((import.meta as unknown as RawGlob).glob('../../../../../model-manifests/runtime-sources.yaml', { eager: true, import: 'default', query: '?raw' })),
  driveNotices: carried((import.meta as unknown as RawGlob).glob('../../../../../DRIVE-NOTICES.md', { eager: true, import: 'default', query: '?raw' }))
}

/**
 * T8.9: the files of `folder` one of kit-copies.ts's globs found, each by its drive path (the glob key with the leading
 * `../` steps, which climb to the checkout's top, dropped), as its UTF-8 bytes; null when the checkout held none (the gate
 * then names it).
 */
const carriedFolder = (files: Readonly<Record<string, unknown>>, folder: string): Map<string, Uint8Array> | null => {
  const copies = new Map<string, Uint8Array>()
  for (const [key, text] of Object.entries(files)) {
    const path = key.replace(/^(?:\.\.\/)+/, '')
    if (typeof text === 'string' && path.startsWith(`${folder}/`)) copies.set(path, Buffer.from(text, 'utf8'))
  }
  return copies.size === 0 ? null : copies
}
/** T8.9: the `version` of the checkout's apps/desktop/package.json; null when it does not read as a non-empty string. */
const carriedVersion = (files: Readonly<Record<string, unknown>>): string | null => {
  const [text] = Object.values(files)
  if (typeof text !== 'string') return null
  try {
    const version = (JSON.parse(text) as { version?: unknown } | null)?.version
    return typeof version === 'string' && version !== '' ? version : null
  } catch {
    return null
  }
}
/** What this build carries of its checkout besides the definitions (T8.9). */
const KIT_COPIES: KitCopies = {
  manifests: carriedFolder(MODEL_MANIFESTS, 'model-manifests'),
  appSkills: carriedFolder(APP_SKILLS, 'app-skills'),
  appVersion: carriedVersion(DESKTOP_PACKAGE)
}

interface Args {
  target: string
  platforms: KitPlatform[]
  appVersion: string
  /** The release envelope's path as given (the gate reads it); undefined when not given. */
  releaseEnvelope: string | undefined
  json: boolean
}

/** What a command line that runs no gate prints: the usage on stdout for `--help` (exit 0), a cause on stderr (exit 2). */
interface NoRun {
  exitCode: 0 | 2
  text: string
}

function parseArgs(argv: string[]): Args | NoRun {
  const usageError = (cause: string): NoRun => ({ exitCode: 2, text: `${cause}\n${USAGE}` })
  let target = ''
  let platforms: string[] = []
  let appVersion = ''
  let releaseEnvelope: string | undefined
  let json = false
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const next = (): string => {
      const v = argv[i + 1]
      if (v === undefined) throw new Error(`${a} needs a value`)
      i++
      return v
    }
    try {
      if (a === '--target') target = next()
      else if (a === '--platforms')
        platforms = next()
          .split(',')
          .map((p) => p.trim())
          .filter((p) => p.length > 0)
      else if (a === '--app-version') appVersion = next()
      else if (a === '--release-envelope') {
        // Two envelopes would leave open which release the Kit is judged against: a usage error, never the last one.
        if (releaseEnvelope !== undefined) return usageError('--release-envelope given more than once')
        releaseEnvelope = next()
      } else if (a === '--json') json = true
      else if (a === '-h' || a === '--help') return { exitCode: 0, text: USAGE }
      else return usageError(`unknown argument: ${a}`)
    } catch (err) {
      return usageError(err instanceof Error ? err.message : String(err))
    }
  }
  if (!target) return usageError('--target is required')
  if (platforms.length === 0) return usageError(`--platforms is required (${KIT_PLATFORMS.join(', ')})`)
  // A typo in the label is the caller's error, not the drive's: no gate verdict for it (#769).
  const unknown = platforms.filter((p) => !isKitPlatform(p))
  if (unknown.length > 0) {
    return usageError(`unknown platform ${unknown.map((p) => `"${p}"`).join(', ')} (known: ${KIT_PLATFORMS.join(', ')})`)
  }
  if (!appVersion) return usageError('--app-version is required')
  return { target: resolve(target), platforms: platforms.filter(isKitPlatform), appVersion, releaseEnvelope, json }
}

/** The summary line naming the embedded key set (D6): the count and each key id's first 8 hex digits (public, a hint). */
function keysSummary(): string {
  if (!embeddedKeySet.valid) return 'release keys: the embedded key set does not read'
  const ids = embeddedKeySet.keys.map((k) => k.id.slice(0, 8))
  return ids.length === 0 ? 'release keys: none embedded (the key ceremony comes first)' : `release keys: ${ids.length} embedded (${ids.join(', ')})`
}

interface DriveInputs {
  manifests: ReturnType<typeof discoverManifests>['manifests']
  runtime: RuntimeSources | null
  whisper: RuntimeSources | null
  ocr: OcrSources | null
  /** The optional kiwix_tools family (#339 P8-1), passed through the gate's `families` option. */
  kiwix: RuntimeSources | null
  problems: string[]
  summary: string[]
}

/** The drive's own manifests + runtime pin — what the app itself reads at launch. */
function readDriveInputs(root: string): DriveInputs {
  const problems: string[] = []
  const summary: string[] = []
  const manifestsDir = join(root, 'model-manifests')
  let manifests: DriveInputs['manifests'] = []
  if (!existsSync(manifestsDir)) {
    problems.push('model-manifests/ missing on the drive — run prepare-drive')
  } else {
    const discovered = discoverManifests(manifestsDir)
    manifests = discovered.manifests
    for (const e of discovered.errors) problems.push(`model manifest invalid: ${e}`)
    // #847: discovery lists a manifest for a newer HilbertRaum instead of reporting it invalid. A Kit is built
    // with its own app version, so on a Kit one is always a defect: count it, by role and version.
    for (const { manifest: u, sourceFile } of discovered.unsupported) {
      const why = [u.role ? `role "${u.role}"` : 'no role', u.minAppVersion ? `min_app_version ${u.minAppVersion}` : null]
      problems.push(
        `model manifest for a newer HilbertRaum: ${sourceFile} (${why.filter(Boolean).join(', ')}) — the app on this Kit cannot use it`
      )
    }
    summary.push(`${manifests.length} model manifest(s)`)
  }
  let runtime: RuntimeSources | null = null
  let whisper: RuntimeSources | null = null
  let ocr: OcrSources | null = null
  // #339 P8-1: the optional kiwix_tools family rides the gate's `families` option — the three
  // positionals above are frozen; every further family goes through the keyed map.
  let kiwix: RuntimeSources | null = null
  const pin = join(manifestsDir, 'runtime-sources.yaml')
  if (!existsSync(pin)) {
    problems.push('model-manifests/runtime-sources.yaml missing on the drive — run prepare-drive')
  } else {
    let raw: unknown
    try {
      raw = parseYaml(readFileSync(pin, 'utf8'))
    } catch (err) {
      problems.push(`runtime-sources.yaml: YAML parse error — ${String(err)}`)
    }
    if (raw !== undefined) {
      const res = validateRuntimeSources(raw)
      if (!res.ok || !res.sources) {
        problems.push(`runtime-sources.yaml invalid: ${res.errors.join('; ')}`)
      } else {
        runtime = res.sources
        whisper = res.whisper ?? null
        ocr = res.ocr ?? null
        kiwix = res.families?.kiwix_tools ?? null
        summary.push(
          `runtime pin llama_cpp ${runtime.version}` +
            (whisper ? `, whisper_cpp ${whisper.version}` : ', no whisper_cpp block') +
            (ocr ? `, ocr ${ocr.version}` : ', no ocr block') +
            (kiwix ? `, kiwix_tools ${kiwix.version} (optional)` : ', no kiwix_tools block')
        )
      }
    }
  }
  return { manifests, runtime, whisper, ocr, kiwix, problems, summary }
}

async function main(argv: string[]): Promise<number> {
  const args = parseArgs(argv)
  if ('exitCode' in args) {
    if (args.exitCode === 0) console.log(args.text)
    else console.error(args.text)
    return args.exitCode
  }
  if (args.json) {
    // stdout carries the one JSON object. The services log through console.log (services/logging.ts), and hashing a
    // weight logs a line, which landed ahead of the object (#767): send every such line to stderr for this run.
    const toStderr = (...line: unknown[]): void => console.error(...line)
    console.log = toStderr
    console.info = toStderr
    console.debug = toStderr
  }
  // #847 (a+): a manifest's `min_app_version` is judged against the app version this Kit ships.
  setManifestAppVersion(args.appVersion)
  const inputs = readDriveInputs(args.target)
  const result: CommercialAssertion = await assertCommercialDrive(
    args.target,
    inputs.manifests.map((m) => m.manifest),
    inputs.runtime,
    inputs.whisper,
    inputs.ocr,
    {
      platforms: args.platforms,
      appVersion: args.appVersion,
      families: { kiwix_tools: inputs.kiwix },
      // T5.10: the envelope's path as given (resolved against this process's folder by the gate's own read), the
      // embedded key set, the definitions this build carries; T8.9: and what else it carries of its checkout.
      releaseEnvelope: args.releaseEnvelope,
      releaseKeys: embeddedKeySet,
      kitDefinitions: KIT_DEFINITIONS,
      kitCopies: KIT_COPIES
    }
  )
  const problems = [...inputs.problems, ...result.problems]
  const ok = problems.length === 0 && result.ok
  if (args.json) {
    process.stdout.write(`${JSON.stringify({ ok, problems, checks: result.checks })}\n`)
    return ok ? 0 : 1
  }
  console.log(`assert-commercial-drive: ${args.target}`)
  console.log(`  platforms: ${args.platforms.join(', ')} | app version: ${args.appVersion}`)
  console.log(`  ${keysSummary()}`)
  for (const s of inputs.summary) console.log(`  ${s}`)
  for (const [name, value] of Object.entries(result.checks)) console.log(`  ${value ? 'ok  ' : 'FAIL'} ${name}`)
  if (ok) {
    console.log(`SELLABLE: every check passed (${Object.keys(result.checks).length} checks).`)
    return 0
  }
  console.log('NOT SELLABLE:')
  for (const p of problems) console.log(`  - ${p}`)
  return 1
}

process.exitCode = await main(process.argv.slice(2))
