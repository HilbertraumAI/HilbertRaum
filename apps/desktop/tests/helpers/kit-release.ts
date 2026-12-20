// The release side of a test Kit (app-update T5.10, W-33's envelope half; docs/app-updates.md §9.5): a signed release
// envelope over a payload that lists a drive's root files, the key set the gate takes, the drive's root files themselves
// (the apps, the start files, `READ ME FIRST.txt`) and the definitions the gate compares, for the suites that call the
// sell gate (commercial-drive*.test.ts, script-execution.test.ts). It also builds the working tree's gate tool with a key
// set made at test time (T5.10 decision D1): the tool's own build config, with keys.json, the two definitions and (T8.9)
// kit-copies.ts answered by a `load` hook, written to a temp folder; no repo file is written and no production code knows
// of it.
//
// Keys (plan C8, C15): every key pair is made in memory by `makeBundleSigner` and ends with the test process; only public
// keys reach a file (the envelope's key id, a built tool's keys.json answer). The payload is written out here, field by
// field, never by the release tools (make-payload) or the code that reads it, so a row's expected verdict is not the
// output of the code it judges. Names are spelled as literals, as the gate's own suites spell them.
import { createHash, sign } from 'node:crypto'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { KitCopies } from '../../src/main/services/commercial-drive'
import { parseKeySet, type UpdateKey } from '../../src/main/services/updates/envelope'
import type { KitPlatform } from '../../src/shared/runtime-sources'
import { DESKTOP_ROOT } from './repo-files'
import { dssePae, makeBundleSigner, RELEASE_PAYLOAD_TYPE, type BundleSigner } from './update-bundles'

export const PLATFORMS: readonly KitPlatform[] = ['win-x64', 'mac-arm64', 'linux-x64']

/** Each platform's app as the release names it (record §2.4, the members' row). */
export const appName = (platform: KitPlatform, version: string): string =>
  platform === 'win-x64'
    ? `HilbertRaum-${version}-portable.exe`
    : platform === 'mac-arm64'
      ? `HilbertRaum-${version}-mac-arm64.app.zip`
      : `HilbertRaum-${version}.AppImage`

/** Each platform's start file at the drive root. */
export const START_FILE: Readonly<Record<KitPlatform, string>> = {
  'win-x64': 'Start HilbertRaum.cmd',
  'mac-arm64': 'Start HilbertRaum.command',
  'linux-x64': 'start-hilbertraum.sh'
}

export const READ_ME = 'READ ME FIRST.txt'

/** The drive-relative paths of the two definitions the gate compares with the copies its tool carries (D8). */
export const RUNTIME_SOURCES_REL = 'model-manifests/runtime-sources.yaml'
export const DRIVE_NOTICES_REL = 'DRIVE-NOTICES.md'

/**
 * A runtime-sources.yaml the app's validator reads, pinning each family of `pins` at its version with one build (a
 * placeholder hash, as a build pin may hold; no engine is installed from it here), in `pins`' order.
 */
export function pinsYaml(pins: Readonly<Record<string, string>>): string {
  return Object.entries(pins)
    .map(([family, version]) =>
      [
        `${family}:`,
        `  version: ${version}`,
        '  builds:',
        '    - os: win',
        '      arch: x64',
        '      backend: cpu',
        `      url: https://example.invalid/${family}-${version}-win-x64.zip`,
        '      sha256: REPLACE_WITH_REAL_HASH',
        `      extract_to: runtime/${family}/win`,
        ''
      ].join('\n')
    )
    .join('')
}

/**
 * The engine pins of a test Kit (T5.10 review M-2): the payload's `engines` (record §2.4) by default, and the families
 * `KIT_RUNTIME_SOURCES` declares, so the gate's engine comparison passes a test Kit unless a row changes one side.
 */
export const KIT_ENGINES: Readonly<Record<string, string>> = { llama_cpp: 'b1' }

/** The runtime-sources.yaml of a test Kit: the drive's, and the copy its gate tool carries (D8). */
export const KIT_RUNTIME_SOURCES = pinsYaml(KIT_ENGINES)

/** node.exe 24.13.0's certificate table (tests/fixtures/release-tooling/check-draft/PROVENANCE.md): a real RFC 3161 token. */
export const NODE_CERT_TABLE: Buffer = readFileSync(
  join(DESKTOP_ROOT, 'tests', 'fixtures', 'release-tooling', 'check-draft', 'authenticode', 'node-24.13.0-certificate-table.der')
)

/**
 * A minimal PE32+ file made here around a certificate table: the DOS header, the PE signature and COFF header, a PE32+
 * optional header whose security directory points at the table, then the table (none: an unsigned program). No program.
 */
export function peStandIn(table: Buffer | null = NODE_CERT_TABLE): Buffer {
  const head = Buffer.alloc(0x40 + 24 + 240)
  head.write('MZ', 0, 'latin1')
  head.writeUInt32LE(0x40, 0x3c)
  head.write('PE\u{0}\u{0}', 0x40, 'latin1')
  head.writeUInt16LE(0x8664, 0x44)
  head.writeUInt16LE(240, 0x40 + 20)
  const optional = 0x40 + 24
  head.writeUInt16LE(0x20b, optional)
  head.writeUInt32LE(16, optional + 108)
  if (table !== null) {
    head.writeUInt32LE(head.length, optional + 112 + 32)
    head.writeUInt32LE(table.length, optional + 112 + 36)
  }
  return table === null ? head : Buffer.concat([head, table])
}

/** The certificate table with the TSTInfo's messageImprint changed by one bit: a token that countersigns another signature. */
export function tableWithBadImprint(): Buffer {
  const t = Buffer.from(NODE_CERT_TABLE)
  const tstInfoType = t.indexOf(Buffer.from('060b2a864886f70d0109100104', 'hex'))
  const at = t.indexOf(Buffer.from('0420', 'hex'), tstInfoType) + 2
  if (!(tstInfoType > 0 && at > tstInfoType)) throw new Error('the messageImprint was not found')
  t[at] ^= 0x01
  return t
}

/** The bytes of the root files a release lists (each platform's app and start file, the read-me). */
export interface KitReleaseFiles {
  apps: Record<KitPlatform, Buffer>
  startFiles: Record<KitPlatform, Buffer>
  readMe: Buffer
}

/** The two definitions, as the drive holds them and as the gate tool carries them (D8). */
export interface KitDefinitionBytes {
  runtimeSources: Buffer
  driveNotices: Buffer
}

/**
 * What a test Kit's gate tool carries of its checkout besides the definitions (T8.9, W-33's M2 half; docs/app-updates.md
 * §9.5 "P8's sell-gate values, the M2 half"): the files of `model-manifests/` and of `app-skills/`, each keyed by its path
 * at the drive root, as text, and its checkout's `apps/desktop/package.json` `version` (null: none). A test Kit's drive
 * holds these files (`writeKitCopies`).
 */
export interface KitCopyFiles {
  manifests: Readonly<Record<string, string>>
  appSkills: Readonly<Record<string, string>>
  appVersion: string | null
}

/** The app skills of a test Kit by default: one product skill, its SKILL.md. */
export const KIT_APP_SKILLS: Readonly<Record<string, string>> = {
  'app-skills/bank-statement/SKILL.md': ['---', 'id: bank-statement', 'title: bank-statement', 'description: a skill', 'version: 1.0.0', '---', 'Guidance.'].join('\n')
}

/** A copy set as the gate takes it (`CommercialGateOptions.kitCopies`): each file's UTF-8 bytes by its drive path. */
export function kitCopiesOf(copies: KitCopyFiles): KitCopies {
  const bytes = (files: Readonly<Record<string, string>>): Map<string, Uint8Array> =>
    new Map(Object.entries(files).map(([rel, text]) => [rel, Buffer.from(text, 'utf8')]))
  return { manifests: bytes(copies.manifests), appSkills: bytes(copies.appSkills), appVersion: copies.appVersion }
}

/** Writes the release's carried files (`release.copies`: its manifests and app skills) onto the drive at `root`. */
export function writeKitCopies(root: string, release: KitRelease): void {
  for (const [rel, text] of [...Object.entries(release.copies.manifests), ...Object.entries(release.copies.appSkills)]) {
    mkdirSync(dirname(join(root, ...rel.split('/'))), { recursive: true })
    writeFileSync(join(root, ...rel.split('/')), text)
  }
}

/** The Windows app a test Kit carries by default: a PE stand-in around a real timestamped certificate table. */
export const defaultFiles = (): KitReleaseFiles => ({
  apps: { 'win-x64': peStandIn(), 'mac-arm64': Buffer.from('app-bytes'), 'linux-x64': Buffer.from('app-bytes') },
  startFiles: { 'win-x64': Buffer.from('launcher'), 'mac-arm64': Buffer.from('launcher'), 'linux-x64': Buffer.from('launcher') },
  readMe: Buffer.from('Read me first: this is a test Kit.\r\n')
})

const sha256 = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex')

/** One `files[]` entry of the payload (record §2.4): name, size, sha256, then group, role and install_as where set. */
function entry(name: string, bytes: Buffer, more: { group?: string; role: string; install_as?: string }): Record<string, unknown> {
  return { name, size: bytes.length, sha256: sha256(bytes), ...(more.group ? { group: more.group } : {}), role: more.role, ...(more.install_as ? { install_as: more.install_as } : {}) }
}

/**
 * The payload object of a stable release of `version` listing `files` (record §2.4): the fixed values, the version, an
 * `issued`, the engine pins `engines`, and `files[]` with the three apps, the two apply scripts and the four root files
 * under their member names (`install_as` for the three whose root name is no member name), sorted by name.
 */
export function payloadObject(version: string, files: KitReleaseFiles, engines: Readonly<Record<string, string>> = KIT_ENGINES): Record<string, unknown> {
  const apply = { cmd: Buffer.from('@echo off\r\nrem stand-in apply script\r\nexit /b 0\r\n'), sh: Buffer.from('#!/bin/sh\n# stand-in apply script\nexit 0\n') }
  const list = [
    entry(appName('mac-arm64', version), files.apps['mac-arm64'], { group: 'darwin', role: 'app' }),
    entry(appName('win-x64', version), files.apps['win-x64'], { group: 'win32', role: 'app' }),
    entry(appName('linux-x64', version), files.apps['linux-x64'], { group: 'linux', role: 'app' }),
    entry('apply.cmd', apply.cmd, { group: 'win32', role: 'apply' }),
    entry('apply.sh', apply.sh, { group: 'posix', role: 'apply' }),
    entry('read-me-first.txt', files.readMe, { role: 'doc', install_as: READ_ME }),
    entry('start-hilbertraum.cmd', files.startFiles['win-x64'], { group: 'win32', role: 'start', install_as: START_FILE['win-x64'] }),
    entry('start-hilbertraum.command', files.startFiles['mac-arm64'], { group: 'darwin', role: 'start', install_as: START_FILE['mac-arm64'] }),
    entry('start-hilbertraum.sh', files.startFiles['linux-x64'], { group: 'linux', role: 'start' })
  ].sort((a, b) => ((a.name as string) < (b.name as string) ? -1 : 1))
  return { format: 1, product: 'hilbertraum', kind: 'release', channel: 'stable', version, issued: '2027-03-15T09:30:00Z', engines: { ...engines }, files: list }
}

/** How a row signs an envelope: the release's key (default), another key, a tampered signature, another payload type. */
export interface SignOptions {
  signer?: BundleSigner
  /** The key id written; the signer's own by default. */
  keyid?: string
  tamper?: boolean
  payloadType?: string
}

/** The envelope's text (record §2.3): DSSE over `payload`, one signature. */
export function envelopeOf(payload: Buffer, signer: BundleSigner, o: SignOptions = {}): Buffer {
  const payloadType = o.payloadType ?? RELEASE_PAYLOAD_TYPE
  const by = o.signer ?? signer
  const signature = sign(null, dssePae(payloadType, payload), by.privateKey)
  if (o.tamper) signature[0] ^= 1
  const sig = { keyid: o.keyid ?? by.id, sig: signature.toString('base64') }
  return Buffer.from(JSON.stringify({ payloadType, payload: payload.toString('base64'), signatures: [sig] }), 'utf8')
}

/** The key set the gate takes (keys.ts's shape) holding the public halves of `signers`. */
export function keySetOf(...signers: BundleSigner[]): { keys: readonly UpdateKey[]; valid: true } {
  const read = parseKeySet(`hilbertraum-key-set-1:${signers.map((s) => s.spki.toString('base64')).join(',')}`)
  if (!read.valid) throw new Error(`the test key set does not read (${read.fault})`)
  return { keys: read.keys, valid: true }
}

/** A file written into a temp folder of its own (outside every drive root, as a downloaded release asset lies). */
export function assetFile(name: string, bytes: Buffer): string {
  const dir = mkdtempSync(join(tmpdir(), 'hilbertraum-kit-release-'))
  writeFileSync(join(dir, name), bytes)
  return join(dir, name)
}

export interface KitRelease {
  version: string
  files: KitReleaseFiles
  definitions: KitDefinitionBytes
  /** What its gate tool carries of its checkout besides the definitions (T8.9). */
  copies: KitCopyFiles
  signer: BundleSigner
  payload: Buffer
  envelope: Buffer
  envelopePath: string
  /** What the gate takes for this release (CommercialGateOptions' release half). */
  gate: {
    releaseEnvelope: string
    releaseKeys: { keys: readonly UpdateKey[]; valid: true }
    kitDefinitions: { runtimeSources: Buffer; driveNotices: Buffer }
    kitCopies: KitCopies
  }
}

/**
 * A release of `version` for a test Kit: the payload over `files` naming `engines` (`KIT_ENGINES` by default; edited by
 * `edit`, if given, before it is signed), signed by `signer` (a key made here by default), the envelope written as
 * `hilbertraum-release.dsse.json` in a temp folder of its own, and the gate's options: that path, the signer's key set,
 * the definitions, and what its gate tool carries (T8.9: `copies`, by default no manifest besides the definitions,
 * `KIT_APP_SKILLS` and the release's own version).
 */
export function makeKitRelease(o: {
  version: string
  definitions: KitDefinitionBytes
  files?: KitReleaseFiles
  engines?: Readonly<Record<string, string>>
  copies?: Partial<KitCopyFiles>
  signer?: BundleSigner
  edit?: (payload: Record<string, unknown>) => void
  sign?: SignOptions
}): KitRelease {
  const files = o.files ?? defaultFiles()
  const signer = o.signer ?? makeBundleSigner()
  const object = payloadObject(o.version, files, o.engines)
  o.edit?.(object)
  const payload = Buffer.from(JSON.stringify(object), 'utf8')
  const envelope = envelopeOf(payload, signer, o.sign)
  const envelopePath = assetFile('hilbertraum-release.dsse.json', envelope)
  const copies: KitCopyFiles = {
    manifests: o.copies?.manifests ?? {},
    appSkills: o.copies?.appSkills ?? KIT_APP_SKILLS,
    appVersion: o.copies?.appVersion === undefined ? o.version : o.copies.appVersion
  }
  return {
    version: o.version,
    files,
    definitions: o.definitions,
    copies,
    signer,
    payload,
    envelope,
    envelopePath,
    gate: { releaseEnvelope: envelopePath, releaseKeys: keySetOf(signer), kitDefinitions: { ...o.definitions }, kitCopies: kitCopiesOf(copies) }
  }
}

/** Writes the release's root files for `platforms` onto the drive at `root` (each app and start file, the read-me) and the
 *  drive's runtime-sources.yaml. DRIVE-NOTICES.md is the suite's own licence writer's (the definitions name its bytes). */
export function writeKitRootFiles(root: string, release: KitRelease, platforms: readonly KitPlatform[] = PLATFORMS): void {
  for (const p of platforms) {
    writeFileSync(join(root, appName(p, release.version)), release.files.apps[p])
    writeFileSync(join(root, START_FILE[p]), release.files.startFiles[p])
  }
  writeFileSync(join(root, READ_ME), release.files.readMe)
  mkdirSync(join(root, 'model-manifests'), { recursive: true })
  writeFileSync(join(root, ...RUNTIME_SOURCES_REL.split('/')), release.definitions.runtimeSources)
}

// ---- the working tree's gate tool, trusting a test key (T5.10 decision D1) ------------------------------------------

const UPDATES_KEYS_JSON = '/src/main/services/updates/keys.json'
const KIT_COPIES_MODULE = '/src/main/tools/kit-copies.ts'
const RAW = '?raw'
/** How kit-copies.ts's globs key a file: its path from that module (src/main/tools) to the checkout's top, then its own. */
const FROM_TOOLS_TO_TOP = '../../../../../'

/**
 * kit-copies.ts as its three globs leave it once Vite has expanded them (T8.9): each export an object from the file's
 * glob key to its text, the keys spelled as Vite spells them for a relative pattern. `definitions.runtimeSources` is in
 * the manifests' glob as it is in a checkout's `model-manifests/`.
 */
function kitCopiesModule(copies: KitCopyFiles, definitions: KitDefinitionBytes): string {
  const keyed = (files: Readonly<Record<string, string>>): Record<string, string> =>
    Object.fromEntries(Object.entries(files).map(([rel, text]) => [`${FROM_TOOLS_TO_TOP}${rel}`, text]))
  const manifests = { ...keyed(copies.manifests), [`${FROM_TOOLS_TO_TOP}${RUNTIME_SOURCES_REL}`]: definitions.runtimeSources.toString('utf8') }
  const desktopPackage = copies.appVersion === null ? {} : { '../../../package.json': `${JSON.stringify({ name: '@hilbertraum/desktop', version: copies.appVersion }, null, 2)}\n` }
  return [
    `export const MODEL_MANIFESTS = ${JSON.stringify(manifests)}`,
    `export const APP_SKILLS = ${JSON.stringify(keyed(copies.appSkills))}`,
    `export const DESKTOP_PACKAGE = ${JSON.stringify(desktopPackage)}`,
    ''
  ].join('\n')
}

/**
 * Builds `src/main/tools/assert-commercial-drive.ts` of this working tree with its own config (vite.tools.config.ts),
 * into a temp folder, with a `load` hook that answers keys.json with a key set holding `signers`' public halves, the
 * two definitions the tool carries (`?raw` imports of model-manifests/runtime-sources.yaml and DRIVE-NOTICES.md) with
 * `definitions`, and (T8.9) kit-copies.ts whole with `copies` in its globs' expanded form (`kitCopiesModule`). Every other
 * module is the tree's own. Returns the built tool's path. Once per test file (a build takes seconds): callers keep the
 * promise.
 */
export async function buildGateTool(o: { signers: readonly BundleSigner[]; definitions: KitDefinitionBytes; copies: KitCopyFiles }): Promise<string> {
  const { build } = await import('vite')
  const outDir = mkdtempSync(join(tmpdir(), 'hilbertraum-gate-tool-'))
  const keysJson = JSON.stringify({ key_set: `hilbertraum-key-set-1:${o.signers.map((s) => s.spki.toString('base64')).join(',')}` })
  const answered = new Set<string>()
  const answer = {
    name: 'kit-release:test-keys',
    enforce: 'pre' as const,
    load(id: string): string | null {
      const [file, query] = id.replace(/\\/g, '/').split('?')
      if (file === undefined) return null
      if (query === undefined && file.endsWith(UPDATES_KEYS_JSON)) {
        answered.add('keys')
        return keysJson
      }
      if (query === undefined && file.endsWith(KIT_COPIES_MODULE)) {
        answered.add('kit-copies')
        return kitCopiesModule(o.copies, o.definitions)
      }
      if (`?${query}` === RAW && file.endsWith(`/${RUNTIME_SOURCES_REL}`)) {
        answered.add('runtime-sources')
        return `export default ${JSON.stringify(o.definitions.runtimeSources.toString('utf8'))}`
      }
      if (`?${query}` === RAW && file.endsWith(`/${DRIVE_NOTICES_REL}`)) {
        answered.add('notices')
        return `export default ${JSON.stringify(o.definitions.driveNotices.toString('utf8'))}`
      }
      return null
    }
  }
  await build({
    configFile: join(DESKTOP_ROOT, 'vite.tools.config.ts'),
    logLevel: 'error',
    mode: 'production',
    build: { outDir, emptyOutDir: true },
    plugins: [answer]
  })
  // A build that never asked for one of the four would carry the tree's own copy: fail here, not in a row.
  for (const what of ['keys', 'runtime-sources', 'notices', 'kit-copies']) if (!answered.has(what)) throw new Error(`the gate tool build never loaded ${what}`)
  return join(outDir, 'assert-commercial-drive.mjs')
}

/**
 * Puts a built gate tool where the builders in an isolated scripts root (`isolatedScripts()`, script-legs.ts) look for it,
 * `<root>/apps/desktop/out/tools/assert-commercial-drive.mjs`, beside an `apps/desktop/package.json` of `appVersion`
 * (the version the builders read).
 */
export function placeGateTool(tool: string, scriptsDir: string, appVersion: string): void {
  const desktop = join(dirname(scriptsDir), 'apps', 'desktop')
  mkdirSync(join(desktop, 'out', 'tools'), { recursive: true })
  copyFileSync(tool, join(desktop, 'out', 'tools', 'assert-commercial-drive.mjs'))
  writeFileSync(join(desktop, 'package.json'), `${JSON.stringify({ name: '@hilbertraum/desktop', version: appVersion }, null, 2)}\n`)
}
