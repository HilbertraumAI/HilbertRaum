// The release tools' one loader of the app's own update modules (app-update P5, T5.1; plan Δ-79 rows 19, 32; CF-45,
// CF-46, CF-52; docs/app-updates.md §2.7 "The file readers"). Every tool under scripts/release/ that reads or writes what
// release 1 reads (make-payload, the signer, check-draft, the update-file builder) loads the trust core through here, so
// the rules it applies are release 1's own code, imported and never copied: envelope.ts (the DSSE reader, the key-set
// parser, PAE), payload.ts (checkPayload, parseIssued and the payload's constants), version.ts (SemVer, the floors),
// member-name.ts (the member-name rule), bundle-check.ts (readKeysFile), bundle.ts (the update file's reader and its
// names), drive-release.ts (the root globs, `rootArtifactOf`, and the start files' names), staging.ts (`logVersion`,
// the 24-byte version token of update.log) and authenticode.ts (the RFC 3161 reader, which the sell gate shares; T5.10,
// moved there from check-draft.mjs, CF-45's direction). Two more loads are separate, for the tools that need them: the build-date
// step's own reading of a checkout (apps/desktop/build-date-plugin.ts, `commitDate`), and the engine pins'
// validator (shared/runtime-sources.ts) with the `yaml` package, which only a tree with its node_modules installed has.
//
// How: Node's own type stripping, with scripts/lib/ts-sibling-imports.mjs's hook for the modules' extension-less
// sibling imports (the precedent: scripts/lib/write-drive-release.mjs). So a Node without type stripping (below 22.18;
// #1063) is refused with one line, and so is a tree whose modules cannot be loaded (a partial checkout, a Node without
// module hooks); the tool then exits 1. keys.ts is never loaded (it imports keys.json, which type stripping cannot): a
// tag's keys.json is read as a file through readKeysFile (bundle-check.ts), which refuses a byte-order mark, no JSON and
// no object loudly, never as an empty set. Node may print a MODULE_TYPELESS_PACKAGE_JSON warning when it loads the
// modules (apps/desktop/package.json names no module type): harmless; `node --no-warnings` silences it.
//
// What it does not check: that the modules are the ones of the commit being released (a tool loads the modules of the
// tree it runs from: run it from the release's own checkout); that a keys.json read here is the one a build embeds (the
// release guard's, §2.7).

import { lstatSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { registerTsSiblingImports } from '../lib/ts-sibling-imports.mjs'

/** The repository the tools run from: two folders above this file. */
export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')

/** The oldest Node whose type stripping is on by default (the drive helpers' floor, #1063). */
export const NODE_FLOOR = '22.18'

const UPDATES = 'apps/desktop/src/main/services/updates'

/** The trust core: each module's name in the loaded object and its path from the repository's top, '/'-separated. */
const TRUST_CORE = Object.freeze({
  envelope: `${UPDATES}/envelope.ts`,
  payload: `${UPDATES}/payload.ts`,
  version: `${UPDATES}/version.ts`,
  memberName: `${UPDATES}/member-name.ts`,
  bundleCheck: `${UPDATES}/bundle-check.ts`,
  bundle: `${UPDATES}/bundle.ts`,
  driveRelease: `${UPDATES}/drive-release.ts`,
  staging: `${UPDATES}/staging.ts`,
  authenticode: `${UPDATES}/authenticode.ts`
})

/** The build-date step (record §5.10): its reading of a checkout's release date, `commitDate`. */
const BUILD_DATE = Object.freeze({ buildDate: 'apps/desktop/build-date-plugin.ts' })

/** The engine pins' validator, the app's own (F-24). */
const RUNTIME_SOURCES = Object.freeze({ runtimeSources: 'apps/desktop/src/shared/runtime-sources.ts' })

/** Every file this loader imports through type stripping, '/'-separated from the repository's top. */
export const LOADED_MODULES = Object.freeze([...Object.values(TRUST_CORE), ...Object.values(BUILD_DATE), ...Object.values(RUNTIME_SOURCES)])

/** keys.json in a tree, '/'-separated (record §2.7, "Path"). */
export const KEYS_JSON = `${UPDATES}/keys.json`

/** A refusal of the loader: its message is the tool's one line. */
export class TrustCoreError extends Error {}

let hookRegistered = false

/** The thrown error's code, for the one line: never its message, which may name a path. */
function codeOf(err) {
  return typeof err?.code === 'string' ? err.code : (err?.name ?? 'error')
}

/** The modules of `files` ({name: path}), loaded after the two checks; throws TrustCoreError with the tool's one line. */
async function importModules(tool, what, files) {
  if (!process.features?.typescript) {
    throw new TrustCoreError(`${tool}: this Node (${process.version}) has no type stripping, so it cannot load the trust core; use Node ${NODE_FLOOR} or later; nothing written`)
  }
  try {
    if (!hookRegistered) {
      registerTsSiblingImports()
      hookRegistered = true
    }
    const loaded = {}
    for (const [name, rel] of Object.entries(files)) loaded[name] = await import(pathToFileURL(join(REPO_ROOT, ...rel.split('/'))).href)
    return loaded
  } catch (err) {
    throw new TrustCoreError(`${tool}: ${what} could not be loaded (${codeOf(err)}); nothing written`)
  }
}

/**
 * The trust core, loaded once per call: `{ envelope, payload, version, memberName, bundleCheck, bundle, driveRelease,
 * staging, authenticode }`, each the module's namespace. Throws TrustCoreError (the tool's one line) for a Node without type
 * stripping or a module that does not load.
 */
export async function loadTrustCore(tool) {
  return importModules(tool, 'the trust core', TRUST_CORE)
}

/** The build-date step's module (`commitDate`, `utcSecondText`), or TrustCoreError. */
export async function loadBuildDate(tool) {
  return (await importModules(tool, 'the build-date step', BUILD_DATE)).buildDate
}

/**
 * The engine pins' reader: `{ validateRuntimeSources, parseYaml }`, the app's validator and the `yaml` package's parse
 * (installed by the tree's `npm ci`; no new dependency), or TrustCoreError.
 */
export async function loadRuntimeSourcesReader(tool) {
  const { runtimeSources } = await importModules(tool, 'the validator of the engine pins', RUNTIME_SOURCES)
  let yaml
  try {
    yaml = await import('yaml')
  } catch (err) {
    throw new TrustCoreError(`${tool}: the yaml package could not be loaded (${codeOf(err)}); run npm ci in the checkout first; nothing written`)
  }
  return { validateRuntimeSources: runtimeSources.validateRuntimeSources, parseYaml: yaml.parse }
}

/**
 * A keys.json read as a file, as the release tools must read a tag's (record §2.7, "The file readers"): the bytes of a
 * regular file (a link or a folder at the path reads as no JSON object), through `readKeysFile` (bundle-check.ts), whose
 * answer is returned as it is (`valid` with the keys and `key_set`'s text, or the fault). A file that cannot be read
 * throws its own error. Refusing an empty set is the caller's (check-draft, T5.3; the sell gate, T5.10).
 */
export function readKeysJsonFile(core, file) {
  if (!lstatSync(file).isFile()) return { valid: false, fault: 'not-json-object' }
  return core.bundleCheck.readKeysFile(readFileSync(file))
}
