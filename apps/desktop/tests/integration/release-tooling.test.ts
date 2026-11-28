import { describe, expect, it, vi } from 'vitest'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createCipheriv, createHash, generateKeyPairSync, pbkdf2Sync, randomBytes, scryptSync, sign, type KeyObject } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import * as fsp from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { commitDate } from '../../build-date-plugin'
import { compareRuntimeVersions } from '../../src/main/services/assets'
import { KIT_PLATFORM_SPECS } from '../../src/main/services/commercial-drive'
import * as bundle from '../../src/main/services/updates/bundle'
import * as bundleCheck from '../../src/main/services/updates/bundle-check'
import * as driveRelease from '../../src/main/services/updates/drive-release'
import * as envelope from '../../src/main/services/updates/envelope'
import * as memberName from '../../src/main/services/updates/member-name'
import * as payloadModule from '../../src/main/services/updates/payload'
import type { PayloadInput } from '../../src/main/services/updates/payload'
import * as staging from '../../src/main/services/updates/staging'
import * as version from '../../src/main/services/updates/version'
import { UI_LANGUAGE_CODES } from '../../src/shared/i18n/languages'
import { makeUstarFile, ustarMember } from '../helpers/archives'
import { tempRoot } from '../helpers/db-fixtures'
import { hangBudgetMs } from '../helpers/hang-budget'
import { DESKTOP_ROOT, filesUnder, REPO_ROOT } from '../helpers/repo-files'
import { dssePae, makeBundleSigner, RELEASE_PAYLOAD_TYPE } from '../helpers/update-bundles'
import { keySet, MARKER, semver } from '../helpers/update-inputs'
import { envelopeBytes, vectorFile, type Vector } from '../helpers/update-vectors'

// The release side's payload (app-update P5, T5.1; docs/app-updates.md §2.3, §2.4, §2.5, §4.3, §4.4, §5.10, §6.6):
// scripts/release/make-payload.mjs writes the signed payload of a release from a git checkout of the release commit and
// the release's files; scripts/release/writer-duties.mjs holds the writer duties of record §2.3/§2.4 that release 1's
// reader does not enforce (the signer and check-draft, T5.2 and T5.3, import it too); scripts/release/trust-core.mjs is
// the one loader of the app's own update modules (through Node's type stripping, never copied: CF-45, CF-46, CF-52).
//
// The golden (tests/fixtures/release-tooling/payload-golden/, its PROVENANCE.md) was written by hand from the record,
// never by running the tool (plan C14). The tool runs as the owner and CI run it, as a child process, on throw-away git
// repositories made here (never this checkout) with a fixed committer date. The duty rows hand writer-duties.mjs the
// app's modules as vitest loads them, the same files the loader imports. Every key pair is made in memory and only its
// public half leaves the test (C8).

const RELEASE = join(REPO_ROOT, 'scripts', 'release')
const MAKE_PAYLOAD = join(RELEASE, 'make-payload.mjs')
const GOLDEN = join(DESKTOP_ROOT, 'tests', 'fixtures', 'release-tooling', 'payload-golden')
const SYSTEMS = ['win32', 'darwin', 'linux'] as const
type System = (typeof SYSTEMS)[number]
/** keys.json in a tree (record §2.7, "Path"): a throw-away checkout's holds test keys' public halves only. */
const KEYS_JSON_PATH = ['apps', 'desktop', 'src', 'main', 'services', 'updates', 'keys.json']
/** A keys.json holding the public halves `spkis`, in the committed file's form (two-space indent, LF). */
const keysJsonText = (spkis: readonly Buffer[]): string => `${JSON.stringify({ key_set: MARKER + spkis.map((spki) => spki.toString('base64')).join(',') }, null, 2)}\n`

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
interface TrustCoreModule {
  readKeysJsonFile(core: unknown, file: string): bundleCheck.KeysFileRead
  /** Every file the loader imports through type stripping, '/'-separated from the repository's top. */
  LOADED_MODULES: readonly string[]
}
async function load<T>(name: string): Promise<T> {
  return (await import(pathToFileURL(join(RELEASE, name)).href)) as T
}
const dutiesModule = await load<WriterDutiesModule>('writer-duties.mjs')
const makePayload = await load<MakePayloadModule>('make-payload.mjs')
const trustCore = await load<TrustCoreModule>('trust-core.mjs')

/** The app's update modules, the ones trust-core.mjs loads, as vitest loads the same files. */
const core = { envelope, payload: payloadModule, version, memberName, bundleCheck, bundle, driveRelease, staging }
const duties = dutiesModule.makeWriterDuties(core)

// ---- throw-away checkouts (never this one) --------------------------------------------------------------------------

/** The committer date of every throw-away commit here, and the same instant in UTC; the author date differs on purpose. */
const COMMITTED = '2027-03-15T10:30:00+01:00'
const COMMITTED_UTC = '2027-03-15T09:30:00Z'
const AUTHORED = '2001-02-03T04:05:06+00:00'

let gitConfigDir: string | null = null
/** An empty git configuration: no global or system setting of this box (autocrlf, signing, hooks) reaches a row. */
function emptyGitConfig(): string {
  if (gitConfigDir === null) {
    gitConfigDir = tempRoot('release-tooling-gitconfig')
    writeFileSync(join(gitConfigDir, 'gitconfig'), '')
  }
  return join(gitConfigDir, 'gitconfig')
}
function gitEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, GIT_CONFIG_GLOBAL: emptyGitConfig(), GIT_CONFIG_NOSYSTEM: '1' }
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete env[name]
  return env
}
/** The start settings under which the signer refuses to run (T5.2 ruling F6, re-check N-4; a contributor's shell may
 *  hold one: scripts/setup-dev.ps1 sets NODE_OPTIONS=--use-system-ca). */
const SIGNER_REFUSED_ENV = ['NODE_OPTIONS', 'NODE_PATH', 'NODE_COMPILE_CACHE', 'OPENSSL_CONF', 'OPENSSL_MODULES']
/** A sign-release child's environment: gitEnv()'s without the start settings under which the signer refuses to run. */
function signerEnv(): NodeJS.ProcessEnv {
  const env = gitEnv()
  for (const name of SIGNER_REFUSED_ENV) delete env[name]
  return env
}
function gitIn(cwd: string, args: string[], committed = COMMITTED): string {
  return execFileSync('git', ['-c', 'user.name=release-tooling-test', '-c', 'user.email=release-tooling-test@example.invalid', '-c', 'core.autocrlf=false', ...args], {
    cwd,
    env: { ...gitEnv(), GIT_COMMITTER_DATE: committed, GIT_AUTHOR_DATE: AUTHORED },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe']
  })
}

/** The fixture's start files and the root names a checkout's launchers/ holds them under (the fixture names hold no space). */
const LAUNCHERS: ReadonlyArray<readonly [string, string]> = [
  ['start-hilbertraum.cmd', 'Start HilbertRaum.cmd'],
  ['start-hilbertraum.command', 'Start HilbertRaum.command'],
  ['start-hilbertraum.sh', 'start-hilbertraum.sh'],
  ['read-me-first.txt', 'READ ME FIRST.txt']
]
/** The golden's app artifacts by system, under the golden's version 1.2.0. */
const GOLDEN_APPS: Readonly<Record<System, string>> = {
  win32: 'HilbertRaum-1.2.0-portable.exe',
  darwin: 'HilbertRaum-1.2.0-mac-arm64.app.zip',
  linux: 'HilbertRaum-1.2.0.AppImage'
}
const goldenInputs = (): Record<string, unknown> => JSON.parse(readFileSync(join(GOLDEN, 'inputs.json'), 'utf8')) as Record<string, unknown>
/** The golden's runtime-sources.yaml with its llama_cpp pin (b13000) replaced by `pin`. */
const yamlWithLlamaPin = (pin: string): string => readFileSync(join(GOLDEN, 'runtime-sources.yaml'), 'utf8').replace('version: b13000', `version: ${pin}`)

interface Scenario {
  readonly root: string
  readonly checkout: string
  readonly artifacts: string
  readonly apply: string
  readonly inputs: string
  readonly out: string
  git(...args: string[]): string
}
interface ScenarioOptions {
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
function scenario(label: string, options: ScenarioOptions = {}): Scenario {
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
function runTool(s: Pick<Scenario, 'checkout' | 'artifacts' | 'apply' | 'inputs' | 'out'>, nodeArgs: string[] = [], script = MAKE_PAYLOAD): ToolRun {
  const args = ['--checkout', s.checkout, '--artifacts', s.artifacts, '--apply', s.apply, '--inputs', s.inputs, '--out', s.out]
  const r = spawnSync(process.execPath, [...nodeArgs, script, ...args], { encoding: 'utf8', env: gitEnv(), windowsHide: true })
  return { status: r.status, stdout: r.stdout, stderr: r.stderr, lines: r.stderr.split(/\r?\n/).filter((l) => l.startsWith('make-payload:')) }
}
/** A run that must write: exit 0, and the payload's bytes. */
function written(s: Scenario): Buffer {
  const r = runTool(s)
  expect(r.lines, r.stderr).toEqual([])
  expect(r.status, r.stderr).toBe(0)
  return readFileSync(s.out)
}
/** A run that must refuse: exit 1, one line of the tool's own on stderr naming `why`, and no payload file. */
function refused(s: Scenario, why: RegExp, nodeArgs: string[] = [], script = MAKE_PAYLOAD): void {
  const r = runTool(s, nodeArgs, script)
  expect(r.status, `${r.stdout}\n${r.stderr}`).toBe(1)
  expect(r.lines, r.stderr).toHaveLength(1)
  expect(r.lines[0]).toMatch(why)
  expect(existsSync(s.out)).toBe(false)
}

const goldenBytes = (): Buffer => readFileSync(join(GOLDEN, 'expected-payload.json'))
const goldenPayload = (): Record<string, unknown> => JSON.parse(goldenBytes().toString('utf8')) as Record<string, unknown>
const bytesOf = (value: unknown): Buffer => Buffer.from(JSON.stringify(value), 'utf8')
/** The golden payload with `change` applied to a copy. */
function payloadWith(change: (p: Record<string, unknown>) => void): Buffer {
  const p = goldenPayload()
  change(p)
  return bytesOf(p)
}
/** The bytes of a member of the golden by its member name (artifacts/, apply/, launchers/ of the fixture). */
function goldenMember(name: string): Buffer {
  for (const dir of ['artifacts', 'apply', 'launchers']) {
    const file = join(GOLDEN, dir, name)
    if (existsSync(file)) return readFileSync(file)
  }
  throw new Error(`the golden holds no member ${name}`)
}

const describeTools = describe.skipIf(!process.features.typescript)

// ---- the golden and determinism ---------------------------------------------------------------------------------------

describeTools('make-payload writes the payload of record §2.4 (T5.1)', () => {
  it('writes the golden payload byte for byte from a checkout of the release commit and the release files (C14: written by hand)', () => {
    const s = scenario('golden')
    expect(written(s).equals(goldenBytes())).toBe(true)
  })

  it('is deterministic: the same inputs give the same bytes, whatever their paths and the inputs file key order', () => {
    const first = scenario('determinism-a')
    const a = written(first)
    // The same release once more: another out file, the inputs file rewritten with its keys in another order, the
    // artifacts and apply scripts copied under another folder spelling.
    // Every object of the inputs with its keys in the reverse order, at every depth.
    const reversed = (value: unknown): unknown =>
      typeof value === 'object' && value !== null && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).reverse().map(([k, v]) => [k, reversed(v)])) : value
    const reordered = reversed(goldenInputs()) as Record<string, unknown>
    expect(JSON.stringify(reordered)).not.toBe(JSON.stringify(goldenInputs()))
    const second = scenario('determinism-b', { inputs: reordered })
    const artifacts = join(second.root, 'Other Release Files')
    const apply = join(second.root, 'apply scripts')
    mkdirSync(artifacts)
    mkdirSync(apply)
    for (const name of Object.values(GOLDEN_APPS)) copyFileSync(join(GOLDEN, 'artifacts', name), join(artifacts, name))
    for (const name of ['apply.cmd', 'apply.sh']) copyFileSync(join(GOLDEN, 'apply', name), join(apply, name))
    const r = runTool({ ...second, artifacts, apply })
    expect(r.status, r.stderr).toBe(0)
    expect(readFileSync(second.out).equals(a)).toBe(true)
    const again = { ...first, out: join(first.root, 'again.json') }
    expect(runTool(again).status).toBe(0)
    expect(readFileSync(again.out).equals(a)).toBe(true)
  })

  it('writes a pin taken back below release 1’s with engine_min equal to that own pin (record §2.4 `engine_min`; T5.1 review, F2 case 1)', () => {
    // The release pins llama_cpp at b11146, below the golden's release-1 pin b12110: engine_min is never above the
    // family's own pin, so the lowest version this release's code starts is the pin itself.
    const inputs = goldenInputs()
    const s = scenario('pin-taken-back', { yaml: yamlWithLlamaPin('b11146'), inputs: { ...inputs, engine_min: { ...(inputs.engine_min as object), llama_cpp: 'b11146' } } })
    const p = JSON.parse(written(s).toString('utf8')) as { engines: Record<string, string>; engine_min: Record<string, string> }
    expect(p.engines).toEqual({ llama_cpp: 'b11146', whisper_cpp: 'v1.9.0', kiwix_tools: '3.9.0' })
    expect(p.engine_min).toEqual({ llama_cpp: 'b11146', whisper_cpp: 'v1.8.6', kiwix_tools: '3.8.1' })
  })

  it('writes all ten summary codes in release 1’s order and a files[] entry’s keys in the record’s order, whatever order the inputs give (record §2.4, the members’ row; T5.1 re-check, N-9)', () => {
    // The golden holds en and de only; here every code of release 1, given in the reverse of release 1's order.
    const release1Order = ['en', 'de', 'es', 'fr', 'it', 'nl', 'pl', 'tr', 'ru', 'uk']
    const summary = Object.fromEntries([...release1Order].reverse().map((code) => [code, `Text in ${code}.`]))
    const s = scenario('summary-order', { inputs: { ...goldenInputs(), summary } })
    const p = JSON.parse(written(s).toString('utf8')) as { summary: Record<string, string>; files: Array<Record<string, unknown>> }
    expect(Object.keys(p.summary)).toEqual(release1Order)
    const entryKeys = ['name', 'size', 'sha256', 'group', 'role', 'install_as']
    for (const entry of p.files) expect(Object.keys(entry), String(entry.name)).toEqual(entryKeys.filter((key) => Object.hasOwn(entry, key)))
    // One entry carries all six keys.
    expect(Object.keys(p.files.find((entry) => entry.name === 'start-hilbertraum.cmd') ?? {})).toEqual(entryKeys)
  })

  it('prints the yaml’s top-level keys it does not take as an engine family, and writes none of them (T5.1 review, F9)', () => {
    const yaml = `${readFileSync(join(GOLDEN, 'runtime-sources.yaml'), 'utf8')}\npiper_tts:\n  version: v1.0.0\n  builds: []\n`
    const s = scenario('yaml-keys', { yaml })
    const r = runTool(s)
    expect(r.status, r.stderr).toBe(0)
    expect(r.stdout.split(/\r?\n/)).toContain("make-payload: runtime-sources.yaml's top-level keys not taken as an engine family: ocr, piper_tts")
    expect(readFileSync(s.out).equals(goldenBytes())).toBe(true)
  })
})

// ---- `issued` is the build's embedded date (record §2.4 `issued`, §5.10; Δ-81 R6) ----------------------------------

describeTools('make-payload: `issued` is the text the build embeds for the same commit (R6)', () => {
  it('equals the build-date step’s date and the release guard’s expected text for one commit, in UTC to the second', () => {
    // A committer date with an offset that moves it into the next year in UTC.
    const s = scenario('issued', { committed: '2031-12-31T23:59:59-05:00' })
    const issued = (JSON.parse(written(s).toString('utf8')) as { issued: string }).issued
    expect(issued).toBe('2032-01-01T04:59:59Z')
    // The build-date step (apps/desktop/build-date-plugin.ts) run on the same checkout, with no box git setting.
    vi.stubEnv('GIT_CONFIG_GLOBAL', emptyGitConfig())
    vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1')
    try {
      expect(commitDate(join(s.checkout, 'apps', 'desktop'))).toBe(issued)
    } finally {
      vi.unstubAllEnvs()
    }
    // The release guard's own computation (git's %cI, bundle-check.ts): a bundle embedding `issued` passes it.
    const cI = s.git('--no-replace-objects', 'log', '-1', '--no-show-signature', '--format=%cI').trim()
    const files = [{ path: 'index.mjs', bytes: Buffer.from(`const d = "${issued}";\n`, 'utf8') }]
    expect(bundleCheck.checkBundleBuildDate(files, cI)).toEqual({ ok: true, path: 'index.mjs', date: issued })
  })

  it.each([
    ['a folder that is no git checkout', (s: Scenario) => {
      const plain = join(s.root, 'plain')
      renameSync(join(s.checkout, '.git'), join(s.root, 'moved-git'))
      renameSync(s.checkout, plain)
      return { ...s, checkout: plain }
    }],
    ['a checkout with a tracked change', (s: Scenario) => {
      writeFileSync(join(s.checkout, 'launchers', 'start-hilbertraum.sh'), '#!/bin/sh\n# changed after the commit\n')
      return s
    }]
  ])('refuses %s, as the build-date step does, and writes nothing', (_label, change) => {
    const s = change(scenario('no-checkout'))
    refused(s, /^make-payload: .*no release date/)
  })

  // A change git is told to hide is no tracked change to the build-date step: a start file read from the working tree
  // would then not be the commit's (T5.2 fix round 1, S1; record §9.3 step 2).
  it.each(['--assume-unchanged', '--skip-worktree'])('refuses a checkout with a %s entry, whose change git status does not show, and writes nothing (T5.2 fix round 1, S1)', (bit) => {
    const s = scenario('hidden-entry')
    s.git('update-index', bit, 'launchers/start-hilbertraum.sh')
    writeFileSync(join(s.checkout, 'launchers', 'start-hilbertraum.sh'), '#!/bin/sh\n# changed after the commit, hidden from git\n')
    expect(s.git('status', '--porcelain', '--untracked-files=no')).toBe('')
    refused(s, /^make-payload: the checkout .+ holds an assume-unchanged or skip-worktree entry \(git ls-files -v\), which hides a change from git: use a fresh clone; nothing written$/)
  })
})

// ---- the members (record §2.4 `files[]`, `group`, `install_as`, `role`; §4.3, §4.4) -------------------------------------

describeTools('make-payload: the members, their groups and names (T5.1; Δ-79 row 13, Δ-81 R6)', () => {
  it.each(['1.2.0', '1.0.0-rc.1', '10.20.30-beta.2'])('names the apps of %s as KIT_PLATFORM_SPECS.artifact(v) spells them, and rootArtifactOf reads them as that system and version', (v) => {
    const platformOf: Record<System, keyof typeof KIT_PLATFORM_SPECS> = { win32: 'win-x64', darwin: 'mac-arm64', linux: 'linux-x64' }
    for (const system of SYSTEMS) {
      const name = makePayload.APP_MEMBER_NAMES[system](v)
      expect(name).toBe(KIT_PLATFORM_SPECS[platformOf[system]].artifact(v))
      expect(driveRelease.rootArtifactOf(name, 'file')).toEqual({ system, version: v })
      expect(memberName.isMemberName(name)).toBe(true)
    }
  })

  it('refuses an app whose name is the canonical one in another letter case (the payload spells each byte for byte)', () => {
    const s = scenario('app-case', { version: '1.3.0' })
    renameSync(join(s.artifacts, 'HilbertRaum-1.3.0-portable.exe'), join(s.artifacts, 'hilbertraum-1.3.0-portable.exe'))
    refused(s, /^make-payload: .*HilbertRaum-1\.3\.0-portable\.exe/)
  })

  it('gives every per-system file its apply script: each system’s own file and the full file pass P6’s reader (UPD-NO-HELPER without the group)', async () => {
    const payload = written(scenario('reader'))
    const files = (JSON.parse(payload.toString('utf8')) as { files: Array<{ name: string; group?: string }> }).files
    const signer = makeBundleSigner()
    const signature = sign(null, dssePae(RELEASE_PAYLOAD_TYPE, payload), signer.privateKey).toString('base64')
    const member0 = Buffer.from(
      `{"payloadType":"${RELEASE_PAYLOAD_TYPE}","payload":"${payload.toString('base64')}","signatures":[{"keyid":"${signer.id}","sig":"${signature}"}]}`,
      'utf8'
    )
    const keys = keySet([signer.spki.toString('base64')])
    const dir = tempRoot('release-tooling-reader-files')
    const nodeFs: bundle.BundleFileSystem = { open: (path, flags) => fsp.open(path, flags), rename: fsp.rename, unlink: fsp.unlink }
    const floors: Record<System, string> = { win32: '10.0.19045', darwin: '13.0', linux: '2.31' }
    const host = (os: System): PayloadInput => {
      const common = { runningVersion: semver('1.0.0'), driveAppVersion: null, rootApps: [], maxVersion: null, now: Date.UTC(2027, 2, 16), uiLanguage: 'en' }
      return os === 'linux' ? { ...common, os, osVersion: null, glibc: floors.linux } : { ...common, os, osVersion: floors[os], glibc: null }
    }
    /** The update file of the members whose group is kept (a member without a group is in every file). */
    const updateFile = async (label: string, keep: ReadonlySet<string>): Promise<{ path: string; names: string[] }> => {
      const kept = files.filter((f) => f.group === undefined || keep.has(f.group))
      const path = join(dir, `${label}.hrupdate`)
      const members = [ustarMember({ name: memberName.ENVELOPE_MEMBER_NAME }, member0), ...kept.map((f) => ustarMember({ name: f.name }, goldenMember(f.name)))]
      await fsp.writeFile(path, makeUstarFile({ members }))
      return { path, names: kept.map((f) => f.name) }
    }
    for (const systems of [['win32'], ['darwin'], ['linux'], ['win32', 'darwin', 'linux']] as System[][]) {
      const file = await updateFile(systems.join('-'), new Set(makePayload.groupsForSystems(systems)))
      for (const os of systems) {
        const read = await bundle.readUpdateFile(file.path, { keys, input: host(os), fs: nodeFs, cancelled: () => false })
        expect(read.kind, `${systems.join('+')} on ${os}: ${JSON.stringify(read)}`).toBe('checked')
        if (read.kind !== 'checked') continue
        expect(read.file.present.map((f) => f.name), `${systems.join('+')} on ${os}`).toEqual(file.names)
        await read.file.close()
      }
    }
    // The control: a macOS file without the group that holds apply.sh has no helper for macOS.
    const groups = makePayload.groupsForSystems(['darwin'])
    const lacking = await updateFile('darwin-lacking', new Set(groups.filter((g) => !files.some((f) => f.name === 'apply.sh' && f.group === g))))
    const read = await bundle.readUpdateFile(lacking.path, { keys, input: host('darwin'), fs: nodeFs, cancelled: () => false })
    expect(read.kind === 'refused' ? read.refusal.code : read.kind).toBe('UPD-NO-HELPER')
    if (read.kind === 'checked') await read.file.close()
  })
})

// ---- release 1 accepts the payload (Δ-79 row 24 (2)) ------------------------------------------------------------------

describeTools('release 1’s checkPayload accepts the payload on every system it declares (Δ-79 row 24 (2))', () => {
  it.each(['1.0.0', '1.1.0'])('with the payload’s own floors as the host values and %s as the running version', (running) => {
    const bytes = written(scenario(`accepted-${running}`))
    const signer = makeBundleSigner()
    const signature = sign(null, dssePae(RELEASE_PAYLOAD_TYPE, bytes), signer.privateKey).toString('base64')
    const member0 = Buffer.from(`{"payloadType":"${RELEASE_PAYLOAD_TYPE}","payload":"${bytes.toString('base64')}","signatures":[{"keyid":"${signer.id}","sig":"${signature}"}]}`, 'utf8')
    const verified = envelope.verifyEnvelope(member0, keySet([signer.spki.toString('base64')]), running)
    expect(verified.verified).toBe(true)
    if (!verified.verified) return
    const payload = JSON.parse(bytes.toString('utf8')) as { requires: Record<System, string> }
    const inputs = duties.payloadInputsFor(payload, running)
    expect(inputs.map((i) => i.os)).toEqual(['win32', 'darwin', 'linux'])
    for (const input of inputs) {
      expect(input.runningVersion.text).toBe(running)
      expect(input.os === 'linux' ? input.glibc : input.osVersion).toBe(payload.requires[input.os])
      const checked = payloadModule.checkPayload(verified, input)
      expect(checked.accepted, `${input.os}: ${JSON.stringify(checked)}`).toBe(true)
    }
  })
})

// ---- the writer duties (record §2.3, §2.4 "Later writers"; Δ-79 rows 10, 11, 19; CF-52) ----------------------------------

describe('writer-duties.mjs refuses what release 1 accepts but a writer must never write', () => {
  it('refuses the three versions of negative/vectors-edges.json (CF-52), each with its own duty', () => {
    const edges = vectorFile<Vector>('negative', 'vectors-edges.json').filter((v) => v.id.startsWith('edge-writer-duty-'))
    const duty: Record<string, string> = {
      'edge-writer-duty-build-metadata-accepted': 'version-build-metadata',
      'edge-writer-duty-pre-release-case-accepted': 'version-case-twin',
      'edge-writer-duty-60-digit-major-accepted': 'version-long-number'
    }
    expect(edges.map((v) => v.id).sort()).toEqual(Object.keys(duty).sort())
    for (const v of edges) {
      const env = JSON.parse(envelopeBytes(v.envelope!).toString('utf8')) as { payload: string }
      const bytes = Buffer.from(env.payload, 'base64')
      const running = (v.host as { runningVersion: string }).runningVersion
      const written = (JSON.parse(bytes.toString('utf8')) as { version: string }).version
      expect(duties.versionDuty(written, [running])?.duty, v.id).toBe(duty[v.id])
      expect(duties.payloadDuties(bytes, { otherVersions: [running] })?.duty, v.id).toBe(duty[v.id])
    }
    // Controls: the same version as itself is no twin; nine digits are allowed.
    expect(duties.versionDuty('1.0.0-rc1', ['1.0.0-rc1', '1.0.0-rc2'])).toBeNull()
    expect(duties.versionDuty('123456789.0.0-1.999999999')).toBeNull()
    expect(duties.versionDuty('1.0.0-1234567890')?.duty).toBe('version-long-number')
  })

  it.each([
    ['the toISOString form', '2027-03-15T09:30:00.000Z'],
    ['git’s %cI form with an offset', '2027-03-15T10:30:00+01:00'],
    ['a day the month has not', '2027-02-29T09:30:00Z'],
    ['a lower-case t and z', '2027-03-15t09:30:00z'],
    ['a number', 1805103000],
    ['no issued at all', undefined]
  ])('refuses an issued that parseIssued does not read: %s', (_label, issued) => {
    expect(duties.payloadDuties(payloadWith((p) => (issued === undefined ? delete p.issued : (p.issued = issued))))?.duty).toBe('issued-unreadable')
  })

  it.each([
    ['not an object', ['A test update.'], 'summary-not-object'],
    ['without en', { de: 'Ein Prüf-Update.' }, 'summary-no-en'],
    ['a code outside release 1’s ten', { en: 'A test update.', 'en-GB': 'A test update.' }, 'summary-unknown-code'],
    ['a code in another letter case', { en: 'A test update.', DE: 'Ein Prüf-Update.' }, 'summary-unknown-code'],
    ['a value that is no string', { en: 42 }, 'summary-not-string'],
    ['an empty value', { en: '' }, 'summary-empty'],
    ['401 code points', { en: 'a'.repeat(401) }, 'summary-too-long'],
    ['401 code points of two UTF-16 units each', { en: '\u{1F600}'.repeat(401) }, 'summary-too-long'],
    ['a line feed', { en: 'One line.\nTwo lines.' }, 'summary-line-break-or-control'],
    ['a carriage return', { en: 'One line.\rTwo lines.' }, 'summary-line-break-or-control'],
    ['a line separator', { en: 'One line.\u{2028}Two lines.' }, 'summary-line-break-or-control'],
    ['a control character', { en: 'A bell\u{7}.' }, 'summary-line-break-or-control'],
    ['a C1 control character', { en: 'A next line\u{85}.' }, 'summary-line-break-or-control']
  ])('refuses a summary with %s', (_label, summary, code) => {
    expect(duties.payloadDuties(payloadWith((p) => (p.summary = summary)))?.duty).toBe(code)
  })

  it('accepts a summary at 400 code points (800 UTF-16 units) and release 1’s ten codes, which are the UI’s today', () => {
    expect(duties.payloadDuties(payloadWith((p) => (p.summary = { en: '\u{1F600}'.repeat(400) })))).toBeNull()
    expect(dutiesModule.RELEASE1_SUMMARY_CODES).toEqual(UI_LANGUAGE_CODES)
    const all = Object.fromEntries(dutiesModule.RELEASE1_SUMMARY_CODES.map((code) => [code, `Text in ${code}.`]))
    expect(duties.payloadDuties(payloadWith((p) => (p.summary = all)))).toBeNull()
  })

  it.each([
    ['group null', payloadWith((p) => ((p.files as Array<Record<string, unknown>>)[0].group = null)), 'group-null'],
    ['an empty group', payloadWith((p) => ((p.files as Array<Record<string, unknown>>)[0].group = '')), 'group-not-text'],
    ['a duplicate key at the top', Buffer.from(goldenBytes().toString('utf8').replace('"version":"1.2.0"', '"version":"1.2.0","version":"1.2.0"'), 'utf8'), 'duplicate-key'],
    ['a duplicate key inside an entry', Buffer.from(goldenBytes().toString('utf8').replace('"role":"doc"', '"role":"doc","role":"doc"'), 'utf8'), 'duplicate-key'],
    ['a duplicate key spelled with an escape', Buffer.from(goldenBytes().toString('utf8').replace('"kind":"release"', '"kind":"release","\\u006bind":"release"'), 'utf8'), 'duplicate-key'],
    ['a byte-order mark', Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), goldenBytes()]), 'byte-order-mark'],
    ['bytes that are not UTF-8', Buffer.concat([goldenBytes().subarray(0, -2), Buffer.from([0xc3, 0x28]), Buffer.from('}]}')]), 'not-utf8'],
    ['a lone surrogate in an ignored string', Buffer.from(goldenBytes().toString('utf8').replace('"role":"doc"', '"role":"doc","note":"\\ud800"'), 'utf8'), 'lone-surrogate'],
    ['nesting beyond 64 levels', payloadWith((p) => (p.later = JSON.parse(`${'['.repeat(64)}${']'.repeat(64)}`))), 'too-deep'],
    ['two names equal after the fold', payloadWith((p) => ((p.files as Array<Record<string, unknown>>)[3].name = 'APPLY.SH')), 'file-name-duplicate'],
    ['the channel in another letter case', payloadWith((p) => (p.channel = 'Stable')), 'fixed-value'],
    ['a sha256 of 63 hex characters (T5.1 review, F5)', payloadWith((p) => ((p.files as Array<Record<string, unknown>>)[0].sha256 = 'a'.repeat(63))), 'file-sha256']
  ])('refuses %s', (_label, bytes, code) => {
    expect(duties.payloadDuties(bytes)?.duty).toBe(code)
  })

  /** The golden's `files[]` entry of member `name`, to change in place. */
  const entryOf = (p: Record<string, unknown>, name: string): Record<string, unknown> => (p.files as Array<Record<string, unknown>>).find((f) => f.name === name)!
  it.each([
    ['that is no string', (p: Record<string, unknown>) => (entryOf(p, 'read-me-first.txt').install_as = 5), 'install-as-not-text'],
    ['that is another member’s root name', (p: Record<string, unknown>) => (entryOf(p, 'read-me-first.txt').install_as = 'apply.cmd'), 'root-name-duplicate'],
    ['that two members share', (p: Record<string, unknown>) => (entryOf(p, 'start-hilbertraum.sh').install_as = 'Start HilbertRaum.command'), 'root-name-duplicate'],
    ['equal to another member’s root name after the A-Z fold', (p: Record<string, unknown>) => (entryOf(p, 'start-hilbertraum.command').install_as = 'START HILBERTRAUM.cmd'), 'root-name-duplicate']
  ])('refuses an install_as %s: a string, a root name unique after the fold (T5.1 review, F10)', (_label, change, code) => {
    expect(duties.payloadDuties(payloadWith(change))?.duty).toBe(code)
  })

  it.each([
    ['that is empty (T5.1 fix round 1, Q5)', '', 'install-as-length'],
    ['of 100 bytes', `${'a'.repeat(96)}.txt`, 'install-as-length'],
    ['with a character outside ASCII', '\u{C4}.txt', 'install-as-not-ascii'],
    ['with a control character', 'READ ME\u{9}FIRST.txt', 'install-as-not-ascii'],
    ['with a character of < > : " / \\ | ? *', 'a*b?.txt', 'install-as-reserved-character'],
    ['with a leading space', ' READ ME FIRST.txt', 'install-as-edge-space'],
    ['with a trailing space', 'READ ME FIRST.txt ', 'install-as-edge-space'],
    ['that is .', '.', 'install-as-dot-name'],
    ['that is ..', '..', 'install-as-dot-name'],
    ['with a trailing dot', 'READ ME FIRST.', 'install-as-trailing-dot'],
    ['that is a Windows device name before a dot, after the fold', 'NUL.txt', 'install-as-device-name'],
    ['that is a Windows device name alone', 'com9', 'install-as-device-name'],
    ['that is member 0’s name after the fold', 'HilbertRaum-Release.DSSE.json', 'install-as-member-0']
  ])('refuses an install_as %s (record §2.4 "Later writers: `install_as` and `role`"; T5.1 re-check, N-8)', (_label, installAs, code) => {
    expect(duties.payloadDuties(payloadWith((p) => (entryOf(p, 'read-me-first.txt').install_as = installAs)))?.duty).toBe(code)
  })

  it.each([
    ['COM0, which the member-name rule names (com[0-9])', 'COM0'],
    ['lpt0 before a dot', 'lpt0.txt'],
    ['NUL with a space before its dot (Windows drops it: NUL .txt is NUL)', 'NUL .txt'],
    ['Com0 with two spaces before its dot', 'Com0  .log'],
    ['AUX with a space before its dot', 'AUX .txt']
  ])('refuses an install_as that is %s (record §2.4 "Later writers: `install_as` and `role`"; T5.2, T5.1 fix round 2 Q1, Q2)', (_label, installAs) => {
    expect(duties.payloadDuties(payloadWith((p) => (entryOf(p, 'read-me-first.txt').install_as = installAs)))?.duty).toBe('install-as-device-name')
  })

  it('accepts names that only begin like a device name: COM10, LPT without a digit, a space before more letters (T5.2)', () => {
    for (const installAs of ['COM10.txt', 'LPT .txt', 'CON SOLE.txt', 'NULL .txt', 'com 0.txt']) {
      expect(duties.payloadDuties(payloadWith((p) => (entryOf(p, 'read-me-first.txt').install_as = installAs))), installAs).toBeNull()
    }
  })

  it('accepts today’s three install_as values, one of 99 bytes, and a device name’s letters inside a longer name (T5.1 re-check, N-8)', () => {
    const withInstallAs = (goldenPayload().files as Array<Record<string, unknown>>).filter((entry) => Object.hasOwn(entry, 'install_as'))
    expect(withInstallAs.map((entry) => entry.install_as)).toEqual(['READ ME FIRST.txt', 'Start HilbertRaum.cmd', 'Start HilbertRaum.command'])
    expect(duties.payloadDuties(goldenBytes())).toBeNull()
    for (const installAs of [`${'a'.repeat(95)}.txt`, 'CONSOLE.txt']) {
      expect(duties.payloadDuties(payloadWith((p) => (entryOf(p, 'read-me-first.txt').install_as = installAs))), installAs).toBeNull()
    }
  })

  it.each([
    ['null (a writer omits the field; T5.1 review, F5)', null, [], 'min-upgrade-from-unreadable'],
    ['a version with build metadata', '1.0.0+b', [], 'version-build-metadata'],
    ['a version with a 60-digit major', `${'9'.repeat(60)}.0.0`, [], 'version-long-number'],
    ['a version that differs from a release only in case', '1.0.0-RC1', ['1.0.0-rc1'], 'version-case-twin'],
    ['the control: a release named byte for byte is no twin', '1.0.0-rc1', ['1.0.0-rc1'], null]
  ] as Array<[string, unknown, string[], string | null]>)('holds min_upgrade_from to the version duties: %s (record §2.4 "Later writers: `version`"; T5.1 review, F6)', (_label, value, otherVersions, code) => {
    expect(duties.payloadDuties(payloadWith((p) => (p.min_upgrade_from = value)), { otherVersions })?.duty ?? null).toBe(code)
  })

  it('refuses a version and a min_upgrade_from that differ only in letter case, each looked for among the other, with no other release named (T5.1 re-check, N-7)', () => {
    expect(duties.payloadDuties(payloadWith((p) => ((p.version = '1.2.0-rc1'), (p.min_upgrade_from = '1.2.0-RC1'))))?.duty).toBe('version-case-twin')
  })

  it.each([
    ['an array', [], 'requires-not-object'],
    ['null', null, 'requires-not-object'],
    ['win32 "10.x"', { win32: '10.x' }, 'floor-unreadable'],
    ['darwin as a number', { darwin: 15 }, 'floor-unreadable'],
    ['a 10-digit component', { linux: '2.1234567890' }, 'floor-unreadable'],
    ['a 65-byte value', { win32: `1${'.0'.repeat(32)}` }, 'floor-unreadable'],
    ['four win32 components', { win32: '10.0.26100.1' }, 'floor-too-many-components'],
    ['four darwin components', { darwin: '13.0.0.1' }, 'floor-too-many-components'],
    ['three linux components', { linux: '2.31.0' }, 'floor-too-many-components']
  ])('refuses a requires that is %s (Δ-39, Δ-79 row 10)', (_label, requires, code) => {
    expect(duties.payloadDuties(payloadWith((p) => (p.requires = requires)))?.duty).toBe(code)
  })

  it('accepts the floors at their most components, no requires at all, and a system release 1 does not know', () => {
    expect(duties.payloadDuties(payloadWith((p) => (p.requires = { win32: '10.0.26100', darwin: '13.6.1', linux: '2.39' })))).toBeNull()
    expect(duties.payloadDuties(payloadWith((p) => delete p.requires))).toBeNull()
    expect(duties.payloadDuties(payloadWith((p) => (p.requires = { freebsd: 'any text' })))).toBeNull()
  })

  it.each([
    ['no engines', (p: Record<string, unknown>) => delete p.engines, 'engines-missing'],
    ['engines as a list', (p: Record<string, unknown>) => (p.engines = ['b13000']), 'engines-not-object'],
    ['engines and engine_min that name no family (T5.1 review, F3)', (p: Record<string, unknown>) => ((p.engines = {}), (p.engine_min = {})), 'engines-empty'],
    ['a version of 65 bytes (T5.1 review, F5)', (p: Record<string, unknown>) => (p.engines = { ...(p.engines as object), kiwix_tools: `9${'.0'.repeat(32)}` }), 'engine-version-shape'],
    ['a dotted part of ten digits (T5.1 review, F5)', (p: Record<string, unknown>) => (p.engines = { ...(p.engines as object), whisper_cpp: 'v1.1234567890' }), 'engine-version-shape'],
    ['a family no tool knows', (p: Record<string, unknown>) => (p.engines = { ...(p.engines as object), ocr: '4.0.0' }), 'engine-family-unknown'],
    ['a version of no F-24 shape', (p: Record<string, unknown>) => (p.engines = { ...(p.engines as object), kiwix_tools: '3.9.0_beta' }), 'engine-version-shape'],
    ['a version of ten digits in a part', (p: Record<string, unknown>) => (p.engines = { ...(p.engines as object), llama_cpp: 'b1234567890' }), 'engine-version-shape'],
    ['no engine_min', (p: Record<string, unknown>) => delete p.engine_min, 'engine-min-missing'],
    ['engine_min without a family engines names', (p: Record<string, unknown>) => (p.engine_min = { llama_cpp: 'b12110', whisper_cpp: 'v1.8.6' }), 'engine-min-keys'],
    ['engine_min in another shape than its family', (p: Record<string, unknown>) => (p.engine_min = { ...(p.engine_min as object), llama_cpp: 'v0.9.0' }), 'engine-min-shape'],
    ['engine_min outside both shapes (T5.1 re-check, N-2)', (p: Record<string, unknown>) => (p.engine_min = { ...(p.engine_min as object), llama_cpp: 'b12110-x' }), 'engine-min-shape'],
    ['engine_min newer than the release’s own pin', (p: Record<string, unknown>) => (p.engine_min = { ...(p.engine_min as object), whisper_cpp: 'v1.9.1' }), 'engine-min-newer'],
    ['two engines keys that differ only in letter case (T5.1 re-check, N-5)', (p: Record<string, unknown>) => (p.engines = { ...(p.engines as object), Llama_cpp: 'b13000' }), 'engine-family-case-twin'],
    ['two engine_min keys that differ only in letter case (T5.1 re-check, N-5)', (p: Record<string, unknown>) => (p.engine_min = { ...(p.engine_min as object), LLAMA_CPP: 'b12110' }), 'engine-family-case-twin']
  ])('refuses engine fields with %s (record §2.4 `engines`, `engine_min`)', (_label, change, code) => {
    expect(duties.payloadDuties(payloadWith(change))?.duty).toBe(code)
  })

  it('orders engine versions as F-24’s relation does (assets.ts compareRuntimeVersions), which a tool cannot load', () => {
    const tags = ['b9849', 'b11146', 'b12110', 'b012110', 'v1.8', 'v1.8.0', 'v1.8.6', '1.8.6', '1.9.0', '3.8.1', '3.8.1.0', 'v10', '0']
    for (const a of tags) for (const b of tags) expect(dutiesModule.compareEngineVersions(a, b), `${a} ${b}`).toBe(compareRuntimeVersions(a, b))
    // Outside the writer's shapes (F-24's relation trims, and reads any number of digits) the duty answers no order.
    for (const other of [' b12110', 'b12110 ', 'b1234567890', '4.0.0_best_int', 'v1..8', '']) expect(dutiesModule.compareEngineVersions(other, 'b12110'), other).toBeNull()
  })

  it('warns, never refuses, at a version over 24 bytes: update.log then says version=unknown (R9; record §5.3)', () => {
    const at24 = `1.0.0-${'a'.repeat(18)}`
    const at25 = `1.0.0-${'a'.repeat(19)}`
    expect(Buffer.byteLength(at24)).toBe(24)
    expect(duties.versionLogWarning(at24)).toBeNull()
    expect(duties.versionLogWarning(at25)).toMatchObject({ warning: 'version-over-24-bytes', bytes: 25 })
    expect(duties.versionLogWarning(at25)?.message).toMatch(/version=unknown/)
    expect(duties.payloadDuties(payloadWith((p) => (p.version = at25)))).toBeNull()
  })

  it('passes the golden payload, so no row above passes for an unrelated duty', () => {
    expect(duties.payloadDuties(goldenBytes())).toBeNull()
  })
})

describeTools('make-payload never writes a forbidden value: it refuses its inputs and writes nothing', () => {
  const withInputs = (change: (inputs: Record<string, unknown>) => void): Record<string, unknown> => {
    const inputs = goldenInputs()
    change(inputs)
    return inputs
  }
  it.each([
    ['a summary with a line break', { inputs: withInputs((i) => (i.summary = { en: 'One.\nTwo.' })) }, /summary-line-break-or-control/],
    ['a Linux floor of three components', { inputs: withInputs((i) => (i.requires = { linux: '2.31.1' })) }, /floor-too-many-components/],
    ['a version that differs from a release tag only in case', { version: '1.2.0-rc1', tags: ['v1.2.0-RC1', 'v1.1.0'] }, /version-case-twin/],
    ['no engine_min', { inputs: withInputs((i) => delete i.engine_min) }, /engine-min-missing/],
    ['an inputs key it does not know', { inputs: withInputs((i) => (i.chanel = 'stable')) }, /chanel/],
    ['a runtime-sources.yaml the app’s validator refuses', { yaml: 'llama_cpp:\n  version: b13000\n' }, /runtime-sources\.yaml/],
    [
      'a family whose engines value changes tag shape (llama_cpp pinned v0.9.0 beside engine_min b12110; T5.1 review, F1)',
      { yaml: yamlWithLlamaPin('v0.9.0') },
      /engine-min-shape: .*a family keeps its tag shape for ever; a pin under another shape is a new family key/
    ],
    ['a requires that is no object (T5.1 review, F4)', { inputs: withInputs((i) => (i.requires = 5)) }, /requires-not-object: requires is no JSON object/],
    [
      'a min_upgrade_from that differs from a release tag only in case (T5.1 review, F6)',
      { inputs: withInputs((i) => (i.min_upgrade_from = '1.1.0-RC1')), tags: ['v1.1.0-rc1'] },
      /version-case-twin: min_upgrade_from: /
    ],
    [
      'a version and a min_upgrade_from that differ only in letter case, with no release tag in the checkout (T5.1 re-check, N-7)',
      { version: '1.2.0-rc1', inputs: withInputs((i) => (i.min_upgrade_from = '1.2.0-RC1')) },
      /version-case-twin: the version 1\.2\.0-rc1 differs from the release 1\.2\.0-RC1 only in letter case/
    ]
  ] as Array<[string, ScenarioOptions, RegExp]>)('refuses %s', (_label, options, why) => {
    refused(scenario('refuses', options), why)
  })
})

// ---- the loader (Δ-79 rows 19, 32; #1063; record §2.7 "The file readers") --------------------------------------------

describe('trust-core.mjs, the release tools’ one loader of the app’s update modules', () => {
  it.skipIf(!process.features.typescript)('refuses a Node without type stripping with one line, and a tree whose modules cannot be loaded', () => {
    const s = scenario('loader')
    refused(s, /^make-payload: this Node \(v[0-9.]+\) has no type stripping, so it cannot load the trust core; use Node 22\.18 or later; nothing written$/, ['--no-experimental-strip-types'])
    // The tools alone, without the app's modules (a partial checkout).
    const tree = tempRoot('release-tooling-partial')
    for (const rel of ['scripts/release/make-payload.mjs', 'scripts/release/trust-core.mjs', 'scripts/release/writer-duties.mjs', 'scripts/release/walk-build.mjs', 'scripts/lib/ts-sibling-imports.mjs']) {
      mkdirSync(dirname(join(tree, rel)), { recursive: true })
      copyFileSync(join(REPO_ROOT, rel), join(tree, rel))
    }
    refused(s, /^make-payload: the trust core could not be loaded \(ERR_MODULE_NOT_FOUND\); nothing written$/, [], join(tree, 'scripts', 'release', 'make-payload.mjs'))
  })

  it('reads a tag’s keys.json as a file through readKeysFile: the committed empty set reads, a byte-order mark is refused, never an empty set', () => {
    const committed = join(DESKTOP_ROOT, 'src', 'main', 'services', 'updates', 'keys.json')
    expect(trustCore.readKeysJsonFile(core, committed)).toEqual(bundleCheck.readKeysFile(readFileSync(committed)))
    expect(trustCore.readKeysJsonFile(core, committed)).toMatchObject({ valid: true, keys: [] })
    const marked = join(tempRoot('release-tooling-keys'), 'keys.json')
    writeFileSync(marked, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), readFileSync(committed)]))
    expect(trustCore.readKeysJsonFile(core, marked)).toEqual({ valid: false, fault: 'not-json-object' })
  })

  it('no release tool loads keys.ts, a JSON module, a test helper or a vector generator (C14, CF-45, CF-46)', () => {
    // What the loader imports through type stripping: the app's own update modules (envelope.ts, payload.ts,
    // version.ts, member-name.ts, bundle-check.ts, bundle.ts and the rest), never keys.ts, which imports keys.json.
    const loaded = trustCore.LOADED_MODULES
    for (const rel of ['envelope.ts', 'payload.ts', 'version.ts', 'member-name.ts', 'bundle-check.ts', 'bundle.ts']) {
      expect(loaded).toContain(`apps/desktop/src/main/services/updates/${rel}`)
    }
    for (const rel of loaded) {
      expect(rel).toMatch(/^apps\/desktop\/(?:src\/|build-date-plugin\.ts$)/)
      expect(rel).not.toMatch(/\/keys\.ts$|\.json$/)
      expect(existsSync(join(REPO_ROOT, ...rel.split('/'))), rel).toBe(true)
    }
    // Their static imports: node built-ins, their siblings and the shared hook only (no tests/helpers/, no generator).
    const specifiers = ['make-payload.mjs', 'trust-core.mjs', 'writer-duties.mjs', 'sign-release.mjs'].flatMap((name) =>
      [...readFileSync(join(RELEASE, name), 'utf8').matchAll(/^import\s[^']*'([^']+)'/gm)].map((m) => `${name}: ${m[1]}`)
    )
    expect(specifiers.length).toBeGreaterThan(0)
    expect(specifiers.filter((s) => s.startsWith('sign-release.mjs: ')).length).toBeGreaterThan(0)
    for (const s of specifiers) expect(s).toMatch(/: (?:node:[a-z/_]+|\.\/(?:trust-core|writer-duties|walk-build|make-payload)\.mjs|\.\.\/lib\/ts-sibling-imports\.mjs)$/)
  })
})

// ---- the signer (T5.2; record §2.3 "Writers", §2.7, §2.8, §9.3 step 2; plan Δ-79 rows 10, 11, 21, 24, 28) ------------
//
// scripts/release/sign-release.mjs, the owner's offline signer: it rebuilds the payload through make-payload from the
// smoke-tested files and the tag checkout, and signs only a rebuild that equals CI's payload byte for byte. Most rows call
// its API in this process with the terminal answers handed in (the CLI reads the confirmation and the passphrase from a
// terminal only, which no child process here has); the CLI rows run it as a child process up to the confirmation. Every
// key pair is made in memory at test time; the encrypted PEM the tool reads lives in a temp folder of its own that the
// row deletes (C8); the tag checkout is a throw-away git repository whose keys.json holds the test keys' public halves
// only (never the committed keys.json). "CI's payload" is the golden (make-payload writes it from these inputs, the row
// at the top), changed where a row says so.

interface SignIo {
  print(line: string): void
  confirm(prompt: string): Promise<string>
  passphrase(prompt: string): Promise<Buffer>
}
interface SignOptions {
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
interface SignatureEntry {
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
interface TerminalSession {
  read(prompt: string, options: { echo: boolean; what: string }): Promise<Buffer>
  close(): void
}
interface SignReleaseModule {
  signRelease(options: SignOptions, io: SignIo): Promise<SignResult>
  SignRefusal: new (message: string) => Error
  envelopeBytes(core: unknown, payload: Uint8Array, signatures: readonly SignatureEntry[]): Buffer
  openTerminal(input: TerminalLike, output: { write(chunk: string | Uint8Array): unknown }): TerminalSession
}
const signTool = await load<SignReleaseModule>('sign-release.mjs')
const SIGN_RELEASE = join(RELEASE, 'sign-release.mjs')

/** The tag's three keys (made in memory here; only their public halves reach the throw-away keys.json) and one no keys.json holds. */
const TEST_KEYS = [makeBundleSigner(), makeBundleSigner(), makeBundleSigner()]
const OUTSIDE_KEY = makeBundleSigner()
/** The passphrase of every test PEM: made at run time, with a character outside ASCII (it reaches node:crypto as UTF-8). */
const PASSPHRASE = `prüf-${randomBytes(12).toString('hex')}`
/** The tag's key set as release 1's reader holds it (parseKeySet over the throw-away keys.json's value). */
const tagKeys = (): ReturnType<typeof keySet> => keySet(TEST_KEYS.map((k) => k.spki.toString('base64')))

const encryptedPem = (privateKey: KeyObject, passphrase = PASSPHRASE, cipher = 'aes-256-cbc'): string =>
  String(privateKey.export({ type: 'pkcs8', format: 'pem', cipher, passphrase }))
/** The PEM label of an encrypted PKCS#8 key, joined at run time (this file's text holds no armor line). */
const ENCRYPTED_LABEL = ['ENCRYPTED', 'PRIVATE KEY'].join(' ')
/** The PBKDF2 PRFs a hand-built key file can name, by node:crypto's digest name: their object identifiers (RFC 8018 B.1). */
const PRF_OIDS = { sha256: '2a864886f70d0209', sha384: '2a864886f70d020a', sha512: '2a864886f70d020b', sha1: '2a864886f70d0207', md5: '2a864886f70d0206' } as const
interface Pbes2Form {
  /** The PRF written and used: HMAC with this digest (HMAC-SHA256 by default); null writes none, which means HMAC-SHA1. */
  readonly prf?: keyof typeof PRF_OIDS | null
  /** The iteration count's INTEGER content as written, when it is not `iterations` (the encryption still runs `iterations`). */
  readonly countBytes?: Buffer
  /** scrypt (RFC 7914 §7: N 16,384, r 8, p 1) as the key derivation instead of PBKDF2. */
  readonly scrypt?: boolean
}
/**
 * `privateKey` as an encrypted PKCS#8 PEM built here by hand from RFC 5958 and RFC 8018 (PBES2: PBKDF2 with HMAC-SHA256
 * at `iterations`, AES-256-CBC), for the counts and forms Node's own export does not write (it always writes 2,048
 * iterations and HMAC-SHA256; T5.2 ruling F3, re-check N-2, N-6, N-7). The unencrypted DER stays in memory.
 */
function pbes2Pem(privateKey: KeyObject, iterations: number, passphrase = PASSPHRASE, form: Pbes2Form = {}): string {
  const tlv = (tag: number, ...parts: Buffer[]): Buffer => {
    const body = Buffer.concat(parts)
    const n = body.length
    return Buffer.concat([Buffer.from([tag, ...(n < 0x80 ? [n] : n < 0x100 ? [0x81, n] : [0x82, n >> 8, n & 0xff])]), body])
  }
  const oid = (hex: string): Buffer => tlv(0x06, Buffer.from(hex, 'hex'))
  const integer = (value: number): Buffer => {
    const hex = value.toString(16)
    const bytes = Buffer.from(hex.length % 2 === 1 ? `0${hex}` : hex, 'hex')
    return tlv(0x02, bytes[0] >= 0x80 ? Buffer.concat([Buffer.from([0]), bytes]) : bytes)
  }
  const salt = randomBytes(16)
  const iv = randomBytes(16)
  const prf = form.prf === undefined ? 'sha256' : form.prf
  const key = form.scrypt === true ? scryptSync(passphrase, salt, 32, { N: 16_384, r: 8, p: 1 }) : pbkdf2Sync(passphrase, salt, iterations, 32, prf ?? 'sha1')
  const cipher = createCipheriv('aes-256-cbc', key, iv)
  const encrypted = Buffer.concat([cipher.update(privateKey.export({ type: 'pkcs8', format: 'der' })), cipher.final()])
  // 1.2.840.113549.1.5.12 PBKDF2 (salt, iterations, the PRF: HMAC-SHA256 1.2.840.113549.2.9 by default), or
  // 1.3.6.1.4.1.11591.4.11 scrypt (salt, N, r, p, the key length); 1.2.840.113549.1.5.13 PBES2; 2.16.840.1.101.3.4.1.42
  // AES-256-CBC (its IV).
  const count = form.countBytes === undefined ? integer(iterations) : tlv(0x02, form.countBytes)
  const kdf =
    form.scrypt === true
      ? tlv(0x30, oid('2b06010401da47040b'), tlv(0x30, tlv(0x04, salt), integer(16_384), integer(8), integer(1), integer(32)))
      : tlv(0x30, oid('2a864886f70d01050c'), tlv(0x30, tlv(0x04, salt), count, ...(prf === null ? [] : [tlv(0x30, oid(PRF_OIDS[prf]), Buffer.from([0x05, 0x00]))])))
  const der = tlv(0x30, tlv(0x30, oid('2a864886f70d01050d'), tlv(0x30, kdf, tlv(0x30, oid('60864801650304012a'), tlv(0x04, iv)))), tlv(0x04, encrypted))
  return `-----BEGIN ${ENCRYPTED_LABEL}-----\n${der.toString('base64').replace(/.{1,64}/g, '$&\n')}-----END ${ENCRYPTED_LABEL}-----\n`
}
interface KeyFile {
  readonly dir: string
  readonly path: string
}
/** `pem` written into a temp folder of its own for `use`, then the folder deleted (C8: no PEM is left behind). */
async function withKey<T>(pem: string | Buffer, use: (key: KeyFile) => Promise<T>): Promise<T> {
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

interface SignScenario extends Scenario {
  /** CI's payload as the owner downloaded it. */
  readonly ci: string
  /** The envelope the signer is to write. */
  readonly envelope: string
}
/**
 * A tag checkout whose keys.json holds TEST_KEYS (unless `options.keys` says otherwise), its HEAD the commit of the
 * release's own tag v<version> (beside `options.tags`; T5.2 ruling F1), and CI's payload `ci`.
 */
function signScenario(label: string, options: ScenarioOptions = {}, ci: Buffer = goldenBytes()): SignScenario {
  const s = scenario(label, { keys: TEST_KEYS.map((k) => k.spki), ...options, tags: [...(options.tags ?? []), `v${options.version ?? '1.2.0'}`] })
  const path = join(s.root, 'ci-payload.json')
  writeFileSync(path, ci)
  return { ...s, ci: path, envelope: join(s.root, 'hilbertraum-release.dsse.json') }
}
/** CI's payload `bytes` as a new file of `s`, and a new envelope path beside it. */
function withCi(s: SignScenario, bytes: Buffer): SignScenario {
  const name = randomBytes(6).toString('hex')
  const ci = join(s.root, `ci-${name}.json`)
  writeFileSync(ci, bytes)
  return { ...s, ci, envelope: join(s.root, `envelope-${name}.dsse.json`) }
}
const releaseOptions = (s: SignScenario, key: KeyFile, more: Partial<SignOptions> = {}): SignOptions => ({
  checkout: s.checkout,
  artifacts: s.artifacts,
  apply: s.apply,
  inputs: s.inputs,
  payload: s.ci,
  key: key.path,
  out: s.envelope,
  ...more
})
/** The golden payload's text with `from` (found exactly once) replaced by `to`, as CI's bytes. */
function goldenEdited(from: string, to: string): Buffer {
  const text = goldenBytes().toString('utf8')
  // Called while the tables are collected too, so a plain throw (no expect outside a test).
  if (text.split(from).length !== 2) throw new Error(`the golden payload does not hold ${from} exactly once`)
  return Buffer.from(text.replace(from, to), 'utf8')
}

interface SignRun {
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
async function runSigner(options: SignOptions, answers: { typed?: string; passphrase?: string; beforePassphrase?: () => void } = {}): Promise<SignRun> {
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
/** A refused run: the refusal matches `why`, nothing is written, and the owner was asked only `asked`. */
function expectRefused(run: SignRun, out: string, why: RegExp | string, asked = { confirm: 0, passphrase: 0 }): void {
  expect(run.result).toBeNull()
  if (typeof why === 'string') expect(run.refusal).toBe(why)
  else expect(run.refusal ?? '(signed)').toMatch(why)
  expect(existsSync(out)).toBe(false)
  expect(run.asked).toEqual(asked)
}
/** An envelope in the writer form over `payload`, signed here by each of `pairs` (as a first session writes one). */
function handEnvelope(payload: Buffer, pairs: ReadonlyArray<{ privateKey: KeyObject; id: string }>): Buffer {
  const signatures = pairs.map((p) => `{"keyid":"${p.id}","sig":"${sign(null, dssePae(RELEASE_PAYLOAD_TYPE, payload), p.privateKey).toString('base64')}"}`)
  return Buffer.from(`{"payloadType":"${RELEASE_PAYLOAD_TYPE}","payload":"${payload.toString('base64')}","signatures":[${signatures.join(',')}]}`, 'utf8')
}

let sharedSign: SignScenario | null = null
/** One tag checkout for the tables whose rows only read it (each row writes its own CI file and envelope path). */
const shared = (): SignScenario => (sharedSign ??= signScenario('sign-shared'))

describeTools('sign-release signs only the payload rebuilt from the tested files and the tag checkout (T5.2; record §9.3 step 2)', () => {
  it('signs CI’s payload when the rebuild equals it byte for byte: the writer form, keyid from parseKeySet, verifyEnvelope under the tag’s key set and checkPayload on every declared system accept it (record §2.3 "Writers")', async () => {
    const s = signScenario('sign')
    const run = await withKey(encryptedPem(TEST_KEYS[1].privateKey), (key) => runSigner(releaseOptions(s, key)))
    expect(run.refusal).toBeNull()
    const bytes = readFileSync(s.envelope)
    expect(run.result?.bytes.equals(bytes)).toBe(true)
    // The writer form: UTF-8 without a byte-order mark, the three fields in order, standard base64 with padding.
    expect(bytes[0]).toBe(0x7b)
    expect(() => new TextDecoder('utf-8', { fatal: true }).decode(bytes)).not.toThrow()
    const text = bytes.toString('utf8')
    expect(text).toMatch(/^\{"payloadType":"application\/vnd\.hilbertraum\.release\+json","payload":"[A-Za-z0-9+/]+={0,2}","signatures":\[\{"keyid":"[0-9a-f]{64}","sig":"[A-Za-z0-9+/]{86}=="\}\]\}$/)
    const written = JSON.parse(text) as { payload: string; signatures: SignatureEntry[] }
    expect(written.payload.length % 4).toBe(0)
    expect(written.payload.endsWith('==')).toBe(true) // the golden's 1,927 bytes need two padding characters
    expect(Buffer.from(written.payload, 'base64').equals(goldenBytes())).toBe(true)
    // keyid: the id of parseKeySet's entry for the key, the second of the tag's three (Δ-79 row 24 (1); CF-46).
    const tag = bundleCheck.readKeysFile(readFileSync(join(s.checkout, ...KEYS_JSON_PATH)))
    expect(tag.valid && tag.keys.length).toBe(3)
    if (!tag.valid) return
    expect(written.signatures.map((entry) => entry.keyid)).toEqual([tag.keys[1].id])
    expect(run.result?.keyid).toBe(tag.keys[1].id)
    // Release 1's reader: verifyEnvelope under the tag's key set (its .keys), the payload CI's bytes; the signature is
    // the second key's alone; checkPayload accepts on every declared system.
    const verified = envelope.verifyEnvelope(bytes, tag.keys, '1.0.0')
    expect(verified.verified).toBe(true)
    if (!verified.verified) return
    expect(verified.payload.equals(goldenBytes())).toBe(true)
    expect(envelope.verifyEnvelope(bytes, [tag.keys[1]], '1.0.0').verified).toBe(true)
    expect(envelope.verifyEnvelope(bytes, [tag.keys[0], tag.keys[2]], '1.0.0')).toMatchObject({ verified: false, refusal: { code: 'UPD-UNKNOWN-SIGNER' } })
    for (const running of ['1.0.0', '1.1.0']) {
      const inputs = duties.payloadInputsFor(goldenPayload(), running)
      expect(inputs.map((input) => input.os)).toEqual(['win32', 'darwin', 'linux'])
      for (const input of inputs) expect(payloadModule.checkPayload(verified, input).accepted, `${input.os} ${running}`).toBe(true)
    }
    // What the owner saw and was asked: the version, the channel and min_upgrade_from, then the typed version, then the passphrase.
    expect(run.lines).toContain('sign-release: version 1.2.0, channel stable, min_upgrade_from 1.0.0')
    expect(run.asked).toEqual({ confirm: 1, passphrase: 1 })
    expect(run.prompts[0]).toMatch(/type the version 1\.2\.0/)
  })

  it('finds its key in the tag’s keys.json by the public half’s SPKI bytes and writes that entry’s id; a key whose public half is not there is refused (Δ-79 row 24 (1))', async () => {
    const s = signScenario('sign-spki')
    const ids = tagKeys().map((k) => k.id)
    for (const index of [0, 2]) {
      const run = await withKey(encryptedPem(TEST_KEYS[index].privateKey), (key) => runSigner(releaseOptions(withCi(s, goldenBytes()), key)))
      expect(run.refusal, String(index)).toBeNull()
      expect((JSON.parse(run.result!.bytes.toString('utf8')) as { signatures: SignatureEntry[] }).signatures.map((e) => e.keyid)).toEqual([ids[index]])
    }
    const outside = withCi(s, goldenBytes())
    const run = await withKey(encryptedPem(OUTSIDE_KEY.privateKey), (key) => runSigner(releaseOptions(outside, key)))
    expectRefused(run, outside.envelope, `the key's public half ${OUTSIDE_KEY.spki.toString('base64')} is not in the tag's keys.json (3 keys): it signs nothing for this release`, { confirm: 1, passphrase: 1 })
  })

  it.each([
    ['holds no key (an empty key set)', Buffer.from(`${JSON.stringify({ key_set: MARKER }, null, 2)}\n`), /^the tag's keys\.json .+ holds no key \(an empty key set\): the key ceremony comes first$/],
    ['starts with a byte-order mark', Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(keysJsonText(TEST_KEYS.map((k) => k.spki)))]), /^the tag's keys\.json .+ does not read \(not-json-object\)$/],
    ['holds a weak key', Buffer.from(keysJsonText([Buffer.concat([Buffer.from('302a300506032b6570032100', 'hex'), Buffer.alloc(32)])])), /^the tag's keys\.json .+ does not read \(weak-key\)$/],
    // Read from git at the tag (T5.2 ruling F1): a path the tag's tree does not hold is git's refusal.
    ['is missing', undefined, /^the tag's keys\.json .+ cannot be read from the checkout \(git exit 128\)$/]
  ] as Array<[string, Buffer | undefined, RegExp]>)('refuses a tag whose keys.json %s, before anything is asked (record §2.7 "The file readers")', async (_label, keysJson, why) => {
    const s = signScenario('sign-keyset', { keys: keysJson })
    const run = await withKey(encryptedPem(TEST_KEYS[0].privateKey), (key) => runSigner(releaseOptions(s, key)))
    expectRefused(run, s.envelope, why)
  })

  /** A key-file row: its label, the PEM, the owner's answers, the refusal and what was asked. */
  type KeyFileCase = [string, () => string, { passphrase?: string; typed?: string }, RegExp, { confirm: number; passphrase: number }]
  /** The refusal of a key file whose encryption breaks the rule of record §2.2, for the reason `why`. */
  const keyFileFault = (why: string): RegExp =>
    new RegExp(`^the key file .+ is not encrypted as a signing key file must be \\(PBES2, PBKDF2 with HMAC-SHA-256, -384 or -512 and 2048 to 2147483647 iterations, AES-256\\): ${why.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`)
  it.each([
    ['an unencrypted PKCS#8 PEM, refused before anything is asked', () => String(TEST_KEYS[0].privateKey.export({ type: 'pkcs8', format: 'pem' })), {}, /^the key file .+ is no encrypted PKCS#8 PEM/, { confirm: 0, passphrase: 0 }],
    ['a file that is no PEM at all', () => 'not a key\n', {}, /^the key file .+ is no encrypted PKCS#8 PEM/, { confirm: 0, passphrase: 0 }],
    // T5.2 review R16: text after the END line is no PEM of the form.
    ['an encrypted PEM with text after its END line, refused before anything is asked', () => `${encryptedPem(TEST_KEYS[0].privateKey)}more text\n`, {}, /^the key file .+ is no encrypted PKCS#8 PEM/, { confirm: 0, passphrase: 0 }],
    // T5.2 review m-2, ruling F3, re-check N-2, N-6 (record §2.2): PBES2 with AES-256 and PBKDF2 with HMAC-SHA-256 or
    // stronger, its count from 2,048 to 2,147,483,647, read from the file before anything is asked; never an empty
    // passphrase.
    ['a key file whose PBKDF2 runs 1 iteration (built by hand, AES-256-CBC)', () => pbes2Pem(TEST_KEYS[0].privateKey, 1), {}, keyFileFault('PBKDF2 runs 1 iteration'), { confirm: 0, passphrase: 0 }],
    ['a key file whose PBKDF2 runs 2,047 iterations (built by hand, AES-256-CBC)', () => pbes2Pem(TEST_KEYS[0].privateKey, 2047), {}, /: PBKDF2 runs 2047 iterations$/, { confirm: 0, passphrase: 0 }],
    // T5.2 re-check N-2, N-7: the count is a positive INTEGER of at most 4 bytes (OpenSSL on a 64-bit Linux reads the low
    // 32 bits of a longer one: 2^32 + 1 as one iteration).
    ...([
      ['negative (0x80 0x00)', [0x80, 0x00], 2048],
      ['an empty INTEGER', [], 2048],
      ['2,147,483,648 (5 bytes)', [0x00, 0x80, 0x00, 0x00, 0x00], 2048],
      ['2^32 + 1 (5 bytes), the file encrypted at 1 iteration', [0x01, 0x00, 0x00, 0x00, 0x01], 1]
    ] as Array<[string, number[], number]>).map(([label, bytes, iterations]): KeyFileCase => [
      `a key file whose PBKDF2 count is ${label} (built by hand)`,
      () => pbes2Pem(TEST_KEYS[0].privateKey, iterations, PASSPHRASE, { countBytes: Buffer.from(bytes) }),
      {},
      keyFileFault('its PBKDF2 iteration count is no positive INTEGER of at most 4 bytes'),
      { confirm: 0, passphrase: 0 }
    ]),
    // The most a count may be: its form passes (the confirmation is asked; the file is never decrypted here).
    ['a key file whose PBKDF2 count is 2,147,483,647 (4 bytes, the most): its form passes, the typed confirmation is asked', () => pbes2Pem(TEST_KEYS[0].privateKey, 2048, PASSPHRASE, { countBytes: Buffer.from([0x7f, 0xff, 0xff, 0xff]) }), { typed: 'no' }, /^not confirmed: the text typed is not the version 1\.2\.0$/, { confirm: 1, passphrase: 0 }],
    // T5.2 re-check N-6: the PRF is HMAC-SHA-256, -384 or -512; each file below decrypts with the passphrase.
    ['a key file whose PBKDF2 PRF is HMAC-SHA1 (built by hand)', () => pbes2Pem(TEST_KEYS[0].privateKey, 2048, PASSPHRASE, { prf: 'sha1' }), {}, keyFileFault('its PBKDF2 PRF is 1.2.840.113549.2.7, not HMAC-SHA-256, -384 or -512'), { confirm: 0, passphrase: 0 }],
    ['a key file whose PBKDF2 PRF is HMAC-MD5 (built by hand)', () => pbes2Pem(TEST_KEYS[0].privateKey, 2048, PASSPHRASE, { prf: 'md5' }), {}, keyFileFault('its PBKDF2 PRF is 1.2.840.113549.2.6, not HMAC-SHA-256, -384 or -512'), { confirm: 0, passphrase: 0 }],
    ['a key file whose PBKDF2 names no PRF, which means HMAC-SHA1 (built by hand)', () => pbes2Pem(TEST_KEYS[0].privateKey, 2048, PASSPHRASE, { prf: null }), {}, keyFileFault('its PBKDF2 PRF is absent (HMAC-SHA-1), not HMAC-SHA-256, -384 or -512'), { confirm: 0, passphrase: 0 }],
    // T5.2 re-check N-7 (the orchestrator's ruling Q2): scrypt is no PBKDF2.
    ['a key file whose key derivation is scrypt (built by hand)', () => pbes2Pem(TEST_KEYS[0].privateKey, 2048, PASSPHRASE, { scrypt: true }), {}, keyFileFault('its key derivation is 1.3.6.1.4.1.11591.4.11, not PBKDF2'), { confirm: 0, passphrase: 0 }],
    ['a key file encrypted with AES-128-CBC (Node’s own export)', () => encryptedPem(TEST_KEYS[0].privateKey, PASSPHRASE, 'aes-128-cbc'), {}, keyFileFault('its cipher is 2.16.840.1.101.3.4.1.2, not AES-256 (CBC or GCM)'), { confirm: 0, passphrase: 0 }],
    ['a key file encrypted with DES-EDE3-CBC (Node’s own export)', () => encryptedPem(TEST_KEYS[0].privateKey, PASSPHRASE, 'des-ede3-cbc'), {}, /: its cipher is 1\.2\.840\.113549\.3\.7, not AES-256 \(CBC or GCM\)$/, { confirm: 0, passphrase: 0 }],
    ['an empty passphrase, before the key is decrypted (a key file encrypted under it)', () => encryptedPem(TEST_KEYS[0].privateKey, ''), { passphrase: '' }, /^the passphrase is empty: a signing key file is never decrypted without one$/, { confirm: 1, passphrase: 1 }],
    ['a passphrase that does not decrypt it', () => encryptedPem(TEST_KEYS[0].privateKey), { passphrase: 'not the passphrase' }, /^the key file does not decrypt with the passphrase given \(ERR_[A-Z0-9_]+\)$/, { confirm: 1, passphrase: 1 }],
    [
      'an encrypted key that is no Ed25519 key (P-256)',
      () => String(generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ type: 'pkcs8', format: 'pem', cipher: 'aes-256-cbc', passphrase: PASSPHRASE })),
      {},
      /^the key is no Ed25519 key \(ec\)$/,
      { confirm: 1, passphrase: 1 }
    ]
  ] as KeyFileCase[])('refuses %s (the key: an encrypted PKCS#8 PEM read through node:crypto)', async (_label, pem, answers, why, asked) => {
    const s = withCi(shared(), goldenBytes())
    const run = await withKey(pem(), (key) => runSigner(releaseOptions(s, key), answers))
    expectRefused(run, s.envelope, why, asked)
    expect(run.refusal).not.toContain(PASSPHRASE)
    expect(run.refusal).not.toContain('not the passphrase')
  })

  it('signs with a key file at the floor: PBKDF2 of exactly 2,048 iterations built by hand as the rows above, and Node’s own export; and with HMAC-SHA-384 and -512 as the PRF (T5.2 ruling F3; re-check N-6)', async () => {
    for (const [label, pem] of [
      ['by hand', pbes2Pem(TEST_KEYS[0].privateKey, 2048)],
      ['Node’s export', encryptedPem(TEST_KEYS[0].privateKey)],
      ['HMAC-SHA-384, by hand', pbes2Pem(TEST_KEYS[0].privateKey, 2048, PASSPHRASE, { prf: 'sha384' })],
      ['HMAC-SHA-512, by hand', pbes2Pem(TEST_KEYS[0].privateKey, 2048, PASSPHRASE, { prf: 'sha512' })]
    ]) {
      const s = withCi(shared(), goldenBytes())
      const run = await withKey(pem, (key) => runSigner(releaseOptions(s, key)))
      expect(run.refusal, label).toBeNull()
      expect(envelope.verifyEnvelope(readFileSync(s.envelope), tagKeys(), '1.0.0').verified, label).toBe(true)
    }
  })

  it.each([
    ['the golden payload', () => withCi(shared(), goldenBytes()), ['sign-release: requires win32 10.0.19045, darwin 13.0, linux 2.31', 'sign-release: engine_min llama_cpp b12110, whisper_cpp v1.8.6, kiwix_tools 3.8.1', 'sign-release: summary codes en, de; the en summary: "A test update. It installs nothing."']],
    [
      'a payload without requires and summary',
      () => {
        const inputs = goldenInputs()
        delete inputs.requires
        delete inputs.summary
        const made = signScenario('sign-display-bare', { inputs })
        return withCi(made, written(made))
      },
      ['sign-release: requires none', 'sign-release: engine_min llama_cpp b12110, whisper_cpp v1.8.6, kiwix_tools 3.8.1', 'sign-release: summary none']
    ]
  ] as Array<[string, () => SignScenario, string[]]>)('prints requires, engine_min, the en summary and the summary codes before the typed confirmation: %s (T5.2 review m-4; ruling F5)', async (_label, make, shown) => {
    const s = make()
    const run = await withKey(encryptedPem(TEST_KEYS[0].privateKey), (key) => runSigner(releaseOptions(s, key)))
    expect(run.refusal).toBeNull()
    const confirm = run.events.indexOf('(confirm)')
    for (const line of shown) {
      expect(run.events.indexOf(line), line).toBeGreaterThanOrEqual(0)
      expect(run.events.indexOf(line), line).toBeLessThan(confirm)
    }
  })

  it.each(['', '1.2', '1.2.0 ', ' 1.2.0', 'v1.2.0', 'yes'])('waits for the typed version: %j is no confirmation, and the passphrase is never asked', async (typed) => {
    const s = withCi(shared(), goldenBytes())
    const run = await withKey(encryptedPem(TEST_KEYS[0].privateKey), (key) => runSigner(releaseOptions(s, key), { typed }))
    expectRefused(run, s.envelope, `not confirmed: the text typed is not the version 1.2.0`, { confirm: 1, passphrase: 0 })
  })

  const FORM = "the bytes' form (key order, spacing or a key's escapes; every field's text is the rebuild's)"
  it.each([
    ['format written as 1.0 (the same value)', goldenEdited('"format":1,', '"format":1.0,'), 'format'],
    ['product spelled with an escape (the same value)', goldenEdited('"product":"hilbertraum"', '"product":"hilbertr\\u0061um"'), 'product'],
    ['kind spelled with an escape', goldenEdited('"kind":"release"', '"kind":"r\\u0065lease"'), 'kind'],
    ['channel spelled with an escape (the writer duty sees stable)', goldenEdited('"channel":"stable"', '"channel":"st\\u0061ble"'), 'channel'],
    ['another version', goldenEdited('"version":"1.2.0"', '"version":"1.2.1"'), 'version'],
    ['issued a second later', goldenEdited('09:30:00Z', '09:30:01Z'), 'issued'],
    ['another min_upgrade_from', goldenEdited('"min_upgrade_from":"1.0.0"', '"min_upgrade_from":"1.1.0"'), 'min_upgrade_from'],
    ['no min_upgrade_from', goldenEdited('"min_upgrade_from":"1.0.0",', ''), "min_upgrade_from (absent from CI's payload)"],
    ['another win32 floor', goldenEdited('"win32":"10.0.19045"', '"win32":"10.0.19044"'), 'requires.win32'],
    ['another de summary', goldenEdited('Ein Prüf-Update.', 'Ein Prüf-Update!'), 'summary.de'],
    ['an engine pin spelled with an escape (the engine check sees the tag’s pin)', goldenEdited('"llama_cpp":"b13000"', '"llama_cpp":"b1300\\u0030"'), 'engines.llama_cpp'],
    ['another engine_min', goldenEdited('"whisper_cpp":"v1.8.6"', '"whisper_cpp":"v1.8.5"'), 'engine_min.whisper_cpp'],
    ['another role', goldenEdited('"role":"doc"', '"role":"readme"'), 'files[read-me-first.txt].role'],
    ['another install_as', goldenEdited('"install_as":"Start HilbertRaum.cmd"', '"install_as":"Start HilbertRaum now.cmd"'), 'files[start-hilbertraum.cmd].install_as'],
    ['another group', goldenEdited('"group":"posix"', '"group":"unix"'), 'files[apply.sh].group'],
    ['a tenth member', goldenEdited(']}', `,{"name":"extra.txt","size":1,"sha256":"${'0'.repeat(64)}","role":"doc"}]}`), "files (CI's payload has 10 entries, the rebuild 9)"],
    ['a field the rebuild has not', goldenEdited('"format":1,', '"format":1,"note":"x",'), 'note (not in the rebuild)'],
    ['the keys in another order', goldenEdited('"format":1,"product":"hilbertraum",', '"product":"hilbertraum","format":1,'), FORM],
    ['a line feed at the end', Buffer.concat([goldenBytes(), Buffer.from('\n')]), FORM],
    ['a key spelled with an escape', goldenEdited('"format":1,', '"\\u0066ormat":1,'), FORM],
    ['a space after a colon', goldenEdited('"kind":"release"', '"kind": "release"'), FORM]
  ] as Array<[string, Buffer, string]>)('refuses a CI payload that is not the rebuild byte for byte, naming the first differing field: %s', async (_label, ci, path) => {
    const s = withCi(shared(), ci)
    const run = await withKey(encryptedPem(TEST_KEYS[0].privateKey), (key) => runSigner(releaseOptions(s, key)))
    expectRefused(run, s.envelope, `the payload rebuilt from the tested files and the tag checkout differs from CI's payload: the first difference is at ${path}`)
  })

  /** Flips one bit of the first byte of `file` (its size unchanged). */
  const flip = (file: string): void => {
    const bytes = readFileSync(file)
    bytes[0] ^= 0x01
    writeFileSync(file, bytes)
  }
  it.each([
    ['HilbertRaum-1.2.0-portable.exe', 'artifacts'],
    ['HilbertRaum-1.2.0-mac-arm64.app.zip', 'artifacts'],
    ['HilbertRaum-1.2.0.AppImage', 'artifacts'],
    ['apply.cmd', 'apply'],
    ['apply.sh', 'apply'],
    ['start-hilbertraum.cmd', 'launchers'],
    ['start-hilbertraum.command', 'launchers'],
    ['start-hilbertraum.sh', 'launchers'],
    ['read-me-first.txt', 'launchers']
  ] as Array<[string, 'artifacts' | 'apply' | 'launchers']>)('refuses when a tested file is not the one CI hashed: %s, one bit changed (files[].sha256)', async (name, from) => {
    const s = signScenario(`sign-member-${from}`)
    let tested: SignScenario = s
    if (from === 'launchers') {
      // The tag checkout at another commit (the same committer date): the start file changed after CI built.
      const rootName = LAUNCHERS.find(([fixture]) => fixture === name)![1]
      flip(join(s.checkout, 'launchers', rootName))
      s.git('commit', '-q', '-am', 'a start file changed after CI built')
      s.git('tag', '-f', 'v1.2.0') // the release's tag names that commit (T5.2 ruling F1: HEAD is the tag's commit)
    } else {
      // The smoke-tested copies, one of them not the file CI hashed.
      const dir = join(s.root, `tested-${from}`)
      cpSync(from === 'artifacts' ? s.artifacts : s.apply, dir, { recursive: true })
      flip(join(dir, name))
      tested = from === 'artifacts' ? { ...s, artifacts: dir } : { ...s, apply: dir }
    }
    const run = await withKey(encryptedPem(TEST_KEYS[0].privateKey), (key) => runSigner(releaseOptions(tested, key)))
    expectRefused(run, s.envelope, `the payload rebuilt from the tested files and the tag checkout differs from CI's payload: the first difference is at files[${name}].sha256`)
  })

  it.each([
    ['a pin that is not the tag’s', () => withCi(shared(), goldenEdited('"llama_cpp":"b13000"', '"llama_cpp":"b13001"')), "the payload's engines.llama_cpp b13001 is not the tag's runtime-sources.yaml llama_cpp version b13000"],
    [
      'a family the tag’s yaml pins, left out',
      () => withCi(shared(), Buffer.from(goldenBytes().toString('utf8').replace(',"kiwix_tools":"3.9.0"}', '}').replace(',"kiwix_tools":"3.8.1"}', '}'), 'utf8')),
      "the payload's engines lacks kiwix_tools, which the tag's runtime-sources.yaml pins at 3.9.0"
    ],
    [
      'a family the tag’s yaml does not declare',
      () => {
        const yaml = readFileSync(join(GOLDEN, 'runtime-sources.yaml'), 'utf8')
        return signScenario('sign-no-kiwix', { yaml: yaml.slice(0, yaml.indexOf('kiwix_tools:')) + yaml.slice(yaml.indexOf('ocr:')) })
      },
      "the payload's engines names kiwix_tools, which the tag's runtime-sources.yaml does not declare"
    ]
  ] as Array<[string, () => SignScenario, string]>)('checks the engine entries against the tag’s runtime-sources.yaml before the rebuild: refuses %s (Δ-79 row 28; record §2.4 `engines`)', async (_label, make, why) => {
    const s = make()
    const run = await withKey(encryptedPem(TEST_KEYS[0].privateKey), (key) => runSigner(releaseOptions(s, key)))
    expectRefused(run, s.envelope, why)
  })

  it('refuses the three versions of negative/vectors-edges.json as CI’s payload, each with its own duty, before the rebuild (CF-52)', async () => {
    const edges = vectorFile<Vector>('negative', 'vectors-edges.json').filter((v) => v.id.startsWith('edge-writer-duty-'))
    const duty: Record<string, string> = {
      'edge-writer-duty-build-metadata-accepted': 'version-build-metadata',
      'edge-writer-duty-pre-release-case-accepted': 'version-case-twin',
      'edge-writer-duty-60-digit-major-accepted': 'version-long-number'
    }
    expect(edges.map((v) => v.id).sort()).toEqual(Object.keys(duty).sort())
    // The running versions of the vectors are release tags of the tag clone (the case-only twin is looked for among them).
    const runnings = [...new Set(edges.map((v) => (v.host as { runningVersion: string }).runningVersion))]
    const s = signScenario('sign-cf52', { tags: runnings.map((r) => `v${r}`) })
    await withKey(encryptedPem(TEST_KEYS[0].privateKey), async (key) => {
      for (const v of edges) {
        const payload = Buffer.from((JSON.parse(envelopeBytes(v.envelope!).toString('utf8')) as { payload: string }).payload, 'base64')
        const one = withCi(s, payload)
        const run = await runSigner(releaseOptions(one, key))
        expectRefused(run, one.envelope, new RegExp(`^CI's payload breaks a writer duty: ${duty[v.id]}: `))
      }
    })
  })

  it.each([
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
  ] as Array<[string, Buffer, string]>)('refuses, through writer-duties.mjs and before the rebuild, a CI payload with %s (Δ-79 rows 10, 11; the record wins)', async (_label, ci, code) => {
    const s = withCi(shared(), ci)
    const run = await withKey(encryptedPem(TEST_KEYS[0].privateKey), (key) => runSigner(releaseOptions(s, key)))
    expectRefused(run, s.envelope, new RegExp(`^CI's payload breaks a writer duty: ${code}: `))
  })

  it.each(['2.34', '2'])('signs a Linux floor %j: the floor grammar and the writer duty hold it (Δ-39)', async (linux) => {
    const inputs = goldenInputs()
    const s = signScenario('sign-floor', { inputs: { ...inputs, requires: { ...(inputs.requires as object), linux } } }, goldenEdited('"linux":"2.31"', `"linux":"${linux}"`))
    const run = await withKey(encryptedPem(TEST_KEYS[0].privateKey), (key) => runSigner(releaseOptions(s, key)))
    expect(run.refusal).toBeNull()
    const verified = envelope.verifyEnvelope(readFileSync(s.envelope), tagKeys(), '1.0.0')
    expect(verified.verified && JSON.parse(verified.payload.toString('utf8')).requires.linux).toBe(linux)
  })

  it.each([
    ['each supported tag of the line accepted', ['1.0.0', '1.1.0'], null],
    ['a supported tag below min_upgrade_from', ['0.9.0'], "release 1's reader refuses the payload on win32 running 0.9.0 (UPD-NEEDS-IN-BETWEEN)"],
    ['a supported tag that is the release itself', ['1.2.0'], "release 1's reader refuses the payload on win32 running 1.2.0 (UPD-SAME-OR-OLDER)"],
    ['a running version that is no SemVer', ['1.x'], '--running "1.x" is no SemVer 2.0.0 version']
  ] as Array<[string, string[], string | null]>)('runs checkPayload per declared system with each supported tag as the running version: %s (Δ-79 row 24 (2))', async (_label, running, why) => {
    const s = withCi(shared(), goldenBytes())
    const run = await withKey(encryptedPem(TEST_KEYS[0].privateKey), (key) => runSigner(releaseOptions(s, key, { running })))
    if (why !== null) {
      expectRefused(run, s.envelope, why)
      return
    }
    expect(run.refusal).toBeNull()
    expect(run.lines).toContain("sign-release: release 1's reader accepts the payload on win32, darwin, linux running 1.0.0, 1.1.0")
  })

  // 0.0.0-KEYPROOF.1: the refusal folds A-Z first (T5.2 review R12).
  it.each(['0.0.0-keyproof.1', '0.0.0-KEYPROOF.1'])('refuses a release payload whose version is a key proof’s (%s): that version is signed in the key-proof mode only (record §2.8)', async (version) => {
    const inputs = goldenInputs()
    delete inputs.min_upgrade_from
    const made = scenario('sign-keyproof-version', { version, inputs, keys: TEST_KEYS.map((k) => k.spki) })
    const ci = written(made)
    const s: SignScenario = { ...made, ci: made.out, envelope: join(made.root, 'envelope.dsse.json') }
    const run = await withKey(encryptedPem(TEST_KEYS[0].privateKey), (key) => runSigner(releaseOptions(s, key)))
    expect(ci.length).toBeGreaterThan(0)
    expectRefused(run, s.envelope, `the version ${version} is a key proof's: it is signed in the key-proof mode (--key-proof) only`)
  })
})

// ---- the release's own tag: HEAD its commit, its keys.json read from git at it (T5.2 review M-1; ruling F1; record
// §9.3 step 2), git's environment and replace refs (review R10, R20), and the files the signer reads and writes (R01-R04)

/** A new commit after HEAD whose keys.json holds `spkis`, with the same committer second (the payload does not hold
 *  keys.json, so the rebuild stays CI's); its id. */
function commitKeys(s: Scenario, spkis: readonly Buffer[], message: string): string {
  writeFileSync(join(s.checkout, ...KEYS_JSON_PATH), keysJsonText(spkis))
  s.git('commit', '-q', '-am', message)
  return s.git('rev-parse', 'HEAD').trim()
}

/** Whether this box lets a test make a symbolic link to a file (Windows without that privilege answers EPERM). */
const fileLinks = ((): boolean => {
  const dir = tempRoot('release-tooling-links')
  try {
    writeFileSync(join(dir, 'target'), '')
    symlinkSync(join(dir, 'target'), join(dir, 'link'), 'file')
    return true
  } catch {
    return false
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})()

describeTools('sign-release signs at the release tag’s commit, under the key set git holds at that tag (T5.2 review M-1; ruling F1)', () => {
  it('refuses a checkout whose HEAD is not the commit of the release’s tag v<version>: a commit after the tag with the same committer second, and no tag at all', async () => {
    const s = signScenario('sign-head-after-tag')
    const tagged = s.git('rev-parse', 'HEAD').trim()
    const head = commitKeys(s, [OUTSIDE_KEY.spki], 'another key set, the same committer second')
    expect(s.git('log', '-1', '--format=%cI', head)).toBe(s.git('log', '-1', '--format=%cI', tagged))
    for (const pair of [OUTSIDE_KEY, TEST_KEYS[0]]) {
      const one = withCi(s, goldenBytes())
      const run = await withKey(encryptedPem(pair.privateKey), (key) => runSigner(releaseOptions(one, key)))
      expectRefused(run, one.envelope, `the checkout's HEAD ${head} is not the commit ${tagged} of the release's tag v1.2.0: check out the tag`)
    }
    s.git('tag', '-d', 'v1.2.0')
    const untagged = withCi(s, goldenBytes())
    const run = await withKey(encryptedPem(OUTSIDE_KEY.privateKey), (key) => runSigner(releaseOptions(untagged, key)))
    expectRefused(run, untagged.envelope, "the checkout holds no release tag v1.2.0: sign in a clone of the release's tag")
  })

  // T5.2 fix round 1, S1 (record §9.3 step 2): a checkout in which git hides a change is refused before anything is
  // asked, for either key (before fix round 2 the key set was read from git and the start files from the working tree).
  it.each(['--skip-worktree', '--assume-unchanged'])('refuses a checkout with a %s entry, which git status does not show: a keys.json changed under it gives neither key anything to sign (T5.2 fix round 1, S1)', async (bit) => {
    const s = signScenario('sign-hidden-keys')
    s.git('update-index', bit, KEYS_JSON_PATH.join('/'))
    writeFileSync(join(s.checkout, ...KEYS_JSON_PATH), keysJsonText([OUTSIDE_KEY.spki]))
    expect(s.git('status', '--porcelain', '--untracked-files=no')).toBe('')
    for (const pair of [OUTSIDE_KEY, TEST_KEYS[0]]) {
      const one = withCi(s, goldenBytes())
      const run = await withKey(encryptedPem(pair.privateKey), (key) => runSigner(releaseOptions(one, key)))
      expectRefused(run, one.envelope, `the checkout ${s.checkout} holds an assume-unchanged or skip-worktree entry (git ls-files -v), which hides a change from git: use a fresh clone`)
    }
  })

  it('runs git without the caller’s GIT_DIR, GIT_WORK_TREE and GIT_INDEX_FILE: another repository named there never answers (T5.2 review R10)', async () => {
    const other = signScenario('sign-git-env-other', { keys: [OUTSIDE_KEY.spki] })
    const s = signScenario('sign-git-env')
    try {
      vi.stubEnv('GIT_DIR', join(other.checkout, '.git'))
      vi.stubEnv('GIT_WORK_TREE', other.checkout)
      vi.stubEnv('GIT_INDEX_FILE', join(other.checkout, '.git', 'index'))
      const run = await withKey(encryptedPem(TEST_KEYS[0].privateKey), (key) => runSigner(releaseOptions(s, key)))
      expect(run.refusal).toBeNull()
      expect(envelope.verifyEnvelope(readFileSync(s.envelope), tagKeys(), '1.0.0').verified).toBe(true)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('reads the key set with git’s --no-replace-objects: a replace ref in the clone never changes it (T5.2 review R20)', async () => {
    const s = signScenario('sign-replace')
    const tagged = s.git('rev-parse', 'HEAD').trim()
    s.git('checkout', '-q', '-b', 'replacement')
    const replacement = commitKeys(s, [OUTSIDE_KEY.spki], 'a replacement with another key set')
    s.git('checkout', '-q', '-')
    s.git('replace', tagged, replacement)
    // Without --no-replace-objects git reads the replacement's keys.json at the tag.
    expect(s.git('cat-file', 'blob', `refs/tags/v1.2.0^{commit}:${KEYS_JSON_PATH.join('/')}`)).toBe(keysJsonText([OUTSIDE_KEY.spki]))
    const outside = withCi(s, goldenBytes())
    const refusedRun = await withKey(encryptedPem(OUTSIDE_KEY.privateKey), (key) => runSigner(releaseOptions(outside, key)))
    expectRefused(refusedRun, outside.envelope, `the key's public half ${OUTSIDE_KEY.spki.toString('base64')} is not in the tag's keys.json (3 keys): it signs nothing for this release`, { confirm: 1, passphrase: 1 })
    const own = withCi(s, goldenBytes())
    const run = await withKey(encryptedPem(TEST_KEYS[0].privateKey), (key) => runSigner(releaseOptions(own, key)))
    expect(run.refusal).toBeNull()
  })

  it('refuses an out file that exists: before anything is asked, and at the write itself, never writing over it (T5.2 review R01, R02)', async () => {
    const before = withCi(shared(), goldenBytes())
    writeFileSync(before.envelope, 'an older file\n')
    const early = await withKey(encryptedPem(TEST_KEYS[0].privateKey), (key) => runSigner(releaseOptions(before, key)))
    expect(early.result).toBeNull()
    expect(early.refusal).toBe(`the out file ${before.envelope} exists already`)
    expect(early.asked).toEqual({ confirm: 0, passphrase: 0 })
    expect(readFileSync(before.envelope, 'utf8')).toBe('an older file\n')
    // A file that appears at the out path while the owner types, after the first check: the write is a new file's (`wx`).
    const during = withCi(shared(), goldenBytes())
    const late = await withKey(encryptedPem(TEST_KEYS[0].privateKey), (key) =>
      runSigner(releaseOptions(during, key), { beforePassphrase: () => writeFileSync(during.envelope, 'written meanwhile\n') })
    )
    expect(late.result).toBeNull()
    expect(late.refusal).toBe(`the out file ${during.envelope} exists already`)
    expect(late.asked).toEqual({ confirm: 1, passphrase: 1 })
    expect(readFileSync(during.envelope, 'utf8')).toBe('written meanwhile\n')
  })

  it.each([
    ['the key file', 'key'],
    ["CI's payload", 'payload'],
    ['the envelope', 'addTo']
  ] as Array<[string, 'key' | 'payload' | 'addTo']>)('refuses a folder as %s: it reads regular files only (T5.2 review R03)', async (what, option) => {
    const s = withCi(shared(), goldenBytes())
    const folder = join(s.root, `folder-${randomBytes(6).toString('hex')}`)
    mkdirSync(folder)
    const run = await withKey(encryptedPem(TEST_KEYS[0].privateKey), (key) => runSigner(releaseOptions(s, key, { [option]: folder })))
    expectRefused(run, s.envelope, `${what} ${folder} is not a regular file`)
  })

  // Runs where the box lets a test make a file link: macOS, Linux and a Windows runner with the privilege (CI's).
  it.skipIf(!fileLinks)('refuses a symbolic link as the key file or CI’s payload, even to a regular file of the right bytes (T5.2 review R03)', async () => {
    const s = withCi(shared(), goldenBytes())
    await withKey(encryptedPem(TEST_KEYS[0].privateKey), async (key) => {
      const keyLink = join(key.dir, 'link.pem')
      symlinkSync(key.path, keyLink, 'file')
      expectRefused(await runSigner(releaseOptions(s, key, { key: keyLink })), s.envelope, `the key file ${keyLink} is not a regular file`)
      const ciLink = join(s.root, `ci-link-${randomBytes(6).toString('hex')}.json`)
      symlinkSync(s.ci, ciLink, 'file')
      expectRefused(await runSigner(releaseOptions(s, key, { payload: ciLink })), s.envelope, `CI's payload ${ciLink} is not a regular file`)
    })
  })

  it.each([
    ['a key file of 16,385 bytes', 'key', 16_385, (path: string) => `the key file ${path} is larger than 16384 bytes`],
    ['a key file of 16,384 bytes (read, then no PEM)', 'key', 16_384, (path: string) => `the key file ${path} is no encrypted PKCS#8 PEM (-----BEGIN ${ENCRYPTED_LABEL}-----): an unencrypted key is never used`],
    ['CI’s payload of 4,194,305 bytes', 'payload', 4_194_305, (path: string) => `CI's payload ${path} is larger than 4194304 bytes`],
    ['an envelope of 4,194,305 bytes', 'addTo', 4_194_305, (path: string) => `the envelope ${path} is larger than 4194304 bytes`]
  ] as Array<[string, 'key' | 'payload' | 'addTo', number, (path: string) => string]>)('caps what it reads: refuses %s before reading more (T5.2 review R04)', async (_label, option, size, why) => {
    const s = withCi(shared(), goldenBytes())
    const file = join(s.root, `sized-${randomBytes(6).toString('hex')}`)
    writeFileSync(file, Buffer.alloc(size, 0x41))
    const run = await withKey(encryptedPem(TEST_KEYS[0].privateKey), (key) => runSigner(releaseOptions(s, key, { [option]: file })))
    expectRefused(run, s.envelope, why(file))
  })
})

// ---- the second offline session (the rotation rule; record §9.3 step 2) ---------------------------------------------

describeTools('sign-release adds a signature to an existing envelope in a second offline session (T5.2)', () => {
  it('adds the second key’s signature after the first: both verify, each under its own key alone, over CI’s payload unchanged', async () => {
    const s = signScenario('sign-second')
    const first = await withKey(encryptedPem(TEST_KEYS[0].privateKey), (key) => runSigner(releaseOptions(s, key)))
    expect(first.refusal).toBeNull()
    const firstBytes = readFileSync(s.envelope)
    const out = join(s.root, 'second.dsse.json')
    const second = await withKey(encryptedPem(TEST_KEYS[2].privateKey), (key) => runSigner(releaseOptions(s, key, { addTo: s.envelope, out })))
    expect(second.refusal).toBeNull()
    expect(second.asked).toEqual({ confirm: 1, passphrase: 1 })
    expect(readFileSync(s.envelope).equals(firstBytes)).toBe(true) // the first session's file is never changed
    const bytes = readFileSync(out)
    const keys = tagKeys()
    const both = JSON.parse(bytes.toString('utf8')) as { payload: string; signatures: SignatureEntry[] }
    expect(Object.keys(both)).toEqual(['payloadType', 'payload', 'signatures'])
    expect(both.payload).toBe((JSON.parse(firstBytes.toString('utf8')) as { payload: string }).payload)
    expect(both.signatures.map((e) => e.keyid)).toEqual([keys[0].id, keys[2].id])
    expect(second.result?.signatures).toBe(2)
    // Each signature alone verifies under its own key and under no other (release 1's verifyEnvelope).
    for (const [i, entry] of both.signatures.entries()) {
      const alone = Buffer.from(`{"payloadType":"${RELEASE_PAYLOAD_TYPE}","payload":"${both.payload}","signatures":[${JSON.stringify(entry)}]}`, 'utf8')
      expect(envelope.verifyEnvelope(alone, [keys[i === 0 ? 0 : 2]], '1.0.0').verified, String(i)).toBe(true)
      expect(envelope.verifyEnvelope(alone, [keys[1]], '1.0.0').verified, String(i)).toBe(false)
    }
    const verified = envelope.verifyEnvelope(bytes, keys, '1.0.0')
    expect(verified.verified && verified.payload.equals(goldenBytes())).toBe(true)
  })

  const firstEnvelope = (): string => handEnvelope(goldenBytes(), [TEST_KEYS[0]]).toString('utf8')
  const firstSig = (): string => /"sig":"([^"]+)"/.exec(firstEnvelope())![1]
  it.each([
    ['a signature of the key that signed it already', () => Buffer.from(firstEnvelope()), 0, /^the envelope already carries a signature of key [0-9a-f]{64}$/, { confirm: 1, passphrase: 1 }],
    [
      'an envelope over another payload',
      () => handEnvelope(payloadWith((p) => ((p.summary as Record<string, string>).en = 'Another text.')), [TEST_KEYS[0]]),
      2,
      /^the envelope's payload is not CI's payload byte for byte: the first difference is at summary\.en$/,
      { confirm: 0, passphrase: 0 }
    ],
    [
      'a signature that does not verify over the payload',
      () => Buffer.from(firstEnvelope().replace(firstSig(), (firstSig()[0] === 'A' ? 'B' : 'A') + firstSig().slice(1))),
      2,
      /^the envelope's signature 1 \(key [0-9a-f]{64}\) does not verify over this payload$/,
      { confirm: 0, passphrase: 0 }
    ],
    ['a signature by a key the tag’s keys.json does not hold', () => handEnvelope(goldenBytes(), [OUTSIDE_KEY]), 2, /^the envelope's signature 1 names the key [0-9a-f]{64}, which the tag's keys\.json does not hold$/, { confirm: 0, passphrase: 0 }],
    ['a payload without its base64 padding', () => Buffer.from(firstEnvelope().replace('==","signatures"', '","signatures"')), 2, /is not in the writer form: payload is no standard base64 with padding$/, { confirm: 0, passphrase: 0 }],
    ['a field beside the three', () => Buffer.from(firstEnvelope().replace('{"payloadType"', '{"note":"x","payloadType"')), 2, /is not in the writer form: its fields are not exactly payloadType, payload and signatures, in that order$/, { confirm: 0, passphrase: 0 }],
    ['another payloadType', () => Buffer.from(firstEnvelope().replace(RELEASE_PAYLOAD_TYPE, `${RELEASE_PAYLOAD_TYPE};v=2`)), 2, /is not in the writer form: payloadType is not application\/vnd\.hilbertraum\.release\+json$/, { confirm: 0, passphrase: 0 }],
    ['a byte-order mark', () => Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(firstEnvelope())]), 2, /is not in the writer form: byte-order-mark: /, { confirm: 0, passphrase: 0 }]
  ] as Array<[string, () => Buffer, number, RegExp, { confirm: number; passphrase: number }]>)('refuses to add a signature to %s', async (_label, make, keyIndex, why, asked) => {
    const s = withCi(shared(), goldenBytes())
    const existing = join(s.root, `existing-${randomBytes(6).toString('hex')}.dsse.json`)
    writeFileSync(existing, make())
    const before = readFileSync(existing)
    const run = await withKey(encryptedPem(TEST_KEYS[keyIndex].privateKey), (key) => runSigner(releaseOptions(s, key, { addTo: existing })))
    expectRefused(run, s.envelope, why, asked)
    expect(readFileSync(existing).equals(before)).toBe(true)
  })
})

// ---- --keys-of: a key that only an older release tag's keys.json holds (the custody rule; the orchestrator's T5.2
// ruling Q1, 2026-11-28) -------------------------------------------------------------------------------------------------

/** A standby the release's own keys.json no longer holds, while an older tag's still does (made in memory here). */
const RETIRED_KEY = makeBundleSigner()
/** v1.1.0's key set as release 1's reader holds it: the retired standby, then TEST_KEYS[0]. */
const olderKeys = (): ReturnType<typeof keySet> => keySet([RETIRED_KEY.spki, TEST_KEYS[0].spki].map((spki) => spki.toString('base64')))
/**
 * A tag clone whose history holds the older release tags: v1.0.0 (an empty key set), v1.1.0 ({RETIRED_KEY, TEST_KEYS[0]})
 * and the tag files-1 beside it (no release tag), then the release commit, whose keys.json holds TEST_KEYS. Every commit
 * has the same committer date, so the rebuild is the golden; the working tree's keys.json is never v1.1.0's.
 */
function custodyScenario(label: string): SignScenario {
  const s = signScenario(label, { keys: Buffer.from(`${JSON.stringify({ key_set: MARKER }, null, 2)}\n`) })
  const keysJson = join(s.checkout, ...KEYS_JSON_PATH)
  s.git('tag', 'v1.0.0')
  writeFileSync(keysJson, keysJsonText([RETIRED_KEY.spki, TEST_KEYS[0].spki]))
  s.git('commit', '-q', '-am', 'the key set of 1.1.0')
  s.git('tag', 'v1.1.0')
  s.git('tag', 'files-1')
  writeFileSync(keysJson, keysJsonText(TEST_KEYS.map((k) => k.spki)))
  s.git('commit', '-q', '-am', 'the release commit')
  s.git('tag', '-f', 'v1.2.0') // the release's own tag names the release commit (T5.2 ruling F1)
  return s
}
const KEYS_OF_LINE = "sign-release: the signing key is looked up in the keys.json of tag v1.1.0 (2 keys), not the release's own (--keys-of)"

describeTools('sign-release --keys-of <tag>: the signing key looked up in an older release tag’s keys.json, read at the tag (T5.2; ruling Q1)', () => {
  it('signs with a key only an older tag’s keys.json holds when --keys-of names that tag, and refuses the key without it; keyid and read-back are that set’s', async () => {
    const s = custodyScenario('sign-keys-of')
    await withKey(encryptedPem(RETIRED_KEY.privateKey), async (key) => {
      const without = await runSigner(releaseOptions(s, key))
      expectRefused(without, s.envelope, `the key's public half ${RETIRED_KEY.spki.toString('base64')} is not in the tag's keys.json (3 keys): it signs nothing for this release`, { confirm: 1, passphrase: 1 })
      expect(without.lines).toContain("sign-release: the signing key is looked up in the tag's keys.json (3 keys)")
      const run = await runSigner(releaseOptions(s, key, { keysOf: 'v1.1.0' }))
      expect(run.refusal).toBeNull()
      // The key set is named before the typed confirmation.
      expect(run.events.indexOf(KEYS_OF_LINE)).toBeGreaterThanOrEqual(0)
      expect(run.events.indexOf(KEYS_OF_LINE)).toBeLessThan(run.events.indexOf('(confirm)'))
    })
    const bytes = readFileSync(s.envelope)
    const older = olderKeys()
    expect((JSON.parse(bytes.toString('utf8')) as { signatures: SignatureEntry[] }).signatures.map((e) => e.keyid)).toEqual([older[0].id])
    const verified = envelope.verifyEnvelope(bytes, older, '1.0.0')
    expect(verified.verified && verified.payload.equals(goldenBytes())).toBe(true)
    expect(envelope.verifyEnvelope(bytes, tagKeys(), '1.0.0')).toMatchObject({ verified: false, refusal: { code: 'UPD-UNKNOWN-SIGNER' } })
  })

  let custodyShared: SignScenario | null = null
  it.each([
    ['the release’s own tag', 'v1.2.0', 0, "--keys-of v1.2.0 is the release's own tag: its keys.json is the one used without --keys-of", { confirm: 0, passphrase: 0 }],
    ['a tag the clone does not have', 'v0.9.0', 0, '--keys-of v0.9.0 is no release tag of the checkout', { confirm: 0, passphrase: 0 }],
    ['a tag that is no release tag', 'files-1', 0, '--keys-of files-1 is no release tag (a v* tag of the checkout)', { confirm: 0, passphrase: 0 }],
    ['an older tag whose key set is empty', 'v1.0.0', 0, 'the keys.json of tag v1.0.0 holds no key (an empty key set)', { confirm: 0, passphrase: 0 }],
    [
      'with a key only the release’s own keys.json holds: the lookup is the named set’s alone',
      'v1.1.0',
      1,
      `the key's public half ${TEST_KEYS[1].spki.toString('base64')} is not in the keys.json of tag v1.1.0 (2 keys): it signs nothing for this release`,
      { confirm: 1, passphrase: 1 }
    ]
  ] as Array<[string, string, number, string, { confirm: number; passphrase: number }]>)('refuses --keys-of naming %s', async (_label, keysOf, keyIndex, why, asked) => {
    const s = withCi((custodyShared ??= custodyScenario('sign-keys-of-refusals')), goldenBytes())
    const run = await withKey(encryptedPem([RETIRED_KEY, TEST_KEYS[1]][keyIndex].privateKey), (key) => runSigner(releaseOptions(s, key, { keysOf })))
    expectRefused(run, s.envelope, why, asked)
  })

  it('adds a --keys-of signature in a second session beside the release’s own key’s, and accepts an existing signature of the named set’s key', async () => {
    const s = custodyScenario('sign-keys-of-second')
    const own = tagKeys()
    const older = olderKeys()
    // The active key signs first (its own set), the retired standby second, with --keys-of.
    await withKey(encryptedPem(TEST_KEYS[0].privateKey), (key) => runSigner(releaseOptions(s, key)))
    const second = join(s.root, 'second.dsse.json')
    const run = await withKey(encryptedPem(RETIRED_KEY.privateKey), (key) => runSigner(releaseOptions(s, key, { addTo: s.envelope, out: second, keysOf: 'v1.1.0' })))
    expect(run.refusal).toBeNull()
    const both = JSON.parse(readFileSync(second, 'utf8')) as { payload: string; signatures: SignatureEntry[] }
    expect(both.signatures.map((e) => e.keyid)).toEqual([own[0].id, older[0].id])
    for (const [i, entry] of both.signatures.entries()) {
      const alone = Buffer.from(`{"payloadType":"${RELEASE_PAYLOAD_TYPE}","payload":"${both.payload}","signatures":[${JSON.stringify(entry)}]}`, 'utf8')
      expect(envelope.verifyEnvelope(alone, [i === 0 ? own[0] : older[0]], '1.0.0').verified, String(i)).toBe(true)
    }
    expect(envelope.verifyEnvelope(readFileSync(second), own, '1.0.0').verified).toBe(true)
    expect(envelope.verifyEnvelope(readFileSync(second), older, '1.0.0').verified).toBe(true)
    // The retired standby signed first: a second session with --keys-of v1.1.0 finds its signature's key in the named set.
    const retiredFirst = join(s.root, 'retired-first.dsse.json')
    writeFileSync(retiredFirst, handEnvelope(goldenBytes(), [RETIRED_KEY]))
    const third = join(s.root, 'third.dsse.json')
    const after = await withKey(encryptedPem(TEST_KEYS[0].privateKey), (key) => runSigner(releaseOptions(s, key, { addTo: retiredFirst, out: third, keysOf: 'v1.1.0' })))
    expect(after.refusal).toBeNull()
    expect((JSON.parse(readFileSync(third, 'utf8')) as { signatures: SignatureEntry[] }).signatures.map((e) => e.keyid)).toEqual([older[0].id, older[1].id])
  })

  it('refuses, with --keys-of, an existing signature whose key neither the tag’s keys.json nor the named tag’s holds', async () => {
    const s = withCi(custodyScenario('sign-keys-of-existing'), goldenBytes())
    const existing = join(s.root, 'existing.dsse.json')
    writeFileSync(existing, handEnvelope(goldenBytes(), [OUTSIDE_KEY]))
    const run = await withKey(encryptedPem(RETIRED_KEY.privateKey), (key) => runSigner(releaseOptions(s, key, { addTo: existing, keysOf: 'v1.1.0' })))
    expectRefused(run, s.envelope, `the envelope's signature 1 names the key ${OUTSIDE_KEY.id}, which neither the tag's keys.json nor the keys.json of tag v1.1.0 holds`)
  })

  it('reads the --keys-of tag under refs/tags/ only: a ref of the same name elsewhere, which git’s short name resolves first, never answers (T5.2 review R11)', async () => {
    const s = custodyScenario('sign-keys-of-refs')
    s.git('checkout', '-q', '-b', 'elsewhere')
    const elsewhere = commitKeys(s, [OUTSIDE_KEY.spki], 'another key set under another ref')
    s.git('checkout', '-q', '-')
    s.git('update-ref', 'refs/v1.1.0', elsewhere)
    expect(s.git('rev-parse', 'v1.1.0^{commit}').trim()).toBe(elsewhere)
    const retired = withCi(s, goldenBytes())
    const run = await withKey(encryptedPem(RETIRED_KEY.privateKey), (key) => runSigner(releaseOptions(retired, key, { keysOf: 'v1.1.0' })))
    expect(run.refusal).toBeNull()
    expect(envelope.verifyEnvelope(readFileSync(retired.envelope), olderKeys(), '1.0.0').verified).toBe(true)
    const outside = withCi(s, goldenBytes())
    const refusedRun = await withKey(encryptedPem(OUTSIDE_KEY.privateKey), (key) => runSigner(releaseOptions(outside, key, { keysOf: 'v1.1.0' })))
    expectRefused(refusedRun, outside.envelope, `the key's public half ${OUTSIDE_KEY.spki.toString('base64')} is not in the keys.json of tag v1.1.0 (2 keys): it signs nothing for this release`, { confirm: 1, passphrase: 1 })
  })
})

// ---- the release tags, read with git for-each-ref (T5.2 review m-1; ruling F2) ----------------------------------------

describeTools('make-payload and sign-release read the release tags with git for-each-ref: a clone’s column.tag=always reshapes none (T5.2 review m-1; ruling F2)', () => {
  /** `git tag --list v*` in the clone prints one line holding every tag of `names` (in columns): the setting is on. */
  const inColumns = (s: Scenario, names: string[]): void => {
    const listed = s.git('tag', '--list', 'v*').trim().split('\n')
    expect(listed).toHaveLength(1)
    for (const name of names) expect(listed[0]).toContain(name)
  }

  it('make-payload: finds the case-only twin v1.2.0-RC1 of the version 1.2.0-rc1 among the tags', () => {
    const s = scenario('tags-columns', { version: '1.2.0-rc1', tags: ['v1.0.0', 'v1.2.0-RC1'] })
    s.git('config', 'column.tag', 'always')
    inColumns(s, ['v1.0.0', 'v1.2.0-RC1'])
    refused(s, /^make-payload: version-case-twin: the version 1\.2\.0-rc1 differs from the release 1\.2\.0-RC1 only in letter case; nothing written$/)
  })

  it('sign-release: finds the case-only twin among the tags and refuses CI’s payload by that writer duty', async () => {
    const made = scenario('sign-tags-columns', { version: '1.2.0-rc1', keys: TEST_KEYS.map((k) => k.spki) })
    const ci = written(made) // CI's payload, made before the twin's tag exists (CI's checkout may hold no tags)
    // The twin's tag beside the release's own: a case-insensitive file system holds the two apart only as packed refs.
    made.git('tag', 'v1.2.0-RC1')
    made.git('pack-refs', '--all')
    made.git('tag', 'v1.2.0-rc1')
    made.git('tag', 'v1.0.0')
    made.git('pack-refs', '--all')
    made.git('config', 'column.tag', 'always')
    inColumns(made, ['v1.0.0', 'v1.2.0-RC1', 'v1.2.0-rc1'])
    const s: SignScenario = { ...made, ci: made.out, envelope: join(made.root, 'envelope.dsse.json') }
    const run = await withKey(encryptedPem(TEST_KEYS[0].privateKey), (key) => runSigner(releaseOptions(s, key), { typed: '1.2.0-rc1' }))
    expect(ci.length).toBeGreaterThan(0)
    expectRefused(run, s.envelope, "CI's payload breaks a writer duty: version-case-twin: the version 1.2.0-rc1 differs from the release 1.2.0-RC1 only in letter case")
  })

  // A tag whose name does not start with `v` is no release tag (record §9.3: the `v*` tags), so V1.2.0-RC1 beside the
  // version 1.2.0-rc1 is no case-only twin (T5.2 re-check N-7, F2).
  it('make-payload: counts only v* tags: a tag V1.2.0-RC1 beside the version 1.2.0-rc1 is no release tag and no case-only twin (T5.2 re-check N-7)', () => {
    const s = scenario('tags-not-v', { version: '1.2.0-rc1', tags: ['V1.2.0-RC1'] })
    const r = runTool(s)
    expect(r.status, r.stderr).toBe(0)
    expect(r.stdout.split(/\r?\n/)).toContain('make-payload: the version was compared with 0 release tags of the checkout for a case-only twin')
  })

  it('sign-release: counts only v* tags: signs the version 1.2.0-rc1 beside a tag V1.2.0-RC1, which is no release tag (T5.2 re-check N-7)', async () => {
    const made = scenario('sign-tags-not-v', { version: '1.2.0-rc1', keys: TEST_KEYS.map((k) => k.spki) })
    written(made)
    // The two tags differ only in letter case: a case-insensitive file system holds them apart only as packed refs.
    made.git('tag', 'V1.2.0-RC1')
    made.git('pack-refs', '--all')
    made.git('tag', 'v1.2.0-rc1')
    made.git('pack-refs', '--all')
    const s: SignScenario = { ...made, ci: made.out, envelope: join(made.root, 'envelope.dsse.json') }
    const run = await withKey(encryptedPem(TEST_KEYS[0].privateKey), (key) => runSigner(releaseOptions(s, key), { typed: '1.2.0-rc1' }))
    expect(run.refusal).toBeNull()
    expect(envelope.verifyEnvelope(readFileSync(s.envelope), tagKeys(), '1.0.0').verified).toBe(true)
  })
})

// ---- the key-proof mode (record §2.8; Δ-79 row 21) ---------------------------------------------------------------------

describeTools('sign-release’s key-proof mode: version 0.0.0-keyproof.<n> only, a banner, no artifacts (T5.2; record §2.8)', () => {
  it('signs the proof payload for the candidate: verifyEnvelope accepts it under the candidate’s keys, and the candidate answers "same or older" on every system', async () => {
    // The candidate's checkout at a release tag's commit (T5.2 ruling F1).
    const s = scenario('keyproof', { keys: TEST_KEYS.map((k) => k.spki), tags: ['v1.2.0'] })
    const out = join(s.root, 'keyproof-1.dsse.json')
    const run = await withKey(encryptedPem(TEST_KEYS[1].privateKey), (key) => runSigner({ keyProof: '0.0.0-keyproof.1', checkout: s.checkout, key: key.path, out }, { typed: '0.0.0-keyproof.1' }))
    expect(run.refusal).toBeNull()
    expect(run.lines[0]).toMatch(/^sign-release: KEY PROOF: /)
    expect(run.lines.at(-1)).toMatch(/^sign-release: KEY PROOF: /)
    expect(run.prompts[0]).toMatch(/type the version 0\.0\.0-keyproof\.1/)
    // The release tag the proof is signed at is named before the typed confirmation (T5.2 re-check N-3).
    const tagLine = run.events.findIndex((line) => /^sign-release: HEAD [0-9a-f]{40,64} is the commit of the release tag v1\.2\.0; /.test(line))
    expect(tagLine).toBeGreaterThanOrEqual(0)
    expect(tagLine).toBeLessThan(run.events.indexOf('(confirm)'))
    const bytes = readFileSync(out)
    const keys = tagKeys()
    const verified = envelope.verifyEnvelope(bytes, keys, '1.2.0')
    expect(verified.verified).toBe(true)
    if (!verified.verified) return
    // The proof's payload, written here by hand from record §2.8 (C14): release 1's fixed values, the proof's version, no
    // member; no artifacts, no engine fields (no release payload).
    expect(verified.payload.toString('utf8')).toBe('{"format":1,"product":"hilbertraum","kind":"release","channel":"stable","version":"0.0.0-keyproof.1","files":[]}')
    expect((JSON.parse(bytes.toString('utf8')) as { signatures: SignatureEntry[] }).signatures.map((e) => e.keyid)).toEqual([keys[1].id])
    // The candidate (the checkout's 1.2.0) reaches "same or older" on every system, which it does only after the
    // signature verified; packed as an update file of member 0 alone (T5.4 packs it), P6's reader answers the same
    // before it walks a header or looks for an apply script.
    const proofFile = join(s.root, 'keyproof-1.hrupdate')
    await fsp.writeFile(proofFile, makeUstarFile({ members: [ustarMember({ name: memberName.ENVELOPE_MEMBER_NAME }, bytes)] }))
    const nodeFs: bundle.BundleFileSystem = { open: (path, flags) => fsp.open(path, flags), rename: fsp.rename, unlink: fsp.unlink }
    for (const os of SYSTEMS) {
      const common = { runningVersion: semver('1.2.0'), driveAppVersion: null, rootApps: [], maxVersion: null, now: Date.UTC(2027, 2, 16), uiLanguage: 'en' }
      const input: PayloadInput = os === 'linux' ? { ...common, os, osVersion: null, glibc: '2.39' } : { ...common, os, osVersion: '10.0.26300', glibc: null }
      expect(payloadModule.checkPayload(verified, input), os).toMatchObject({ accepted: false, refusal: { code: 'UPD-SAME-OR-OLDER' } })
      const read = await bundle.readUpdateFile(proofFile, { keys, input, fs: nodeFs, cancelled: () => false })
      expect(read.kind === 'refused' ? read.refusal.code : read.kind, os).toBe('UPD-SAME-OR-OLDER')
      if (read.kind === 'checked') await read.file.close()
    }
  })

  let proofCheckout: Scenario | null = null
  it.each(['1.2.0', '0.0.0-keyproof', '0.0.0-keyproof.01', '0.0.0-keyproof.1.2', '0.0.0-KEYPROOF.1', '0.0.0-keyproof.x', '0.0.0-keyproof.1234567890', '0.0.0-keyproof.1+b', ' 0.0.0-keyproof.1'])(
    'refuses any other version: %j, after the banner and before anything is asked',
    async (version) => {
      const s = (proofCheckout ??= scenario('keyproof-versions', { keys: TEST_KEYS.map((k) => k.spki) }))
      const out = join(s.root, `proof-${randomBytes(6).toString('hex')}.dsse.json`)
      const run = await withKey(encryptedPem(TEST_KEYS[0].privateKey), (key) => runSigner({ keyProof: version, checkout: s.checkout, key: key.path, out }, { typed: version }))
      expect(run.lines[0]).toMatch(/^sign-release: KEY PROOF: /)
      expectRefused(run, out, `a key proof's version is 0.0.0-keyproof.<n> (n a number of 1 to 9 digits without a leading zero), never ${JSON.stringify(version)}`)
    }
  )

  it('refuses a candidate whose version is not above the proof’s: release 1 would install the proof there (record §2.8 "below every build")', async () => {
    const s = scenario('keyproof-low', { version: '0.0.0-alpha', keys: TEST_KEYS.map((k) => k.spki), tags: ['v0.0.0-alpha'] })
    const out = join(s.root, 'proof.dsse.json')
    const run = await withKey(encryptedPem(TEST_KEYS[0].privateKey), (key) => runSigner({ keyProof: '0.0.0-keyproof.1', checkout: s.checkout, key: key.path, out }, { typed: '0.0.0-keyproof.1' }))
    expectRefused(run, out, "release 1's reader answers the key proof on win32 running the candidate 0.0.0-alpha with accepted, not UPD-SAME-OR-OLDER: a key proof's version is below the candidate's")
  })

  /** A key-proof run on `s` with the key `pair`, writing `out`, the proof's version typed. */
  const proveWith = (s: Scenario, pair: { privateKey: KeyObject }, out: string): Promise<SignRun> =>
    withKey(encryptedPem(pair.privateKey), (key) => runSigner({ keyProof: '0.0.0-keyproof.1', checkout: s.checkout, key: key.path, out }, { typed: '0.0.0-keyproof.1' }))
  const proofOut = (s: Scenario): string => join(s.root, `proof-${randomBytes(6).toString('hex')}.dsse.json`)

  it('signs only at a release tag’s commit, under the key set git holds at that tag: a HEAD after the tag, no tag, and a hidden keys.json change refused (T5.2 review M-1; ruling F1; fix round 1, S1)', async () => {
    // HEAD a commit after the tag v1.2.0 (the same committer second, another key set), then a checkout with no tag.
    const after = scenario('keyproof-after-tag', { keys: TEST_KEYS.map((k) => k.spki), tags: ['v1.2.0'] })
    const head = commitKeys(after, [OUTSIDE_KEY.spki], 'another key set')
    const untagged = scenario('keyproof-untagged', { keys: TEST_KEYS.map((k) => k.spki) })
    const untaggedHead = untagged.git('rev-parse', 'HEAD').trim()
    for (const [s, at, pair] of [[after, head, OUTSIDE_KEY], [after, head, TEST_KEYS[0]], [untagged, untaggedHead, TEST_KEYS[0]]] as Array<[Scenario, string, { privateKey: KeyObject }]>) {
      const out = proofOut(s)
      expectRefused(await proveWith(s, pair, out), out, `the candidate's checkout's HEAD ${at} is the commit of no release tag (v*): a key proof is signed at a release tag's commit`)
    }
    // HEAD the tag's commit, keys.json changed under skip-worktree or assume-unchanged (the candidate's version is read
    // from the working tree too): refused before anything is asked, for either key (fix round 1, S1).
    for (const bit of ['--skip-worktree', '--assume-unchanged']) {
      const hidden = scenario('keyproof-hidden', { keys: TEST_KEYS.map((k) => k.spki), tags: ['v1.2.0'] })
      hidden.git('update-index', bit, KEYS_JSON_PATH.join('/'))
      writeFileSync(join(hidden.checkout, ...KEYS_JSON_PATH), keysJsonText([OUTSIDE_KEY.spki]))
      expect(hidden.git('status', '--porcelain', '--untracked-files=no')).toBe('')
      for (const pair of [OUTSIDE_KEY, TEST_KEYS[1]]) {
        const out = proofOut(hidden)
        expectRefused(await proveWith(hidden, pair, out), out, `the checkout ${hidden.checkout} holds an assume-unchanged or skip-worktree entry (git ls-files -v), which hides a change from git: use a fresh clone`)
      }
    }
  })

  it('refuses a candidate’s checkout with a tracked change, at a release tag’s commit (T5.2 review R05; record §5.10)', async () => {
    const s = scenario('keyproof-changed', { keys: TEST_KEYS.map((k) => k.spki), tags: ['v1.2.0'] })
    writeFileSync(join(s.checkout, 'launchers', 'start-hilbertraum.sh'), '#!/bin/sh\n# changed after the commit\n')
    const out = proofOut(s)
    expectRefused(await proveWith(s, TEST_KEYS[0], out), out, `the candidate's checkout ${s.checkout} is no clean git checkout of this repository at a commit (record §5.10)`)
  })

  it('refuses a HEAD that is the commit of two release tags: which one the proof is for would be ambiguous (T5.2 re-check N-3)', async () => {
    const s = scenario('keyproof-two-tags', { keys: TEST_KEYS.map((k) => k.spki), tags: ['v1.2.0', 'v1.2.0-proof'] })
    const head = s.git('rev-parse', 'HEAD').trim()
    const out = proofOut(s)
    expectRefused(
      await proveWith(s, TEST_KEYS[0], out),
      out,
      `the candidate's checkout's HEAD ${head} is the commit of 2 release tags (v1.2.0, v1.2.0-proof): which one the key proof is for is ambiguous; a key proof is signed at the commit of exactly one release tag (v*)`
    )
  })

  it('refuses a candidate whose version breaks a writer duty: 1.2.0+b carries build metadata (T5.2 review R06)', async () => {
    const s = scenario('keyproof-candidate-duty', { version: '1.2.0+b', keys: TEST_KEYS.map((k) => k.spki), tags: ['v1.2.0+b'] })
    const out = proofOut(s)
    expectRefused(await proveWith(s, TEST_KEYS[0], out), out, /^the candidate's version: version-build-metadata: /)
  })
})

// ---- the envelope's writer form (record §2.3 "Writers: the form", "Writers: the caps and the signer") ----------------

describe('sign-release writes the envelope in the writer form', () => {
  it('writes standard base64 with padding (never base64url), and refuses more than 64 signatures or more than 4,194,304 bytes', () => {
    const entry = { keyid: 'a'.repeat(64), sig: `${'A'.repeat(86)}==` }
    // 0xfb 0xef 0xff 0x00 is "++//AA==" in standard base64 ("--__AA" in base64url, without its padding).
    expect(signTool.envelopeBytes(core, Buffer.from([0xfb, 0xef, 0xff, 0x00]), [entry]).toString('utf8')).toBe(
      `{"payloadType":"application/vnd.hilbertraum.release+json","payload":"++//AA==","signatures":[{"keyid":"${'a'.repeat(64)}","sig":"${'A'.repeat(86)}=="}]}`
    )
    expect((JSON.parse(signTool.envelopeBytes(core, Buffer.from('{}'), Array(64).fill(entry)).toString('utf8')) as { signatures: unknown[] }).signatures).toHaveLength(64)
    expect(() => signTool.envelopeBytes(core, Buffer.from('{}'), Array(65).fill(entry))).toThrow(signTool.SignRefusal)
    expect(() => signTool.envelopeBytes(core, Buffer.from('{}'), Array(65).fill(entry))).toThrow('the envelope would carry 65 signatures, more than 64')
    // With one signature the envelope is 260 bytes beside the payload's base64: 3,145,533 payload bytes (4,194,044 base64
    // characters) make exactly 4,194,304 bytes; one payload byte more makes 4,194,308.
    expect(signTool.envelopeBytes(core, Buffer.alloc(3_145_533), [entry]).length).toBe(4_194_304)
    expect(() => signTool.envelopeBytes(core, Buffer.alloc(3_145_534), [entry])).toThrow('the envelope would be 4194308 bytes, more than 4194304')
  })
})

// ---- the passphrase and the confirmation: from a terminal only, the passphrase without echo, never in any output -----

class FakeTerminal extends EventEmitter {
  readonly isTTY = true
  readonly rawModes: boolean[] = []
  /** The raw-mode changes, in their order with whatever else a row logs here (the screen's writes). */
  readonly log: string[]
  constructor(log: string[] = []) {
    super()
    this.log = log
  }
  setRawMode(on: boolean): this {
    this.rawModes.push(on)
    this.log.push(on ? 'raw mode on' : 'raw mode off')
    return this
  }
  resume(): this {
    return this
  }
  pause(): this {
    return this
  }
}
/** What a terminal shows: everything written to it, as text (each write logged in `log` too). */
function screen(log: string[] = []): { write(chunk: string | Uint8Array): boolean; text(): string; shows(wanted: string): Promise<void> } {
  // The text as a string (no Buffer.concat: a row spies on Buffer's allocators while the reader writes its prompt).
  let shownText = ''
  let waiting: Array<{ wanted: string; resolve: () => void }> = []
  const text = (): string => shownText
  return {
    write: (chunk) => {
      const written = typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8')
      log.push(`shown ${JSON.stringify(written)}`)
      shownText += written
      for (const w of waiting) if (shownText.includes(w.wanted)) w.resolve()
      waiting = waiting.filter((w) => !shownText.includes(w.wanted))
      return true
    },
    text,
    /** Resolves once the screen shows `wanted`: a prompt, which the reader prints only after its drain (re-check N-1). */
    shows: (wanted) => (text().includes(wanted) ? Promise.resolve() : new Promise((resolve) => waiting.push({ wanted, resolve })))
  }
}
const zeroed = (bytes: Buffer): boolean => bytes.every((b) => b === 0)

/** The CLI's answer to a Ctrl-C (T5.2 re-check N-1; the orchestrator's ruling Q3: a fixed line, exit 130). */
const CTRL_C_LINE = 'sign-release: cancelled at the terminal (Ctrl-C); nothing written'

interface TerminalSignRun {
  readonly refusal: string | null
  /** What the terminal showed: the prompts, the echoed confirmation, the line ends. */
  readonly shown: string
  /** `typed ahead` where the early keys arrived, the screen's writes and the raw-mode changes, in their order. */
  readonly log: string[]
  /** The raw-mode changes when signRelease had ended, before this helper closed the terminal. */
  readonly rawModes: boolean[]
}
/**
 * signRelease run as the CLI runs it, its io over openTerminal (as terminalIo joins them), on a FakeTerminal whose keys
 * arrive as a terminal's do: through the event loop, never inside a running check. `ahead` is what the owner typed while
 * the checks ran. The program's checks never turn its event loop (git and the hashing run synchronously; re-check N-1
 * measured its first turn after the confirmation prompt), so a terminal hands such keys over at the first turn after the
 * checks: here a setImmediate set when the tool asks for the confirmation, before its prompt is printed (in this process
 * the test runner's module loads turn the loop during the checks, so a key scheduled earlier would arrive mid-checks,
 * which the program never sees). `atPrompt` holds what is typed at each prompt in turn, once that prompt is shown (on a
 * later turn, as a person types after seeing it). Git runs without this box's settings.
 */
async function signAtTerminal(options: SignOptions, ahead: Buffer, atPrompt: Buffer[]): Promise<TerminalSignRun> {
  const log: string[] = []
  const terminal = new FakeTerminal(log)
  const shown = screen(log)
  const session = signTool.openTerminal(terminal, shown)
  let next = 0
  const typeAt = (prompt: string): void => {
    void shown.shows(prompt).then(() => setImmediate(() => atPrompt[next] !== undefined && terminal.emit('data', atPrompt[next++])))
  }
  const io: SignIo = {
    print: () => undefined,
    confirm: async (prompt) => {
      setImmediate(() => {
        log.push('typed ahead')
        terminal.emit('data', ahead)
      })
      const reading = session.read(prompt, { echo: true, what: 'the confirmation' })
      typeAt(prompt)
      const typed = await reading
      const text = typed.toString('utf8')
      typed.fill(0)
      return text
    },
    passphrase: (prompt) => {
      const reading = session.read(prompt, { echo: false, what: 'the passphrase' })
      typeAt(prompt)
      return reading
    }
  }
  vi.stubEnv('GIT_CONFIG_GLOBAL', emptyGitConfig())
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1')
  let refusal: string | null = null
  try {
    await signTool.signRelease(options, io)
  } catch (err) {
    if (!(err instanceof signTool.SignRefusal)) throw err
    refusal = err.message
  } finally {
    vi.unstubAllEnvs()
  }
  const rawModes = [...terminal.rawModes]
  session.close()
  return { refusal, shown: shown.text(), log, rawModes }
}

/**
 * The signer's CLI as the owner's terminal starts it, standing in for the terminal no child process here has: standard
 * input stays the pipe the row writes, marked as a terminal (each raw-mode change logged to a file at exit); the signer's
 * own file is the program, run as its main with the given arguments. Written at run time into a temp folder.
 */
const TERMINAL_HARNESS = [
  "import { writeFileSync } from 'node:fs'",
  "import { pathToFileURL } from 'node:url'",
  'const [signer, rawLog] = process.argv.splice(2, 2)',
  'process.argv[1] = signer',
  'const modes = []',
  'process.stdin.isTTY = true',
  'process.stdin.setRawMode = (on) => { modes.push(on); return process.stdin }',
  "process.on('exit', () => writeFileSync(rawLog, JSON.stringify(modes)))",
  'await import(pathToFileURL(signer).href)',
  ''
].join('\n')
interface CliTerminalRun {
  readonly status: number | null
  readonly stdout: string
  readonly stderr: string
  /** The raw-mode changes of the program's standard input, or null when it did not end by itself. */
  readonly rawModes: boolean[] | null
}
/**
 * The CLI over TERMINAL_HARNESS: `atStart` is written into its standard input before it has read anything (the keys
 * then wait in the pipe while it starts and checks, and reach it only through its event loop); `atPrompt`, when given,
 * once the confirmation prompt is on its standard error. A child that does not end is killed (rawModes null).
 */
async function runAtTerminal(argv: string[], atStart: string, atPrompt: string | null): Promise<CliTerminalRun> {
  const dir = tempRoot('release-tooling-terminal')
  const harness = join(dir, 'terminal-harness.mjs')
  const rawLog = join(dir, 'raw-modes.json')
  writeFileSync(harness, TERMINAL_HARNESS)
  // --no-warnings (a start form the signer allows): Node's MODULE_TYPELESS_PACKAGE_JSON warning would otherwise land
  // between a prompt and what is echoed after it.
  const child = spawn(process.execPath, ['--no-warnings', harness, SIGN_RELEASE, rawLog, ...argv], { env: signerEnv(), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
  let stdout = ''
  let stderr = ''
  let prompted = false
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk))
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
    stderr += chunk
    if (atPrompt !== null && !prompted && stderr.includes('sign-release: type the version')) {
      prompted = true
      child.stdin.write(atPrompt)
    }
  })
  child.stdin.write(atStart)
  const kill = setTimeout(() => child.kill(), hangBudgetMs(10_000))
  const status = await new Promise<number | null>((resolve) => child.on('close', (code) => resolve(code)))
  clearTimeout(kill)
  const rawModes = existsSync(rawLog) ? (JSON.parse(readFileSync(rawLog, 'utf8')) as boolean[]) : null
  return { status, stdout, stderr, rawModes }
}

describe('sign-release reads the confirmation and the passphrase from a terminal only, the passphrase without echo (T5.2)', () => {
  it('reads the passphrase in raw mode and echoes none of it: backspace edits, an arrow key’s escape sequence is dropped, Enter ends', async () => {
    const terminal = new FakeTerminal()
    const shown = screen()
    const session = signTool.openTerminal(terminal, shown)
    const read = session.read('Passphrase: ', { echo: false, what: 'the passphrase' })
    await shown.shows('Passphrase: ')
    terminal.emit('data', Buffer.from('ab\u{7f}c\u{1b}[Dd', 'utf8'))
    terminal.emit('data', Buffer.from('\u{e9}\u{e9}\u{7f}\r', 'utf8'))
    const bytes = await read
    expect(bytes.toString('utf8')).toBe('acd\u{e9}')
    expect(shown.text()).toBe('Passphrase: \n')
    session.close()
    expect(terminal.rawModes).toEqual([true, false])
    expect(terminal.listenerCount('data')).toBe(0)
  })

  it('echoes the typed confirmation, and refuses a stream that is no terminal, Ctrl-C and an input that ends', async () => {
    const terminal = new FakeTerminal()
    const shown = screen()
    const session = signTool.openTerminal(terminal, shown)
    const read = session.read('Type: ', { echo: true, what: 'the confirmation' })
    await shown.shows('Type: ')
    terminal.emit('data', Buffer.from('1.2.x\u{7f}0\r', 'utf8'))
    expect((await read).toString('utf8')).toBe('1.2.0')
    expect(shown.text()).toBe('Type: 1.2.x\b \b0\n')
    session.close()
    const pipe = Object.assign(new EventEmitter(), { isTTY: false, resume: () => undefined, pause: () => undefined })
    const piped = signTool.openTerminal(pipe, screen())
    await expect(piped.read('Passphrase: ', { echo: false, what: 'the passphrase' })).rejects.toThrow('the passphrase is read from a terminal only (standard input is no terminal)')
    piped.close()
    expect(pipe.listenerCount('data')).toBe(0)
    const cancelled = new FakeTerminal()
    const cancelledScreen = screen()
    const cancelledSession = signTool.openTerminal(cancelled, cancelledScreen)
    const reading = cancelledSession.read('Passphrase: ', { echo: false, what: 'the passphrase' })
    await cancelledScreen.shows('Passphrase: ')
    cancelled.emit('data', Buffer.from('secret\u{3}', 'utf8'))
    await expect(reading).rejects.toThrow(signTool.SignRefusal)
    await expect(reading).rejects.toThrow('cancelled at the terminal (Ctrl-C)')
    // Ctrl-C itself restores the terminal (T5.2 re-check N-1; the orchestrator's ruling Q3).
    expect(cancelled.rawModes).toEqual([true, false])
    cancelledSession.close()
    expect(cancelled.rawModes).toEqual([true, false])
    const ended = new FakeTerminal()
    const endedSession = signTool.openTerminal(ended, screen())
    const endedRead = endedSession.read('Passphrase: ', { echo: false, what: 'the passphrase' })
    ended.emit('end')
    await expect(endedRead).rejects.toThrow(/the passphrase was not typed/)
    endedSession.close()
  })

  it('holds the terminal in raw mode (no echo) from its opening, before any prompt is printed, and takes nothing typed before a prompt (T5.2 review m-3; ruling F4; re-check N-1)', async () => {
    const log: string[] = []
    const terminal = new FakeTerminal(log)
    const shown = screen(log)
    const session = signTool.openTerminal(terminal, shown)
    expect(log).toEqual(['raw mode on'])
    // Typed ahead while the checks run: never echoed, never taken.
    terminal.emit('data', Buffer.from('1.2.0\rsecret\r', 'utf8'))
    expect(shown.text()).toBe('')
    const confirm = session.read('Type: ', { echo: true, what: 'the confirmation' })
    // Arriving once the prompt is asked for but before it is printed (the reader's drain): dropped too (re-check N-1).
    terminal.emit('data', Buffer.from('1.2.0\r', 'utf8'))
    expect(shown.text()).toBe('')
    await shown.shows('Type: ')
    terminal.emit('data', Buffer.from('1.2.1\rleft over', 'utf8'))
    expect((await confirm).toString('utf8')).toBe('1.2.1')
    // Typed between the two prompts: dropped too.
    terminal.emit('data', Buffer.from('typed between\r', 'utf8'))
    const passphrase = session.read('Passphrase: ', { echo: false, what: 'the passphrase' })
    await shown.shows('Passphrase: ')
    terminal.emit('data', Buffer.from('pw\r', 'utf8'))
    expect((await passphrase).toString('utf8')).toBe('pw')
    expect(shown.text()).toBe('Type: 1.2.1\nPassphrase: \n')
    expect(log.indexOf('raw mode on')).toBeLessThan(log.indexOf('shown "Type: "'))
    expect(terminal.rawModes).toEqual([true])
    session.close()
    expect(terminal.rawModes).toEqual([true, false])
    expect(terminal.listenerCount('data')).toBe(0)
    expect(terminal.listenerCount('end')).toBe(0)
  })

  it('zeroes every chunk it received, the bytes Backspace removes, and its own working buffer once a line is read (T5.2 review R15; ruling F4; re-check N-7)', async () => {
    const terminal = new FakeTerminal()
    const shown = screen()
    const chunks = [Buffer.from('typed ahead\r', 'utf8'), Buffer.from('pass', 'utf8'), Buffer.from('wordz\u{7f}', 'utf8'), Buffer.from('\rafter', 'utf8')]
    // The buffers the reader allocates while it opens and reads (spied on Buffer's allocators; the test's own are made
    // above, before the spies).
    const own: Buffer[] = []
    const spies = [vi.spyOn(Buffer, 'alloc'), vi.spyOn(Buffer, 'allocUnsafe'), vi.spyOn(Buffer, 'allocUnsafeSlow')]
    const { session, read } = ((): { session: TerminalSession; read: Promise<Buffer> } => {
      try {
        const opened = signTool.openTerminal(terminal, shown)
        terminal.emit('data', chunks[0])
        return { session: opened, read: opened.read('Passphrase: ', { echo: false, what: 'the passphrase' }) }
      } finally {
        for (const spy of spies) {
          own.push(...spy.mock.results.map((result) => result.value as Buffer))
          spy.mockRestore()
        }
      }
    })()
    await shown.shows('Passphrase: ')
    terminal.emit('data', chunks[1])
    terminal.emit('data', chunks[2])
    // The line so far, in the reader's own buffer: the byte Backspace removed is zeroed at once (re-check N-7).
    const working = own.find((bytes) => bytes.subarray(0, 8).toString('utf8') === 'password')
    expect(working).toBeDefined()
    expect(working?.[8]).toBe(0)
    terminal.emit('data', chunks[3])
    const typed = await read
    expect(typed.toString('utf8')).toBe('password')
    typed.fill(0) // the caller's copy: signRelease zeroes it after use
    expect(own.length).toBeGreaterThan(0)
    for (const bytes of own) expect(zeroed(bytes)).toBe(true)
    for (const chunk of chunks) expect(zeroed(chunk)).toBe(true)
    session.close()
  })

  it('drops an arrow key’s escape sequence begun before a prompt and ended at it (T5.2 re-check N-7)', async () => {
    const terminal = new FakeTerminal()
    const shown = screen()
    const session = signTool.openTerminal(terminal, shown)
    terminal.emit('data', Buffer.from('\u{1b}[', 'utf8'))
    const read = session.read('Type: ', { echo: true, what: 'the confirmation' })
    await shown.shows('Type: ')
    terminal.emit('data', Buffer.from('D1.2.0\r', 'utf8'))
    expect((await read).toString('utf8')).toBe('1.2.0')
    expect(shown.text()).toBe('Type: 1.2.0\n')
    session.close()
  })

  it('prints a prompt only once the keys stop: keys arriving every 10 ms for a second hold it back, a quiet second later it is printed, and none of them is taken (T5.2 re-check N-1)', async () => {
    vi.useFakeTimers()
    try {
      const terminal = new FakeTerminal()
      const shown = screen()
      const session = signTool.openTerminal(terminal, shown)
      const read = session.read('Type: ', { echo: true, what: 'the confirmation' })
      for (let i = 0; i < 100; i++) {
        terminal.emit('data', Buffer.from('1.2.0\r', 'utf8'))
        await vi.advanceTimersByTimeAsync(10)
      }
      expect(shown.text()).toBe('')
      await vi.advanceTimersByTimeAsync(1_000)
      expect(shown.text()).toBe('Type: ')
      terminal.emit('data', Buffer.from('1.2.1\r', 'utf8'))
      expect((await read).toString('utf8')).toBe('1.2.1')
      session.close()
    } finally {
      vi.useRealTimers()
    }
  })

  // T5.2 re-check N-1: a terminal's keys reach the program only through the event loop, which no check turns. A row whose
  // keys arrive at once (an emitter fired inside the run) cannot show what the owner's terminal does; these schedule them.
  it('takes nothing typed while the checks run, though the terminal delivers it before the prompt (the loop’s next turn): the prompt still waits, and what is typed at it signs (T5.2 re-check N-1)', async () => {
    const s = withCi(shared(), goldenBytes())
    const ahead = Buffer.from(`1.2.0\r${PASSPHRASE}\r`, 'utf8')
    const run = await withKey(encryptedPem(TEST_KEYS[0].privateKey), async (key) => {
      const result = await signAtTerminal(releaseOptions(s, key), ahead, [Buffer.from('1.2.0\r', 'utf8'), Buffer.from(`${PASSPHRASE}\r`, 'utf8')])
      expect(result.shown).toBe(`sign-release: type the version 1.2.0 to sign it: 1.2.0\nsign-release: the passphrase of ${key.path}: \n`)
      return result
    })
    expect(run.refusal).toBeNull()
    // The early keys reached the reader before the first prompt was printed, and were neither echoed nor taken.
    const arrived = run.log.indexOf('typed ahead')
    expect(arrived).toBeGreaterThanOrEqual(0)
    expect(arrived).toBeLessThan(run.log.findIndex((line) => line.startsWith('shown "sign-release: type the version')))
    expect(zeroed(ahead)).toBe(true)
    expect(envelope.verifyEnvelope(readFileSync(s.envelope), tagKeys(), '1.0.0').verified).toBe(true)
  })

  it('ends at a Ctrl-C typed while the checks run, before any prompt is printed: the terminal restored by it, the chunk zeroed, nothing asked or written (T5.2 re-check N-1; the orchestrator’s ruling Q3)', async () => {
    const s = withCi(shared(), goldenBytes())
    const ahead = Buffer.from('1.2\u{3}.0\r', 'utf8')
    const run = await withKey(encryptedPem(TEST_KEYS[0].privateKey), (key) => signAtTerminal(releaseOptions(s, key), ahead, [Buffer.from('1.2.0\r', 'utf8')]))
    expect(run.refusal).toBe('cancelled at the terminal (Ctrl-C)')
    expect(run.log).toContain('typed ahead')
    expect(run.shown).toBe('')
    expect(run.rawModes).toEqual([true, false])
    expect(zeroed(ahead)).toBe(true)
    expect(existsSync(s.envelope)).toBe(false)
  })

  it('never lets the passphrase reach any output: the printed lines, a refusal, the files written; the bytes handed in are zeroed', async () => {
    const s = signScenario('sign-passphrase')
    const forms = (text: string): string[] => [text, Buffer.from(text, 'utf8').toString('hex'), Buffer.from(text, 'utf8').toString('base64'), Buffer.from(text, 'utf16le').toString('latin1')]
    const found = (haystack: string): string[] => [PASSPHRASE, 'not the passphrase'].flatMap(forms).filter((form) => haystack.includes(form))
    const wrongOut = join(s.root, 'wrong.dsse.json')
    let pemDirFiles: string[] = []
    const wrong = await withKey(encryptedPem(TEST_KEYS[0].privateKey), (key) => runSigner(releaseOptions(s, key, { out: wrongOut }), { passphrase: 'not the passphrase' }))
    const right = await withKey(encryptedPem(TEST_KEYS[0].privateKey), async (key) => {
      const run = await runSigner(releaseOptions(s, key))
      pemDirFiles = filesUnder(key.dir, /./).map((file) => readFileSync(file, 'latin1'))
      return run
    })
    expect(wrong.refusal).toMatch(/does not decrypt/)
    expect(right.refusal).toBeNull()
    for (const run of [wrong, right]) {
      expect(found([...run.lines, ...run.prompts, run.refusal ?? ''].join('\n'))).toEqual([])
      for (const bytes of run.handed) expect(bytes.every((b) => b === 0)).toBe(true)
    }
    for (const file of filesUnder(s.root, /./)) expect(found(readFileSync(file, 'latin1')), file).toEqual([])
    for (const text of pemDirFiles) expect(found(text)).toEqual([])
  })

  it('the CLI runs every check up to the confirmation and refuses there when standard input is no terminal: no envelope, no piped text in any output', async () => {
    const s = signScenario('sign-cli')
    await withKey(encryptedPem(TEST_KEYS[0].privateKey), async (key) => {
      const r = spawnSync(
        process.execPath,
        [SIGN_RELEASE, '--checkout', s.checkout, '--artifacts', s.artifacts, '--apply', s.apply, '--inputs', s.inputs, '--payload', s.ci, '--key', key.path, '--out', s.envelope],
        { encoding: 'utf8', env: signerEnv(), input: `1.2.0\n${PASSPHRASE}\n`, windowsHide: true }
      )
      const lines = r.stderr.split(/\r?\n/).filter((l) => l.startsWith('sign-release:'))
      expect(r.status, r.stderr).toBe(1)
      expect(lines).toEqual(['sign-release: the confirmation is read from a terminal only (standard input is no terminal); nothing written'])
      expect(r.stdout).toContain('sign-release: version 1.2.0, channel stable, min_upgrade_from 1.0.0')
      expect(r.stdout).toContain("sign-release: release 1's reader accepts the payload on win32, darwin, linux running 1.0.0")
      expect(`${r.stdout}${r.stderr}`).not.toContain(PASSPHRASE)
      expect(existsSync(s.envelope)).toBe(false)
    })
  })

  // The program itself over a real pipe marked as a terminal (TERMINAL_HARNESS): the keys wait in the pipe while it starts
  // and checks, as a terminal's do, and reach it through its event loop (T5.2 re-check N-1, its §7 run).
  // Each row's whole standard error: the prompts, what is echoed after them, the one line.
  it.each([
    ['a Ctrl-C typed before it has read anything: it ends with the fixed line and exit 130, no prompt printed', () => goldenBytes(), '\u{3}', null, 130, `${CTRL_C_LINE}\n`],
    [
      'the version and the passphrase typed before it has read anything: neither is taken or echoed, the confirmation prompt waits, and a Ctrl-C there ends it (exit 130)',
      () => goldenBytes(),
      `1.2.0\r${PASSPHRASE}\r`,
      '\u{3}',
      130,
      `sign-release: type the version 1.2.0 to sign it: \n${CTRL_C_LINE}\n`
    ],
    [
      'a refusal before any prompt (the rebuild is not CI’s payload): exit 1, and the CLI ends the raw mode as it ends',
      () => goldenEdited('"version":"1.2.0"', '"version":"1.2.1"'),
      '',
      null,
      1,
      "sign-release: the payload rebuilt from the tested files and the tag checkout differs from CI's payload: the first difference is at version; nothing written\n"
    ]
  ] as Array<[string, () => Buffer, string, string | null, number, string]>)('the CLI at a terminal: %s (T5.2 re-check N-1, N-7)', async (_label, ci, atStart, atPrompt, status, stderr) => {
    const s = withCi(shared(), ci())
    await withKey(encryptedPem(TEST_KEYS[0].privateKey), async (key) => {
      const r = await runAtTerminal(['--checkout', s.checkout, '--artifacts', s.artifacts, '--apply', s.apply, '--inputs', s.inputs, '--payload', s.ci, '--key', key.path, '--out', s.envelope], atStart, atPrompt)
      expect(r.status, `${r.stdout}\n${r.stderr}`).toBe(status)
      expect(r.stderr).toBe(stderr)
      // Raw mode on from the start, off at the end: the terminal is restored however the program ends.
      expect(r.rawModes).toEqual([true, false])
      expect(r.stdout).not.toContain(PASSPHRASE)
      expect(existsSync(s.envelope)).toBe(false)
    })
  })
})

// ---- the CLI's usage and its one refusal line ----------------------------------------------------------------------------

describeTools('sign-release’s command line (T5.2)', () => {
  const release = ['--checkout', 'c', '--artifacts', 'a', '--apply', 'p', '--inputs', 'i', '--payload', 'y', '--key', 'k', '--out', 'o']
  it.each([
    ['no flag at all', []],
    ['the release mode without --key', release.filter((_, i) => i !== 10 && i !== 11)],
    ['the key-proof mode with --payload', ['--key-proof', '0.0.0-keyproof.1', '--checkout', 'c', '--key', 'k', '--out', 'o', '--payload', 'y']],
    ['the key-proof mode with --running', ['--key-proof', '0.0.0-keyproof.1', '--checkout', 'c', '--key', 'k', '--out', 'o', '--running', '1.0.0']],
    ['the key-proof mode with --keys-of', ['--key-proof', '0.0.0-keyproof.1', '--checkout', 'c', '--key', 'k', '--out', 'o', '--keys-of', 'v1.1.0']],
    ['--keys-of given twice', [...release, '--keys-of', 'v1.1.0', '--keys-of', 'v1.0.0']],
    ['a flag given twice', [...release, '--out', 'o2']],
    ['a flag without its value', [...release, '--running']],
    ['a flag no mode takes', [...release, '--force', 'yes']]
  ])('prints its usage and exits 2 for %s, reading nothing', (_label, argv) => {
    const r = spawnSync(process.execPath, [SIGN_RELEASE, ...argv], { encoding: 'utf8', env: signerEnv(), windowsHide: true })
    expect(r.status, r.stderr).toBe(2)
    expect(r.stderr.split(/\r?\n/).filter((l) => l.startsWith('sign-release:'))[0]).toMatch(/^sign-release: usage: /)
    expect(r.stdout).toBe('')
  })

  const NODE_OPTIONS_REFUSAL = "sign-release: NODE_OPTIONS is set: run the signer with NODE_OPTIONS unset, so no start option changes its code; nothing written"
  const OPTION_REFUSAL = 'sign-release: node was started with an option other than --no-warnings and --experimental-strip-types: start it without, so no start option changes its code; nothing written'
  /** The refusal of a start setting `name` that is set (T5.2 re-check N-4: the record's list beside NODE_OPTIONS). */
  const settingRefusal = (name: string): string => `sign-release: ${name} is set: run the signer with ${name} unset, so no start option changes its code; nothing written`
  /** A folder of its own for a setting's value (Node writes its compile cache into NODE_COMPILE_CACHE's). */
  const settingFolder = (): string => tempRoot('release-tooling-start-setting')
  it.each([
    ['NODE_OPTIONS set', [], () => ({ NODE_OPTIONS: '--max-old-space-size=4096' }), NODE_OPTIONS_REFUSAL],
    // T5.2 re-check N-4: each a way to bring other code or other answers into the process at its start.
    ['NODE_PATH set', [], () => ({ NODE_PATH: settingFolder() }), settingRefusal('NODE_PATH')],
    ['NODE_COMPILE_CACHE set', [], () => ({ NODE_COMPILE_CACHE: settingFolder() }), settingRefusal('NODE_COMPILE_CACHE')],
    ['OPENSSL_CONF set (a file that does not exist)', [], () => ({ OPENSSL_CONF: join(settingFolder(), 'openssl.cnf') }), settingRefusal('OPENSSL_CONF')],
    ['OPENSSL_MODULES set', [], () => ({ OPENSSL_MODULES: settingFolder() }), settingRefusal('OPENSSL_MODULES')],
    ['an --import option', ['--import=node:os'], () => ({}), OPTION_REFUSAL],
    ['a --require option', ['--require=node:os'], () => ({}), OPTION_REFUSAL],
    ['another node option', ['--max-old-space-size=4096'], () => ({}), OPTION_REFUSAL],
    ['--no-warnings and --experimental-strip-types (allowed: it reaches its usage)', ['--no-warnings', '--experimental-strip-types'], () => ({}), null],
    ['an empty NODE_OPTIONS (allowed: it reaches its usage)', [], () => ({ NODE_OPTIONS: '' }), null],
    ['an empty NODE_PATH, NODE_COMPILE_CACHE, OPENSSL_CONF and OPENSSL_MODULES (allowed: it reaches its usage)', [], () => ({ NODE_PATH: '', NODE_COMPILE_CACHE: '', OPENSSL_CONF: '', OPENSSL_MODULES: '' }), null]
  ] as Array<[string, string[], () => Record<string, string>, string | null]>)('refuses to run, before it reads its arguments, with %s (T5.2 review m-5; ruling F6; re-check N-4)', (_label, nodeArgs, settings, refusal) => {
    const env = { ...signerEnv(), ...settings() }
    const r = spawnSync(process.execPath, [...nodeArgs, SIGN_RELEASE], { encoding: 'utf8', env, windowsHide: true })
    const lines = r.stderr.split(/\r?\n/).filter((l) => l.startsWith('sign-release:'))
    expect(r.stdout).toBe('')
    if (refusal === null) {
      expect(r.status, r.stderr).toBe(2)
      expect(lines[0]).toMatch(/^sign-release: usage: /)
      return
    }
    expect(r.status, r.stderr).toBe(1)
    expect(lines).toEqual([refusal])
  })

  it('prints one refusal line and exits 1 when the rebuild is not CI’s payload', async () => {
    const s = withCi(shared(), goldenEdited('"version":"1.2.0"', '"version":"1.2.1"'))
    await withKey(encryptedPem(TEST_KEYS[0].privateKey), async (key) => {
      const r = spawnSync(
        process.execPath,
        [SIGN_RELEASE, '--checkout', s.checkout, '--artifacts', s.artifacts, '--apply', s.apply, '--inputs', s.inputs, '--payload', s.ci, '--key', key.path, '--out', s.envelope],
        { encoding: 'utf8', env: signerEnv(), windowsHide: true }
      )
      expect(r.status, r.stderr).toBe(1)
      expect(r.stderr.split(/\r?\n/).filter((l) => l.startsWith('sign-release:'))).toEqual([
        "sign-release: the payload rebuilt from the tested files and the tag checkout differs from CI's payload: the first difference is at version; nothing written"
      ])
      expect(existsSync(s.envelope)).toBe(false)
    })
  })
})

// ---- check-draft (T5.3; record §2.2, §2.4, §2.7, §3.2, §4.3, §5.5, §9.3 steps 4 and 6; plan Δ-79 rows 14, 15, 22-24, 38,
// Δ-81 R8, R9, R14) ---------------------------------------------------------------------------------------------------------
//
// scripts/release/check-draft.mjs, the pre- and post-publish check of a GitHub release. The rows call its API in this
// process with an io whose gh answers are the recorded ones (tests/fixtures/release-tooling/check-draft/gh-answers/, their
// PROVENANCE.md): as recorded where a row says so, else in the recorded shape with the scenario's values (a draft of
// v1.2.0, its assets, a run's commit); the anonymous downloads are the scenario's own files. No row goes to the network.
// The clone is a throw-away git repository: the recorded releases' tags (v0.1.50 to v0.1.66, before the wave: no
// keys.json), release 1 (v1.0.0, keys.json with the test keys' public halves, engine pins b12110, v1.8.6, 3.8.1), any
// later tag a row names, and HEAD, the release commit (v1.2.0, the golden's pins) with its supported-tags.json. The
// envelope and the update files are signed here by test keys made in memory (C8); the payload is the golden's with apply
// scripts that carry a name table.

interface GhAnswer {
  readonly status: number
  readonly stdout: string
  readonly stderr: string
}
interface CheckIo {
  print(line: string): void
  gh(args: string[]): GhAnswer
  fetch(url: string): Promise<{ status: number; bytes: Buffer }>
  hashUrl(url: string): Promise<{ status: number; size: number; sha256: string }>
}
interface CheckOptions {
  stage: 'pre' | 'post'
  tag: string
  kind: 'kit' | 'fix' | 'diy'
  checkout: string
  assets?: string
  walkWaiver?: string
  confirmEngineBreak?: string[]
  throwawayKeys?: string
}
interface CheckDraftModule {
  checkDraft(options: CheckOptions, io: CheckIo): Promise<void>
  CheckRefusal: new (message: string) => Error
  isReadOnlyGh(args: string[]): boolean
  parseArgs(argv: string[]): unknown
  HELP: string
}
const checkTool = await load<CheckDraftModule>('check-draft.mjs')
const CHECK_DRAFT = join(RELEASE, 'check-draft.mjs')
const CD_FIXTURES = join(DESKTOP_ROOT, 'tests', 'fixtures', 'release-tooling', 'check-draft')
const recorded = <T = Record<string, unknown>>(name: string): T => JSON.parse(readFileSync(join(CD_FIXTURES, 'gh-answers', name), 'utf8')) as T
const REPOSITORY = 'HilbertraumAI/HilbertRaum'
const ENVELOPE_NAME = memberName.ENVELOPE_MEMBER_NAME
const RELEASE1 = 'v1.0.0'
const RECORDED_TAGS = recorded<Array<{ tag_name: string }>>('releases-list.json').map((r) => r.tag_name)
const SUPPORTED_FILE = ['scripts', 'release', 'supported-tags.json']
const hex = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex')
const download = (tag: string, name: string): string => `https://github.com/${REPOSITORY}/releases/download/${tag}/${encodeURIComponent(name)}`
const LATEST_DOWNLOAD = `https://github.com/${REPOSITORY}/releases/latest/download/${ENVELOPE_NAME}`

/** A yaml of the golden's shape with the three pins given; `without` drops a family's block. */
function pinsYaml(llama = 'b12110', whisper = 'v1.8.6', kiwix = '3.8.1', without?: string): string {
  let text = readFileSync(join(GOLDEN, 'runtime-sources.yaml'), 'utf8').replace('version: b13000', `version: ${llama}`).replace('version: v1.9.0', `version: ${whisper}`).replace("version: '3.9.0'", `version: '${kiwix}'`)
  if (without !== undefined) text = text.replace(new RegExp(`^${without}:\\n(?:  .*\\n)+`, 'm'), '')
  return text
}

/** The members with an install_as, as the golden payload names them (record §2.4, the members' row). */
const INSTALL_AS: ReadonlyArray<readonly [string, string]> = [
  ['read-me-first.txt', 'READ ME FIRST.txt'],
  ['start-hilbertraum.cmd', 'Start HilbertRaum.cmd'],
  ['start-hilbertraum.command', 'Start HilbertRaum.command']
]
/** Stand-in apply scripts (they do nothing) that carry the name table in the form check-draft reads (record §5.5). */
const applyCmd = (rows = INSTALL_AS): Buffer =>
  Buffer.from(`@echo off\r\nrem stand-in apply script: it does nothing\r\n${rows.map(([m, r]) => `rem hilbertraum-name-table: ${m}=${r}\r\n`).join('')}exit /b 0\r\n`, 'latin1')
const applySh = (rows = INSTALL_AS): Buffer => Buffer.from(`#!/bin/sh\n# stand-in apply script: it does nothing\n${rows.map(([m, r]) => `# hilbertraum-name-table: ${m}=${r}\n`).join('')}exit 0\n`, 'latin1')

/** The node.exe certificate table (its PROVENANCE.md) in a minimal PE32+ stand-in made here: headers, then the table. */
const NODE_CERT_TABLE = readFileSync(join(CD_FIXTURES, 'authenticode', 'node-24.13.0-certificate-table.der'))
function peStandIn(table: Buffer | null): Buffer {
  const head = Buffer.alloc(0x40 + 24 + 240) // the DOS header, the PE signature and COFF header, a PE32+ optional header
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
/** The certificate table with one byte changed: `at` found by `locate` in the table's bytes. */
function tableWith(locate: (t: Buffer) => number): Buffer {
  const t = Buffer.from(NODE_CERT_TABLE)
  const at = locate(t)
  if (!(at > 8 && at < t.length)) throw new Error('the byte to change was not found')
  t[at] ^= 0x01
  return t
}
const findAfter = (t: Buffer, hexText: string, from = 0): number => t.indexOf(Buffer.from(hexText, 'hex'), from)
/** The TSTInfo's messageImprint hash: the first 32-byte OCTET STRING after the token's content type. */
const imprintAt = (t: Buffer): number => findAfter(t, '0420', findAfter(t, '060b2a864886f70d0109100104')) + 2

interface LaterTag {
  readonly tag: string
  readonly yaml?: string
  readonly keys?: readonly Buffer[]
  /** Its published envelope's floors (a supported tag's floors stated at sale). */
  readonly requires?: Record<string, string>
}
interface UpdateFileSpec {
  readonly name: string
  /** The members after member 0 (the payload's names); every one by default. */
  readonly members?: readonly string[]
  readonly memberZero?: Buffer
  /** A member's bytes as packed, changed (a damaged member). */
  readonly change?: (name: string, bytes: Buffer) => Buffer
}
interface CdOptions {
  readonly stage?: 'pre' | 'post'
  readonly kind?: 'kit' | 'fix' | 'diy'
  readonly version?: string
  /** The release tag (v<version> by default); one that is no v* tag gets no local tag. */
  readonly tag?: string
  /** supported-tags.json at HEAD: its entries, or its bytes as they are. */
  readonly supported?: ReadonlyArray<Record<string, unknown>> | Buffer
  readonly release1Yaml?: string
  readonly release1Keys?: readonly Buffer[] | Buffer
  readonly release1Requires?: Record<string, string>
  readonly laterTags?: readonly LaterTag[]
  /** HEAD's keys.json (the release tag's own). */
  readonly ownKeys?: readonly Buffer[]
  /** Changes to the draft's payload (after the members' sizes and hashes are the scenario's). */
  readonly payload?: (p: Record<string, unknown>) => void
  readonly signers?: readonly BundleSignerLike[]
  readonly applyCmd?: Buffer
  readonly applySh?: Buffer
  /** The Windows app's bytes (the golden's stand-in text by default). */
  readonly exe?: Buffer
  readonly updateFiles?: readonly UpdateFileSpec[]
  /** An asset renamed on the draft and in the folder (a case variant). */
  readonly renameAsset?: readonly [string, string]
  readonly walk?: 'green' | 'missing' | 'red'
}
type BundleSignerLike = (typeof TEST_KEYS)[number]

interface CdWorld {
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
  readonly hashes: Map<string, { status: number; size: number; sha256: string }>
  walk: (sha: string) => GhAnswer
}

/** One release's payload of the golden's shape (version, floors; no min_upgrade_from), as its published envelope holds it. */
function tagPayload(version: string, requires: Record<string, string> | undefined): Buffer {
  const p = goldenPayload()
  delete p.min_upgrade_from
  p.version = version
  if (requires === undefined) delete p.requires
  else p.requires = requires
  p.files = (p.files as Array<Record<string, unknown>>).map((f) => ({ ...f, name: String(f.name).replace('1.2.0', version) }))
  return bytesOf(p)
}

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
    ownKeys: b64(o.ownKeys)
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
  commit('the release commit')
  if (tag.startsWith('v')) git('tag', tag)
  const remoteCommits = new Map<string, string>()
  for (const t of [RELEASE1, ...(o.laterTags ?? []).map((l) => l.tag), tag]) {
    const sha = (() => {
      try {
        return git('rev-parse', `refs/tags/${t}^{commit}`).trim()
      } catch {
        return git('rev-parse', 'HEAD').trim()
      }
    })()
    remoteCommits.set(t, sha)
  }
  const made = { checkout, remoteCommits }
  cdCheckouts.set(shape, made)
  return made
}

function cdWorld(label: string, o: CdOptions = {}): CdWorld {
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
  const payloadBytes = bytesOf(p)
  const envelope = handEnvelope(payloadBytes, o.signers ?? [TEST_KEYS[0]])
  const files = p.files as Array<Record<string, unknown>>
  const write = (name: string, bytes: Buffer): void => writeFileSync(join(assets, o.renameAsset?.[0] === name ? o.renameAsset[1] : name), bytes)
  write(ENVELOPE_NAME, envelope)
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
    ...[...(o.laterTags ?? [])].reverse().map((l) => ({ tag_name: l.tag, draft: false, prerelease: false })),
    { tag_name: RELEASE1, draft: false, prerelease: false },
    ...recorded<Array<Record<string, unknown>>>('releases-list.json')
  ]
  const fetches = new Map<string, { status: number; bytes: Buffer }>()
  const release1Envelope = handEnvelope(tagPayload('1.0.0', o.release1Requires ?? (goldenPayload().requires as Record<string, string>)), [TEST_KEYS[0]])
  fetches.set(download(RELEASE1, ENVELOPE_NAME), { status: 200, bytes: release1Envelope })
  for (const l of o.laterTags ?? []) fetches.set(download(l.tag, ENVELOPE_NAME), { status: 200, bytes: handEnvelope(tagPayload(l.tag.slice(1), l.requires ?? (goldenPayload().requires as Record<string, string>)), [signerOf(l.keys)]) })
  const latestRecorded = recorded('releases-latest.json')
  const envelopeEntry = (bytes: Buffer): Record<string, unknown> => ({ name: ENVELOPE_NAME, size: bytes.length, digest: `sha256:${hex(bytes)}`, state: 'uploaded' })
  let latest: Record<string, unknown>
  if (stage === 'post' && o.kind !== 'fix' && o.kind !== 'diy') {
    latest = { ...latestRecorded, tag_name: tag, assets: assetEntries }
    fetches.set(LATEST_DOWNLOAD, { status: 200, bytes: envelope })
  } else {
    latest = { ...latestRecorded, tag_name: RELEASE1, assets: [envelopeEntry(release1Envelope)] }
    fetches.set(LATEST_DOWNLOAD, { status: 200, bytes: release1Envelope })
  }
  if (stage === 'post') fetches.set(download(tag, ENVELOPE_NAME), { status: 200, bytes: envelope })
  const hashes = new Map<string, { status: number; size: number; sha256: string }>()
  for (const a of assetEntries) hashes.set(download(tag, a.name), { status: 200, size: a.size, sha256: a.digest.slice('sha256:'.length) })
  const run = recorded<Array<Record<string, unknown>>>('run-list-release-v0.1.66.json')[0]
  const walkKind = o.walk ?? 'green'
  const walk = (sha: string): GhAnswer =>
    walkKind === 'missing'
      ? (recorded('run-list-update-walk-missing.json') as unknown as GhAnswer)
      : { status: 0, stdout: JSON.stringify([{ ...run, headSha: sha, workflowName: 'update-walk', conclusion: walkKind === 'green' ? 'success' : 'failure' }]), stderr: '' }
  return { options: o, root, checkout, assets, tag, envelope, payload: p, releases, published, latest, remoteCommits, fetches, hashes, walk }
}

interface CheckRun {
  readonly refusal: string | null
  readonly lines: string[]
  readonly calls: string[][]
}
/** One run of the API over the world `w` (git without this box's settings); the refusal's text, or null when approved. */
async function runCheck(w: CdWorld, more: Partial<CheckOptions> = {}): Promise<CheckRun> {
  const lines: string[] = []
  const calls: string[][] = []
  const ok = (value: unknown): GhAnswer => ({ status: 0, stdout: JSON.stringify(value), stderr: '' })
  const io: CheckIo = {
    print: (line) => lines.push(line),
    gh: (args) => {
      calls.push(args)
      const key = args.join(' ')
      if (args[0] === 'release' && args[1] === 'view') {
        const r = w.releases.get(args[2])
        return r === undefined ? { status: 1, stdout: '', stderr: 'release not found' } : ok(r)
      }
      if (key === `api --paginate repos/${REPOSITORY}/releases?per_page=100`) return ok(w.published)
      if (key === `api repos/${REPOSITORY}/releases/latest`) return ok(w.latest)
      const commit = new RegExp(`^api repos/${REPOSITORY}/commits/refs/tags/(.+)$`).exec(key)
      if (commit !== null) {
        const sha = w.remoteCommits.get(commit[1])
        return sha === undefined ? { status: 1, stdout: '', stderr: 'HTTP 422' } : ok({ sha })
      }
      if (args[0] === 'run' && args[1] === 'list' && args.includes('update-walk.yml')) return w.walk(args[args.indexOf('--commit') + 1])
      return { status: 1, stdout: '', stderr: `unexpected gh call: ${key}` }
    },
    fetch: async (url) => w.fetches.get(url) ?? { status: 404, bytes: Buffer.alloc(0) },
    hashUrl: async (url) => w.hashes.get(url) ?? { status: 404, size: 0, sha256: '' }
  }
  const stage = w.options.stage ?? 'pre'
  const kind = w.options.kind ?? 'kit'
  const options: CheckOptions = { stage, tag: w.tag, kind, checkout: w.checkout, ...(stage === 'pre' && kind !== 'diy' ? { assets: w.assets } : {}), ...more }
  vi.stubEnv('GIT_CONFIG_GLOBAL', emptyGitConfig())
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1')
  try {
    await checkTool.checkDraft(options, io)
    return { refusal: null, lines, calls }
  } catch (err) {
    if (err instanceof checkTool.CheckRefusal) return { refusal: err.message, lines, calls }
    throw err
  } finally {
    vi.unstubAllEnvs()
  }
}
async function approved(w: CdWorld, more: Partial<CheckOptions> = {}): Promise<CheckRun> {
  const run = await runCheck(w, more)
  expect(run.refusal, run.lines.join('\n')).toBeNull()
  return run
}
async function refusedCheck(w: CdWorld, why: RegExp | string, more: Partial<CheckOptions> = {}): Promise<CheckRun> {
  const run = await runCheck(w, more)
  if (typeof why === 'string') expect(run.refusal).toBe(why)
  else expect(run.refusal ?? '(approved)').toMatch(why)
  expect(run.lines.some((l) => l.startsWith('check-draft: approved') || l.startsWith('check-draft: post-publish check passed'))).toBe(false)
  return run
}
const supportedEntry = (tag: string, support_end = '2029-12'): Record<string, unknown> => ({ tag, first_kit_build: '2027-01-20', support_end })
const matching = (re: RegExp): RegExp => re
/** Some printed line matches `re`. */
function expectLine(lines: readonly string[], re: RegExp): void {
  expect(lines.some((l) => re.test(l)), `no line matches ${re}:\n${lines.join('\n')}`).toBe(true)
}

describeTools('check-draft pre: approves a draft that passes every check of record §9.3 step 4 (T5.3)', () => {
  it('approves a Kit release over release 1 as the supported tag: every line of the check, every gh call read-only and on the repository', async () => {
    const w = cdWorld('approve')
    const run = await approved(w)
    const at = (prefix: string): number => run.lines.findIndex((l) => l.startsWith(`check-draft: ${prefix}`))
    expect(run.lines[at('scripts/release/supported-tags.json at HEAD')]).toMatch(/: 1 supported tag, oldest first: v1\.0\.0 \(first Kit 2027-01-20, support_end 2029-12\)$/)
    expect(run.lines).toContain("check-draft: the draft v1.2.0: 5 assets, each the assets folder's file of that name, size and sha256")
    expect(run.lines).toContain('check-draft: the envelope verifies under the keys.json of v1.0.0 (3 keys)')
    expect(run.lines).toContain(`check-draft: the payload keeps the writer duties; its version was compared with ${RECORDED_TAGS.length + 2} published releases for a case-only twin`)
    expect(run.lines).toContain('check-draft: min_upgrade_from 1.0.0: at or below the oldest supported tag in scope, v1.0.0')
    expect(run.lines).toContain("check-draft: release 1's reader accepts the payload on win32, darwin, linux running 1.0.0")
    expect(run.lines).toContain('check-draft: requires against the floors v1.0.0 stated at sale: win32 10.0.19045 (v1.0.0: 10.0.19045), darwin 13.0 (v1.0.0: 13.0), linux 2.31 (v1.0.0: 2.31)')
    expect(run.lines).toContain('check-draft: engine_min: compared with the pins of 2 release tags from release 1 (v1.0.0) on')
    expect(run.lines).toContain("check-draft: engine_min llama_cpp b12110: at or below b12110 (v1.0.0), the lowest of the family's pins")
    expect(run.lines).toContain(
      "check-draft: update-1.2.0.hrupdate: the stand-in snapshot (HEAD's update reader; no release-1 snapshot yet) checks it on win32, darwin, linux running 1.0.0 and stages every member; the name table of apply.cmd and apply.sh is the payload's install_as; the reader's notices, its clock at the payload's issued: none"
    )
    expect(run.lines).toContain('check-draft: HilbertRaum-1.2.0-portable.exe: no PE file: no Authenticode signature, so no timestamp to check')
    expect(run.lines[at('update walk:')]).toMatch(/^check-draft: update walk: run 44951740461 of update-walk\.yml on [0-9a-f]{40} is green$/)
    expect(run.lines).toContain('check-draft:   https://update-address.invalid/update/1.2.0')
    expect(run.lines).toContain('check-draft: warning: the update address is still the placeholder https://update-address.invalid (P11c types the real one, O15)')
    expect(run.lines.slice(-2)).toEqual(['check-draft: make_latest: publish with pre-release unticked and "Set as latest" ticked (a Kit release; G-11 (a))', 'check-draft: approved for publishing: v1.2.0 (kit)'])
    expect(run.calls.length).toBeGreaterThan(4)
    for (const args of run.calls) {
      expect(checkTool.isReadOnlyGh(args), args.join(' ')).toBe(true)
      expect(args.includes('--repo') ? args[args.indexOf('--repo') + 1] : args.find((a) => a.startsWith('repos/'))?.split('/').slice(1, 3).join('/'), args.join(' ')).toBe(REPOSITORY)
    }
  })

  it('before release 1 (no supported tag yet): verifies under the release tag’s own keys.json and says so; nothing to hold the floors to (Δ-79 row 38)', async () => {
    const run = await approved(cdWorld('approve-empty', { supported: [] }))
    expectLine(run.lines, matching(/^check-draft: scripts\/release\/supported-tags\.json at HEAD [0-9a-f]{40}: no supported tag yet$/))
    expect(run.lines).toContain('check-draft: the envelope verifies under the keys.json of v1.2.0 (no supported tag yet) (3 keys)')
    expect(run.lines).toContain('check-draft: requires win32 10.0.19045, darwin 13.0, linux 2.31: no supported Kit tag, so no floor stated at sale to compare')
  })

  it('approves a per-system update file beside the full one: the stand-in checks it on Windows only (record §4.4, T5.4’s groups)', async () => {
    const winOnly = ['HilbertRaum-1.2.0-portable.exe', 'apply.cmd', 'read-me-first.txt', 'start-hilbertraum.cmd']
    const run = await approved(cdWorld('approve-winonly', { updateFiles: [{ name: 'update-1.2.0.hrupdate' }, { name: 'update-1.2.0-windows.hrupdate', members: winOnly }] }))
    expectLine(run.lines, matching(/^check-draft: update-1\.2\.0-windows\.hrupdate: the stand-in snapshot .* checks it on win32 running 1\.0\.0 and stages every member; the name table of apply\.cmd is the payload's install_as; /))
  })

  it('warns, never refuses, at a supported tag past its support_end (G-25: it may leave the list)', async () => {
    const run = await approved(cdWorld('support-end', { supported: [supportedEntry(RELEASE1, '2020-01')] }))
    expect(run.lines).toContain('check-draft: warning: the supported tag v1.0.0 is past its support_end 2020-01: it may leave scripts/release/supported-tags.json (G-25)')
  })

  it('warns, never refuses, at a version over 24 bytes: every update.log line would say version=unknown (R9; record §5.3)', async () => {
    const run = await approved(cdWorld('long-version', { version: '1.2.0-abcdefghijklmnopqrst' }))
    expectLine(run.lines, matching(/^check-draft: warning: the version 1\.2\.0-abcdefghijklmnopqrst is 26 bytes: it imports, but every update\.log line then says version=unknown/))
  })
})

describeTools('check-draft pre: the draft and its assets (record §9.3 step 4; G-11 (a))', () => {
  it.each<[string, CdOptions, (w: CdWorld) => void, RegExp]>([
    ['a release published already', {}, (w) => (w.releases.get(w.tag)!.isDraft = false), /^the release v1\.2\.0 is published already, no draft: run the post-publish check \(post\)$/],
    ['a Kit release still flagged pre-release', {}, (w) => (w.releases.get(w.tag)!.isPrerelease = true), /^the Kit release v1\.2\.0 is still flagged pre-release: untick it on the draft first; Kits take stable releases only \(G-11 \(a\)\)$/],
    ['a fix release still flagged pre-release', { kind: 'fix', version: '1.0.1' }, (w) => (w.releases.get(w.tag)!.isPrerelease = true), /^the fix release v1\.0\.1 is still flagged pre-release/],
    ['an asset not uploaded', {}, (w) => ((w.releases.get(w.tag)!.assets as Array<Record<string, unknown>>)[0].state = 'starter'), /^the draft's asset .* is not uploaded \(starter\)$/],
    ['an asset GitHub states no sha256 for', {}, (w) => delete (w.releases.get(w.tag)!.assets as Array<Record<string, unknown>>)[0].digest, /^the draft: GitHub states no sha256 for the asset /],
    ['an asset the folder does not hold', {}, (w) => (w.releases.get(w.tag)!.assets as Array<Record<string, unknown>>).push({ name: 'SHA256SUMS.txt', size: 1, digest: `sha256:${'0'.repeat(64)}`, state: 'uploaded' }), /^the assets folder holds no file named exactly SHA256SUMS\.txt, an asset of the draft$/],
    ['a folder file that is not the draft’s asset', {}, (w) => writeFileSync(join(w.assets, 'HilbertRaum-1.2.0.AppImage'), 'another app'), /^the assets folder's HilbertRaum-1\.2\.0\.AppImage is not the draft's asset \(its size or sha256 differs\)$/],
    ['a folder file that is no asset of the draft', {}, (w) => writeFileSync(join(w.assets, 'notes.txt'), 'x'), /^the assets folder holds notes\.txt, which is no asset of the draft$/]
  ])('refuses %s', async (_name, options, change, why) => {
    const w = cdWorld('draft', options)
    change(w)
    await refusedCheck(w, why)
  })

  it.each<[string, CdOptions, RegExp]>([
    ['no envelope', { renameAsset: [ENVELOPE_NAME, 'payload.json'] }, /^the draft carries no hilbertraum-release\.dsse\.json$/],
    ['the envelope in another letter case', { renameAsset: [ENVELOPE_NAME, 'HilbertRaum-release.dsse.json'] }, /^the draft's HilbertRaum-release\.dsse\.json is hilbertraum-release\.dsse\.json in another letter case$/],
    ['an app asset in another letter case than the payload’s', { renameAsset: ['HilbertRaum-1.2.0-portable.exe', 'hilbertraum-1.2.0-portable.exe'] }, /^the draft's asset hilbertraum-1\.2\.0-portable\.exe is the payload's HilbertRaum-1\.2\.0-portable\.exe in another letter case$/],
    ['an app the draft does not carry', { renameAsset: ['HilbertRaum-1.2.0.AppImage', 'other.AppImage'] }, /^the draft carries no asset named exactly HilbertRaum-1\.2\.0\.AppImage, an app of the payload$/],
    ['an app whose bytes are not the payload’s', { payload: (p) => ((p.files as Array<Record<string, unknown>>)[1].sha256 = 'a'.repeat(64)) }, /^the draft's HilbertRaum-1\.2\.0-portable\.exe is not the payload's \(its size or sha256 differs\)$/]
  ])('refuses %s, byte for byte by name', async (_name, options, why) => {
    await refusedCheck(cdWorld('names', options), why)
  })

  it('approves a DIY release flagged pre-release without an envelope; refuses one not flagged, or one carrying an envelope (G-11 (a), G-22, GAP-38)', async () => {
    const w = cdWorld('diy', { kind: 'diy' })
    w.releases.get(w.tag)!.assets = (w.releases.get(w.tag)!.assets as Array<Record<string, unknown>>).filter((a) => a.name !== ENVELOPE_NAME)
    const run = await approved(w)
    expect(run.lines.slice(-2)).toEqual(['check-draft: make_latest: publish with pre-release ticked: a DIY release never becomes Latest (G-11 (a); GAP-38)', 'check-draft: approved for publishing: v1.2.0 (diy)'])
    w.releases.get(w.tag)!.isPrerelease = false
    await refusedCheck(w, 'the DIY release v1.2.0 is not flagged pre-release: published so, it would become Latest, which serves no envelope (G-11 (a); GAP-38)')
    const withEnvelope = cdWorld('diy-envelope', { kind: 'diy' })
    await refusedCheck(withEnvelope, /^the DIY release v1\.2\.0 carries hilbertraum-release\.dsse\.json: only Kit and fix releases carry an envelope \(G-22\)/)
  })
})

describeTools('check-draft pre: the envelope under every supported tag’s key set (record §2.2, §2.7; Δ-79 row 14)', () => {
  it.each<[string, CdOptions, RegExp]>([
    ['signed by a key no supported tag holds', { signers: [OUTSIDE_KEY] }, /^the draft's hilbertraum-release\.dsse\.json verifies under no key of the keys\.json of v1\.0\.0 \(UPD-UNKNOWN-SIGNER\): every supported tag's key set must verify one of its signatures \(record §2\.2\)$/],
    [
      'signed by a key the second supported tag no longer holds (the custody rule: each supported tag verifies a signature)',
      { laterTags: [{ tag: 'v1.1.0', keys: [TEST_KEYS[1].spki, TEST_KEYS[2].spki] }], supported: [supportedEntry(RELEASE1), supportedEntry('v1.1.0')] },
      /^the draft's hilbertraum-release\.dsse\.json verifies under no key of the keys\.json of v1\.1\.0 \(UPD-UNKNOWN-SIGNER\): every supported tag's key set must verify one of its signatures \(record §2\.2\)$/
    ],
    ['a supported tag whose keys.json is empty, by name', { release1Keys: [] }, /^the keys\.json of v1\.0\.0 holds no key \(an empty key set\): the key ceremony comes first$/],
    ['a supported tag whose keys.json starts with a byte-order mark (never an empty set)', { release1Keys: Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(keysJsonText(TEST_KEYS.map((k) => k.spki)))]) }, /^the keys\.json of v1\.0\.0 does not read \(not-json-object\)$/],
    ['a supported tag the checkout does not hold', { supported: [supportedEntry('v0.9.0')] }, /^the checkout holds no tag v0\.9\.0: fetch every tag \(git fetch --tags\) first$/],
    ['before release 1, a release tag whose own keys.json is empty (before the key ceremony)', { supported: [], ownKeys: [] }, /^the keys\.json of v1\.2\.0 holds no key \(an empty key set\): the key ceremony comes first$/]
  ])('refuses %s', async (_name, options, why) => {
    await refusedCheck(cdWorld('keys', options), why)
  })

  it('approves an envelope with a second signature in a rotation overlap: each supported tag’s set verifies one of the two (record §2.2)', async () => {
    const w = cdWorld('rotation', { laterTags: [{ tag: 'v1.1.0', keys: [TEST_KEYS[1].spki] }], supported: [supportedEntry(RELEASE1), supportedEntry('v1.1.0')], signers: [TEST_KEYS[0], TEST_KEYS[1]] })
    const run = await approved(w)
    expect(run.lines).toContain('check-draft: the envelope verifies under the keys.json of v1.0.0 (3 keys), the keys.json of v1.1.0 (1 key)')
  })
})

describeTools('check-draft pre: supported-tags.json at HEAD (G-25; plan T5.3)', () => {
  it.each<[string, Buffer | ReadonlyArray<Record<string, unknown>>, RegExp]>([
    ['no JSON array', Buffer.from('{"tags":[]}\n'), /^scripts\/release\/supported-tags\.json at HEAD is no JSON array$/],
    ['a byte-order mark', Buffer.from('\u{FEFF}[]\n'), /^scripts\/release\/supported-tags\.json at HEAD does not read as JSON a writer writes \(byte-order-mark\)$/],
    ['a duplicate key', Buffer.from('[{"tag":"v1.0.0","tag":"v1.0.0","first_kit_build":"2027-01-20","support_end":"2029-12"}]\n'), /does not read as JSON a writer writes \(duplicate-key\)$/],
    ['an entry with another key', [{ ...supportedEntry(RELEASE1), line: '1.0' }], /^scripts\/release\/supported-tags\.json at HEAD entry 1 is not an object of exactly tag, first_kit_build, support_end$/],
    ['an entry without support_end', [{ tag: RELEASE1, first_kit_build: '2027-01-20' }], /entry 1 is not an object of exactly tag, first_kit_build, support_end$/],
    ['a tag that is no v<version>', [supportedEntry('1.0.0')], /entry 1's tag "1\.0\.0" is no release tag v<version>$/],
    ['a tag whose version breaks a writer duty', [supportedEntry('v1.0.0+b')], /entry 1's tag "v1\.0\.0\+b" is no release tag v<version>$/],
    ['a first_kit_build that names no day', [{ ...supportedEntry(RELEASE1), first_kit_build: '2027-02-30' }], /entry 1's first_kit_build "2027-02-30" is no date YYYY-MM-DD$/],
    ['a support_end that is no month', [supportedEntry(RELEASE1, '2029-12-31')], /entry 1's support_end "2029-12-31" is no month YYYY-MM$/],
    ['one tag twice in two letter cases', [supportedEntry('v1.0.0-rc.1'), supportedEntry('v1.0.0-RC.1')], /^scripts\/release\/supported-tags\.json at HEAD names v1\.0\.0-rc\.1 and v1\.0\.0-RC\.1, one tag$/]
  ])('refuses a list with %s', async (_name, supported, why) => {
    await refusedCheck(cdWorld('supported', { supported }), why)
  })

  it('reads the list committed at HEAD, never the working tree’s', async () => {
    // A clone of its own shape (this row writes its working tree).
    const w = cdWorld('supported-head', { supported: [supportedEntry(RELEASE1, '2029-11')] })
    writeFileSync(join(w.checkout, ...SUPPORTED_FILE), '[]\n')
    const run = await approved(w)
    expect(run.lines).toContain('check-draft: the envelope verifies under the keys.json of v1.0.0 (3 keys)')
  })
})

describeTools('check-draft pre: the payload (writer duties, the version, min_upgrade_from, release 1’s reader; Δ-79 rows 11, 19, 24)', () => {
  it.each<[string, (p: Record<string, unknown>) => void, RegExp]>([
    ['a summary without en', (p) => (p.summary = { de: 'Ein Test.' }), /^the envelope's payload breaks a writer duty: summary-no-en: /],
    ['group null', (p) => ((p.files as Array<Record<string, unknown>>)[0].group = null), /^the envelope's payload breaks a writer duty: group-null: /],
    ['a linux floor of three components', (p) => (p.requires = { win32: '10.0.19045', darwin: '13.0', linux: '2.31.1' }), /^the envelope's payload breaks a writer duty: floor-too-many-components: /],
    ['requires that is no object', (p) => (p.requires = []), /^the envelope's payload breaks a writer duty: requires-not-object: /],
    ['an engine_min above its own pin', (p) => (p.engine_min = { llama_cpp: 'b13001', whisper_cpp: 'v1.8.6', kiwix_tools: '3.8.1' }), /^the envelope's payload breaks a writer duty: engine-min-newer: /]
  ])('refuses %s through writer-duties.mjs', async (_name, change, why) => {
    await refusedCheck(cdWorld('duties', { payload: change }), why)
  })

  it('refuses a version that differs from a published release only in letter case: the published list is the case-twin duty’s real catch', async () => {
    const w = cdWorld('case-twin', { version: '1.2.0-rc1' })
    w.published.push({ tag_name: 'v1.2.0-RC1', draft: false, prerelease: true })
    await refusedCheck(w, /^the envelope's payload breaks a writer duty: version-case-twin: the version 1\.2\.0-rc1 differs from the release 1\.2\.0-RC1 only in letter case$/)
  })

  it.each<[string, CdOptions, RegExp]>([
    ['a payload of another version than the tag’s', { payload: (p) => (p.version = '1.2.1') }, /^the envelope's payload is the version 1\.2\.1, not the release tag v1\.2\.0's$/],
    ['a fix release with no supported tag of its line', { kind: 'fix' }, /^no supported tag is of the line 1\.2: a fix release is for a line whose Kits are supported$/],
    ['a min_upgrade_from above the oldest supported tag', { payload: (p) => (p.min_upgrade_from = '1.1.0') }, /^min_upgrade_from 1\.1\.0 is above the oldest supported tag v1\.0\.0: its Kits would need an in-between update$/],
    [
      'a fix release whose min_upgrade_from is above its line’s oldest supported tag',
      { kind: 'fix', version: '1.0.2', laterTags: [{ tag: 'v1.0.1' }], supported: [supportedEntry(RELEASE1), supportedEntry('v1.0.1')], payload: (p) => (p.min_upgrade_from = '1.0.1') },
      /^min_upgrade_from 1\.0\.1 is above the oldest supported tag v1\.0\.0 of the line 1\.0: /
    ],
    [
      'a Kit release a supported tag is not below (release 1’s reader: same or older)',
      { laterTags: [{ tag: 'v1.3.0' }], supported: [supportedEntry(RELEASE1), supportedEntry('v1.3.0')] },
      /^release 1's reader refuses the payload on win32 running 1\.3\.0 \(UPD-SAME-OR-OLDER\)$/
    ],
    ['a payload without the app of one system (a Kit carries all three)', { payload: (p) => (p.files = (p.files as Array<Record<string, unknown>>).filter((f) => f.group !== 'linux')) }, /^the payload does not declare the app of every system \(a Kit carries all three\)$/]
  ])('refuses %s', async (_name, options, why) => {
    await refusedCheck(cdWorld('payload', options), why)
  })

  it('approves a fix release of release 1’s line: its scope is the line’s supported tags, and Latest stays the newer line', async () => {
    const run = await approved(cdWorld('fix', { kind: 'fix', version: '1.0.1' }))
    expect(run.lines).toContain("check-draft: release 1's reader accepts the payload on win32, darwin, linux running 1.0.0")
    expect(run.lines.slice(-2)).toEqual([`check-draft: make_latest: publish with pre-release unticked and "Set as latest" unticked: Latest stays v1.0.0 (an older line's fix release; record §9.6)`, 'check-draft: approved for publishing: v1.0.1 (fix)'])
  })
})

describeTools('check-draft pre: the floors against those stated at sale (G-24 (a), record §9.3; Δ-79 row 22)', () => {
  it.each<[string, Record<string, string>, (p: Record<string, unknown>) => void, RegExp]>([
    ['a Windows floor above release 1’s', { win32: '10.0.19045', darwin: '13.0', linux: '2.31' }, (p) => (p.requires = { win32: '10.0.22000', darwin: '13.0', linux: '2.31' }), /^the release raises the win32 floor to 10\.0\.22000 over 10\.0\.19045, the floor the supported Kit tag v1\.0\.0 stated at sale: such a release goes to a floor line, never to Kits on that tag \(G-24 \(a\), G-25\)$/],
    ['a macOS floor where release 1 stated none', { win32: '10.0.19045', linux: '2.31' }, () => {}, /^the release raises the darwin floor to 13\.0 over none, the floor the supported Kit tag v1\.0\.0 stated at sale/],
    ['a glibc floor one minor above', { win32: '10.0.19045', darwin: '13.0', linux: '2.31' }, (p) => (p.requires = { win32: '10.0.19045', darwin: '13.0', linux: '2.32' }), /^the release raises the linux floor to 2\.32 over 2\.31/]
  ])('refuses %s, with no override', async (_name, release1Requires, change, why) => {
    await refusedCheck(cdWorld('floors', { release1Requires, payload: change }), why)
  })

  it('approves floors at or below those stated at sale, and none at all', async () => {
    await approved(cdWorld('floors-lower', { release1Requires: { win32: '10.0.22000', darwin: '14.0', linux: '2.35' } }))
    const run = await approved(cdWorld('floors-none', { payload: (p) => delete p.requires }))
    expect(run.lines).toContain('check-draft: requires against the floors v1.0.0 stated at sale: win32 none (v1.0.0: 10.0.19045), darwin none (v1.0.0: 13.0), linux none (v1.0.0: 2.31)')
  })

  it('refuses when a supported tag’s published envelope cannot be read: its floors stated at sale are unknown', async () => {
    const w = cdWorld('floors-404')
    w.fetches.delete(download(RELEASE1, ENVELOPE_NAME))
    await refusedCheck(w, /^the published envelope of the supported tag v1\.0\.0 cannot be read \(HTTP 404\): the floors it stated at sale are unknown$/)
  })
})

describeTools('check-draft pre: engine_min over every release tag from release 1 on, and the families they name (R14; record §2.4)', () => {
  it.each<[string, CdOptions, RegExp]>([
    ['an engine_min above release 1’s pin', { release1Yaml: pinsYaml('b12000') }, /^engine_min llama_cpp b12110 is above the pin b12000 of v1\.0\.0, a release a Kit may run: it is never above the lowest pin of its family from release 1 on \(G-35 \(a\); record §2\.4 engine_min\)$/],
    [
      'an engine_min above a later supported tag’s pin, though at release 1’s (the lowest over every tag, never the oldest’s)',
      { laterTags: [{ tag: 'v1.1.0', yaml: pinsYaml('b12110', 'v1.8.5') }], supported: [supportedEntry(RELEASE1), supportedEntry('v1.1.0')] },
      /^engine_min whisper_cpp v1\.8\.6 is above the pin v1\.8\.5 of v1\.1\.0, a release a Kit may run/
    ],
    [
      'a tag that left supported-tags.json: an offline Kit may still run it (N-6)',
      { laterTags: [{ tag: 'v1.1.0', yaml: pinsYaml('b12100') }], supported: [supportedEntry(RELEASE1)] },
      /^engine_min llama_cpp b12110 is above the pin b12100 of v1\.1\.0/
    ],
    ['a pair F-24’s order cannot compare (a family keeps its shape, N-3)', { release1Yaml: pinsYaml('v12.1') }, /^engine_min llama_cpp b12110 and the pin v12\.1 of v1\.0\.0 are in two tag shapes, which F-24's order cannot compare \(a family keeps its shape; record §2\.4\)$/],
    [
      'a release that drops a family release 1 names, unconfirmed (N-1)',
      {
        payload: (p) => {
          p.engines = { llama_cpp: 'b13000', whisper_cpp: 'v1.9.0' }
          p.engine_min = { llama_cpp: 'b12110', whisper_cpp: 'v1.8.6' }
        }
      },
      /^the release's engines lack kiwix_tools, which v1\.0\.0, v1\.2\.0 name: a dropped or re-keyed family is a breaking release behind G-35; confirm it with --confirm-engine-break kiwix_tools$/
    ]
  ])('refuses %s', async (_name, options, why) => {
    await refusedCheck(cdWorld('engines', options), why)
  })

  it('counts no tag before release 1: a pre-wave tag’s lower pin is no pin a Kit runs (release 1 = the first v* tag whose keys.json holds a key)', async () => {
    const run = await approved(cdWorld('engines-prewave'))
    expect(run.lines).toContain('check-draft: engine_min: compared with the pins of 2 release tags from release 1 (v1.0.0) on')
  })

  it('confirms a dropped family only with --confirm-engine-break, which prints a banner; refuses one that drops nothing', async () => {
    const drop = (p: Record<string, unknown>): void => {
      p.engines = { llama_cpp: 'b13000', whisper_cpp: 'v1.9.0' }
      p.engine_min = { llama_cpp: 'b12110', whisper_cpp: 'v1.8.6' }
    }
    const w = cdWorld('engines-break', { payload: drop })
    const run = await approved(w, { confirmEngineBreak: ['kiwix_tools'] })
    expect(run.lines).toContain('check-draft: ENGINE BREAK CONFIRMED: the release drops the engine family kiwix_tools, which v1.0.0, v1.2.0 name (a breaking release behind G-35, confirmed by the owner)')
    await refusedCheck(cdWorld('engines-break-none'), '--confirm-engine-break names kiwix_tools, which this release does not drop', { confirmEngineBreak: ['kiwix_tools'] })
  })

  it('refuses a checkout that lacks a published release tag: every tag is fetched first', async () => {
    const w = cdWorld('engines-tags')
    w.published.push({ tag_name: 'v1.1.0', draft: false, prerelease: false })
    await refusedCheck(w, 'the checkout lacks the release tag v1.1.0, which is published: fetch every tag (git fetch --tags) first')
  })
})

describeTools('check-draft pre: the stand-in snapshot over every update file (W-53; Δ-79 row 24 (4); R8)', () => {
  it.each<[string, CdOptions, RegExp]>([
    ['no update file', { updateFiles: [] }, /^the draft carries no update file \(\*\.hrupdate\)$/],
    ['an update file named in another letter case', { updateFiles: [{ name: 'update-1.2.0.HRUPDATE' }] }, /^the draft's update-1\.2\.0\.HRUPDATE ends with \.hrupdate in another letter case$/],
    ['an update file inside the HilbertRaum-* prefix', { updateFiles: [{ name: 'HilbertRaum-1.2.0.hrupdate' }] }, /^the update file HilbertRaum-1\.2\.0\.hrupdate is named inside the HilbertRaum-\* prefix/],
    [
      'an update file whose member 0 is empty (no envelope)',
      { updateFiles: [{ name: 'update-1.2.0.hrupdate', memberZero: Buffer.alloc(0) }] },
      /^the update file update-1\.2\.0\.hrupdate is refused by the stand-in snapshot on every system \(win32 running 1\.0\.0: UPD-FILE-DAMAGED; darwin running 1\.0\.0: UPD-FILE-DAMAGED; linux running 1\.0\.0: UPD-FILE-DAMAGED\)$/
    ],
    ['an update file without READ ME FIRST.txt, a required member', { updateFiles: [{ name: 'update-1.2.0.hrupdate', members: ['HilbertRaum-1.2.0-portable.exe', 'apply.cmd', 'start-hilbertraum.cmd'] }] }, /^the update file update-1\.2\.0\.hrupdate is refused by the stand-in snapshot on every system \(win32 running 1\.0\.0: UPD-FILE-DAMAGED/],
    ['an update file with a damaged member, found by the data pass', { updateFiles: [{ name: 'update-1.2.0.hrupdate', change: (n, b) => (n === 'start-hilbertraum.sh' ? Buffer.from(b.toString('latin1').toUpperCase(), 'latin1') : b) }] }, /^the update file update-1\.2\.0\.hrupdate's data pass ends UPD-FILE-DAMAGED, not staged$/],
    ['an update file whose apps are for Windows but which lacks apply.cmd', { updateFiles: [{ name: 'update-1.2.0.hrupdate', members: ['HilbertRaum-1.2.0-portable.exe', 'apply.sh', 'read-me-first.txt', 'start-hilbertraum.cmd'] }] }, /^the update file update-1\.2\.0\.hrupdate is refused by the stand-in snapshot on every system/]
  ])('refuses %s', async (_name, options, why) => {
    await refusedCheck(cdWorld('stand-in', options), why)
  })

  it('refuses an update file whose member 0 is another genuine envelope (the same payload, another key of the set), not the draft’s byte for byte', async () => {
    // Ed25519 signs deterministically, so the draft's envelope of this world is the one cdWorld writes for these inputs.
    const first = cdWorld('stand-in-env')
    const other = handEnvelope(Buffer.from(JSON.parse(first.envelope.toString('utf8')).payload as string, 'base64'), [TEST_KEYS[1]])
    await refusedCheck(cdWorld('stand-in-env-2', { updateFiles: [{ name: 'update-1.2.0.hrupdate', memberZero: other }] }), "the update file update-1.2.0.hrupdate's member 0 is not the draft's envelope byte for byte")
  })

  it('runs the reader with the payload’s issued as its clock (R8): an update file issued years before today, or far after it, gets no clock notice', async () => {
    for (const issued of ['2001-01-01T00:00:00Z', '2099-12-31T23:59:59Z']) {
      const run = await approved(cdWorld(`stand-in-issued-${issued.slice(0, 4)}`, { payload: (p) => (p.issued = issued) }))
      expectLine(run.lines, matching(/^check-draft: update-1\.2\.0\.hrupdate: the stand-in snapshot .* stages every member; .*; the reader's notices, its clock at the payload's issued: none$/))
    }
  })

  it.each<[string, CdOptions, RegExp]>([
    ['apply.cmd without a name table', { applyCmd: Buffer.from('@echo off\r\nexit /b 0\r\n', 'latin1') }, /^the update file update-1\.2\.0\.hrupdate's apply\.cmd holds no name table \(record §5\.5 "Name tables"\)$/],
    ['apply.sh giving a member another install_as', { applySh: applySh([['read-me-first.txt', 'READ ME FIRST.TXT'], ...INSTALL_AS.slice(1)]) }, /^the update file update-1\.2\.0\.hrupdate's apply\.sh name table gives read-me-first\.txt "READ ME FIRST\.TXT", the payload's install_as is "READ ME FIRST\.txt"$/],
    ['apply.cmd lacking a member', { applyCmd: applyCmd(INSTALL_AS.slice(0, 2)) }, /^the update file update-1\.2\.0\.hrupdate's apply\.cmd name table lacks start-hilbertraum\.command \(the payload's install_as "Start HilbertRaum\.command"\)$/],
    ['apply.sh naming a member without install_as', { applySh: applySh([...INSTALL_AS, ['start-hilbertraum.sh', 'start-hilbertraum.sh']]) }, /^the update file update-1\.2\.0\.hrupdate's apply\.sh name table names start-hilbertraum\.sh, which has no install_as in the payload$/],
    ['apply.cmd naming a member twice', { applyCmd: applyCmd([...INSTALL_AS, INSTALL_AS[0]]) }, /^the update file update-1\.2\.0\.hrupdate's apply\.cmd names read-me-first\.txt twice in its name table$/]
  ])('refuses %s (record §5.5 "Name tables"; Δ-79 row 15)', async (_name, options, why) => {
    await refusedCheck(cdWorld('name-table', options), why)
  })
})

describeTools('check-draft pre: an RFC 3161 timestamp on every signed Windows asset (record §9.5; plan T5.3)', () => {
  it('approves a signed program whose signature carries a valid RFC 3161 timestamp (node.exe 24.13.0’s certificate table, a real token)', async () => {
    const run = await approved(cdWorld('rfc3161', { exe: peStandIn(NODE_CERT_TABLE) }))
    expect(run.lines).toContain('check-draft: HilbertRaum-1.2.0-portable.exe: RFC 3161 timestamp 2026-01-12T18:54:58Z by CN=Microsoft Public RSA Time Stamping Authority')
  })

  it('says a PE file without a certificate table has nothing to check (an unsigned build)', async () => {
    const run = await approved(cdWorld('rfc3161-unsigned', { exe: peStandIn(null) }))
    expect(run.lines).toContain('check-draft: HilbertRaum-1.2.0-portable.exe: no certificate table: no Authenticode signature, so no timestamp to check')
  })

  it.each<[string, (t: Buffer) => number, string]>([
    ['the RFC 3161 attribute replaced by an unknown one', (t) => findAfter(t, '060a2b060104018237030301') + 11, 'a signature carries no RFC 3161 timestamp'],
    ['a messageImprint that is not the hash of the signature', (t) => imprintAt(t), 'its messageImprint is not the hash of the signature it countersigns'],
    ['a TSTInfo changed after it was signed (its serial number)', (t) => imprintAt(t) + 32 + 2 + t[imprintAt(t) + 33] - 1, "the token's messageDigest is not the hash of its TSTInfo"],
    ['a timestamp authority’s signature that does not verify', (t) => 8 + 4 + t.readUInt16BE(10) - 1, "the token's signature does not verify under its signer's certificate"]
  ])('refuses %s', async (_name, locate, fault) => {
    await refusedCheck(cdWorld('rfc3161-bad', { exe: peStandIn(tableWith(locate)) }), `the Windows asset HilbertRaum-1.2.0-portable.exe: ${fault}: without a valid RFC 3161 timestamp its signature dies with its certificate`)
  })

  it('refuses a certificate table that runs past the file', async () => {
    const pe = peStandIn(NODE_CERT_TABLE)
    await refusedCheck(cdWorld('rfc3161-cut', { exe: pe.subarray(0, pe.length - 100) }), /^the Windows asset HilbertRaum-1\.2\.0-portable\.exe: its certificate table runs past the file: /)
  })
})

describeTools('check-draft pre: the update walk, the link block, the throw-away key (W-35; C-18; Δ-79 row 23)', () => {
  it('refuses a Kit release without a green update-walk run (the recorded answer: the workflow does not exist yet), and approves it with the owner’s typed reason', async () => {
    const w = cdWorld('walk', { walk: 'missing' })
    await refusedCheck(w, /^no update-walk\.yml run could be read for [0-9a-f]{40} \(gh exit 1\): a release offered to Kits needs a green update walk on the tag's commit, or the owner's reason with --walk-waiver$/)
    const run = await approved(w, { walkWaiver: 'the walk machine is down; walked by hand on three systems' })
    expectLine(run.lines, matching(/^check-draft: WALK WAIVED: no update-walk\.yml run could be read for [0-9a-f]{40} \(gh exit 1\); the owner's reason, for the release record: "the walk machine is down; walked by hand on three systems"$/))
  })

  it('refuses a red update-walk run, and a tag whose commit on GitHub is not the checkout’s', async () => {
    await refusedCheck(cdWorld('walk-red', { walk: 'red' }), /^no green update-walk\.yml run on [0-9a-f]{40}: a release offered to Kits needs a green update walk/)
    const w = cdWorld('walk-commit')
    w.remoteCommits.set(w.tag, 'f'.repeat(40))
    await refusedCheck(w, /^the checkout's tag v1\.2\.0 is the commit [0-9a-f]{40}, the published tag the commit f{40}$/)
  })

  it('verifies a dry run under the throw-away key set alone: banners first and last, the tag need not be v<version>, nothing approved for publishing', async () => {
    const throwaway = makeBundleSigner()
    const w = cdWorld('throwaway', { tag: 'dryrun-1.2.0', signers: [throwaway], walk: 'missing' })
    const keys = join(w.root, 'throwaway-keys.json')
    writeFileSync(keys, keysJsonText([throwaway.spki]))
    const run = await approved(w, { throwawayKeys: keys, walkWaiver: 'a dry run' })
    expect(run.lines[0]).toBe('check-draft: THROW-AWAY KEY: the envelope is verified under a throw-away key set, for a dry run only; this run approves nothing for publishing')
    expect(run.lines.at(-1)).toBe("check-draft: THROW-AWAY KEY: the dry run's checks passed; nothing is approved for publishing")
    expect(run.lines.some((l) => l.startsWith('check-draft: approved for publishing'))).toBe(false)
    expect(run.lines).toContain(`check-draft: the envelope verifies under the throw-away keys.json ${keys} (1 key)`)
    // The supported tag's own key set does not verify the dry run's envelope: the override is the only way it passes.
    await refusedCheck(w, /^the draft's hilbertraum-release\.dsse\.json verifies under no key of the keys\.json of v1\.0\.0/, { walkWaiver: 'a dry run' })
  })

  it('refuses the throw-away key for the release whose tag is v<the version of package.json at HEAD>', async () => {
    const w = cdWorld('throwaway-real')
    const keys = join(w.root, 'throwaway-keys.json')
    writeFileSync(keys, keysJsonText([makeBundleSigner().spki]))
    await refusedCheck(w, "--throwaway-keys is refused for the release v1.2.0: it is the v* tag of apps/desktop/package.json's version 1.2.0 (a real release is verified under its tags' keys only)", { throwawayKeys: keys })
  })
})

describeTools('check-draft post: after every publish (record §9.3 step 6; GAP-38)', () => {
  it('passes a published Kit release: Latest is it, serves its envelope, every asset re-hashed from its public address', async () => {
    const run = await approved(cdWorld('post', { stage: 'post' }))
    expect(run.lines).toEqual([
      'check-draft: v1.2.0 is published (stable); Latest is v1.2.0',
      'check-draft: Latest serves its envelope: version 1.2.0, channel stable, verified under the keys.json of v1.0.0',
      "check-draft: 5 published assets re-hashed from their public addresses: each GitHub's sha256, each payload member the payload's",
      'check-draft: post-publish check passed: v1.2.0 (kit)'
    ])
  })

  it('refuses the recorded v0.1.66 as a DIY release: published without pre-release, it is Latest and serves no envelope (GAP-38)', async () => {
    const w = cdWorld('post-recorded', { stage: 'post', kind: 'diy' })
    w.releases.set('v0.1.66', recorded('release-view-v0.1.66.json'))
    w.latest = recorded('releases-latest.json')
    await refusedCheck(
      w,
      "the DIY release v0.1.66 was published without pre-release: it is Latest or may become it, and serves no envelope; every Kit's check reads 404 until Latest is re-pointed at a Kit release (GAP-38)",
      { tag: 'v0.1.66' }
    )
  })

  it.each<[string, CdOptions, (w: CdWorld) => void, RegExp]>([
    ['a release still a draft', { stage: 'post' }, (w) => (w.releases.get(w.tag)!.isDraft = true), /^the release v1\.2\.0 is still a draft: publish it first$/],
    ['a Kit release published as pre-release', { stage: 'post' }, (w) => (w.releases.get(w.tag)!.isPrerelease = true), /^the kit release v1\.2\.0 is flagged pre-release: Kits take stable releases only \(G-11 \(a\)\)$/],
    ['a Kit release that is not Latest', { stage: 'post' }, (w) => (w.latest = { ...w.latest, tag_name: RELEASE1 }), /^Latest is v1\.0\.0, not the Kit release v1\.2\.0: set it as latest \(G-11 \(a\)\)$/],
    ['Latest serving no envelope (the status-only stand-in, HTTP 404)', { stage: 'post' }, (w) => w.fetches.set(LATEST_DOWNLOAD, { status: 404, bytes: Buffer.alloc(0) }), /^releases\/latest\/download\/hilbertraum-release\.dsse\.json answers HTTP 404: Latest \(v1\.2\.0\) serves no envelope, so every Kit's check fails until Latest is re-pointed at a Kit release \(GAP-38\)$/],
    ['Latest serving an envelope no supported key set verifies', { stage: 'post' }, (w) => w.fetches.set(LATEST_DOWNLOAD, { status: 200, bytes: handEnvelope(Buffer.from(JSON.stringify(w.payload)), [OUTSIDE_KEY]) }), /^Latest's hilbertraum-release\.dsse\.json verifies under no key of the keys\.json of v1\.0\.0/],
    ['Latest serving another release’s envelope', { stage: 'post' }, (w) => w.fetches.set(LATEST_DOWNLOAD, { status: 200, bytes: w.fetches.get(download(RELEASE1, ENVELOPE_NAME))!.bytes }), /^Latest's hilbertraum-release\.dsse\.json is not v1\.2\.0's: its payload names the version "1\.0\.0"$/],
    ['Latest serving an envelope of another channel', { stage: 'post' }, (w) => w.fetches.set(LATEST_DOWNLOAD, { status: 200, bytes: handEnvelope(bytesOf({ ...w.payload, channel: 'beta' }), [TEST_KEYS[0]]) }), /^Latest's hilbertraum-release\.dsse\.json names the channel "beta", not stable$/],
    ['Latest serving bytes other than its envelope asset', { stage: 'post' }, (w) => w.fetches.set(LATEST_DOWNLOAD, { status: 200, bytes: handEnvelope(Buffer.from(JSON.stringify(w.payload)), [TEST_KEYS[0], TEST_KEYS[1]]) }), /^what releases\/latest\/download serves is not v1\.2\.0's hilbertraum-release\.dsse\.json asset$/],
    ['a published asset that does not re-hash to GitHub’s sha256', { stage: 'post' }, (w) => w.hashes.set(download(w.tag, 'HilbertRaum-1.2.0.AppImage'), { status: 200, size: 41, sha256: 'b'.repeat(64) }), /^the published asset HilbertRaum-1\.2\.0\.AppImage does not re-hash to GitHub's sha256 /],
    ['a published asset that cannot be fetched', { stage: 'post' }, (w) => w.hashes.delete(download(w.tag, 'update-1.2.0.hrupdate')), /^the published asset update-1\.2\.0\.hrupdate answers HTTP 404$/],
    ['a fix release that became Latest', { stage: 'post', kind: 'fix', version: '1.0.1' }, (w) => (w.latest = { ...w.latest, tag_name: 'v1.0.1' }), /^Latest is v1\.0\.1: an older line's fix release never becomes Latest; re-point Latest at the newer line's release \(record §9\.6\)$/],
    ['a DIY release that is Latest', { stage: 'post', kind: 'diy' }, (w) => (w.latest = { ...w.latest, tag_name: 'v1.2.0' }), /^Latest is the DIY release v1\.2\.0, which serves no envelope: every Kit's check reads 404 until Latest is re-pointed at a Kit release \(GAP-38\)$/]
  ])('refuses %s', async (_name, options, change, why) => {
    const w = cdWorld('post-refused', options)
    change(w)
    await refusedCheck(w, why)
  })

  it('passes a fix release of an older line while Latest stays the newer line’s release, and a DIY pre-release', async () => {
    const fix = cdWorld('post-fix', { stage: 'post', kind: 'fix', version: '1.0.1' })
    fix.latest = { ...fix.latest, tag_name: RELEASE1 }
    expect(core.version.compareSemver(semver('1.0.0'), semver('1.0.1'))).toBeLessThan(0)
    // Latest must be newer than the fix: a newer line's release (v1.1.0) stands as Latest.
    await refusedCheck(fix, /^Latest is v1\.0\.0: an older line's fix release never becomes Latest/)
    const newer = cdWorld('post-fix-newer', { stage: 'post', kind: 'fix', version: '1.0.1', laterTags: [{ tag: 'v1.1.0' }], supported: [supportedEntry(RELEASE1), supportedEntry('v1.1.0')] })
    const latestEnvelope = newer.fetches.get(download('v1.1.0', ENVELOPE_NAME))!.bytes
    newer.latest = { ...newer.latest, tag_name: 'v1.1.0', assets: [{ name: ENVELOPE_NAME, size: latestEnvelope.length, digest: `sha256:${hex(latestEnvelope)}`, state: 'uploaded' }] }
    newer.fetches.set(LATEST_DOWNLOAD, { status: 200, bytes: latestEnvelope })
    const run = await approved(newer)
    expect(run.lines.at(-1)).toBe('check-draft: post-publish check passed: v1.0.1 (fix)')
    const diy = cdWorld('post-diy', { stage: 'post', kind: 'diy' })
    expect((await approved(diy)).lines.at(-1)).toBe('check-draft: post-publish check passed: v1.2.0 (diy)')
  })
})

describe('check-draft calls gh to read only, and its command line (T5.3)', () => {
  it.each<[string, boolean]>([
    ['release view v1.2.0 --repo HilbertraumAI/HilbertRaum --json tagName', true],
    ['run list --repo HilbertraumAI/HilbertRaum --workflow update-walk.yml', true],
    ['api repos/HilbertraumAI/HilbertRaum/releases/latest', true],
    ['api --paginate repos/HilbertraumAI/HilbertRaum/releases?per_page=100', true],
    ['api -X GET repos/HilbertraumAI/HilbertRaum/releases', true],
    ['api -X POST repos/HilbertraumAI/HilbertRaum/releases', false],
    ['api --method=PATCH repos/HilbertraumAI/HilbertRaum/releases/1', false],
    ['api -XDELETE repos/HilbertraumAI/HilbertRaum/releases/1', false],
    ['api -f tag_name=v9 repos/HilbertraumAI/HilbertRaum/releases', false],
    ['api --input body.json repos/HilbertraumAI/HilbertRaum/releases', false],
    ['release create v1.2.0', false],
    ['release upload v1.2.0 file', false],
    ['release edit v1.2.0 --draft=false', false],
    ['release delete v1.2.0', false],
    ['workflow run update-walk.yml', false],
    ['run rerun 1', false]
  ])('gh %s → read-only %s', (args, readOnly) => {
    expect(checkTool.isReadOnlyGh(args.split(' '))).toBe(readOnly)
  })

  it.each<[string[], boolean]>([
    [['pre', '--tag', 'v1.2.0', '--kind', 'kit', '--checkout', 'c', '--assets', 'a'], true],
    [['post', '--tag', 'v1.2.0', '--kind', 'diy', '--checkout', 'c'], true],
    [['pre', '--tag', 'v1.2.0', '--kind', 'kit', '--checkout', 'c'], false],
    [['pre', '--tag', 'v1.2.0', '--kind', 'beta', '--checkout', 'c', '--assets', 'a'], false],
    [['post', '--tag', 'v1.2.0', '--kind', 'kit', '--checkout', 'c', '--throwaway-keys', 'k'], false],
    [['pre', '--tag', 'v1.2.0', '--kind', 'diy', '--checkout', 'c', '--throwaway-keys', 'k'], false],
    [['pre', '--tag', 'v1.2.0', '--tag', 'v1.2.1', '--kind', 'kit', '--checkout', 'c', '--assets', 'a'], false],
    [['pre', '--tag', 'v1.2.0', '--kind', 'kit', '--checkout', 'c', '--assets', 'a', '--walk-waiver', 'two\nlines'], false],
    [['publish', '--tag', 'v1.2.0'], false]
  ])('parses %j as %s', (argv, valid) => {
    const parsed = checkTool.parseArgs(argv)
    expect(parsed !== null && parsed !== 'help').toBe(valid)
  })

  it('documents the throw-away-key override in its help (and only there: never in the ritual), exits 0 for --help and 2 for a usage error', () => {
    const help = spawnSync(process.execPath, [CHECK_DRAFT, '--help'], { encoding: 'utf8', env: gitEnv(), windowsHide: true })
    expect(help.status).toBe(0)
    expect(help.stdout.trim()).toBe(checkTool.HELP)
    expect(checkTool.HELP).toMatch(/--throwaway-keys <keys\.json>\n {17}FOR THE DRY RUN ONLY: /)
    expect(checkTool.HELP).toContain("Refused when the release tag is v followed by the\n                 version of apps/desktop/package.json at the checkout's HEAD. Not part of the release ritual.")
    const usage = spawnSync(process.execPath, [CHECK_DRAFT, 'pre', '--tag', 'v1.2.0'], { encoding: 'utf8', env: gitEnv(), windowsHide: true })
    expect(usage.status).toBe(2)
    expect(usage.stderr).toMatch(/^check-draft: usage: /)
  })

  it.skipIf(!process.features.typescript)('prints one refusal line and exits 1 (a checkout that is no git checkout: refused before any gh call)', () => {
    const dir = tempRoot('release-tooling-cd-cli')
    const r = spawnSync(process.execPath, [CHECK_DRAFT, 'pre', '--tag', 'v1.2.0', '--kind', 'kit', '--checkout', dir, '--assets', dir], { encoding: 'utf8', env: gitEnv(), windowsHide: true })
    expect(r.status, r.stderr).toBe(1)
    expect(r.stderr.split(/\r?\n/).filter((l) => l.startsWith('check-draft:'))).toEqual([`check-draft: the checkout ${dir} is no git checkout at a commit; not approved`])
  })

  it('imports node built-ins, its siblings and the shared hook only (no tests/helpers/, no generator; CF-45)', () => {
    const specifiers = [...readFileSync(CHECK_DRAFT, 'utf8').matchAll(/^import\s[^']*'([^']+)'/gm)].map((m) => m[1])
    expect(specifiers.length).toBeGreaterThan(0)
    for (const s of specifiers) expect(s).toMatch(/^(?:node:[a-z/_]+|\.\/(?:trust-core|writer-duties|walk-build)\.mjs)$/)
  })

  it('commits supported-tags.json as the empty list before release 1 (Δ-79 row 38)', () => {
    expect(readFileSync(join(REPO_ROOT, ...SUPPORTED_FILE), 'utf8')).toBe('[]\n')
  })
})
