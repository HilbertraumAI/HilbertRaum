// The shared code of the release tools’ rows (app-update P5, T5.1 to T5.4 and T5.12; T5.7 carried point 2 split
// tests/integration/release-tooling.test.ts into one file per tool and moved the code two or more of them use here,
// unchanged): the tools’ surfaces as the rows type them and their loader, the throw-away git checkouts (never this
// one) and the scenarios built on them (make-payload’s, the signer’s, check-draft’s world), the test keys, the runners
// and the describeTools gate. The rows are in tests/integration/release-tooling-<tool>.test.ts (payload, signer,
// check-draft, builder, archive). Every key pair is made in memory at run time and only its public half leaves a row
// (C8). Importing this module loads four tools at module load (writer-duties, make-payload, sign-release and
// check-draft, the ones this code calls), as the one file did with all seven.
import { describe, expect, vi } from 'vitest'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash, randomBytes, sign, type KeyObject } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import * as bundle from '../../src/main/services/updates/bundle'
import * as bundleCheck from '../../src/main/services/updates/bundle-check'
import * as driveRelease from '../../src/main/services/updates/drive-release'
import * as envelope from '../../src/main/services/updates/envelope'
import * as memberName from '../../src/main/services/updates/member-name'
import * as payloadModule from '../../src/main/services/updates/payload'
import type { PayloadInput } from '../../src/main/services/updates/payload'
import * as staging from '../../src/main/services/updates/staging'
import * as version from '../../src/main/services/updates/version'
import { makeUstarFile, ustarMember } from './archives'
import { tempRoot } from './db-fixtures'
import { DESKTOP_ROOT, REPO_ROOT } from './repo-files'
import { dssePae, makeBundleSigner, RELEASE_PAYLOAD_TYPE } from './update-bundles'
import { keySet, MARKER } from './update-inputs'
import { envelopeBytes, vectorFile, type Vector } from './update-vectors'

// ---- the release tools, the golden, make-payload’s scenario and runner (its rows: release-tooling-payload.test.ts) ----
export const RELEASE = join(REPO_ROOT, 'scripts', 'release')
const MAKE_PAYLOAD = join(RELEASE, 'make-payload.mjs')
export const GOLDEN = join(DESKTOP_ROOT, 'tests', 'fixtures', 'release-tooling', 'payload-golden')
export const SYSTEMS = ['win32', 'darwin', 'linux'] as const
export type System = (typeof SYSTEMS)[number]
/** keys.json in a tree (record §2.7, "Path"): a throw-away checkout's holds test keys' public halves only. */
export const KEYS_JSON_PATH = ['apps', 'desktop', 'src', 'main', 'services', 'updates', 'keys.json']
/** A keys.json holding the public halves `spkis`, in the committed file's form (two-space indent, LF). */
export const keysJsonText = (spkis: readonly Buffer[]): string => `${JSON.stringify({ key_set: MARKER + spkis.map((spki) => spki.toString('base64')).join(',') }, null, 2)}\n`

// ---- the tools' surfaces (plain ESM without a declaration file: loaded by URL, typed here) -------------------------

interface Refusal {
  readonly duty: string
  readonly message: string
}
interface Warning {
  readonly warning: string
  readonly bytes: number
  readonly message: string
}
interface WriterDuties {
  versionDuty(version: unknown, otherVersions?: readonly string[]): Refusal | null
  payloadDuties(bytes: Uint8Array, options?: { otherVersions?: readonly string[] }): Refusal | null
  versionLogWarning(version: string): Warning | null
  payloadInputsFor(payload: Record<string, unknown>, runningVersion: string): PayloadInput[]
}
interface WriterDutiesModule {
  makeWriterDuties(core: unknown): WriterDuties
  compareEngineVersions(a: string, b: string): -1 | 0 | 1 | null
  RELEASE1_SUMMARY_CODES: readonly string[]
}
interface MakePayloadModule {
  APP_MEMBER_NAMES: Readonly<Record<System, (version: string) => string>>
  groupsForSystems(systems: readonly System[]): string[]
}
export async function load<T>(name: string): Promise<T> {
  return (await import(pathToFileURL(join(RELEASE, name)).href)) as T
}
export const dutiesModule = await load<WriterDutiesModule>('writer-duties.mjs')
export const makePayload = await load<MakePayloadModule>('make-payload.mjs')

/** The app's update modules, the ones trust-core.mjs loads, as vitest loads the same files. */
export const core = { envelope, payload: payloadModule, version, memberName, bundleCheck, bundle, driveRelease, staging }
export const duties = dutiesModule.makeWriterDuties(core)

// ---- throw-away checkouts (never this one) --------------------------------------------------------------------------

/** The committer date of every throw-away commit here, and the same instant in UTC; the author date differs on purpose. */
const COMMITTED = '2027-03-15T10:30:00+01:00'
const COMMITTED_UTC = '2027-03-15T09:30:00Z'
const AUTHORED = '2001-02-03T04:05:06+00:00'

let gitConfigDir: string | null = null
/** An empty git configuration: no global or system setting of this box (autocrlf, signing, hooks) reaches a row. */
export function emptyGitConfig(): string {
  if (gitConfigDir === null) {
    gitConfigDir = tempRoot('release-tooling-gitconfig')
    writeFileSync(join(gitConfigDir, 'gitconfig'), '')
  }
  return join(gitConfigDir, 'gitconfig')
}
export function gitEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_CONFIG_GLOBAL: emptyGitConfig(), GIT_CONFIG_NOSYSTEM: '1' }
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete env[name]
  return env
}
export function gitIn(cwd: string, args: string[], committed = COMMITTED): string {
  return execFileSync('git', ['-c', 'user.name=release-tooling-test', '-c', 'user.email=release-tooling-test@example.invalid', '-c', 'core.autocrlf=false', ...args], {
    cwd,
    env: { ...gitEnv(), GIT_COMMITTER_DATE: committed, GIT_AUTHOR_DATE: AUTHORED },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  })
}

/** The fixture's start files and the root names a checkout's launchers/ holds them under (the fixture names hold no space). */
export const LAUNCHERS: ReadonlyArray<readonly [string, string]> = [
  ['start-hilbertraum.cmd', 'Start HilbertRaum.cmd'],
  ['start-hilbertraum.command', 'Start HilbertRaum.command'],
  ['start-hilbertraum.sh', 'start-hilbertraum.sh'],
  ['read-me-first.txt', 'READ ME FIRST.txt']
]
/** The golden's app artifacts by system, under the golden's version 1.2.0. */
export const GOLDEN_APPS: Readonly<Record<System, string>> = {
  win32: 'HilbertRaum-1.2.0-portable.exe',
  darwin: 'HilbertRaum-1.2.0-mac-arm64.app.zip',
  linux: 'HilbertRaum-1.2.0.AppImage'
}
export const goldenInputs = (): Record<string, unknown> => JSON.parse(readFileSync(join(GOLDEN, 'inputs.json'), 'utf8')) as Record<string, unknown>

export interface Scenario {
  readonly root: string
  readonly checkout: string
  readonly artifacts: string
  readonly apply: string
  readonly inputs: string
  readonly out: string
  git(...args: string[]): string
}
export interface ScenarioOptions {
  /** The release version (apps/desktop/package.json); the golden's 1.2.0 by default, its apps copied under the new names. */
  version?: string
  /** The inputs file's value; the golden's inputs.json by default. */
  inputs?: Record<string, unknown>
  /** The checkout's model-manifests/runtime-sources.yaml; the golden's by default. */
  yaml?: string
  committed?: string
  tags?: string[]
  /** The checkout's keys.json: the public halves (SPKI) it holds, or its bytes as they are; none by default (T5.2). */
  keys?: readonly Buffer[] | Buffer
}
/** A throw-away checkout of a release commit (one commit, the fixture's files under their checkout paths), its artifacts
 *  and apply scripts, the inputs file and a fresh out path. */
export function scenario(label: string, options: ScenarioOptions = {}): Scenario {
  const root = tempRoot(`release-tooling-${label}`)
  const checkout = join(root, 'checkout')
  const v = options.version ?? '1.2.0'
  const put = (rel: string, bytes: Buffer | string): void => {
    const file = join(checkout, ...rel.split('/'))
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, bytes)
  }
  const desktopPackage = readFileSync(join(GOLDEN, 'desktop-package.json'), 'utf8')
  put('apps/desktop/package.json', v === '1.2.0' ? desktopPackage : desktopPackage.replace('"1.2.0"', JSON.stringify(v)))
  // HEAD's tree must hold apps/desktop/build-date-plugin.ts (record §5.10): a stand-in, the step's own code is the app's.
  put('apps/desktop/build-date-plugin.ts', '// a stand-in for the build-date step\n')
  put('model-manifests/runtime-sources.yaml', options.yaml ?? readFileSync(join(GOLDEN, 'runtime-sources.yaml')))
  for (const [fixture, rootName] of LAUNCHERS) put(`launchers/${rootName}`, readFileSync(join(GOLDEN, 'launchers', fixture)))
  if (options.keys !== undefined) put(KEYS_JSON_PATH.join('/'), Buffer.isBuffer(options.keys) ? options.keys : keysJsonText(options.keys))
  const git = (...args: string[]): string => gitIn(checkout, args, options.committed ?? COMMITTED)
  git('init', '-q')
  git('add', '-A')
  git('commit', '-q', '-m', 'the release commit')
  for (const tag of options.tags ?? []) git('tag', tag)
  let artifacts = join(GOLDEN, 'artifacts')
  if (v !== '1.2.0') {
    artifacts = join(root, 'artifacts')
    mkdirSync(artifacts)
    for (const system of SYSTEMS) copyFileSync(join(GOLDEN, 'artifacts', GOLDEN_APPS[system]), join(artifacts, makePayload.APP_MEMBER_NAMES[system](v)))
  }
  let inputs = join(GOLDEN, 'inputs.json')
  if (options.inputs !== undefined) {
    inputs = join(root, 'inputs.json')
    writeFileSync(inputs, `${JSON.stringify(options.inputs, null, 2)}\n`)
  }
  return { root, checkout, artifacts, apply: join(GOLDEN, 'apply'), inputs, out: join(root, 'payload.json'), git }
}

interface ToolRun {
  readonly status: number | null
  readonly stdout: string
  readonly stderr: string
  /** The tool's own stderr lines (Node may add a MODULE_TYPELESS_PACKAGE_JSON warning when it loads the modules). */
  readonly lines: string[]
}
export function runTool(s: Pick<Scenario, 'checkout' | 'artifacts' | 'apply' | 'inputs' | 'out'>, nodeArgs: string[] = [], script = MAKE_PAYLOAD): ToolRun {
  const args = ['--checkout', s.checkout, '--artifacts', s.artifacts, '--apply', s.apply, '--inputs', s.inputs, '--out', s.out]
  const r = spawnSync(process.execPath, [...nodeArgs, script, ...args], { encoding: 'utf8', env: gitEnv(), windowsHide: true })
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, lines: r.stderr.split(/\r?\n/).filter((l) => l.startsWith('make-payload:')) }
}
/** A run that must write: exit 0, and the payload's bytes. */
export function written(s: Scenario): Buffer {
  const r = runTool(s)
  expect(r.lines, r.stderr).toEqual([])
  expect(r.status, r.stderr).toBe(0)
  return readFileSync(s.out)
}
/** A run that must refuse: exit 1, one line of the tool's own on stderr naming `why`, and no payload file. */
export function refused(s: Scenario, why: RegExp, nodeArgs: string[] = [], script = MAKE_PAYLOAD): void {
  const r = runTool(s, nodeArgs, script)
  expect(r.status, `${r.stdout}\n${r.stderr}`).toBe(1)
  expect(r.lines, r.stderr).toHaveLength(1)
  expect(r.lines[0]).toMatch(why)
  expect(existsSync(s.out)).toBe(false)
}

export const goldenBytes = (): Buffer => readFileSync(join(GOLDEN, 'expected-payload.json'))
export const goldenPayload = (): Record<string, unknown> => JSON.parse(goldenBytes().toString('utf8')) as Record<string, unknown>
export const bytesOf = (value: unknown): Buffer => Buffer.from(JSON.stringify(value), 'utf8')
/** The golden payload with `change` applied to a copy. */
export function payloadWith(change: (p: Record<string, unknown>) => void): Buffer {
  const p = goldenPayload()
  change(p)
  return bytesOf(p)
}
/** The bytes of a member of the golden by its member name (artifacts/, apply/, launchers/ of the fixture). */
export function goldenMember(name: string): Buffer {
  for (const dir of ['artifacts', 'apply', 'launchers']) {
    const file = join(GOLDEN, dir, name)
    if (existsSync(file)) return readFileSync(file)
  }
  throw new Error(`the golden holds no member ${name}`)
}

export const describeTools = describe.skipIf(!process.features.typescript)

// ---- the signer (T5.2): its surface, the test keys, the runner (its rows: release-tooling-signer.test.ts) -----------
export interface SignIo {
  print(line: string): void
  confirm(prompt: string): Promise<string>
  passphrase(prompt: string): Promise<Buffer>
}
export interface SignOptions {
  readonly checkout: string
  readonly key: string
  readonly out: string
  readonly artifacts?: string
  readonly apply?: string
  readonly inputs?: string
  readonly payload?: string
  readonly addTo?: string
  readonly running?: readonly string[]
  readonly keyProof?: string
  readonly keysOf?: string
}
export interface SignatureEntry {
  readonly keyid: string
  readonly sig: string
}
interface SignResult {
  readonly out: string
  readonly bytes: Buffer
  readonly keyid: string
  readonly signatures: number
}
interface TerminalLike extends EventEmitter {
  readonly isTTY?: boolean
  setRawMode?(on: boolean): unknown
  resume(): unknown
  pause(): unknown
}
/** The CLI's terminal, opened when the program starts (T5.2 ruling F4). */
export interface TerminalSession {
  read(prompt: string, options: { echo: boolean; what: string }): Promise<Buffer>
  close(): void
}
interface SignReleaseModule {
  signRelease(options: SignOptions, io: SignIo): Promise<SignResult>
  SignRefusal: new (message: string) => Error
  envelopeBytes(core: unknown, payload: Uint8Array, signatures: readonly SignatureEntry[]): Buffer
  openTerminal(input: TerminalLike, output: { write(chunk: string | Uint8Array): unknown }): TerminalSession
}
export const signTool = await load<SignReleaseModule>('sign-release.mjs')

/** The tag's three keys (made in memory here; only their public halves reach the throw-away keys.json) and one no keys.json holds. */
export const TEST_KEYS = [makeBundleSigner(), makeBundleSigner(), makeBundleSigner()]
export const OUTSIDE_KEY = makeBundleSigner()
/** The passphrase of every test PEM: made at run time, with a character outside ASCII (it reaches node:crypto as UTF-8). */
export const PASSPHRASE = `prüf-${randomBytes(12).toString('hex')}`
/** The tag's key set as release 1's reader holds it (parseKeySet over the throw-away keys.json's value). */
export const tagKeys = (): ReturnType<typeof keySet> => keySet(TEST_KEYS.map((k) => k.spki.toString('base64')))

export const encryptedPem = (privateKey: KeyObject, passphrase = PASSPHRASE, cipher = 'aes-256-cbc'): string =>
  String(privateKey.export({ type: 'pkcs8', format: 'pem', cipher, passphrase }))
export interface KeyFile {
  readonly dir: string
  readonly path: string
}
/** `pem` written into a temp folder of its own for `use`, then the folder deleted (C8: no PEM is left behind). */
export async function withKey<T>(pem: string | Buffer, use: (key: KeyFile) => Promise<T>): Promise<T> {
  const dir = tempRoot('release-tooling-key')
  const key = { dir, path: join(dir, 'signing-key.pem') }
  writeFileSync(key.path, pem)
  try {
    return await use(key)
  } finally {
    rmSync(dir, { recursive: true, force: true })
    expect(existsSync(dir)).toBe(false)
  }
}
/** The golden payload's text with `from` (found exactly once) replaced by `to`, as CI's bytes. */
export function goldenEdited(from: string, to: string): Buffer {
  const text = goldenBytes().toString('utf8')
  // Called while the tables are collected too, so a plain throw (no expect outside a test).
  if (text.split(from).length !== 2) throw new Error(`the golden payload does not hold ${from} exactly once`)
  return Buffer.from(text.replace(from, to), 'utf8')
}

export interface SignRun {
  readonly result: SignResult | null
  readonly refusal: string | null
  readonly lines: string[]
  readonly prompts: string[]
  readonly asked: { confirm: number; passphrase: number }
  /** Every passphrase buffer the tool was handed. */
  readonly handed: Buffer[]
  /** The printed lines and `(confirm)` / `(passphrase)` where the owner was asked, in their order. */
  readonly events: string[]
}
/**
 * One run of the API with the owner's answers (the typed text, the passphrase), git without this box's settings;
 * `beforePassphrase` runs when the passphrase is asked (a row that changes the world between the checks and the write).
 */
export async function runSigner(options: SignOptions, answers: { typed?: string; passphrase?: string; beforePassphrase?: () => void } = {}): Promise<SignRun> {
  const lines: string[] = []
  const prompts: string[] = []
  const asked = { confirm: 0, passphrase: 0 }
  const handed: Buffer[] = []
  const events: string[] = []
  const io: SignIo = {
    print: (line) => {
      lines.push(line)
      events.push(line)
    },
    confirm: async (prompt) => {
      asked.confirm++
      prompts.push(prompt)
      events.push('(confirm)')
      return answers.typed ?? '1.2.0'
    },
    passphrase: async (prompt) => {
      asked.passphrase++
      prompts.push(prompt)
      events.push('(passphrase)')
      answers.beforePassphrase?.()
      const bytes = Buffer.from(answers.passphrase ?? PASSPHRASE, 'utf8')
      handed.push(bytes)
      return bytes
    }
  }
  vi.stubEnv('GIT_CONFIG_GLOBAL', emptyGitConfig())
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1')
  try {
    return { result: await signTool.signRelease(options, io), refusal: null, lines, prompts, asked, handed, events }
  } catch (err) {
    if (err instanceof signTool.SignRefusal) return { result: null, refusal: err.message, lines, prompts, asked, handed, events }
    throw err
  } finally {
    vi.unstubAllEnvs()
  }
}
/** An envelope in the writer form over `payload`, signed here by each of `pairs` (as a first session writes one). */
export function handEnvelope(payload: Buffer, pairs: ReadonlyArray<{ privateKey: KeyObject; id: string }>): Buffer {
  const signatures = pairs.map((p) => `{"keyid":"${p.id}","sig":"${sign(null, dssePae(RELEASE_PAYLOAD_TYPE, payload), p.privateKey).toString('base64')}"}`)
  return Buffer.from(`{"payloadType":"${RELEASE_PAYLOAD_TYPE}","payload":"${payload.toString('base64')}","signatures":[${signatures.join(',')}]}`, 'utf8')
}

/**
 * The writer-duty refusals of a release payload (Δ-79 rows 10, 11; Δ-39; the record wins), each a payload written here from
 * the golden by hand and the duty's code: the signer refuses each as CI's payload, and check-draft as the envelope's
 * (T5.7 m-7: one table for both tools, so the plan's rows 8 and 9 hold for each tool to the letter).
 */
export const PAYLOAD_DUTY_TABLE = [
  ['an issued that parseIssued does not read', payloadWith((p) => (p.issued = '2027-03-15T09:30:00.000Z')), 'issued-unreadable'],
  ['a summary without en', payloadWith((p) => (p.summary = { de: 'Ein Prüf-Update.' })), 'summary-no-en'],
  ['a summary with a line break', payloadWith((p) => (p.summary = { en: 'One.\nTwo.' })), 'summary-line-break-or-control'],
  ['a summary of 401 code points', payloadWith((p) => (p.summary = { en: 'a'.repeat(401) })), 'summary-too-long'],
  ['a summary code outside release 1’s ten', payloadWith((p) => (p.summary = { en: 'A test update.', 'en-GB': 'A test update.' })), 'summary-unknown-code'],
  ['an empty summary', payloadWith((p) => (p.summary = { en: '' })), 'summary-empty'],
  ['group null', payloadWith((p) => ((p.files as Array<Record<string, unknown>>)[0].group = null)), 'group-null'],
  ['a duplicate key', goldenEdited('"version":"1.2.0"', '"version":"1.2.0","version":"1.2.0"'), 'duplicate-key'],
  ['a byte-order mark', Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), goldenBytes()]), 'byte-order-mark'],
  ['another channel', payloadWith((p) => (p.channel = 'beta')), 'fixed-value'],
  ['no engines', payloadWith((p) => delete p.engines), 'engines-missing'],
  ['an install_as that is a device name with a space before its dot', goldenEdited('"install_as":"READ ME FIRST.txt"', '"install_as":"NUL .txt"'), 'install-as-device-name'],
  ['requires as a list', payloadWith((p) => (p.requires = [])), 'requires-not-object'],
  ['requires null', payloadWith((p) => (p.requires = null)), 'requires-not-object'],
  ['a Linux floor "2.x"', payloadWith((p) => (p.requires = { linux: '2.x' })), 'floor-unreadable'],
  ['a Linux floor "2..34"', payloadWith((p) => (p.requires = { linux: '2..34' })), 'floor-unreadable'],
  ['a Linux floor that is a number', payloadWith((p) => (p.requires = { linux: 2 })), 'floor-unreadable'],
  ['an empty Linux floor', payloadWith((p) => (p.requires = { linux: '' })), 'floor-unreadable'],
  ['a win32 floor "10.x"', payloadWith((p) => (p.requires = { win32: '10.x' })), 'floor-unreadable'],
  ['a darwin floor that is a number', payloadWith((p) => (p.requires = { darwin: 15 })), 'floor-unreadable'],
  ['a floor with a 10-digit component', payloadWith((p) => (p.requires = { linux: '2.1234567890' })), 'floor-unreadable'],
  ['a floor of 65 bytes', payloadWith((p) => (p.requires = { win32: `1${'.0'.repeat(32)}` })), 'floor-unreadable'],
  ['four win32 components', payloadWith((p) => (p.requires = { win32: '10.0.26100.1' })), 'floor-too-many-components'],
  ['four darwin components', payloadWith((p) => (p.requires = { darwin: '13.0.0.1' })), 'floor-too-many-components'],
  ['three Linux components', payloadWith((p) => (p.requires = { linux: '2.31.0' })), 'floor-too-many-components']
] as Array<[string, Buffer, string]>
/** The three versions of negative/vectors-edges.json that release 1's reader accepts and a writer never writes (CF-52), each with its duty. */
export const CF52_DUTIES: Readonly<Record<string, string>> = {
  'edge-writer-duty-build-metadata-accepted': 'version-build-metadata',
  'edge-writer-duty-pre-release-case-accepted': 'version-case-twin',
  'edge-writer-duty-60-digit-major-accepted': 'version-long-number'
}
/** The CF-52 vectors: each one's payload (its envelope's, decoded), the version it runs at (a release the twin is looked for among), its duty. */
export const cf52Payloads = (): Array<{ id: string; payload: Buffer; running: string; duty: string }> =>
  vectorFile<Vector>('negative', 'vectors-edges.json')
    .filter((v) => v.id.startsWith('edge-writer-duty-'))
    .map((v) => ({
      id: v.id,
      payload: Buffer.from((JSON.parse(envelopeBytes(v.envelope!).toString('utf8')) as { payload: string }).payload, 'base64'),
      running: (v.host as { runningVersion: string }).runningVersion,
      duty: CF52_DUTIES[v.id]
    }))

// ---- check-draft (T5.3): its surface, the recorded gh answers, the world, the runner --------------------------------
// (its rows: release-tooling-check-draft.test.ts; the mirror step’s: release-tooling-archive.test.ts)
export interface GhAnswer {
  readonly status: number
  readonly stdout: string
  readonly stderr: string
}
interface CheckIo {
  print(line: string): void
  gh(args: string[]): GhAnswer
  /** `maxBytes`: the cap the tool reads up to (the CLI's fetch stops after it, T5.3 review m-10); these rows' io ignores it. */
  fetch(url: string, maxBytes: number): Promise<{ status: number; bytes: Buffer }>
  hashUrl(url: string, maxBytes: number): Promise<{ status: number; size: number; sha256: string }>
}
export interface CheckOptions {
  stage: 'pre' | 'post'
  tag: string
  kind: 'kit' | 'fix' | 'diy'
  checkout: string
  assets?: string
  walkWaiver?: string
  confirmEngineBreak?: string[]
  throwawayKeys?: string
  /** The mirror's base address (post; record §9.9, O14, T5.12). */
  mirror?: string
  /** The folder of the update files for the mirror only (kit and fix; record §9.4, #1078). */
  mirrorOnly?: string
}
interface CheckDraftModule {
  checkDraft(options: CheckOptions, io: CheckIo): Promise<void>
  CheckRefusal: new (message: string) => Error
  isReadOnlyGh(args: string[]): boolean
  parseArgs(argv: string[]): unknown
  HELP: string
  /** The pure reading of supported-tags.json's bytes (T5.7 m-6): its entries oldest first, or a CheckRefusal. */
  readSupportedTags(core: unknown, duties: unknown, bytes: Buffer, at: string): Array<{ tag: string; version: string; firstKitBuild: string; supportEnd: string }>
}
export const checkTool = await load<CheckDraftModule>('check-draft.mjs')
export const CD_FIXTURES = join(DESKTOP_ROOT, 'tests', 'fixtures', 'release-tooling', 'check-draft')
export const recorded = <T = Record<string, unknown>>(name: string): T => JSON.parse(readFileSync(join(CD_FIXTURES, 'gh-answers', name), 'utf8')) as T
export const REPOSITORY = 'HilbertraumAI/HilbertRaum'
export const ENVELOPE_NAME = memberName.ENVELOPE_MEMBER_NAME
/** CI's payload on the draft (release.yml's payload job, T5.5), the name written here from the workflow's file list. */
export const PAYLOAD_ASSET = 'hilbertraum-release-payload.json'
export const RELEASE1 = 'v1.0.0'
/** The host and the repository every gh call names in its arguments (T5.3 re-check N-4): `api --hostname`, `--repo`. */
export const GH_HOSTNAME = 'github.com'
export const GH_REPO_ARG = `${GH_HOSTNAME}/${REPOSITORY}`
/** The exact argument lists check-draft sends (its allow-list's forms). */
export const ghApi = (path: string): string[] => ['api', '--hostname', GH_HOSTNAME, path]
export const ghApiPaginated = (path: string): string[] => ['api', '--hostname', GH_HOSTNAME, '--paginate', path]
export const ghReleaseView = (tag: string): string[] => ['release', 'view', tag, '--repo', GH_REPO_ARG, '--json', 'tagName,isDraft,isPrerelease,assets']
export const ghRunList = (sha: string): string[] => ['run', 'list', '--repo', GH_REPO_ARG, '--workflow', 'update-walk.yml', '--commit', sha, '--json', 'databaseId,status,conclusion,headSha,workflowName,event']
/** gh's real answer for update-walk.yml (P11a T11.1 review S3-7; check-draft/PROVENANCE.md): the first hosted walk, run
 *  49436639116 (walk/p11a-1, the commit dc8d8a4b), which failed. */
export const WALK_RUN_CAPTURE = 'run-list-update-walk-49436639116.json'
export const RECORDED_TAGS = recorded<Array<{ tag_name: string }>>('releases-list.json').map((r) => r.tag_name)
export const SUPPORTED_FILE = ['scripts', 'release', 'supported-tags.json']
export const hex = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex')
export const download = (tag: string, name: string): string => `https://github.com/${REPOSITORY}/releases/download/${tag}/${encodeURIComponent(name)}`
export const LATEST_DOWNLOAD = `https://github.com/${REPOSITORY}/releases/latest/download/${ENVELOPE_NAME}`

/** A yaml of the golden's shape with the three pins given; `without` drops a family's block. */
export function pinsYaml(llama = 'b12110', whisper = 'v1.8.6', kiwix = '3.8.1', without?: string): string {
  let text = readFileSync(join(GOLDEN, 'runtime-sources.yaml'), 'utf8').replace('version: b13000', `version: ${llama}`).replace('version: v1.9.0', `version: ${whisper}`).replace("version: '3.9.0'", `version: '${kiwix}'`)
  if (without !== undefined) text = text.replace(new RegExp(`^${without}:\\n(?:  .*\\n)+`, 'm'), '')
  return text
}

/** The members with an install_as, as the golden payload names them (record §2.4, the members' row). */
export const INSTALL_AS: ReadonlyArray<readonly [string, string]> = [
  ['read-me-first.txt', 'READ ME FIRST.txt'],
  ['start-hilbertraum.cmd', 'Start HilbertRaum.cmd'],
  ['start-hilbertraum.command', 'Start HilbertRaum.command']
]
/** Stand-in apply scripts (they do nothing) that carry the name table in the form check-draft reads (record §5.5). */
export const applyCmd = (rows = INSTALL_AS): Buffer =>
  Buffer.from(`@echo off\r\nrem stand-in apply script: it does nothing\r\n${rows.map(([m, r]) => `rem hilbertraum-name-table: ${m}=${r}\r\n`).join('')}exit /b 0\r\n`, 'latin1')
export const applySh = (rows = INSTALL_AS): Buffer => Buffer.from(`#!/bin/sh\n# stand-in apply script: it does nothing\n${rows.map(([m, r]) => `# hilbertraum-name-table: ${m}=${r}\n`).join('')}exit 0\n`, 'latin1')

interface LaterTag {
  readonly tag: string
  readonly yaml?: string
  /** The public halves its keys.json holds, or its bytes as they are. */
  readonly keys?: readonly Buffer[] | Buffer
  /** Its published envelope's floors (a supported tag's floors stated at sale). */
  readonly requires?: Record<string, string>
  /** Published flagged pre-release (no stable release). */
  readonly prerelease?: boolean
}
export interface UpdateFileSpec {
  readonly name: string
  /** The members after member 0 (the payload's names); every one by default. */
  readonly members?: readonly string[]
  readonly memberZero?: Buffer
  /** A member's bytes as packed, changed (a damaged member). */
  readonly change?: (name: string, bytes: Buffer) => Buffer
}
export interface CdOptions {
  readonly stage?: 'pre' | 'post'
  readonly kind?: 'kit' | 'fix' | 'diy'
  readonly version?: string
  /** The release tag (v<version> by default); one that is no v* tag gets no local tag. */
  readonly tag?: string
  /** supported-tags.json at the release commit (the release tag's): its entries, or its bytes as they are. */
  readonly supported?: ReadonlyArray<Record<string, unknown>> | Buffer
  readonly release1Yaml?: string
  readonly release1Keys?: readonly Buffer[] | Buffer
  readonly release1Requires?: Record<string, string>
  readonly laterTags?: readonly LaterTag[]
  /** HEAD's keys.json (the release tag's own). */
  readonly ownKeys?: readonly Buffer[]
  /** Changes to the draft's payload (after the members' sizes and hashes are the scenario's). */
  readonly payload?: (p: Record<string, unknown>) => void
  /** The envelope's payload bytes as they are (a writer-duty row's), in place of the scenario's. */
  readonly payloadBytes?: Buffer
  /**
   * The draft's hilbertraum-release-payload.json, CI's payload, which release.yml puts on every draft (T5.5): the envelope's
   * payload bytes by default; other bytes, or null for none (T5.7 m-3).
   */
  readonly payloadAsset?: Buffer | null
  readonly signers?: readonly BundleSignerLike[]
  readonly applyCmd?: Buffer
  readonly applySh?: Buffer
  /** The Windows app's bytes (the golden's stand-in text by default). */
  readonly exe?: Buffer
  readonly updateFiles?: readonly UpdateFileSpec[]
  /** An asset renamed on the draft and in the folder (a case variant). */
  readonly renameAsset?: readonly [string, string]
  readonly walk?: 'green' | 'missing' | 'red'
  /** Latest before the publish (a later tag's release, its envelope served by latest/download); release 1 by default. */
  readonly latestTag?: string
  /** The clone lacks the release tag (GitHub has it). */
  readonly untagged?: boolean
  /** A commit after the release tag, at HEAD, whose supported-tags.json holds these entries. */
  readonly headList?: ReadonlyArray<Record<string, unknown>>
  /** `shared/update-address.ts` at the release commit, as text; none by default (a tag from before the module). */
  readonly updateAddress?: string
  /** A commit after the release tag, at HEAD, whose `shared/update-address.ts` is this text. */
  readonly headUpdateAddress?: string
  /** The clone lists `shared/update-address.ts` at the release tag but lacks its content (`git clone --filter=blob:none`). */
  readonly addressNotInClone?: boolean
  /** A keys.json in the commit before the wave, which every recorded tag names. */
  readonly preWaveKeys?: Buffer
  /** A refs/replace/ entry in the clone that replaces release 1's keys.json blob by one holding these public halves. */
  readonly replaceRelease1Keys?: readonly Buffer[]
  /** Tags GitHub holds that the clone lacks (a clone not fetched since): deleted from the clone, GitHub's commit kept. */
  readonly unfetched?: readonly string[]
}
type BundleSignerLike = (typeof TEST_KEYS)[number]

export interface CdWorld {
  readonly options: CdOptions
  readonly root: string
  readonly checkout: string
  readonly assets: string
  readonly tag: string
  readonly envelope: Buffer
  readonly payload: Record<string, unknown>
  readonly releases: Map<string, Record<string, unknown>>
  published: Array<Record<string, unknown>>
  latest: Record<string, unknown>
  readonly remoteCommits: Map<string, string>
  readonly fetches: Map<string, { status: number; bytes: Buffer }>
  /** The hashed downloads: every asset at its GitHub address and at the mirror's (`mirrorDownload`). */
  readonly hashes: Map<string, { status: number; size: number; sha256: string }>
  walk: (sha: string) => GhAnswer
}

/** The mirror these rows name (the owner's in the ritual; the tool names none): a reserved name, never resolved. */
export const MIRROR = 'https://mirror.example.invalid/hilbertraum'
/** An asset's address at the mirror (record §9.9: `<mirror base>/<tag>/<asset name>`). */
export const mirrorDownload = (tag: string, name: string): string => `${MIRROR}/${encodeURIComponent(tag)}/${encodeURIComponent(name)}`

/** One release's payload of the golden's shape (version, floors; no min_upgrade_from), as its published envelope holds it. */
export function tagPayload(version: string, requires: Record<string, string> | undefined): Buffer {
  const p = goldenPayload()
  delete p.min_upgrade_from
  p.version = version
  if (requires === undefined) delete p.requires
  else p.requires = requires
  p.files = (p.files as Array<Record<string, unknown>>).map((f) => ({ ...f, name: String(f.name).replace('1.2.0', version) }))
  return bytesOf(p)
}

/** The module that holds the owner's addresses (record §3.3), read by the check at the release tag. */
export const UPDATE_ADDRESS_FILE = 'apps/desktop/src/shared/update-address.ts'
/** The throw-away clones by their shape (the options that change a commit or a tag): rows only read them. */
const cdCheckouts = new Map<string, { checkout: string; remoteCommits: Map<string, string> }>()
/** The test key whose public half `keys` holds first (the signer of a tag's published envelope). */
const signerOf = (keys: readonly Buffer[] | undefined): BundleSignerLike => TEST_KEYS.find((k) => keys === undefined || keys.some((s) => s.equals(k.spki))) ?? TEST_KEYS[0]

function cdCheckout(o: CdOptions, version: string, tag: string): { checkout: string; remoteCommits: Map<string, string> } {
  const b64 = (keys: readonly Buffer[] | Buffer | undefined): unknown => (keys === undefined ? null : Buffer.isBuffer(keys) ? keys.toString('base64') : keys.map((k) => k.toString('base64')))
  const shape = JSON.stringify({
    version,
    tag,
    supported: Buffer.isBuffer(o.supported) ? o.supported.toString('base64') : (o.supported ?? null),
    release1Yaml: o.release1Yaml ?? null,
    release1Keys: b64(o.release1Keys),
    laterTags: (o.laterTags ?? []).map((l) => ({ tag: l.tag, yaml: l.yaml ?? null, keys: b64(l.keys) })),
    ownKeys: b64(o.ownKeys),
    untagged: o.untagged ?? false,
    headList: o.headList ?? null,
    updateAddress: o.updateAddress ?? null,
    headUpdateAddress: o.headUpdateAddress ?? null,
    addressNotInClone: o.addressNotInClone ?? false,
    preWaveKeys: b64(o.preWaveKeys),
    replaceRelease1Keys: b64(o.replaceRelease1Keys),
    unfetched: o.unfetched ?? null
  })
  const cached = cdCheckouts.get(shape)
  if (cached !== undefined) return cached
  const checkout = join(tempRoot('release-tooling-cd-clone'), 'checkout')
  mkdirSync(checkout)
  const put = (rel: string, bytes: Buffer | string): void => {
    const file = join(checkout, ...rel.split('/'))
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, bytes)
  }
  const pkg = (v: string): string => readFileSync(join(GOLDEN, 'desktop-package.json'), 'utf8').replace('"1.2.0"', JSON.stringify(v))
  const keysAt = (keys: readonly Buffer[] | Buffer): Buffer | string => (Buffer.isBuffer(keys) ? keys : keysJsonText(keys))
  const git = (...args: string[]): string => gitIn(checkout, args)
  const commit = (message: string): void => {
    git('add', '-A')
    git('commit', '-q', '--allow-empty', '-m', message)
  }
  git('init', '-q')
  // Before the wave: the recorded releases' tags, no keys.json.
  put('apps/desktop/package.json', pkg('0.1.66'))
  put('model-manifests/runtime-sources.yaml', pinsYaml('b9000', 'v1.7.0', '3.7.0'))
  put(SUPPORTED_FILE.join('/'), '[]\n')
  if (o.preWaveKeys !== undefined) put(KEYS_JSON_PATH.join('/'), o.preWaveKeys)
  commit('before the wave')
  // The recorded releases' tags in one git call (update-ref --stdin), each on the commit before the wave.
  const before = git('rev-parse', 'HEAD').trim()
  execFileSync('git', ['update-ref', '--stdin'], { cwd: checkout, env: gitEnv(), input: RECORDED_TAGS.map((t) => `create refs/tags/${t} ${before}\n`).join(''), stdio: ['pipe', 'ignore', 'pipe'] })
  const tags: LaterTag[] = [{ tag: RELEASE1, yaml: o.release1Yaml ?? pinsYaml() }, ...(o.laterTags ?? [])]
  for (const t of tags) {
    put('apps/desktop/package.json', pkg(t.tag.slice(1)))
    put('model-manifests/runtime-sources.yaml', t.yaml ?? pinsYaml())
    put(KEYS_JSON_PATH.join('/'), keysAt(t.tag === RELEASE1 ? (o.release1Keys ?? TEST_KEYS.map((k) => k.spki)) : (t.keys ?? TEST_KEYS.map((k) => k.spki))))
    commit(`release ${t.tag}`)
    git('tag', t.tag)
  }
  // HEAD: the release commit with its supported-tags.json.
  put('apps/desktop/package.json', pkg(version))
  put('model-manifests/runtime-sources.yaml', readFileSync(join(GOLDEN, 'runtime-sources.yaml')))
  put(KEYS_JSON_PATH.join('/'), keysJsonText(o.ownKeys ?? TEST_KEYS.map((k) => k.spki)))
  const supported = o.supported ?? [{ tag: RELEASE1, first_kit_build: '2027-01-20', support_end: '2029-12' }]
  put(SUPPORTED_FILE.join('/'), Buffer.isBuffer(supported) ? supported : `${JSON.stringify(supported, null, 2)}\n`)
  if (o.updateAddress !== undefined) put(UPDATE_ADDRESS_FILE, o.updateAddress)
  commit('the release commit')
  const releaseCommit = git('rev-parse', 'HEAD').trim()
  if (!o.untagged) git('tag', tag)
  if (o.headList !== undefined) {
    put(SUPPORTED_FILE.join('/'), `${JSON.stringify(o.headList, null, 2)}\n`)
    commit('after the release tag')
  }
  if (o.headUpdateAddress !== undefined) {
    put(UPDATE_ADDRESS_FILE, o.headUpdateAddress)
    commit('the addresses after the release tag')
  }
  if (o.addressNotInClone === true) {
    // The blob's own loose object: unlinkSync throws where git had packed it, so the row never runs on a whole clone.
    const blob = git('rev-parse', `refs/tags/${tag}:${UPDATE_ADDRESS_FILE}`).trim()
    unlinkSync(join(checkout, '.git', 'objects', blob.slice(0, 2), blob.slice(2)))
  }
  if (o.replaceRelease1Keys !== undefined) {
    const real = git('rev-parse', `refs/tags/${RELEASE1}:${KEYS_JSON_PATH.join('/')}`).trim()
    const other = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: checkout, env: gitEnv(), input: keysJsonText(o.replaceRelease1Keys), encoding: 'utf8' }).trim()
    git('replace', real, other)
  }
  // GitHub's commit of each tag: the clone's own (the release tag's even where the clone lacks it).
  const remoteCommits = new Map<string, string>(RECORDED_TAGS.map((t) => [t, before]))
  for (const t of [RELEASE1, ...(o.laterTags ?? []).map((l) => l.tag)]) remoteCommits.set(t, git('rev-parse', `refs/tags/${t}^{commit}`).trim())
  remoteCommits.set(tag, releaseCommit)
  for (const t of o.unfetched ?? []) git('tag', '-d', t)
  const made = { checkout, remoteCommits }
  cdCheckouts.set(shape, made)
  return made
}

export function cdWorld(label: string, o: CdOptions = {}): CdWorld {
  const root = tempRoot(`release-tooling-cd-${label}`)
  const assets = join(root, 'assets')
  mkdirSync(assets)
  const version = o.version ?? '1.2.0'
  const tag = o.tag ?? `v${version}`
  const stage = o.stage ?? 'pre'
  const shared = cdCheckout(o, version, tag)
  const checkout = shared.checkout
  const remoteCommits = new Map(shared.remoteCommits)

  // The members, the payload, the envelope, the files of the draft.
  const bytesOfMember = (name: string): Buffer => {
    if (name === 'apply.cmd') return o.applyCmd ?? applyCmd()
    if (name === 'apply.sh') return o.applySh ?? applySh()
    if (name === `HilbertRaum-${version}-portable.exe` && o.exe !== undefined) return o.exe
    return goldenMember(name.replace(version, '1.2.0'))
  }
  const p = goldenPayload()
  p.version = version
  p.files = (p.files as Array<Record<string, unknown>>).map((f) => {
    const name = String(f.name).replace('1.2.0', version)
    const bytes = bytesOfMember(name)
    return { ...f, name, size: bytes.length, sha256: hex(bytes) }
  })
  o.payload?.(p)
  const payloadBytes = o.payloadBytes ?? bytesOf(p)
  const envelope = handEnvelope(payloadBytes, o.signers ?? [TEST_KEYS[0]])
  const files = p.files as Array<Record<string, unknown>>
  const write = (name: string, bytes: Buffer): void => writeFileSync(join(assets, o.renameAsset?.[0] === name ? o.renameAsset[1] : name), bytes)
  write(ENVELOPE_NAME, envelope)
  const payloadAsset = o.payloadAsset === undefined ? payloadBytes : o.payloadAsset
  if (payloadAsset !== null) write(PAYLOAD_ASSET, payloadAsset)
  for (const f of files) if (f.role === 'app') write(String(f.name), bytesOfMember(String(f.name)))
  for (const u of o.updateFiles ?? [{ name: `update-${version}.hrupdate` }]) {
    const names = u.members ?? files.map((f) => String(f.name))
    const members = names.map((n) => ustarMember({ name: n }, u.change ? u.change(n, bytesOfMember(n)) : bytesOfMember(n)))
    write(u.name, makeUstarFile({ members: [ustarMember({ name: ENVELOPE_NAME }, u.memberZero ?? envelope), ...members] }))
  }
  const assetEntries = readdirSync(assets).map((name) => {
    const b = readFileSync(join(assets, name))
    return { name, size: b.length, digest: `sha256:${hex(b)}`, state: 'uploaded' }
  })

  // gh's answers, in the recorded shapes.
  const view = recorded('release-view-v0.1.66.json')
  const release = { ...view, tagName: tag, isDraft: stage === 'pre', isPrerelease: o.kind === 'diy', publishedAt: stage === 'pre' ? null : view.publishedAt, assets: assetEntries }
  const releases = new Map<string, Record<string, unknown>>([[tag, release]])
  const published = [
    { tag_name: tag, draft: stage === 'pre', prerelease: o.kind === 'diy' },
    ...[...(o.laterTags ?? [])].reverse().map((l) => ({ tag_name: l.tag, draft: false, prerelease: l.prerelease ?? false })),
    { tag_name: RELEASE1, draft: false, prerelease: false },
    ...recorded<Array<Record<string, unknown>>>('releases-list.json')
  ]
  const fetches = new Map<string, { status: number; bytes: Buffer }>()
  const release1Envelope = handEnvelope(tagPayload('1.0.0', o.release1Requires ?? (goldenPayload().requires as Record<string, string>)), [TEST_KEYS[0]])
  fetches.set(download(RELEASE1, ENVELOPE_NAME), { status: 200, bytes: release1Envelope })
  for (const l of o.laterTags ?? []) fetches.set(download(l.tag, ENVELOPE_NAME), { status: 200, bytes: handEnvelope(tagPayload(l.tag.slice(1), l.requires ?? (goldenPayload().requires as Record<string, string>)), [signerOf(Buffer.isBuffer(l.keys) ? undefined : l.keys)]) })
  const latestRecorded = recorded('releases-latest.json')
  const envelopeEntry = (bytes: Buffer): Record<string, unknown> => ({ name: ENVELOPE_NAME, size: bytes.length, digest: `sha256:${hex(bytes)}`, state: 'uploaded' })
  let latest: Record<string, unknown>
  if (stage === 'post' && o.kind !== 'fix' && o.kind !== 'diy') {
    latest = { ...latestRecorded, tag_name: tag, assets: assetEntries }
    fetches.set(LATEST_DOWNLOAD, { status: 200, bytes: envelope })
  } else if (o.latestTag !== undefined && o.latestTag !== RELEASE1) {
    const served = fetches.get(download(o.latestTag, ENVELOPE_NAME))!.bytes
    latest = { ...latestRecorded, tag_name: o.latestTag, assets: [envelopeEntry(served)] }
    fetches.set(LATEST_DOWNLOAD, { status: 200, bytes: served })
  } else {
    latest = { ...latestRecorded, tag_name: RELEASE1, assets: [envelopeEntry(release1Envelope)] }
    fetches.set(LATEST_DOWNLOAD, { status: 200, bytes: release1Envelope })
  }
  if (stage === 'post') fetches.set(download(tag, ENVELOPE_NAME), { status: 200, bytes: envelope })
  const hashes = new Map<string, { status: number; size: number; sha256: string }>()
  for (const a of assetEntries) hashes.set(download(tag, a.name), { status: 200, size: a.size, sha256: a.digest.slice('sha256:'.length) })
  // The mirror holds every asset, each GitHub's bytes (record §9.9; O14).
  for (const a of assetEntries) hashes.set(mirrorDownload(tag, a.name), { status: 200, size: a.size, sha256: a.digest.slice('sha256:'.length) })
  const run = recorded<Array<Record<string, unknown>>>('run-list-release-v0.1.66.json')[0]
  const walkRuns = recorded<Array<Record<string, unknown>>>(WALK_RUN_CAPTURE)
  const walkKind = o.walk ?? 'green'
  // A walk run as update-walk.yml makes one (CF-92), on the tag's commit. `red`: gh's real answer for the first hosted
  // walk, a failed run, its commit made the tag's (review S3-7: a failed walk is no walk). `green`: no green walk is
  // recorded yet, so release.yml's recorded green run with the real walk run's workflow name and event (a push, from
  // walk/**).
  const walk = (sha: string): GhAnswer =>
    walkKind === 'missing'
      ? (recorded('run-list-update-walk-missing.json') as unknown as GhAnswer)
      : walkKind === 'red'
        ? { status: 0, stdout: JSON.stringify(walkRuns.map((r) => ({ ...r, headSha: sha }))), stderr: '' }
        : { status: 0, stdout: JSON.stringify([{ ...run, headSha: sha, workflowName: walkRuns[0]!.workflowName, event: walkRuns[0]!.event }]), stderr: '' }
  return { options: o, root, checkout, assets, tag, envelope, payload: p, releases, published, latest, remoteCommits, fetches, hashes, walk }
}

export interface CheckRun {
  readonly refusal: string | null
  readonly lines: string[]
  readonly calls: string[][]
  /** Every hashed download: its address and the cap the tool asked for. */
  readonly hashed: Array<{ url: string; maxBytes: number }>
}
/**
 * One run of the API over the world `w` (git without this box's settings); the refusal's text, or null when approved.
 * A Kit or fix release's post-publish check names the world's mirror (`MIRROR`) unless `more` says otherwise.
 */
export async function runCheck(w: CdWorld, more: Partial<CheckOptions> = {}): Promise<CheckRun> {
  const lines: string[] = []
  const calls: string[][] = []
  const hashed: Array<{ url: string; maxBytes: number }> = []
  const ok = (value: unknown): GhAnswer => ({ status: 0, stdout: JSON.stringify(value), stderr: '' })
  const io: CheckIo = {
    print: (line) => lines.push(line),
    gh: (args) => {
      // Only the exact forms the tool sends are answered (the host and the repository in the arguments); any other is exit 1.
      calls.push(args)
      const key = args.join(' ')
      const same = (form: string[]): boolean => key === form.join(' ')
      if (same(ghReleaseView(args[2]))) {
        const r = w.releases.get(args[2])
        return r === undefined ? { status: 1, stdout: '', stderr: 'release not found' } : ok(r)
      }
      if (same(ghApiPaginated(`repos/${REPOSITORY}/releases?per_page=100`))) return ok(w.published)
      if (same(ghApi(`repos/${REPOSITORY}/releases/latest`))) return ok(w.latest)
      const commit = new RegExp(`^api --hostname github\\.com repos/${REPOSITORY}/commits/refs/tags/(\\S+)$`).exec(key)
      if (commit !== null) {
        const sha = w.remoteCommits.get(commit[1])
        return sha === undefined ? { status: 1, stdout: '', stderr: 'HTTP 422' } : ok({ sha })
      }
      if (same(ghRunList(args[7]))) return w.walk(args[7])
      return { status: 1, stdout: '', stderr: `unexpected gh call: ${key}` }
    },
    fetch: async (url) => w.fetches.get(url) ?? { status: 404, bytes: Buffer.alloc(0) },
    hashUrl: async (url, maxBytes) => {
      hashed.push({ url, maxBytes })
      return w.hashes.get(url) ?? { status: 404, size: 0, sha256: '' }
    }
  }
  const stage = w.options.stage ?? 'pre'
  const kind = w.options.kind ?? 'kit'
  const options: CheckOptions = { stage, tag: w.tag, kind, checkout: w.checkout, ...(kind !== 'diy' ? { assets: w.assets } : {}), ...(stage === 'post' && kind !== 'diy' ? { mirror: MIRROR } : {}), ...more }
  vi.stubEnv('GIT_CONFIG_GLOBAL', emptyGitConfig())
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1')
  try {
    await checkTool.checkDraft(options, io)
    return { refusal: null, lines, calls, hashed }
  } catch (err) {
    if (err instanceof checkTool.CheckRefusal) return { refusal: err.message, lines, calls, hashed }
    throw err
  } finally {
    vi.unstubAllEnvs()
  }
}
export async function approved(w: CdWorld, more: Partial<CheckOptions> = {}): Promise<CheckRun> {
  const run = await runCheck(w, more)
  expect(run.refusal, run.lines.join('\n')).toBeNull()
  return run
}
export async function refusedCheck(w: CdWorld, why: RegExp | string, more: Partial<CheckOptions> = {}): Promise<CheckRun> {
  const run = await runCheck(w, more)
  if (typeof why === 'string') expect(run.refusal).toBe(why)
  else expect(run.refusal ?? '(approved)').toMatch(why)
  expect(run.lines.some((l) => l.startsWith('check-draft: approved') || l.startsWith('check-draft: post-publish check passed'))).toBe(false)
  return run
}
export const supportedEntry = (tag: string, support_end = '2029-12'): Record<string, unknown> => ({ tag, first_kit_build: '2027-01-20', support_end })
/** Some printed line matches `re`. */
export function expectLine(lines: readonly string[], re: RegExp): void {
  expect(lines.some((l) => re.test(l)), `no line matches ${re}:\n${lines.join('\n')}`).toBe(true)
}
/** The release's asset `name` as gh lists it (the draft's, or the published release's). */
export const assetOf = (w: CdWorld, name: string): Record<string, unknown> => (w.releases.get(w.tag)!.assets as Array<Record<string, unknown>>).find((a) => a.name === name)!

// ---- the command line with a stand-in gh (T5.3 review m-6, m-8, m-10) ---------------------------------------------------
//
// check-draft's command-line rows (release-tooling-check-draft.test.ts) run it as the owner runs it, a child process,
// with a stand-in gh made here: this Node under the name gh, first on PATH, which a start hook (NODE_OPTIONS=--import,
// written to a temp folder) turns into the world's gh answers in the recorded shapes (each call logged with the GH_HOST
// and GH_REPO it saw); in the tool's own process the same hook answers the anonymous fetches from the world and counts
// every byte it serves. Nothing reaches the network: a call or a fetch the world does not hold is answered with exit 1 or
// HTTP 404.

export const STAND_IN_HOOK = `import { appendFileSync, readFileSync, writeSync } from 'node:fs'
import { basename } from 'node:path'
const worldFile = process.env.HR_TEST_STAND_IN_WORLD
if (worldFile) {
  const world = JSON.parse(readFileSync(worldFile, 'utf8'))
  const log = (entry) => appendFileSync(world.log, JSON.stringify(entry) + '\\n')
  if (/^gh(?:\\.exe)?$/i.test(basename(process.argv0))) {
    const args = [basename(process.argv[1]), ...process.argv.slice(2)]
    log({ gh: args, GH_HOST: process.env.GH_HOST ?? null, GH_REPO: process.env.GH_REPO ?? null })
    const answer = world.gh[JSON.stringify(args)] ?? { status: 1, stdout: '', stderr: 'no such call in this world' }
    if (answer.stdout) writeSync(1, answer.stdout)
    if (answer.stderr) writeSync(2, answer.stderr)
    process.exit(answer.status)
  }
  const served = {}
  process.on('exit', () => log({ served }))
  globalThis.fetch = async (input) => {
    const url = String(input)
    const answer = world.fetch[url]
    if (answer === undefined || answer.status !== 200) return new Response(null, { status: answer === undefined ? 404 : answer.status })
    const body = answer.file !== undefined ? readFileSync(answer.file) : Buffer.from(answer.base64 ?? '', 'base64')
    const total = body.length + (answer.extra ?? 0)
    let at = 0
    served[url] = 0
    return new Response(new ReadableStream({
      pull(controller) {
        if (answer.breaks && at >= total) return controller.error(new TypeError('terminated', { cause: Object.assign(new Error(answer.breaks.message), { code: answer.breaks.code }) }))
        if (at >= total) return controller.close()
        const chunk = new Uint8Array(Math.min(65536, total - at))
        if (at < body.length) chunk.set(body.subarray(at, Math.min(at + chunk.length, body.length)))
        at += chunk.length
        served[url] = at
        controller.enqueue(chunk)
      }
    }), { status: 200 })
  }
}
`

export interface StandInFetch {
  readonly status: number
  readonly base64?: string
  readonly file?: string
  /** Bytes served after the body (an answer longer than it should be). */
  readonly extra?: number
  /** The connection breaks after the body: the error node's fetch ends a body with, by its cause. */
  readonly breaks?: { readonly code: string; readonly message: string }
}
