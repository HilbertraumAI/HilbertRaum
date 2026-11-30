import { describe, expect, it, vi } from 'vitest'
import { execFileSync, spawn, spawnSync } from 'node:child_process'
import { createCipheriv, createHash, generateKeyPairSync, pbkdf2Sync, randomBytes, scryptSync, sign, type KeyObject } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import * as fsp from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'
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
import { makeTarGz, makeUstarFile, ustarMember, type TarEntry } from '../helpers/archives'
import { tempRoot } from '../helpers/db-fixtures'
import { hangBudgetMs, testBudgetMs } from '../helpers/hang-budget'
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

/**
 * The writer-duty refusals of a release payload (Δ-79 rows 10, 11; Δ-39; the record wins), each a payload written here from
 * the golden by hand and the duty's code: the signer refuses each as CI's payload, and check-draft as the envelope's
 * (T5.7 m-7: one table for both tools, so the plan's rows 8 and 9 hold for each tool to the letter).
 */
const PAYLOAD_DUTY_TABLE = [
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
const CF52_DUTIES: Readonly<Record<string, string>> = {
  'edge-writer-duty-build-metadata-accepted': 'version-build-metadata',
  'edge-writer-duty-pre-release-case-accepted': 'version-case-twin',
  'edge-writer-duty-60-digit-major-accepted': 'version-long-number'
}
/** The CF-52 vectors: each one's payload (its envelope's, decoded), the version it runs at (a release the twin is looked for among), its duty. */
const cf52Payloads = (): Array<{ id: string; payload: Buffer; running: string; duty: string }> =>
  vectorFile<Vector>('negative', 'vectors-edges.json')
    .filter((v) => v.id.startsWith('edge-writer-duty-'))
    .map((v) => ({
      id: v.id,
      payload: Buffer.from((JSON.parse(envelopeBytes(v.envelope!).toString('utf8')) as { payload: string }).payload, 'base64'),
      running: (v.host as { runningVersion: string }).runningVersion,
      duty: CF52_DUTIES[v.id]
    }))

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
    const edges = cf52Payloads()
    expect(edges.map((v) => v.id).sort()).toEqual(Object.keys(CF52_DUTIES).sort())
    // The running versions of the vectors are release tags of the tag clone (the case-only twin is looked for among them).
    const runnings = [...new Set(edges.map((v) => v.running))]
    const s = signScenario('sign-cf52', { tags: runnings.map((r) => `v${r}`) })
    await withKey(encryptedPem(TEST_KEYS[0].privateKey), async (key) => {
      for (const v of edges) {
        const one = withCi(s, v.payload)
        const run = await runSigner(releaseOptions(one, key))
        expectRefused(run, one.envelope, new RegExp(`^CI's payload breaks a writer duty: ${v.duty}: `))
      }
    })
  })

  it.each(PAYLOAD_DUTY_TABLE)('refuses, through writer-duties.mjs and before the rebuild, a CI payload with %s (Δ-79 rows 10, 11; the record wins)', async (_label, ci, code) => {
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
// later tag a row names, and the release commit (v1.2.0, the golden's pins) with its supported-tags.json, tagged with the
// release tag (the list is read there, T5.3 review B-1). The envelope and the update files are signed here by test keys
// made in memory (C8); the payload is the golden's with apply scripts that carry a name table. GitHub's commit of every
// tag is the clone's own unless a row moves one (T5.3 review m-5).

interface GhAnswer {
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
interface CheckOptions {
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
const checkTool = await load<CheckDraftModule>('check-draft.mjs')
const CHECK_DRAFT = join(RELEASE, 'check-draft.mjs')
const CD_FIXTURES = join(DESKTOP_ROOT, 'tests', 'fixtures', 'release-tooling', 'check-draft')
const recorded = <T = Record<string, unknown>>(name: string): T => JSON.parse(readFileSync(join(CD_FIXTURES, 'gh-answers', name), 'utf8')) as T
const REPOSITORY = 'HilbertraumAI/HilbertRaum'
const ENVELOPE_NAME = memberName.ENVELOPE_MEMBER_NAME
/** CI's payload on the draft (release.yml's payload job, T5.5), the name written here from the workflow's file list. */
const PAYLOAD_ASSET = 'hilbertraum-release-payload.json'
const RELEASE1 = 'v1.0.0'
/** The host and the repository every gh call names in its arguments (T5.3 re-check N-4): `api --hostname`, `--repo`. */
const GH_HOSTNAME = 'github.com'
const GH_REPO_ARG = `${GH_HOSTNAME}/${REPOSITORY}`
/** The exact argument lists check-draft sends (its allow-list's forms). */
const ghApi = (path: string): string[] => ['api', '--hostname', GH_HOSTNAME, path]
const ghApiPaginated = (path: string): string[] => ['api', '--hostname', GH_HOSTNAME, '--paginate', path]
const ghReleaseView = (tag: string): string[] => ['release', 'view', tag, '--repo', GH_REPO_ARG, '--json', 'tagName,isDraft,isPrerelease,assets']
const ghRunList = (sha: string): string[] => ['run', 'list', '--repo', GH_REPO_ARG, '--workflow', 'update-walk.yml', '--commit', sha, '--json', 'databaseId,status,conclusion,headSha,workflowName,event']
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

// A timestamp made here (T5.3 review M-3: S9, S10, S11, S15): a throw-away timestamp authority, an ECDSA P-256 key pair
// made at test time in memory (its private half never leaves this process and is never written, C8) with a self-signed
// certificate built here in DER, whose RFC 3161 token countersigns a stand-in program signature inside a minimal
// Authenticode SignedData: the fields check-draft's reader reads (record §9.5). No real program, no real authority.
const derLength = (n: number): Buffer => {
  if (n < 0x80) return Buffer.from([n])
  const bytes: number[] = []
  for (let v = n; v > 0; v = Math.floor(v / 256)) bytes.unshift(v & 0xff)
  return Buffer.from([0x80 | bytes.length, ...bytes])
}
function tlv(tag: number, ...parts: Buffer[]): Buffer {
  const body = Buffer.concat(parts)
  return Buffer.concat([Buffer.from([tag]), derLength(body.length), body])
}
const derSeq = (...parts: Buffer[]): Buffer => tlv(0x30, ...parts)
const derSet = (...parts: Buffer[]): Buffer => tlv(0x31, ...parts)
const derOid = (hexText: string): Buffer => tlv(0x06, Buffer.from(hexText, 'hex'))
const derInt = (n: number): Buffer => tlv(0x02, Buffer.from([n]))
const derOctets = (bytes: Buffer): Buffer => tlv(0x04, bytes)
/** UTCTime (0x17, a certificate's validity) or GeneralizedTime (0x18, genTime) of an instant, to the second. */
const derTime = (tag: 0x17 | 0x18, d: Date): Buffer => tlv(tag, Buffer.from(`${d.toISOString().replace(/[-:T]/g, '').slice(tag === 0x17 ? 2 : 0, 14)}Z`, 'latin1'))
const DER_OID = {
  signedData: '2a864886f70d010702',
  data: '2a864886f70d010701',
  tstInfo: '2a864886f70d0109100104',
  contentType: '2a864886f70d010903',
  messageDigest: '2a864886f70d010904',
  rfc3161: '2b060104018237030301',
  nested: '2b060104018237020401',
  spcIndirectData: '2b060104018237020104',
  sha256: '608648016503040201',
  ecdsaSha256: '2a8648ce3d040302',
  commonName: '550403',
  extKeyUsage: '551d25',
  timeStamping: '2b06010505070308',
  codeSigning: '2b06010505070303'
} as const
const derName = (cn: string): Buffer => derSeq(derSet(derSeq(derOid(DER_OID.commonName), tlv(0x0c, Buffer.from(cn, 'utf8')))))
const TSA_NAME = 'release-tooling test TSA made at test time'
/** One WIN_CERTIFICATE (revision 2.0, type 2) around a ContentInfo, padded to eight bytes. */
function winCertificate(contentInfo: Buffer): Buffer {
  const length = 8 + contentInfo.length
  const entry = Buffer.alloc(Math.ceil(length / 8) * 8)
  entry.writeUInt32LE(length, 0)
  entry.writeUInt16LE(0x0200, 4)
  entry.writeUInt16LE(0x0002, 6)
  contentInfo.copy(entry, 8)
  return entry
}
interface MadeStamp {
  /** The purpose (extended key usage) of the authority's certificate; timeStamping by default. */
  readonly purpose?: string
  readonly validFrom?: Date
  readonly validTo?: Date
  /** The token's signed content-type attribute; TSTInfo by default. */
  readonly signedContentType?: string
  /** A nested signature (1.3.6.1.4.1.311.2.4.1) beside the stamped one, which carries no timestamp. */
  readonly unstampedNested?: boolean
}
/** A certificate table: one Authenticode SignedData whose signer carries a token of a fresh authority (genTime 2026-06-01T12:00:00Z). */
function madeStampTable(o: MadeStamp = {}): Buffer {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const algorithm = derSeq(derOid(DER_OID.ecdsaSha256))
  const sha256Algorithm = derSeq(derOid(DER_OID.sha256), tlv(0x05))
  const issuer = derName(TSA_NAME)
  const serial = derInt(0x2a)
  const purpose = tlv(0xa3, derSeq(derSeq(derOid(DER_OID.extKeyUsage), tlv(0x01, Buffer.from([0xff])), derOctets(derSeq(derOid(o.purpose ?? DER_OID.timeStamping))))))
  const validity = derSeq(derTime(0x17, o.validFrom ?? new Date('2026-01-01T00:00:00Z')), derTime(0x17, o.validTo ?? new Date('2027-01-01T00:00:00Z')))
  const tbs = derSeq(tlv(0xa0, derInt(2)), serial, algorithm, issuer, validity, issuer, publicKey.export({ type: 'spki', format: 'der' }), purpose)
  const certificate = derSeq(tbs, algorithm, tlv(0x03, Buffer.from([0]), sign('sha256', tbs, privateKey)))
  const programSignature = Buffer.alloc(64, 0x5a)
  const tstInfo = derSeq(derInt(1), derOid('2a0304'), derSeq(sha256Algorithm, derOctets(createHash('sha256').update(programSignature).digest())), derInt(7), derTime(0x18, new Date('2026-06-01T12:00:00Z')))
  const signedAttributes = Buffer.concat([
    derSeq(derOid(DER_OID.contentType), derSet(derOid(o.signedContentType ?? DER_OID.tstInfo))),
    derSeq(derOid(DER_OID.messageDigest), derSet(derOctets(createHash('sha256').update(tstInfo).digest())))
  ])
  const tokenSigner = derSeq(derInt(1), derSeq(issuer, serial), sha256Algorithm, tlv(0xa0, signedAttributes), algorithm, derOctets(sign('sha256', tlv(0x31, signedAttributes), privateKey)))
  const token = derSeq(derOid(DER_OID.signedData), tlv(0xa0, derSeq(derInt(3), derSet(sha256Algorithm), derSeq(derOid(DER_OID.tstInfo), tlv(0xa0, derOctets(tstInfo))), tlv(0xa0, certificate), derSet(tokenSigner))))
  const authenticode = (unsigned: Buffer | null): Buffer => {
    const signer = derSeq(derInt(1), derSeq(derName('release-tooling test publisher'), derInt(5)), sha256Algorithm, algorithm, derOctets(programSignature), ...(unsigned === null ? [] : [tlv(0xa1, unsigned)]))
    return derSeq(derOid(DER_OID.signedData), tlv(0xa0, derSeq(derInt(1), derSet(sha256Algorithm), derSeq(derOid(DER_OID.spcIndirectData), tlv(0xa0, derSeq(derInt(0)))), derSet(signer))))
  }
  const attributes = [derSeq(derOid(DER_OID.rfc3161), derSet(token))]
  if (o.unstampedNested === true) attributes.push(derSeq(derOid(DER_OID.nested), derSet(authenticode(null))))
  return winCertificate(authenticode(Buffer.concat(attributes)))
}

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
  /** A keys.json in the commit before the wave, which every recorded tag names. */
  readonly preWaveKeys?: Buffer
  /** A refs/replace/ entry in the clone that replaces release 1's keys.json blob by one holding these public halves. */
  readonly replaceRelease1Keys?: readonly Buffer[]
  /** Tags GitHub holds that the clone lacks (a clone not fetched since): deleted from the clone, GitHub's commit kept. */
  readonly unfetched?: readonly string[]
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
  /** The hashed downloads: every asset at its GitHub address and at the mirror's (`mirrorDownload`). */
  readonly hashes: Map<string, { status: number; size: number; sha256: string }>
  walk: (sha: string) => GhAnswer
}

/** The mirror these rows name (the owner's in the ritual; the tool names none): a reserved name, never resolved. */
const MIRROR = 'https://mirror.example.invalid/hilbertraum'
/** An asset's address at the mirror (record §9.9: `<mirror base>/<tag>/<asset name>`). */
const mirrorDownload = (tag: string, name: string): string => `${MIRROR}/${encodeURIComponent(tag)}/${encodeURIComponent(name)}`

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
    ownKeys: b64(o.ownKeys),
    untagged: o.untagged ?? false,
    headList: o.headList ?? null,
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
  commit('the release commit')
  const releaseCommit = git('rev-parse', 'HEAD').trim()
  if (!o.untagged) git('tag', tag)
  if (o.headList !== undefined) {
    put(SUPPORTED_FILE.join('/'), `${JSON.stringify(o.headList, null, 2)}\n`)
    commit('after the release tag')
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
  /** Every hashed download: its address and the cap the tool asked for. */
  readonly hashed: Array<{ url: string; maxBytes: number }>
}
/**
 * One run of the API over the world `w` (git without this box's settings); the refusal's text, or null when approved.
 * A Kit or fix release's post-publish check names the world's mirror (`MIRROR`) unless `more` says otherwise.
 */
async function runCheck(w: CdWorld, more: Partial<CheckOptions> = {}): Promise<CheckRun> {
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
/** The release's asset `name` as gh lists it (the draft's, or the published release's). */
const assetOf = (w: CdWorld, name: string): Record<string, unknown> => (w.releases.get(w.tag)!.assets as Array<Record<string, unknown>>).find((a) => a.name === name)!
/** An asset given other bytes on GitHub and in the assets folder alike (GitHub's size and sha256 are the new bytes'). */
function replaceAsset(w: CdWorld, name: string, bytes: Buffer): void {
  writeFileSync(join(w.assets, name), bytes)
  const asset = assetOf(w, name)
  asset.size = bytes.length
  asset.digest = `sha256:${hex(bytes)}`
  w.hashes.set(download(w.tag, name), { status: 200, size: bytes.length, sha256: hex(bytes) })
}
/** An asset added on GitHub and in the assets folder alike. */
function addAsset(w: CdWorld, name: string, bytes: Buffer): void {
  writeFileSync(join(w.assets, name), bytes)
  ;(w.releases.get(w.tag)!.assets as Array<Record<string, unknown>>).push({ name, size: bytes.length, digest: `sha256:${hex(bytes)}`, state: 'uploaded' })
  w.hashes.set(download(w.tag, name), { status: 200, size: bytes.length, sha256: hex(bytes) })
}
/** The lowest of the recorded releases' tags (the first tag the release-1 search reads). */
const LOWEST_RECORDED = [...RECORDED_TAGS].sort((a, b) => core.version.compareSemver(semver(a.slice(1)), semver(b.slice(1))))[0]

describeTools('check-draft pre: approves a draft that passes every check of record §9.3 step 4 (T5.3)', () => {
  it('approves a Kit release over release 1 as the supported tag: every line of the check, every gh call read-only and on the repository', async () => {
    const w = cdWorld('approve')
    const run = await approved(w)
    const at = (prefix: string): number => run.lines.findIndex((l) => l.startsWith(`check-draft: ${prefix}`))
    expect(run.lines[at('scripts/release/supported-tags.json at v1.2.0')]).toMatch(/^check-draft: scripts\/release\/supported-tags\.json at v1\.2\.0 \([0-9a-f]{40}\): 1 supported tag, oldest first: v1\.0\.0 \(first Kit 2027-01-20, support_end 2029-12\)$/)
    expect(run.lines).toContain(`check-draft: the checkout's tags read are GitHub's commits (${RECORDED_TAGS.length + 2} tags, v1.2.0 first); release 1 is v1.0.0`)
    // 6 with CI's payload, which the draft carries as release.yml makes it (T5.7 m-3; _Was:_ 5).
    expect(run.lines).toContain("check-draft: the draft v1.2.0: 6 assets, each the assets folder's file of that name, size and sha256")
    expect(run.lines).toContain(`check-draft: the draft's ${PAYLOAD_ASSET} (CI's payload) is the envelope's payload byte for byte`)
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
    expect(run.lines[at('update walk:')]).toMatch(/^check-draft: update walk: run 44951740461 of update-walk\.yml \(workflow "update-walk", event "push"\) on [0-9a-f]{40} is green$/)
    expect(run.lines).toContain('check-draft:   https://update-address.invalid/update/1.2.0')
    expect(run.lines).toContain('check-draft: warning: the update address is still the placeholder https://update-address.invalid (P11c types the real one, O15)')
    expect(run.lines.slice(-2)).toEqual(['check-draft: make_latest: publish with pre-release unticked and "Set as latest" ticked (a Kit release; G-11 (a))', 'check-draft: approved for publishing: v1.2.0 (kit)'])
    expect(run.calls.length).toBeGreaterThan(4)
    for (const args of run.calls) {
      expect(checkTool.isReadOnlyGh(args), args.join(' ')).toBe(true)
      // The host and the repository are in the arguments (T5.3 re-check N-4): api --hostname github.com, --repo github.com/….
      if (args[0] === 'api') {
        expect(args.slice(1, 3), args.join(' ')).toEqual(['--hostname', GH_HOSTNAME])
        expect(args.at(-1)?.split('/').slice(1, 3).join('/'), args.join(' ')).toBe(REPOSITORY)
      } else expect(args[args.indexOf('--repo') + 1], args.join(' ')).toBe(GH_REPO_ARG)
    }
  })

  it('before release 1 (no supported tag yet, and no v* tag but the release’s own holds a key): verifies under the release tag’s own keys.json and says so; nothing to hold the floors to (Δ-79 row 38; T5.3 review B-1)', async () => {
    const run = await approved(cdWorld('approve-empty', { supported: [], release1Keys: [] }))
    expectLine(run.lines, matching(/^check-draft: scripts\/release\/supported-tags\.json at v1\.2\.0 \([0-9a-f]{40}\): no supported tag yet$/))
    // The release's own tag is the lowest keyed one: "this release" (T5.3 re-check 2, N-2; T5.12; _Was:_ "release 1 is v1.2.0").
    expect(run.lines).toContain(`check-draft: the checkout's tags read are GitHub's commits (${RECORDED_TAGS.length + 2} tags, v1.2.0 first); release 1 is this release, v1.2.0`)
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
    const w = cdWorld('diy', { kind: 'diy', updateFiles: [] })
    w.releases.get(w.tag)!.assets = (w.releases.get(w.tag)!.assets as Array<Record<string, unknown>>).filter((a) => a.name !== ENVELOPE_NAME)
    const run = await approved(w)
    expect(run.lines.slice(-2)).toEqual(['check-draft: make_latest: publish with pre-release ticked: a DIY release never becomes Latest (G-11 (a); GAP-38)', 'check-draft: approved for publishing: v1.2.0 (diy)'])
    w.releases.get(w.tag)!.isPrerelease = false
    await refusedCheck(w, 'the DIY release v1.2.0 is not flagged pre-release: published so, it would become Latest, which serves no envelope (G-11 (a); GAP-38)')
    const withEnvelope = cdWorld('diy-envelope', { kind: 'diy' })
    await refusedCheck(withEnvelope, /^the DIY release v1\.2\.0 carries hilbertraum-release\.dsse\.json: only Kit and fix releases carry an envelope \(G-22\)/)
  })

  it.each<[string, CdOptions, (w: CdWorld) => void, RegExp]>([
    ['an update file (each holds an envelope as member 0)', { kind: 'diy' }, () => {}, /^the DIY release v1\.2\.0 carries update-1\.2\.0\.hrupdate: an update file holds an envelope as its member 0, and only Kit and fix releases carry one \(G-22\)$/],
    ['an asset not uploaded', { kind: 'diy', updateFiles: [] }, (w) => (assetOf(w, 'HilbertRaum-1.2.0.AppImage').state = 'starter'), /^the draft's asset HilbertRaum-1\.2\.0\.AppImage is not uploaded \(starter\)$/],
    ['an asset GitHub states no sha256 for', { kind: 'diy', updateFiles: [] }, (w) => delete assetOf(w, 'HilbertRaum-1.2.0.AppImage').digest, /^the draft: GitHub states no sha256 for the asset HilbertRaum-1\.2\.0\.AppImage$/]
  ])('refuses a DIY draft carrying %s: a DIY draft’s assets are looked at too (T5.3 review m-4)', async (_name, options, change, why) => {
    const w = cdWorld('diy-assets', options)
    w.releases.get(w.tag)!.assets = (w.releases.get(w.tag)!.assets as Array<Record<string, unknown>>).filter((a) => a.name !== ENVELOPE_NAME)
    change(w)
    await refusedCheck(w, why)
  })

  it('refuses a DIY draft while a published release tag is missing from the checkout: every tag is fetched first, whatever the kind (the re-check’s N1; T5.3 re-check N-1)', async () => {
    // Release 1 is published and keyed, the clone lacks its tag, and the list at the DIY draft's tag is empty.
    const w = cdWorld('diy-unfetched', { kind: 'diy', updateFiles: [], supported: [], unfetched: [RELEASE1] })
    w.releases.get(w.tag)!.assets = (w.releases.get(w.tag)!.assets as Array<Record<string, unknown>>).filter((a) => a.name !== ENVELOPE_NAME)
    await refusedCheck(w, 'the checkout lacks the release tag v1.0.0, which is published: fetch every tag (git fetch --tags) first')
  })

  // T5.7 m-3 (record §9.3 steps 1, 2, 4): a Kit or fix release's signed payload is held to CI's, the payload job's
  // hilbertraum-release-payload.json that release.yml puts on every draft, so a signer handed another --payload (made
  // locally from another inputs file, and the same inputs for its rebuild) is caught before the publish.
  const PAYLOAD_ABSENT = `the draft carries no ${PAYLOAD_ASSET}, CI's payload, which release.yml's payload job puts on every draft: a Kit or fix release's signed payload is held to CI's (record §9.3 step 4)`
  const PAYLOAD_DIFFERS = `the draft's ${PAYLOAD_ASSET} is not the envelope's payload byte for byte: the release was signed over another payload than CI's (the signer's --payload is the draft's ${PAYLOAD_ASSET}, record §9.3 step 2)`
  const FIX_101: CdOptions = { kind: 'fix', version: '1.0.1', laterTags: [{ tag: 'v1.1.0' }], latestTag: 'v1.1.0' }
  it.each<[string, CdOptions, (w: CdWorld) => void, string]>([
    ['a Kit release whose draft carries no CI payload', { payloadAsset: null }, () => {}, PAYLOAD_ABSENT],
    ['a Kit release signed over another payload than CI’s (another summary, as another inputs file gives)', {}, (w) => replaceAsset(w, PAYLOAD_ASSET, bytesOf({ ...w.payload, summary: { en: 'Signed from another inputs file.' } })), PAYLOAD_DIFFERS],
    ['a fix release whose draft carries no CI payload', { ...FIX_101, payloadAsset: null }, () => {}, PAYLOAD_ABSENT],
    ['a fix release whose CI payload holds the same values in other bytes (indented)', FIX_101, (w) => replaceAsset(w, PAYLOAD_ASSET, Buffer.from(JSON.stringify(w.payload, null, 2))), PAYLOAD_DIFFERS]
  ])('refuses %s: the envelope’s payload is the draft’s CI payload byte for byte (T5.7 m-3)', async (_name, options, change, why) => {
    const w = cdWorld('ci-payload', options)
    change(w)
    await refusedCheck(w, why)
  })

  it('approves a DIY draft with CI’s payload, without it, or with other bytes under its name: a DIY release carries no envelope to hold CI’s payload to, so the payload is neither required nor read (T5.7 m-3)', async () => {
    for (const [label, payloadAsset] of [['ci', undefined], ['none', null], ['other', Buffer.from('{"not":"the payload"}\n')]] as const) {
      const w = cdWorld(`diy-ci-payload-${label}`, { kind: 'diy', updateFiles: [], payloadAsset })
      w.releases.get(w.tag)!.assets = (w.releases.get(w.tag)!.assets as Array<Record<string, unknown>>).filter((a) => a.name !== ENVELOPE_NAME)
      expect((w.releases.get(w.tag)!.assets as Array<Record<string, unknown>>).some((a) => a.name === PAYLOAD_ASSET), label).toBe(payloadAsset !== null)
      const run = await approved(w)
      expect(run.lines.filter((l) => l.includes(PAYLOAD_ASSET)), label).toEqual([])
      expect(run.lines.at(-1), label).toBe('check-draft: approved for publishing: v1.2.0 (diy)')
    }
  })

  it('refuses a member other than an app among the draft’s assets whose bytes are not the payload’s (T5.3 review M-3, S5)', async () => {
    const w = cdWorld('names-doc')
    addAsset(w, 'read-me-first.txt', Buffer.from('another read-me\n'))
    await refusedCheck(w, "the draft's read-me-first.txt is not the payload's (its size or sha256 differs)")
  })

  it('refuses an envelope above the 4 MiB cap before it is read (T5.3 review M-3, S13)', async () => {
    const w = cdWorld('envelope-cap')
    replaceAsset(w, ENVELOPE_NAME, Buffer.concat([w.envelope, Buffer.alloc(envelope.ENVELOPE_MAX_BYTES + 1 - w.envelope.length, 0x20)]))
    await refusedCheck(w, `the draft's hilbertraum-release.dsse.json is larger than ${envelope.ENVELOPE_MAX_BYTES} bytes`)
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
    ['before release 1, a release tag whose own keys.json is empty (before the key ceremony)', { supported: [], release1Keys: [], ownKeys: [] }, /^the keys\.json of v1\.2\.0 holds no key \(an empty key set\): the key ceremony comes first$/]
  ])('refuses %s', async (_name, options, why) => {
    await refusedCheck(cdWorld('keys', options), why)
  })

  it('approves an envelope with a second signature in a rotation overlap: each supported tag’s set verifies one of the two (record §2.2)', async () => {
    const w = cdWorld('rotation', { laterTags: [{ tag: 'v1.1.0', keys: [TEST_KEYS[1].spki] }], supported: [supportedEntry(RELEASE1), supportedEntry('v1.1.0')], signers: [TEST_KEYS[0], TEST_KEYS[1]] })
    const run = await approved(w)
    expect(run.lines).toContain('check-draft: the envelope verifies under the keys.json of v1.0.0 (3 keys), the keys.json of v1.1.0 (1 key)')
  })

  // T5.3 review M-2 (probe P26): v1.1.0 is published and stable, offered to Kits, but no Kit batch was built from it, so it
  // is not listed; a Kit that updated to it embeds its key set (key 1 only).
  const unlisted: CdOptions = { release1Keys: [TEST_KEYS[0].spki], laterTags: [{ tag: 'v1.1.0', keys: [TEST_KEYS[1].spki] }], ownKeys: [TEST_KEYS[0].spki, TEST_KEYS[1].spki], latestTag: 'v1.1.0' }

  it('refuses an envelope that an unlisted published stable release’s key set does not verify: every set a Kit may embed, from the oldest supported tag up to the release (T5.3 review M-2, P26)', async () => {
    await refusedCheck(
      cdWorld('keys-unlisted', { ...unlisted, signers: [TEST_KEYS[0]] }),
      "the draft's hilbertraum-release.dsse.json verifies under no key of the keys.json of v1.1.0 (a published release) (UPD-UNKNOWN-SIGNER): a Kit may have updated to that published stable release and embeds its key set (record §9.3 step 4)"
    )
  })

  it('approves it signed for both sets, and names the unlisted set it used; a release flagged pre-release gives no set, since no Kit takes one (T5.3 review M-2)', async () => {
    const run = await approved(cdWorld('keys-unlisted-ok', { ...unlisted, signers: [TEST_KEYS[0], TEST_KEYS[1]] }))
    expect(run.lines).toContain('check-draft: the envelope verifies under the keys.json of v1.0.0 (1 key), the keys.json of v1.1.0 (a published release) (1 key)')
    const pre = await approved(cdWorld('keys-unlisted-pre', { release1Keys: [TEST_KEYS[0].spki], laterTags: [{ tag: 'v1.1.0', keys: [TEST_KEYS[1].spki], prerelease: true }], ownKeys: [TEST_KEYS[0].spki], signers: [TEST_KEYS[0]] }))
    expect(pre.lines).toContain('check-draft: the envelope verifies under the keys.json of v1.0.0 (1 key)')
  })

  it('stops the published releases’ sets below the release: a fix release need not verify under a newer line’s unlisted set, whose Kits never take it (T5.3 review M-2)', async () => {
    const w = cdWorld('keys-unlisted-above', { kind: 'fix', version: '1.0.1', release1Keys: [TEST_KEYS[0].spki], laterTags: [{ tag: 'v1.1.0', keys: [TEST_KEYS[1].spki] }], ownKeys: [TEST_KEYS[0].spki], latestTag: 'v1.1.0' })
    const run = await approved(w)
    expect(run.lines).toContain('check-draft: the envelope verifies under the keys.json of v1.0.0 (1 key)')
  })

  it('reads every tag’s keys.json as git stores it: a refs/replace/ entry in the clone does not change a tag’s key set (T5.3 review M-3, S12)', async () => {
    const w = cdWorld('keys-replace', { signers: [OUTSIDE_KEY], replaceRelease1Keys: [OUTSIDE_KEY.spki] })
    await refusedCheck(w, "the draft's hilbertraum-release.dsse.json verifies under no key of the keys.json of v1.0.0 (UPD-UNKNOWN-SIGNER): every supported tag's key set must verify one of its signatures (record §2.2)")
  })

  it('stops at a tag whose keys.json does not read while it looks for release 1, below the supported tags too (T5.3 review M-3, S20)', async () => {
    const bom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(keysJsonText(TEST_KEYS.map((k) => k.spki)))])
    await refusedCheck(cdWorld('keys-prewave', { preWaveKeys: bom }), `the keys.json of ${LOWEST_RECORDED} does not read (not-json-object)`)
  })
})

describeTools('check-draft pre: supported-tags.json at the release tag (G-25; plan T5.3; T5.3 review B-1)', () => {
  it.each<[string, Buffer | ReadonlyArray<Record<string, unknown>>, RegExp]>([
    ['no JSON array', Buffer.from('{"tags":[]}\n'), /^scripts\/release\/supported-tags\.json at v1\.2\.0 is no JSON array$/],
    ['a byte-order mark', Buffer.from('\u{FEFF}[]\n'), /^scripts\/release\/supported-tags\.json at v1\.2\.0 does not read as JSON a writer writes \(byte-order-mark\)$/],
    ['a duplicate key', Buffer.from('[{"tag":"v1.0.0","tag":"v1.0.0","first_kit_build":"2027-01-20","support_end":"2029-12"}]\n'), /does not read as JSON a writer writes \(duplicate-key\)$/],
    ['an entry with another key', [{ ...supportedEntry(RELEASE1), line: '1.0' }], /^scripts\/release\/supported-tags\.json at v1\.2\.0 entry 1 is not an object of exactly tag, first_kit_build, support_end$/],
    ['an entry without support_end', [{ tag: RELEASE1, first_kit_build: '2027-01-20' }], /entry 1 is not an object of exactly tag, first_kit_build, support_end$/],
    ['a tag that is no v<version>', [supportedEntry('1.0.0')], /entry 1's tag "1\.0\.0" is no release tag v<version>$/],
    ['a tag whose version breaks a writer duty', [supportedEntry('v1.0.0+b')], /entry 1's tag "v1\.0\.0\+b" is no release tag v<version>$/],
    ['a first_kit_build that names no day', [{ ...supportedEntry(RELEASE1), first_kit_build: '2027-02-30' }], /entry 1's first_kit_build "2027-02-30" is no date YYYY-MM-DD$/],
    ['a support_end that is no month', [supportedEntry(RELEASE1, '2029-12-31')], /entry 1's support_end "2029-12-31" is no month YYYY-MM$/],
    ['one tag twice in two letter cases', [supportedEntry('v1.0.0-rc.1'), supportedEntry('v1.0.0-RC.1')], /^scripts\/release\/supported-tags\.json at v1\.2\.0 names v1\.0\.0-rc\.1 and v1\.0\.0-RC\.1, one tag$/]
  ])('refuses a list with %s', async (_name, supported, why) => {
    await refusedCheck(cdWorld('supported', { supported }), why)
  })

  // T5.7 m-6: the release bump PR edits this file, and check-draft first reads it at the tag, after the tag exists; this row
  // reads the committed file on every PR through the very reading check-draft runs at the tag (as packaging.test.ts reads
  // the committed inputs file through make-payload).
  it('reads the committed scripts/release/supported-tags.json through check-draft’s own reading: every entry of it, in the list’s order oldest first (T5.7 m-6)', () => {
    const bytes = readFileSync(join(REPO_ROOT, ...SUPPORTED_FILE))
    const entries = checkTool.readSupportedTags(core, duties, bytes, 'HEAD')
    expect(Array.isArray(entries)).toBe(true)
    const written = JSON.parse(bytes.toString('utf8')) as Array<{ tag: string }>
    expect(entries.map((e) => e.tag).sort()).toEqual(written.map((e) => e.tag).sort())
    for (const e of entries) expect(e.tag, e.tag).toBe(`v${e.version}`)
  })

  it('reads the list committed at the release tag, never HEAD’s or the working tree’s (T5.3 review B-1)', async () => {
    // A clone of its own shape (this row writes its working tree): HEAD is a later commit whose list is empty.
    const w = cdWorld('supported-head', { supported: [supportedEntry(RELEASE1, '2029-11')], headList: [] })
    writeFileSync(join(w.checkout, ...SUPPORTED_FILE), '[]\n')
    const run = await approved(w)
    expect(run.lines).toContain('check-draft: the envelope verifies under the keys.json of v1.0.0 (3 keys)')
  })

  // T5.3 re-check, record gap 1 (record §9.3 step 4): once release 1 exists, an empty list stands for every published
  // stable release from release 1 on below the release, and every check that runs per supported tag runs for each.
  it.each<[string, CdOptions, string]>([
    [
      'the review’s P1: the release signed by a key only its own keys.json holds, which release 1’s key set refuses',
      { supported: [], release1Keys: [TEST_KEYS[0].spki], ownKeys: [TEST_KEYS[1].spki], signers: [TEST_KEYS[1]] },
      "the draft's hilbertraum-release.dsse.json verifies under no key of the keys.json of v1.0.0 (a published release, for the empty list) (UPD-UNKNOWN-SIGNER): the empty list stands for every published stable release from release 1 on, each a release Kits may run (record §9.3 step 4)"
    ],
    [
      'the review’s P1b: min_upgrade_from above release 1 and every floor raised, min_upgrade_from held to release 1 first',
      {
        supported: [],
        payload: (p) => {
          p.min_upgrade_from = '1.1.0'
          p.requires = { win32: '10.0.26100', darwin: '15.0', linux: '2.39' }
        }
      },
      'min_upgrade_from 1.1.0 is above the oldest supported tag v1.0.0: its Kits would need an in-between update'
    ]
  ])('refuses %s: an empty list once release 1 exists stands for every published stable release from release 1 on (T5.3 review B-1; T5.3 re-check, record gap 1)', async (_name, options, why) => {
    await refusedCheck(cdWorld('supported-empty', options), why)
  })

  it('approves a release cut before any Kit batch, its list still empty: every check that runs per supported tag runs for release 1, which the empty list stands for, and a line says so (T5.3 re-check, record gap 1)', async () => {
    // No min_upgrade_from: the stand-in then runs at release 1's version only because the empty list stands for it.
    const run = await approved(cdWorld('supported-stand-for', { supported: [], payload: (p) => delete p.min_upgrade_from }))
    expectLine(
      run.lines,
      matching(/^check-draft: scripts\/release\/supported-tags\.json at v1\.2\.0 \([0-9a-f]{40}\): no supported tag listed, and release 1 \(v1\.0\.0\) exists: the empty list stands for every published stable release from release 1 on below v1\.2\.0: v1\.0\.0 \(record §9\.3 step 4: no Kit batch built yet, or a list left empty by mistake\)$/)
    )
    expect(run.lines).toContain('check-draft: the envelope verifies under the keys.json of v1.0.0 (a published release, for the empty list) (3 keys)')
    expect(run.lines).toContain('check-draft: min_upgrade_from none: at or below the oldest supported tag in scope, v1.0.0')
    expect(run.lines).toContain("check-draft: release 1's reader accepts the payload on win32, darwin, linux running 0.0.0-0, 1.0.0")
    expect(run.lines).toContain('check-draft: requires against the floors v1.0.0 stated at sale: win32 10.0.19045 (v1.0.0: 10.0.19045), darwin 13.0 (v1.0.0: 13.0), linux 2.31 (v1.0.0: 2.31)')
    expectLine(run.lines, matching(/^check-draft: update-1\.2\.0\.hrupdate: the stand-in snapshot .* checks it on win32, darwin, linux running 1\.0\.0 and stages every member; /))
    // The list's own lines (first Kit build, support_end) do not apply to a release the empty list stands for.
    expect(run.lines.filter((l) => /support_end|first Kit/.test(l))).toEqual([])
    expect(run.lines.at(-1)).toBe('check-draft: approved for publishing: v1.2.0 (kit)')
  })

  it('refuses a floor above the one release 1 stated at sale under an empty list after release 1: the floors are held to the releases the empty list stands for (T5.3 re-check, record gap 1)', async () => {
    const w = cdWorld('supported-stand-for-floor', { supported: [], payload: (p) => (p.requires = { win32: '10.0.22000', darwin: '13.0', linux: '2.31' }) })
    await refusedCheck(w, 'the release raises the win32 floor to 10.0.22000 over 10.0.19045, the floor the supported Kit tag v1.0.0 stated at sale: such a release goes to a floor line, never to Kits on that tag (G-24 (a), G-25)')
  })

  it('approves a fix release of release 1’s line under an empty list: the fix scope is the line’s releases the empty list stands for (T5.3 re-check, record gap 1)', async () => {
    const run = await approved(cdWorld('supported-stand-for-fix', { kind: 'fix', version: '1.0.1', supported: [], laterTags: [{ tag: 'v1.1.0' }], latestTag: 'v1.1.0' }))
    expectLine(run.lines, matching(/: the empty list stands for every published stable release from release 1 on below v1\.0\.1: v1\.0\.0 \(/))
    expect(run.lines).toContain('check-draft: min_upgrade_from 1.0.0: at or below the oldest supported tag in scope, v1.0.0')
    expect(run.lines).toContain('check-draft: the kind: a fix release, below Latest (v1.1.0), whose line 1.1 is newer than 1.0')
    expect(run.lines.at(-1)).toBe('check-draft: approved for publishing: v1.0.1 (fix)')
  })

  it('runs with no supported tag, and says so, when no published stable release from release 1 on lies below the release (release 1 published as a pre-release; T5.3 re-check, record gap 1)', async () => {
    const w = cdWorld('supported-stand-for-none', { supported: [] })
    w.published = w.published.map((r) => (r.tag_name === RELEASE1 ? { ...r, prerelease: true } : r))
    const run = await approved(w)
    // The line names release 1 outside the set (T5.3 re-check 2, N-1; T5.12; _Was:_ the line ended at "(record §9.3 step 4)").
    expectLine(
      run.lines,
      matching(
        /^check-draft: scripts\/release\/supported-tags\.json at v1\.2\.0 \([0-9a-f]{40}\): no supported tag listed, and release 1 \(v1\.0\.0\) exists: no published stable release from release 1 on lies below v1\.2\.0, so the checks run with no supported tag \(record §9\.3 step 4\); release 1 \(v1\.0\.0\) is no published stable release on GitHub \(a pre-release, a draft or no release\): not verified under$/
      )
    )
    expect(run.lines).toContain('check-draft: the envelope verifies under the keys.json of v1.2.0 (no supported tag) (3 keys)')
    expect(run.lines).toContain('check-draft: requires win32 10.0.19045, darwin 13.0, linux 2.31: no supported Kit tag, so no floor stated at sale to compare')
  })

  it('warns that a non-empty list leaves out a published stable release from release 1 on below its oldest tag, the release it does not verify under (the re-check’s N4; T5.3 re-check N-3)', async () => {
    const K0 = TEST_KEYS[0].spki
    const K1 = TEST_KEYS[1].spki
    const run = await approved(cdWorld('supported-left-out', { release1Keys: [K0], laterTags: [{ tag: 'v1.1.0', keys: [K1] }], supported: [supportedEntry('v1.1.0')], ownKeys: [K1], signers: [TEST_KEYS[1]], latestTag: 'v1.1.0' }))
    expect(run.lines).toContain(
      'check-draft: warning: scripts/release/supported-tags.json at v1.2.0 leaves out v1.0.0, a published stable release from release 1 on below its oldest tag v1.1.0: not verified under (a support that ended at its support_end, G-25, or a forgotten entry: the tool cannot tell which; record §9.3 step 4)'
    )
    expect(run.lines).toContain('check-draft: the envelope verifies under the keys.json of v1.1.0 (1 key)')
  })

  // T5.3 re-check 2, N-1 (record §9.3 step 4, the sentence T5.12 built): both sets hold only what GitHub flags published
  // stable at the check, so when release 1 itself is not, the line already printed names it, not verified under: the
  // empty list's line, or a non-empty list's left-out warning (T5.3 disposition, N-1).
  const OUTSIDE = '; release 1 (v1.0.0) is no published stable release on GitHub (a pre-release, a draft or no release): not verified under'
  const LIST_AT = /^check-draft: scripts\/release\/supported-tags\.json at v1\.2\.0 \([0-9a-f]{40}\)/
  const releaseOneFlagged = (w: CdWorld): void => void (w.published = w.published.map((r) => (r.tag_name === RELEASE1 ? { ...r, prerelease: true } : r)))

  it('names release 1 outside the set in the empty list’s line: a stable v1.1.0 between, release 1 flagged pre-release (the re-check’s A-state; T5.3 re-check 2, N-1)', async () => {
    const w = cdWorld('supported-n1-empty', { supported: [], laterTags: [{ tag: 'v1.1.0' }], latestTag: 'v1.1.0' })
    releaseOneFlagged(w)
    const run = await approved(w)
    const listLine = run.lines.find((l) => LIST_AT.test(l))
    expect(listLine?.replace(LIST_AT, '')).toBe(`: no supported tag listed, and release 1 (v1.0.0) exists: the empty list stands for every published stable release from release 1 on below v1.2.0: v1.1.0 (record §9.3 step 4: no Kit batch built yet, or a list left empty by mistake)${OUTSIDE}`)
    expect(run.lines.filter((l) => l.startsWith('check-draft: warning: scripts/release/supported-tags.json'))).toEqual([])
    expect(run.lines).toContain('check-draft: the envelope verifies under the keys.json of v1.1.0 (a published release, for the empty list) (3 keys)')
  })

  it.each<[string, CdOptions, (w: CdWorld) => void, string]>([
    [
      'a list whose oldest tag v1.1.0 lies above release 1, which has no release on GitHub',
      { supported: [supportedEntry('v1.1.0')], laterTags: [{ tag: 'v1.1.0' }], latestTag: 'v1.1.0' },
      (w) => (w.published = w.published.filter((r) => r.tag_name !== RELEASE1)),
      `check-draft: warning: scripts/release/supported-tags.json at v1.2.0 starts at v1.1.0${OUTSIDE}`
    ],
    [
      'a list that leaves out a stable v1.0.1 too, release 1 flagged pre-release',
      { supported: [supportedEntry('v1.1.0')], laterTags: [{ tag: 'v1.0.1' }, { tag: 'v1.1.0' }], latestTag: 'v1.1.0' },
      releaseOneFlagged,
      `check-draft: warning: scripts/release/supported-tags.json at v1.2.0 leaves out v1.0.1, a published stable release from release 1 on below its oldest tag v1.1.0: not verified under (a support that ended at its support_end, G-25, or a forgotten entry: the tool cannot tell which; record §9.3 step 4)${OUTSIDE}`
    ]
  ])('names release 1 outside the set in the left-out warning: %s (T5.3 re-check 2, N-1)', async (_name, options, change, warning) => {
    const w = cdWorld('supported-n1-list', options)
    change(w)
    const run = await approved(w)
    expect(run.lines.find((l) => LIST_AT.test(l))?.replace(LIST_AT, '')).toBe(': 1 supported tag, oldest first: v1.1.0 (first Kit 2027-01-20, support_end 2029-12)')
    expect(run.lines.filter((l) => l.startsWith('check-draft: warning: scripts/release/supported-tags.json'))).toEqual([warning])
    expect(run.lines).toContain('check-draft: the envelope verifies under the keys.json of v1.1.0 (3 keys)')
  })

  it.each<[string, CdOptions, RegExp]>([
    [
      'release 1 lies above the release (an empty list; the check of an older release)',
      { version: '0.9.1', supported: [] },
      /^check-draft: scripts\/release\/supported-tags\.json at v0\.9\.1 \([0-9a-f]{40}\): no supported tag listed, and release 1 \(v1\.0\.0\) exists: no published stable release from release 1 on lies below v0\.9\.1, so the checks run with no supported tag \(record §9\.3 step 4\)$/
    ],
    ['release 1 is the list’s oldest tag (listed: verified under)', {}, /^check-draft: scripts\/release\/supported-tags\.json at v1\.2\.0 \([0-9a-f]{40}\): 1 supported tag, oldest first: v1\.0\.0 \(first Kit 2027-01-20, support_end 2029-12\)$/]
  ])('names nothing more when %s, though GitHub flags release 1 pre-release (T5.3 re-check 2, N-1)', async (_name, options, listLine) => {
    const w = cdWorld('supported-n1-not', options)
    releaseOneFlagged(w)
    const run = await runCheck(w)
    expectLine(run.lines, listLine)
    expect(run.lines.filter((l) => l.includes('is no published stable release on GitHub'))).toEqual([])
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

  // T5.7 m-7 (the plan's P5 rows 8 and 9, to the letter): the signer's table runs through check-draft too, each payload as
  // the draft's envelope carries it, and so do the three CF-52 versions; "2.34" and "2" are signed and approved alike.
  it.each(PAYLOAD_DUTY_TABLE)('refuses, through writer-duties.mjs, the signer’s table row: an envelope whose payload has %s (Δ-79 rows 10, 11; T5.7 m-7)', async (_label, bytes, code) => {
    await refusedCheck(cdWorld('duty-table', { payloadBytes: bytes }), new RegExp(`^the envelope's payload breaks a writer duty: ${code}: `))
  })

  it('refuses the three versions of negative/vectors-edges.json, each with its own duty, the case-only twin found among the published releases (CF-52; T5.7 m-7)', async () => {
    const edges = cf52Payloads()
    expect(edges.map((v) => v.id).sort()).toEqual(Object.keys(CF52_DUTIES).sort())
    for (const v of edges) {
      const w = cdWorld('cf52', { payloadBytes: v.payload })
      // Each vector's running version is a published release (1.0.0-RC1 the twin of 1.0.0-rc1; 1.0.0 is release 1).
      if (!w.published.some((r) => r.tag_name === `v${v.running}`)) w.published.push({ tag_name: `v${v.running}`, draft: false, prerelease: true })
      await refusedCheck(w, new RegExp(`^the envelope's payload breaks a writer duty: ${v.duty}: `))
    }
  })

  it.each(['2.34', '2'])('approves a Linux floor %j: the floor grammar and the writer duty hold it, as the signer signs it (Δ-39; T5.7 m-7)', async (linux) => {
    const floors = { ...(goldenPayload().requires as Record<string, string>), linux }
    const run = await approved(cdWorld(`floor-${linux}`, { release1Requires: floors, payload: (p) => (p.requires = floors) }))
    expect(run.lines).toContain(`check-draft: requires against the floors v1.0.0 stated at sale: win32 10.0.19045 (v1.0.0: 10.0.19045), darwin 13.0 (v1.0.0: 13.0), linux ${linux} (v1.0.0: ${linux})`)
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
    const run = await approved(cdWorld('fix', { kind: 'fix', version: '1.0.1', laterTags: [{ tag: 'v1.1.0' }], latestTag: 'v1.1.0' }))
    expect(run.lines).toContain("check-draft: release 1's reader accepts the payload on win32, darwin, linux running 1.0.0")
    expect(run.lines).toContain('check-draft: the kind: a fix release, below Latest (v1.1.0), whose line 1.1 is newer than 1.0')
    expect(run.lines.slice(-2)).toEqual([`check-draft: make_latest: publish with pre-release unticked and "Set as latest" unticked: Latest stays v1.1.0 (an older line's fix release; record §9.6)`, 'check-draft: approved for publishing: v1.0.1 (fix)'])
  })

  it.each<[string, CdOptions, string]>([
    ['a Kit release below Latest (the review’s P2: Latest would move back)', { version: '1.0.1', laterTags: [{ tag: 'v1.1.0' }], latestTag: 'v1.1.0' }, "the Kit release 1.0.1 is not above Latest (v1.1.0): a Kit release is above Latest and every published stable release (record §9.3 step 4); an older line's release is a fix release (--kind fix)"],
    ['a Kit release not above a published stable release that is not Latest', { laterTags: [{ tag: 'v1.3.0' }] }, "the Kit release 1.2.0 is not above the published stable release v1.3.0: a Kit release is above Latest and every published stable release (record §9.3 step 4); an older line's release is a fix release (--kind fix)"],
    ['a fix release above Latest (the review’s P11: a newer line checked with the fix scope)', { kind: 'fix', version: '1.0.5' }, "the fix release 1.0.5 is not below Latest (v1.0.0): a fix release is below Latest, whose line is newer (record §9.3 step 4, §9.6); the newest line's release is a Kit release (--kind kit)"],
    ['a fix release whose Latest is of its own line', { kind: 'fix', version: '1.0.1', laterTags: [{ tag: 'v1.0.2' }], latestTag: 'v1.0.2' }, "the fix release 1.0.1 is of the line 1.0, and so is Latest (v1.0.2): a fix release is below Latest, whose line is newer (record §9.3 step 4, §9.6); the newest line's release is a Kit release (--kind kit)"]
  ])('refuses %s: the kind is checked against the published releases (T5.3 review M-1)', async (_name, options, why) => {
    await refusedCheck(cdWorld('kind', options), why)
  })

  it.each<[string, (w: CdWorld) => void, string]>([
    ['equal to Latest', (w) => (w.latest = { ...w.latest, tag_name: 'v1.2.0' }), "the Kit release 1.2.0 is not above Latest (v1.2.0): a Kit release is above Latest and every published stable release (record §9.3 step 4); an older line's release is a fix release (--kind fix)"],
    [
      'equal to a published stable release (the re-check’s N8)',
      (w) => w.published.push({ tag_name: 'v1.2.0', draft: false, prerelease: false }),
      "the Kit release 1.2.0 is not above the published stable release v1.2.0: a Kit release is above Latest and every published stable release (record §9.3 step 4); an older line's release is a fix release (--kind fix)"
    ],
    ['whose Latest names no version', (w) => (w.latest = { ...w.latest, tag_name: 'nightly' }), 'Latest is nightly, which names no version: the kind cannot be checked against it']
  ])('refuses a Kit release %s: the kind is above Latest and every published stable release, never equal, and Latest is read as a version (T5.3 re-check N-5)', async (_name, change, why) => {
    const w = cdWorld('kind-equal')
    change(w)
    await refusedCheck(w, why)
  })

  // T5.11 review M2 (the withdrawal playbook's fix path): v1.1.0 was published stable, then withdrawn (retitled, Latest
  // re-pointed at v1.0.0); a release is still published stable after a retitle, so its key set counts too.
  it('approves a Kit release above a withdrawn stable release that is itself above Latest: the withdrawal’s fix path (T5.11 review M2; its refusal side is “a Kit release not above a published stable release that is not Latest”)', async () => {
    const run = await approved(cdWorld('kind-withdrawn', { laterTags: [{ tag: 'v1.1.0' }] }))
    expect(run.lines).toContain('check-draft: the envelope verifies under the keys.json of v1.0.0 (3 keys), the keys.json of v1.1.0 (a published release) (3 keys)')
    expect(run.lines).toContain('check-draft: the kind: a Kit release, above Latest (v1.0.0) and every published stable release')
    expect(run.lines.at(-1)).toBe('check-draft: approved for publishing: v1.2.0 (kit)')
  })

  it('approves a Kit release below a published release flagged pre-release: a pre-release is no stable release (T5.3 review M-1)', async () => {
    const run = await approved(cdWorld('kind-pre', { laterTags: [{ tag: 'v1.3.0', prerelease: true }] }))
    expect(run.lines).toContain('check-draft: the kind: a Kit release, above Latest (v1.0.0) and every published stable release')
  })

  it('warns, never refuses, when issued is more than a day after or a year before this computer’s clock, as a Kit’s reader would take it (T5.3 review m-9)', async () => {
    const at = (ms: number): string => new Date(Math.floor(ms / 1000) * 1000).toISOString().replace('.000Z', 'Z')
    const day = payloadModule.ISSUED_FUTURE_MS
    const ahead = at(Date.now() + 2 * day)
    const behind = at(Date.now() - payloadModule.ISSUED_OLD_MS - 2 * day)
    const now = at(Date.now())
    const warned = async (issued: string): Promise<string[]> => (await approved(cdWorld(`issued-${issued.slice(0, 10)}`, { payload: (p) => (p.issued = issued) }))).lines.filter((l) => l.includes(' issued '))
    expect(await warned(ahead)).toEqual([expect.stringMatching(new RegExp(`^check-draft: warning: the payload's issued ${ahead} is more than one day after this computer's clock \\([0-9TZ:-]+\\): a Kit that imports it before then shows UPD-ISSUED-IN-FUTURE$`))])
    expect(await warned(behind)).toEqual([expect.stringMatching(new RegExp(`^check-draft: warning: the payload's issued ${behind} is more than one year before this computer's clock \\([0-9TZ:-]+\\): a Kit that imports it now shows UPD-OLD-FILE$`))])
    expect(await warned(now)).toEqual([])
  })

  it('does not warn while issued is less than one day after this computer’s clock: a few hours of clock skew is no notice a Kit shows (T5.3 re-check N-5)', async () => {
    const issued = new Date(Math.floor((Date.now() + 12 * 3_600_000) / 1000) * 1000).toISOString().replace('.000Z', 'Z')
    const run = await approved(cdWorld('issued-hours', { payload: (p) => (p.issued = issued) }))
    expect(run.lines.filter((l) => l.includes(' issued '))).toEqual([])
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

  it.each<[string, (w: CdWorld) => Buffer, string]>([
    ['is another release’s (S3)', () => handEnvelope(tagPayload('1.0.5', goldenPayload().requires as Record<string, string>), [TEST_KEYS[0]]), "the published envelope of the supported tag v1.0.0 is not that release's"],
    ['does not verify under the tag’s keys.json (S4)', () => handEnvelope(tagPayload('1.0.0', goldenPayload().requires as Record<string, string>), [OUTSIDE_KEY]), 'the published envelope of the supported tag v1.0.0 does not verify under its keys.json (UPD-UNKNOWN-SIGNER)'],
    ['is larger than the 4 MiB envelope cap (m-10)', (w) => Buffer.concat([w.fetches.get(download(RELEASE1, ENVELOPE_NAME))!.bytes, Buffer.alloc(envelope.ENVELOPE_MAX_BYTES, 0x20)]), `the published envelope of the supported tag v1.0.0 is larger than ${envelope.ENVELOPE_MAX_BYTES} bytes`]
  ])('refuses when a supported tag’s published envelope %s: its floors stated at sale are not known (T5.3 review M-3, m-10)', async (_name, served, why) => {
    const w = cdWorld('floors-envelope')
    w.fetches.set(download(RELEASE1, ENVELOPE_NAME), { status: 200, bytes: served(w) })
    await refusedCheck(w, why)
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

  // T5.3 review m-2 (probes P4, P4b): a line that holds the table's mark is of the form, with its own script's comment sign.
  const shWith = (extra: string): Buffer => Buffer.concat([applySh(), Buffer.from(extra, 'latin1')])
  const cmdOf = (rows: string): Buffer => Buffer.from(`@echo off\r\n${rows}exit /b 0\r\n`, 'latin1')
  const cmdRows = (sign: string): string => INSTALL_AS.map(([m, r]) => `${sign} hilbertraum-name-table: ${m}=${r}\r\n`).join('')
  it.each<[string, CdOptions, string]>([
    ['apply.sh with a line whose sign has no space after it', { applySh: shWith('#hilbertraum-name-table: start-hilbertraum.sh=OTHER.sh\n') }, 'apply.sh has a line not of the form at line 7'],
    ['apply.sh with an indented line', { applySh: shWith('  # hilbertraum-name-table: read-me-first.txt=ANOTHER.txt\n') }, 'apply.sh has a line not of the form at line 7'],
    ['apply.sh with two spaces after the sign', { applySh: shWith('#  hilbertraum-name-table: read-me-first.txt=THIRD.txt\n') }, 'apply.sh has a line not of the form at line 7'],
    ['apply.sh with a line in apply.cmd’s comment sign', { applySh: shWith('rem hilbertraum-name-table: read-me-first.txt=READ ME FIRST.txt\n') }, "apply.sh has a line with the other script's comment sign at line 7"],
    ['apply.cmd whose table lines carry apply.sh’s sign (cmd would run each as a command)', { applyCmd: cmdOf(cmdRows('#')) }, "apply.cmd has a line with the other script's comment sign at line 2"],
    ['apply.cmd with a Rem line', { applyCmd: cmdOf(`${cmdRows('rem')}Rem hilbertraum-name-table: read-me-first.txt=X.txt\r\n`) }, "apply.cmd has a line not of the form at line 5"],
    ['apply.cmd with an @rem line', { applyCmd: cmdOf(`${cmdRows('REM')}@rem hilbertraum-name-table: read-me-first.txt=Y.txt\r\n`) }, "apply.cmd has a line not of the form at line 5"]
  ])('refuses %s (T5.3 review m-2; record §5.5 "Name tables")', async (_name, options, fault) => {
    await refusedCheck(cdWorld('name-table-form', options), `the update file update-1.2.0.hrupdate's ${fault} in its name table`)
  })

  it('reads both apply.cmd signs it takes, :: and REM, beside rem (record §5.5 "Name tables")', async () => {
    const rows = INSTALL_AS.map(([m, r], i) => `${['::', 'REM', 'rem'][i]} hilbertraum-name-table: ${m}=${r}\r\n`).join('')
    await approved(cdWorld('name-table-signs', { applyCmd: cmdOf(rows) }))
  })

  it('refuses a file that carries a system’s app but is refused on that system (the review’s P14: the Windows and macOS apps, no apply.sh; T5.3 review M-3, S1)', async () => {
    const members = ['HilbertRaum-1.2.0-mac-arm64.app.zip', 'HilbertRaum-1.2.0-portable.exe', 'apply.cmd', 'read-me-first.txt', 'start-hilbertraum.cmd', 'start-hilbertraum.command']
    await refusedCheck(cdWorld('stand-in-carried', { updateFiles: [{ name: 'update-1.2.0.hrupdate', members }] }), 'the update file update-1.2.0.hrupdate carries the darwin app but the stand-in snapshot refuses it on darwin running 1.0.0 (UPD-NO-HELPER)')
  })

  it.each<[string, UpdateFileSpec[], string]>([
    ['a file that carries no app (the review’s P3)', [{ name: 'update-1.2.0.hrupdate', members: ['apply.sh', 'read-me-first.txt'] }], 'the update file update-1.2.0.hrupdate carries no app of 1.2.0'],
    ['update files that leave Windows and macOS without one (the review’s P3b)', [{ name: 'update-1.2.0-linux.hrupdate', members: ['HilbertRaum-1.2.0.AppImage', 'start-hilbertraum.sh', 'apply.sh', 'read-me-first.txt'] }], "no update file carries the win32, darwin app: together the update files carry every system's (one full file does)"]
  ])('refuses %s (T5.3 review m-1)', async (_name, updateFiles, why) => {
    await refusedCheck(cdWorld('stand-in-systems', { updateFiles }), why)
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

  it('refuses a signature block with no signer: a signed program without a timestamp is a fault, never "signed" (the review’s P5; T5.3 review m-3)', async () => {
    // A SignedData of version 1, no digest algorithm, id-data content and an empty signer set (the review's probe P5).
    const signedData = Buffer.from('3014' + '020101' + '3100' + '300b06092a864886f70d010701' + '3100', 'hex')
    const table = winCertificate(derSeq(derOid(DER_OID.signedData), tlv(0xa0, signedData)))
    await refusedCheck(cdWorld('rfc3161-no-signer', { exe: peStandIn(table) }), 'the Windows asset HilbertRaum-1.2.0-portable.exe: a signature block has no signer: without a valid RFC 3161 timestamp its signature dies with its certificate')
  })

  it('approves a token made here by a throw-away timestamp authority, so the rows below change one thing each', async () => {
    const run = await approved(cdWorld('rfc3161-made', { exe: peStandIn(madeStampTable()) }))
    expect(run.lines).toContain(`check-draft: HilbertRaum-1.2.0-portable.exe: RFC 3161 timestamp 2026-06-01T12:00:00Z by CN=${TSA_NAME}`)
  })

  it.each<[string, MadeStamp, string]>([
    ['whose certificate lacks the timeStamping purpose (S9)', { purpose: DER_OID.codeSigning }, "the token's certificate has no timeStamping purpose"],
    ['whose genTime is outside its certificate’s validity (S10)', { validFrom: new Date('2026-07-01T00:00:00Z') }, "its genTime is outside the token certificate's validity"],
    ['whose genTime is after its certificate’s validity ended (S10’s other side; T5.3 re-check N-5)', { validTo: new Date('2026-05-01T00:00:00Z') }, "its genTime is outside the token certificate's validity"],
    ['beside a nested signature that carries no timestamp (S11)', { unstampedNested: true }, 'a signature carries no RFC 3161 timestamp'],
    ['whose signed content type is no TSTInfo (S15)', { signedContentType: DER_OID.data }, "the token's signed content type is no TSTInfo"]
  ])('refuses a token made here %s (T5.3 review M-3)', async (_name, stamp, fault) => {
    await refusedCheck(cdWorld('rfc3161-made-bad', { exe: peStandIn(madeStampTable(stamp)) }), `the Windows asset HilbertRaum-1.2.0-portable.exe: ${fault}: without a valid RFC 3161 timestamp its signature dies with its certificate`)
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

  it.each<[string, CdOptions]>([
    ['v1.2.0, the version of package.json', {}],
    ['v1.1.9, another version than package.json’s (the review’s P10)', { version: '1.2.0', tag: 'v1.1.9' }]
  ])('refuses the throw-away key for every tag that starts with v (rule 6; T5.3 review m-6): %s', async (_name, options) => {
    const w = cdWorld('throwaway-real', options)
    const keys = join(w.root, 'throwaway-keys.json')
    writeFileSync(keys, keysJsonText([makeBundleSigner().spki]))
    await refusedCheck(w, `--throwaway-keys is refused for the tag ${w.tag}: a dry run's tag never starts with v (rule 6); a v* release is verified under its tags' keys only`, { throwawayKeys: keys })
  })

  it.each<[string, (sha: string) => Record<string, unknown>]>([
    ['on another commit than the tag’s (S18)', () => ({ headSha: 'e'.repeat(40), status: 'completed', conclusion: 'success' })],
    ['still in progress (S19)', (sha) => ({ headSha: sha, status: 'in_progress', conclusion: 'success' })]
  ])('refuses an update-walk run %s: no green run on the tag’s commit (T5.3 review M-3)', async (_name, fields) => {
    const w = cdWorld('walk-run')
    const run = recorded<Array<Record<string, unknown>>>('run-list-release-v0.1.66.json')[0]
    w.walk = (sha) => ({ status: 0, stdout: JSON.stringify([{ ...run, workflowName: 'update-walk', ...fields(sha) }]), stderr: '' })
    await refusedCheck(w, /^no green update-walk\.yml run on [0-9a-f]{40}: a release offered to Kits needs a green update walk on the tag's commit, or the owner's reason with --walk-waiver$/)
  })

  it('names the workflow and the event of the green run it counts, which P11a pins once update-walk.yml exists (the review’s P9; T5.3 review m-5)', async () => {
    const w = cdWorld('walk-event')
    const run = recorded<Array<Record<string, unknown>>>('run-list-release-v0.1.66.json')[0]
    w.walk = (sha) => ({ status: 0, stdout: JSON.stringify([{ ...run, headSha: sha, workflowName: 'something-else', event: 'pull_request' }]), stderr: '' })
    expectLine((await approved(w)).lines, matching(/^check-draft: update walk: run 44951740461 of update-walk\.yml \(workflow "something-else", event "pull_request"\) on [0-9a-f]{40} is green$/))
  })
})

describeTools('check-draft: the checkout’s tags against GitHub’s, in pre and post (T5.3 review m-5)', () => {
  it('refuses a release tag the checkout does not hold, before it reads anything at it', async () => {
    await refusedCheck(cdWorld('tags-untagged', { untagged: true }), "the checkout holds no tag v1.2.0, the release's tag: fetch every tag (git fetch --tags) first")
  })

  it.each<[string, string]>([
    ['a supported tag (the review’s P13)', RELEASE1],
    ['a tag before the wave, which the release-1 search reads', LOWEST_RECORDED]
  ])('refuses %s whose commit on GitHub is not the checkout’s', async (_name, tag) => {
    const w = cdWorld('tags-moved')
    w.remoteCommits.set(tag, 'f'.repeat(40))
    await refusedCheck(w, new RegExp(`^the checkout's tag ${tag.replace(/\./g, '\\.')} is the commit [0-9a-f]{40}, the published tag the commit f{40}$`))
  })

  it('refuses after the publish a release tag moved on GitHub, and a supported tag', async () => {
    for (const tag of ['v1.2.0', RELEASE1]) {
      const w = cdWorld('tags-moved-post', { stage: 'post' })
      w.remoteCommits.set(tag, 'f'.repeat(40))
      await refusedCheck(w, new RegExp(`^the checkout's tag ${tag.replace(/\./g, '\\.')} is the commit [0-9a-f]{40}, the published tag the commit f{40}$`))
    }
  })

  // The re-check's N2 (Q4): release 1 is published and keyed, the clone lacks its tag, and the list at the release tag is
  // empty; so the release-1 search finds no release 1, and only the published-tag check stands between it and approval.
  it.each<[string, 'pre' | 'post']>([
    ['before the publish', 'pre'],
    ['after the publish', 'post']
  ])('refuses %s a release while release 1 is published but missing from the checkout and the list is empty: no order of the checks approves (Q4; T5.3 re-check N-5)', async (_name, stage) => {
    const w = cdWorld(`tags-unfetched-${stage}`, { stage, supported: [], release1Keys: [TEST_KEYS[0].spki], ownKeys: [TEST_KEYS[1].spki], signers: [TEST_KEYS[1]], unfetched: [RELEASE1] })
    await refusedCheck(w, 'the checkout lacks the release tag v1.0.0, which is published: fetch every tag (git fetch --tags) first')
  })

  it('approves, and passes after the publish, beside another release’s draft whose tag does not exist yet: a draft is no published release (the re-check’s N12; T5.3 re-check N-2)', async () => {
    const draft = { tag_name: 'v1.3.0', draft: true, prerelease: false }
    const pre = cdWorld('tags-other-draft')
    pre.published.unshift(draft)
    expect((await approved(pre)).lines.at(-1)).toBe('check-draft: approved for publishing: v1.2.0 (kit)')
    const post = cdWorld('tags-other-draft-post', { stage: 'post' })
    post.published.unshift(draft)
    expect((await approved(post)).lines.at(-1)).toBe('check-draft: post-publish check passed: v1.2.0 (kit)')
  })

  it('refuses a v* tag whose keys.json holds a key but whose name is no v<version> (v0.9), before and after the publish: release 1 is looked for among v<version> tags only (the re-check’s N17; T5.3 re-check N-3)', async () => {
    const odd: CdOptions = { supported: [], release1Keys: [], laterTags: [{ tag: 'v0.9', keys: [TEST_KEYS[0].spki] }], ownKeys: [TEST_KEYS[1].spki], signers: [TEST_KEYS[1]] }
    const why = "the tag v0.9's keys.json holds a key, but v0.9 is no release tag v<version>: release 1 and the key sets are looked for among v<version> tags only (record §9.3 step 4)"
    await refusedCheck(cdWorld('tags-name-only', odd), why)
    await refusedCheck(cdWorld('tags-name-only-post', { ...odd, stage: 'post' }), why)
  })

  it('refuses a v* tag whose name is no v<version> and whose keys.json does not read (v0.9), before and after the publish, as the release-1 search refuses one (T5.3 re-check 2, N-4: M7)', async () => {
    const bom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(keysJsonText([TEST_KEYS[0].spki]))])
    const odd: CdOptions = { laterTags: [{ tag: 'v0.9', keys: bom }] }
    await refusedCheck(cdWorld('tags-name-only-unreadable', odd), 'the keys.json of v0.9 does not read (not-json-object)')
    await refusedCheck(cdWorld('tags-name-only-unreadable-post', { ...odd, stage: 'post' }), 'the keys.json of v0.9 does not read (not-json-object)')
  })

  it('says “release 1 is this release” when the release’s own tag is the lowest keyed one, beside release 1 among the other tags (the re-check’s B2; T5.3 re-check 2, N-2)', async () => {
    // v0.9.1 lies below release 1 (v1.0.0), so the run refuses later; the tags' line comes first.
    const run = await runCheck(cdWorld('tags-own-lowest', { version: '0.9.1' }))
    expect(run.lines).toContain(`check-draft: the checkout's tags read are GitHub's commits (${RECORDED_TAGS.length + 2} tags, v0.9.1 first); release 1 is this release, v0.9.1`)
    expect(run.refusal).not.toBeNull()
  })

  it('compares a v* tag whose name is no v<version> with GitHub’s commit too: its keys.json is read, though it holds no key (T5.3 review m-5; T5.3 re-check N-3)', async () => {
    const w = cdWorld('tags-name-only-moved', { laterTags: [{ tag: 'v0.9', keys: [] }] })
    w.remoteCommits.set('v0.9', 'f'.repeat(40))
    await refusedCheck(w, /^the checkout's tag v0\.9 is the commit [0-9a-f]{40}, the published tag the commit f{40}$/)
  })
})

describeTools('check-draft post: after every publish (record §9.3 step 6; GAP-38)', () => {
  it('passes a published Kit release: Latest is it, serves its envelope, every asset re-hashed from its public address', async () => {
    const run = await approved(cdWorld('post', { stage: 'post' }))
    expect(run.lines).toEqual([
      expect.stringMatching(/^check-draft: scripts\/release\/supported-tags\.json at v1\.2\.0 \([0-9a-f]{40}\): 1 supported tag, oldest first: v1\.0\.0 \(first Kit 2027-01-20, support_end 2029-12\)$/),
      `check-draft: the checkout's tags read are GitHub's commits (${RECORDED_TAGS.length + 2} tags, v1.2.0 first); release 1 is v1.0.0`,
      // 6 assets with CI's payload, which the release carries as release.yml makes its draft (T5.7 m-3; _Was:_ 5).
      "check-draft: the release v1.2.0: 6 assets, each the assets folder's file of that name, size and sha256 (the folder the pre-publish check approved)",
      'check-draft: v1.2.0 is published (stable); Latest is v1.2.0',
      'check-draft: Latest serves its envelope: version 1.2.0, channel stable, verified under the keys.json of v1.0.0',
      "check-draft: 6 published assets re-hashed from their public addresses: each GitHub's sha256, each payload member the payload's",
      // The mirror step (record §9.9; O14; T5.12; _Was:_ no line between the re-hash and the pass).
      `check-draft: the mirror ${MIRROR}: 6 assets of v1.2.0, each the published asset's size and GitHub's sha256 (record §9.9; O14)`,
      'check-draft: post-publish check passed: v1.2.0 (kit)'
    ])
  })

  it('refuses the recorded v0.1.66 as a DIY release: published without pre-release, it is Latest and serves no envelope (GAP-38)', async () => {
    // The state the answers were recorded in: no release 1 yet (no v* tag's keys.json holds a key), v0.1.66's list empty.
    const w = cdWorld('post-recorded', { stage: 'post', kind: 'diy', release1Keys: [], ownKeys: [] })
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

  it.each<[string, (w: CdWorld) => void, string]>([
    [
      'an update file replaced after the pre-publish check (GitHub states the new file’s hash; the review’s P12)',
      (w) => {
        const asset = assetOf(w, 'update-1.2.0.hrupdate')
        asset.size = 7
        asset.digest = `sha256:${'c'.repeat(64)}`
        w.hashes.set(download(w.tag, 'update-1.2.0.hrupdate'), { status: 200, size: 7, sha256: 'c'.repeat(64) })
      },
      "the published asset update-1.2.0.hrupdate is not the assets folder's (its size or sha256 differs): the folder is what the pre-publish check approved"
    ],
    ['an asset added after the pre-publish check', (w) => (w.releases.get(w.tag)!.assets as Array<Record<string, unknown>>).push({ name: 'notes.txt', size: 1, digest: `sha256:${'0'.repeat(64)}`, state: 'uploaded' }), 'the assets folder holds no file named exactly notes.txt, an asset of the published release'],
    ['an asset removed after the pre-publish check', (w) => (w.releases.get(w.tag)!.assets = (w.releases.get(w.tag)!.assets as Array<Record<string, unknown>>).filter((a) => a.name !== 'HilbertRaum-1.2.0.AppImage')), 'the assets folder holds HilbertRaum-1.2.0.AppImage, which is no asset of the published release']
  ])('refuses %s: post compares every asset with the folder the pre-publish check approved (T5.3 review m-7)', async (_name, change, why) => {
    const w = cdWorld('post-folder', { stage: 'post' })
    change(w)
    await refusedCheck(w, why)
  })

  it('refuses a published payload member whose bytes are not the payload’s, GitHub, the folder and the download agreeing (T5.3 review M-3, S6)', async () => {
    const w = cdWorld('post-member', { stage: 'post' })
    replaceAsset(w, 'HilbertRaum-1.2.0.AppImage', Buffer.from('another app\n'))
    await refusedCheck(w, "the published asset HilbertRaum-1.2.0.AppImage is not the payload's HilbertRaum-1.2.0.AppImage")
  })

  it('refuses a published release that lacks an app of its payload (T5.3 review M-3, S7)', async () => {
    const w = cdWorld('post-no-app', { stage: 'post' })
    w.releases.get(w.tag)!.assets = (w.releases.get(w.tag)!.assets as Array<Record<string, unknown>>).filter((a) => a.name !== 'HilbertRaum-1.2.0.AppImage')
    rmSync(join(w.assets, 'HilbertRaum-1.2.0.AppImage'))
    await refusedCheck(w, 'the published release carries no asset named exactly HilbertRaum-1.2.0.AppImage, an app of its payload')
  })

  it.each<[string, (w: CdWorld) => Buffer, string]>([
    ['is another release’s (S8)', (w) => handEnvelope(bytesOf({ ...w.payload, version: '1.0.5' }), [TEST_KEYS[0]]), "v1.0.1's hilbertraum-release.dsse.json is not that release's"],
    ['is larger than the 4 MiB envelope cap (m-10)', (w) => Buffer.concat([w.envelope, Buffer.alloc(envelope.ENVELOPE_MAX_BYTES, 0x20)]), `v1.0.1's hilbertraum-release.dsse.json is larger than ${envelope.ENVELOPE_MAX_BYTES} bytes`]
  ])('refuses a fix release whose own published envelope %s (T5.3 review M-3, m-10)', async (_name, served, why) => {
    const w = cdWorld('post-fix-own', { stage: 'post', kind: 'fix', version: '1.0.1', laterTags: [{ tag: 'v1.1.0' }], supported: [supportedEntry(RELEASE1), supportedEntry('v1.1.0')], latestTag: 'v1.1.0' })
    w.fetches.set(download(w.tag, ENVELOPE_NAME), { status: 200, bytes: served(w) })
    await refusedCheck(w, why)
  })

  it('passes a release cut before any Kit batch under an empty list, Latest’s envelope verified under release 1’s set, which the empty list stands for; refuses the review’s P1 after the publish (T5.3 re-check, record gap 1)', async () => {
    const run = await approved(cdWorld('post-stand-for', { stage: 'post', supported: [] }))
    expect(run.lines).toContain('check-draft: Latest serves its envelope: version 1.2.0, channel stable, verified under the keys.json of v1.0.0 (a published release, for the empty list)')
    expect(run.lines.at(-1)).toBe('check-draft: post-publish check passed: v1.2.0 (kit)')
    await refusedCheck(
      cdWorld('post-stand-for-p1', { stage: 'post', supported: [], release1Keys: [TEST_KEYS[0].spki], ownKeys: [TEST_KEYS[1].spki], signers: [TEST_KEYS[1]] }),
      "Latest's hilbertraum-release.dsse.json verifies under no key of the keys.json of v1.0.0 (a published release, for the empty list) (UPD-UNKNOWN-SIGNER): the empty list stands for every published stable release from release 1 on, each a release Kits may run (record §9.3 step 4)"
    )
  })

  it('refuses a fix release’s update file replaced after the pre-publish check: post compares a fix release’s assets with the folder too (T5.3 re-check N-5, T6)', async () => {
    const w = cdWorld('post-fix-folder', { stage: 'post', kind: 'fix', version: '1.0.1', laterTags: [{ tag: 'v1.1.0' }], supported: [supportedEntry(RELEASE1), supportedEntry('v1.1.0')], latestTag: 'v1.1.0' })
    const asset = assetOf(w, 'update-1.0.1.hrupdate')
    asset.size = 7
    asset.digest = `sha256:${'c'.repeat(64)}`
    w.hashes.set(download(w.tag, 'update-1.0.1.hrupdate'), { status: 200, size: 7, sha256: 'c'.repeat(64) })
    await refusedCheck(w, "the published asset update-1.0.1.hrupdate is not the assets folder's (its size or sha256 differs): the folder is what the pre-publish check approved")
  })

  it('passes a fix release whose own envelope a newer line’s unlisted key set does not verify: its own envelope’s sets stop below the release, whose Kits never take the newer line (T5.3 re-check N-5, R5)', async () => {
    const K0 = TEST_KEYS[0]
    const w = cdWorld('post-fix-own-sets', { stage: 'post', kind: 'fix', version: '1.0.1', release1Keys: [K0.spki], laterTags: [{ tag: 'v1.1.0', keys: [TEST_KEYS[1].spki] }], ownKeys: [K0.spki], latestTag: 'v1.1.0' })
    // Latest's envelope is signed for its own set and for the older ones (a rotation overlap); the fix's own by key 0 alone.
    const latestEnvelope = handEnvelope(tagPayload('1.1.0', goldenPayload().requires as Record<string, string>), [K0, TEST_KEYS[1]])
    w.latest = { ...w.latest, assets: [{ name: ENVELOPE_NAME, size: latestEnvelope.length, digest: `sha256:${hex(latestEnvelope)}`, state: 'uploaded' }] }
    w.fetches.set(LATEST_DOWNLOAD, { status: 200, bytes: latestEnvelope })
    const run = await approved(w)
    expect(run.lines).toContain('check-draft: Latest serves its envelope: version 1.1.0, channel stable, verified under the keys.json of v1.0.0, the keys.json of v1.0.1 (a published release)')
    expect(run.lines.at(-1)).toBe('check-draft: post-publish check passed: v1.0.1 (fix)')
  })

  it('verifies a fix release’s own envelope after the publish under the set an empty list stands for below the release, never Latest’s sets, which hold the fix’s own (T5.3 re-check 2, N-4: M10)', async () => {
    const [K0, K1] = TEST_KEYS
    // Release 1 holds key 0; the fix's own keys.json and v1.1.0's hold key 1; the fix is signed by key 0 alone.
    const w = cdWorld('post-fix-own-empty', { stage: 'post', kind: 'fix', version: '1.0.1', supported: [], release1Keys: [K0.spki], laterTags: [{ tag: 'v1.1.0', keys: [K1.spki] }], ownKeys: [K1.spki], latestTag: 'v1.1.0' })
    const latestEnvelope = handEnvelope(tagPayload('1.1.0', goldenPayload().requires as Record<string, string>), [K0, K1])
    w.latest = { ...w.latest, assets: [{ name: ENVELOPE_NAME, size: latestEnvelope.length, digest: `sha256:${hex(latestEnvelope)}`, state: 'uploaded' }] }
    w.fetches.set(LATEST_DOWNLOAD, { status: 200, bytes: latestEnvelope })
    const run = await approved(w)
    expect(run.lines).toContain('check-draft: Latest serves its envelope: version 1.1.0, channel stable, verified under the keys.json of v1.0.0 (a published release, for the empty list), the keys.json of v1.0.1 (a published release)')
    expect(run.lines.at(-1)).toBe('check-draft: post-publish check passed: v1.0.1 (fix)')
  })

  it('refuses Latest serving an envelope that an unlisted published stable release’s key set does not verify (T5.3 review M-2)', async () => {
    const w = cdWorld('post-unlisted', { stage: 'post', release1Keys: [TEST_KEYS[0].spki], laterTags: [{ tag: 'v1.1.0', keys: [TEST_KEYS[1].spki] }], ownKeys: [TEST_KEYS[0].spki, TEST_KEYS[1].spki] })
    await refusedCheck(w, /^Latest's hilbertraum-release\.dsse\.json verifies under no key of the keys\.json of v1\.1\.0 \(a published release\) \(UPD-UNKNOWN-SIGNER\): /)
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

describeTools('check-draft post: the mirror step, the release’s second home (record §9.9; O14; T5.12)', () => {
  const mirrorLine = (n: number, tag: string): string => `check-draft: the mirror ${MIRROR}: ${n} assets of ${tag}, each the published asset's size and GitHub's sha256 (record §9.9; O14)`
  /** The hashed downloads at the mirror, in order. */
  const atMirror = (run: CheckRun): Array<{ url: string; maxBytes: number }> => run.hashed.filter((h) => h.url.startsWith(`${MIRROR}/`))

  it('fetches every asset of a Kit release from <mirror>/<tag>/<asset name>, read no further than the asset’s size, and passes when each is GitHub’s; a base given with a trailing slash names the same addresses', async () => {
    for (const mirror of [MIRROR, `${MIRROR}/`]) {
      const w = cdWorld('mirror-kit', { stage: 'post' })
      const run = await approved(w, { mirror })
      const assets = w.releases.get(w.tag)!.assets as Array<{ name: string; size: number }>
      expect(atMirror(run)).toEqual(assets.map((a) => ({ url: mirrorDownload(w.tag, a.name), maxBytes: a.size })))
      // 6 with CI's payload, which the release carries as release.yml makes its draft (T5.7 m-3; _Was:_ 5).
      expect(run.lines.slice(-2)).toEqual([mirrorLine(6, 'v1.2.0'), 'check-draft: post-publish check passed: v1.2.0 (kit)'])
    }
  })

  it.each<[string, (w: CdWorld) => void, (w: CdWorld) => string]>([
    [
      'a file the mirror lacks (HTTP 404)',
      (w) => w.hashes.delete(mirrorDownload(w.tag, 'update-1.2.0.hrupdate')),
      (w) => `the mirror has no update-1.2.0.hrupdate at ${mirrorDownload(w.tag, 'update-1.2.0.hrupdate')} (HTTP 404): the release's second home lacks it (record §9.9; O14)`
    ],
    [
      'a file of other bytes and the same size',
      (w) => w.hashes.set(mirrorDownload(w.tag, 'HilbertRaum-1.2.0.AppImage'), { status: 200, size: Number(assetOf(w, 'HilbertRaum-1.2.0.AppImage').size), sha256: 'd'.repeat(64) }),
      (w) => `the mirror's HilbertRaum-1.2.0.AppImage at ${mirrorDownload(w.tag, 'HilbertRaum-1.2.0.AppImage')} is not the published asset (its size or sha256 differs from GitHub's ${String(assetOf(w, 'HilbertRaum-1.2.0.AppImage').digest).slice('sha256:'.length)})`
    ],
    [
      'a file of another size (the stand-in answers GitHub’s sha256, so the size alone differs)',
      (w) => {
        const asset = assetOf(w, ENVELOPE_NAME)
        w.hashes.set(mirrorDownload(w.tag, ENVELOPE_NAME), { status: 200, size: Number(asset.size) - 1, sha256: String(asset.digest).slice('sha256:'.length) })
      },
      (w) => `the mirror's ${ENVELOPE_NAME} at ${mirrorDownload(w.tag, ENVELOPE_NAME)} is not the published asset (its size or sha256 differs from GitHub's ${String(assetOf(w, ENVELOPE_NAME).digest).slice('sha256:'.length)})`
    ]
  ])('refuses by name %s (record §9.9; O14)', async (_name, change, why) => {
    const w = cdWorld('mirror-refused', { stage: 'post' })
    change(w)
    await refusedCheck(w, why(w))
  })

  it.each<[string, CdOptions]>([
    ['a Kit release', { stage: 'post' }],
    ['a fix release', { stage: 'post', kind: 'fix', version: '1.0.1', laterTags: [{ tag: 'v1.1.0' }], supported: [supportedEntry(RELEASE1), supportedEntry('v1.1.0')], latestTag: 'v1.1.0' }]
  ])('refuses %s published without --mirror, after every other check: its second home is not checked (record §9.9; O14)', async (_name, options) => {
    const run = await refusedCheck(cdWorld('mirror-none', options), "no mirror given (--mirror): the release's second home is not checked (record §9.9; O14)", { mirror: undefined })
    expectLine(run.lines, /^check-draft: \d+ published assets re-hashed from their public addresses: /)
    expect(atMirror(run)).toEqual([])
  })

  it('prints a line for a DIY release published without --mirror, and compares its assets when one is given (record §9.9)', async () => {
    const without = await approved(cdWorld('mirror-diy', { stage: 'post', kind: 'diy' }))
    expect(without.lines.slice(-2)).toEqual(["check-draft: no mirror given (--mirror): the DIY release's second home is not checked (record §9.9)", 'check-draft: post-publish check passed: v1.2.0 (diy)'])
    expect(atMirror(without)).toEqual([])
    const given = await approved(cdWorld('mirror-diy-given', { stage: 'post', kind: 'diy' }), { mirror: MIRROR })
    // 6 with CI's payload, which a DIY draft carries too (T5.7 m-3; _Was:_ 5).
    expect(given.lines.slice(-2)).toEqual([mirrorLine(6, 'v1.2.0'), 'check-draft: post-publish check passed: v1.2.0 (diy)'])
  })

  it('checks a files-only engine release, its tag no v* tag, as a DIY one with --mirror: each engine archive at the mirror must be GitHub’s (record §9.7, §9.9)', async () => {
    const w = cdWorld('mirror-engines', { stage: 'post', kind: 'diy', tag: 'engines-2026-11' })
    const archives: Array<readonly [string, Buffer]> = [
      ['whisper-v1.8.6-bin-macos-arm64.tar.gz', Buffer.from('a stand-in engine archive made here\n')],
      ['whisper-v1.8.6-bin-linux-x64.tar.gz', Buffer.from('another stand-in engine archive made here\n')]
    ]
    w.releases.get(w.tag)!.assets = archives.map(([name, bytes]) => ({ name, size: bytes.length, digest: `sha256:${hex(bytes)}`, state: 'uploaded' }))
    for (const [name, bytes] of archives) {
      w.hashes.set(download(w.tag, name), { status: 200, size: bytes.length, sha256: hex(bytes) })
      w.hashes.set(mirrorDownload(w.tag, name), { status: 200, size: bytes.length, sha256: hex(bytes) })
    }
    const run = await approved(w, { mirror: MIRROR })
    expect(atMirror(run).map((h) => h.url)).toEqual(archives.map(([name]) => `${MIRROR}/engines-2026-11/${name}`))
    expect(run.lines.slice(-2)).toEqual([mirrorLine(2, 'engines-2026-11'), 'check-draft: post-publish check passed: engines-2026-11 (diy)'])
    w.hashes.delete(mirrorDownload(w.tag, archives[1][0]))
    await refusedCheck(w, `the mirror has no ${archives[1][0]} at ${MIRROR}/engines-2026-11/${archives[1][0]} (HTTP 404): the release's second home lacks it (record §9.9; O14)`, { mirror: MIRROR })
  })

  it.each<[string, Partial<CheckOptions>]>([
    ['an http address', { mirror: 'http://mirror.example.invalid/hilbertraum' }],
    ['an address with a credential', { mirror: 'https://owner:secret@mirror.example.invalid/hilbertraum' }],
    ['an address with a query', { mirror: `${MIRROR}?token=1` }],
    ['an address with an empty query', { mirror: `${MIRROR}?` }],
    ['an address with a fragment', { mirror: `${MIRROR}#top` }],
    ['an address with an empty fragment', { mirror: `${MIRROR}#` }],
    ['an address with a space', { mirror: `${MIRROR} x` }],
    ['no address', { mirror: 'mirror.example.invalid/hilbertraum' }],
    ['a pre-publish check', { stage: 'pre', mirror: MIRROR }]
  ])('refuses %s as --mirror, before anything is read: an https base address, post only (a usage error)', async (_name, more) => {
    const run = runCheck(cdWorld('mirror-usage', { stage: 'post' }), more)
    await expect(run).rejects.toThrow(TypeError)
    await expect(run).rejects.toThrow('mirror is the https base address of the release mirror (no credential, query or fragment), for the post-publish check only')
  })
})

describe('check-draft calls gh to read only, and its command line (T5.3)', () => {
  // An allow-list (T5.3 review m-8): exactly the calls the tool sends; the review's write forms (gh-guard.mjs) are refused.
  const SHA = 'c62a45f24d99917060c5bd2e002b23ed8ce6c652'
  it.each<[string, boolean]>([
    // The five forms the tool sends, the host and the repository pinned in the arguments (T5.3 re-check N-4).
    ['release view v1.2.0 --repo github.com/HilbertraumAI/HilbertRaum --json tagName,isDraft,isPrerelease,assets', true],
    [`run list --repo github.com/HilbertraumAI/HilbertRaum --workflow update-walk.yml --commit ${SHA} --json databaseId,status,conclusion,headSha,workflowName,event`, true],
    ['api --hostname github.com repos/HilbertraumAI/HilbertRaum/releases/latest', true],
    ['api --hostname github.com --paginate repos/HilbertraumAI/HilbertRaum/releases?per_page=100', true],
    ['api --hostname github.com repos/HilbertraumAI/HilbertRaum/commits/refs/tags/v1.2.0', true],
    // The same calls without the host (gh would take its configured default host): refused.
    ['release view v1.2.0 --repo HilbertraumAI/HilbertRaum --json tagName,isDraft,isPrerelease,assets', false],
    [`run list --repo HilbertraumAI/HilbertRaum --workflow update-walk.yml --commit ${SHA} --json databaseId,status,conclusion,headSha,workflowName,event`, false],
    ['api repos/HilbertraumAI/HilbertRaum/releases/latest', false],
    ['api --paginate repos/HilbertraumAI/HilbertRaum/releases?per_page=100', false],
    ['api repos/HilbertraumAI/HilbertRaum/commits/refs/tags/v1.2.0', false],
    // Another host, the flags in another order or form, a percent-encoded path before its query (T5.3 re-check N-4).
    ['api --hostname evil.example repos/HilbertraumAI/HilbertRaum/releases/latest', false],
    ['api --hostname=github.com repos/HilbertraumAI/HilbertRaum/releases/latest', false],
    ['api --paginate --hostname github.com repos/HilbertraumAI/HilbertRaum/releases?per_page=100', false],
    ['api --hostname github.com --hostname evil.example repos/HilbertraumAI/HilbertRaum/releases/latest', false],
    ['api --hostname github.com -X POST repos/HilbertraumAI/HilbertRaum/releases', false],
    ['api --hostname github.com repos/HilbertraumAI/HilbertRaum/releases -XPOST', false],
    ['api --hostname github.com --paginate repos/HilbertraumAI/HilbertRaum/releases -XPOST', false],
    ['api --hostname github.com repos/HilbertraumAI/HilbertRaum/%2e%2e/%2e%2e/other/repo/releases', false],
    ['api --hostname github.com repos/HilbertraumAI/HilbertRaum/..%2f..%2fother/repo/releases', false],
    ['api --hostname github.com --paginate repos/HilbertraumAI/HilbertRaum/releases%3Fper_page=100', false],
    // A name-only tag may hold any character git allows (T5.3 re-check 2, N-3): `#` (a fragment) and gh's `{…}`
    // placeholders are refused before the query, as `%` is.
    ['api --hostname github.com repos/HilbertraumAI/HilbertRaum/commits/refs/tags/v1.0.0#x', false],
    ['api --hostname github.com repos/HilbertraumAI/HilbertRaum/commits/refs/tags/v{branch', false],
    ['api --hostname github.com repos/HilbertraumAI/HilbertRaum/commits/refs/tags/v}', false],
    ['release view v1.2.0 --repo evil.example/HilbertraumAI/HilbertRaum --json tagName,isDraft,isPrerelease,assets', false],
    [`run list --repo evil.example/HilbertraumAI/HilbertRaum --workflow update-walk.yml --commit ${SHA} --json databaseId,status,conclusion,headSha,workflowName,event`, false],
    // The path, the tag, the fields and the workflow rules below, each with the host pinned (so the host is not why).
    ['api --hostname github.com repos/other/repo/releases', false],
    ['api --hostname github.com repos/HilbertraumAI/HilbertRaum/../../other/repo/releases', false],
    ['api --hostname github.com repos/HilbertraumAI/HilbertRaumX/releases', false],
    ['api --hostname github.com graphql', false],
    ['release view v1.2.0 --repo github.com/HilbertraumAI/HilbertRaum --json tagName', false],
    ['release view --web --repo github.com/HilbertraumAI/HilbertRaum --json tagName,isDraft,isPrerelease,assets', false],
    ['release view v1.2.0 --repo github.com/other/repo --json tagName,isDraft,isPrerelease,assets', false],
    [`run list --repo github.com/other/repo --workflow update-walk.yml --commit ${SHA} --json databaseId,status,conclusion,headSha,workflowName,event`, false],
    [`run list --repo github.com/HilbertraumAI/HilbertRaum --workflow release.yml --commit ${SHA} --json databaseId,status,conclusion,headSha,workflowName,event`, false],
    ['api -X GET repos/HilbertraumAI/HilbertRaum/releases', false],
    ['api -X POST repos/HilbertraumAI/HilbertRaum/releases', false],
    ['api --method=PATCH repos/HilbertraumAI/HilbertRaum/releases/1', false],
    ['api -XDELETE repos/HilbertraumAI/HilbertRaum/releases/1', false],
    ['api -f tag_name=v9 repos/HilbertraumAI/HilbertRaum/releases', false],
    ['api --input body.json repos/HilbertraumAI/HilbertRaum/releases', false],
    ['api repos/HilbertraumAI/HilbertRaum/releases -ftag_name=v9', false],
    ['api repos/HilbertraumAI/HilbertRaum/releases -Fdraft=false', false],
    ['api -iXPOST repos/HilbertraumAI/HilbertRaum/releases', false],
    ['api -iXDELETE repos/HilbertraumAI/HilbertRaum/releases/1', false],
    ['api -if tag_name=v9 repos/HilbertraumAI/HilbertRaum/releases', false],
    ['api --silent -pXPATCH repos/HilbertraumAI/HilbertRaum/releases/1', false],
    ['api graphql -fquery=mutation{x}', false],
    ['api --paginate --paginate repos/HilbertraumAI/HilbertRaum/releases', false],
    ['api repos/other/repo/releases', false],
    ['api repos/HilbertraumAI/HilbertRaum/../../other/repo/releases', false],
    ['api repos/HilbertraumAI/HilbertRaumX/releases', false],
    ['release view v1.2.0 --repo HilbertraumAI/HilbertRaum --json tagName', false],
    ['release view v1.2.0 --repo HilbertraumAI/HilbertRaum --json tagName,isDraft,isPrerelease,assets --web', false],
    ['release view --web --repo HilbertraumAI/HilbertRaum --json tagName,isDraft,isPrerelease,assets', false],
    ['release view v1.2.0 --repo other/repo --json tagName,isDraft,isPrerelease,assets', false],
    ['run list --repo HilbertraumAI/HilbertRaum --workflow update-walk.yml', false],
    [`run list --repo other/repo --workflow update-walk.yml --commit ${SHA} --json databaseId,status,conclusion,headSha,workflowName,event`, false],
    [`run list --repo HilbertraumAI/HilbertRaum --workflow release.yml --commit ${SHA} --json databaseId,status,conclusion,headSha,workflowName,event`, false],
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
    [['post', '--tag', 'v1.2.0', '--kind', 'kit', '--checkout', 'c', '--assets', 'a'], true],
    [['post', '--tag', 'v1.2.0', '--kind', 'kit', '--checkout', 'c', '--assets', 'a', '--mirror', 'https://mirror.example.invalid/hilbertraum'], true],
    [['post', '--tag', 'v1.2.0', '--kind', 'kit', '--checkout', 'c'], false],
    [['post', '--tag', 'v1.2.0', '--kind', 'diy', '--checkout', 'c', '--assets', 'a'], false],
    [['pre', '--tag', 'v1.2.0', '--kind', 'kit', '--checkout', 'c'], false],
    [['pre', '--tag', 'v1.2.0', '--kind', 'beta', '--checkout', 'c', '--assets', 'a'], false],
    [['post', '--tag', 'v1.2.0', '--kind', 'kit', '--checkout', 'c', '--assets', 'a', '--throwaway-keys', 'k'], false],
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
    expect(checkTool.HELP).toContain("Refused for every tag that starts with v (a dry run's tag never does, rule 6).\n                 A dry run that passes ends with exit code 3. Not part of the release ritual.")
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

// ---- the command line with a stand-in gh (T5.3 review m-6, m-8, m-10) ---------------------------------------------------
//
// These rows run check-draft as the owner runs it, a child process, with a stand-in gh made here: this Node under the name
// gh, first on PATH, which a start hook (NODE_OPTIONS=--import, written to a temp folder) turns into the world's gh answers
// in the recorded shapes (each call logged with the GH_HOST and GH_REPO it saw); in the tool's own process the same hook
// answers the anonymous fetches from the world and counts every byte it serves. Nothing reaches the network: a call or a
// fetch the world does not hold is answered with exit 1 or HTTP 404.

const STAND_IN_HOOK = `import { appendFileSync, readFileSync, writeSync } from 'node:fs'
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

interface StandInFetch {
  readonly status: number
  readonly base64?: string
  readonly file?: string
  /** Bytes served after the body (an answer longer than it should be). */
  readonly extra?: number
}
interface CliRun {
  readonly status: number | null
  readonly stdout: string[]
  readonly stderr: string[]
  readonly gh: Array<{ gh: string[]; GH_HOST: string | null; GH_REPO: string | null }>
  readonly served: Record<string, number>
}
/** The world's gh answers keyed by the exact arguments the tool sends (the allow-list's forms). */
function standInGh(w: CdWorld, only?: readonly string[][]): Record<string, GhAnswer> {
  const ok = (value: unknown): GhAnswer => ({ status: 0, stdout: JSON.stringify(value), stderr: '' })
  const answers = new Map<string[], GhAnswer>()
  for (const [tag, r] of w.releases) answers.set(ghReleaseView(tag), ok(r))
  answers.set(ghApiPaginated(`repos/${REPOSITORY}/releases?per_page=100`), ok(w.published))
  answers.set(ghApi(`repos/${REPOSITORY}/releases/latest`), ok(w.latest))
  for (const [tag, sha] of w.remoteCommits) answers.set(ghApi(`repos/${REPOSITORY}/commits/refs/tags/${tag}`), ok({ sha }))
  for (const sha of new Set(w.remoteCommits.values())) answers.set(ghRunList(sha), w.walk(sha))
  return Object.fromEntries([...answers].filter(([args]) => only === undefined || only.some((o) => o.join(' ') === args.join(' '))).map(([args, a]) => [JSON.stringify(args), a]))
}
/** The world's anonymous downloads: its fetch answers, and every asset of the folder at its public address. */
function standInFetches(w: CdWorld): Record<string, StandInFetch> {
  const out: Record<string, StandInFetch> = {}
  for (const [url, a] of w.fetches) out[url] = { status: a.status, base64: a.bytes.toString('base64') }
  for (const name of readdirSync(w.assets)) out[download(w.tag, name)] = { status: 200, file: join(w.assets, name) }
  return out
}
/** check-draft's CLI over `w` with the stand-in gh, the world's answers and `env` added; its lines and the stand-in's log. */
function runCli(w: CdWorld, argv: string[], o: { gh?: Record<string, GhAnswer>; fetch?: Record<string, StandInFetch>; env?: NodeJS.ProcessEnv } = {}): CliRun {
  const dir = tempRoot('release-tooling-cd-standin')
  const bin = join(dir, 'bin')
  mkdirSync(bin)
  // This Node under the name gh (a copy on Windows, whose PATH search takes an .exe; a link elsewhere).
  if (process.platform === 'win32') copyFileSync(process.execPath, join(bin, 'gh.exe'))
  else symlinkSync(process.execPath, join(bin, 'gh'))
  const hook = join(dir, 'stand-in-hook.mjs')
  writeFileSync(hook, STAND_IN_HOOK)
  const log = join(dir, 'log.jsonl')
  writeFileSync(log, '')
  const world = join(dir, 'world.json')
  writeFileSync(world, JSON.stringify({ log, gh: o.gh ?? standInGh(w), fetch: o.fetch ?? standInFetches(w) }))
  const env: NodeJS.ProcessEnv = {}
  for (const [name, value] of Object.entries(gitEnv())) if (!['PATH', 'NODE_OPTIONS'].includes(name.toUpperCase())) env[name] = value
  env.PATH = `${bin}${delimiter}${process.env.PATH ?? ''}`
  env.NODE_OPTIONS = `${process.env.NODE_OPTIONS ?? ''} --import=${pathToFileURL(hook).href}`.trim()
  env.HR_TEST_STAND_IN_WORLD = world
  const r = spawnSync(process.execPath, [CHECK_DRAFT, ...argv], { encoding: 'utf8', env: { ...env, ...o.env }, windowsHide: true, timeout: hangBudgetMs(40_000) })
  const entries = readFileSync(log, 'utf8').split('\n').filter((l) => l !== '').map((l) => JSON.parse(l) as Record<string, unknown>)
  const lines = (text: string): string[] => text.split(/\r?\n/).filter((l) => l.startsWith('check-draft:'))
  return {
    status: r.status,
    stdout: lines(r.stdout),
    stderr: lines(r.stderr),
    gh: entries.filter((e) => Array.isArray(e.gh)) as CliRun['gh'],
    served: Object.assign({}, ...entries.filter((e) => e.served !== undefined).map((e) => e.served as Record<string, number>)) as Record<string, number>
  }
}
const preArgv = (w: CdWorld, more: string[] = []): string[] => ['pre', '--tag', w.tag, '--kind', 'kit', '--checkout', w.checkout, '--assets', w.assets, ...more]

describeTools('check-draft’s command line with a stand-in gh (T5.3 review m-6, m-8, m-10)', () => {
  it(
    'ends a dry run that passes with exit code 3, never 0, banners first and last (T5.3 review m-6)',
    async () => {
      const throwaway = makeBundleSigner()
      const w = cdWorld('cli-dry-run', { tag: 'dryrun-1.2.0', signers: [throwaway], walk: 'missing' })
      const keys = join(w.root, 'throwaway-keys.json')
      writeFileSync(keys, keysJsonText([throwaway.spki]))
      const r = runCli(w, preArgv(w, ['--throwaway-keys', keys, '--walk-waiver', 'a dry run']))
      expect(r.stderr, r.stdout.join('\n')).toEqual([])
      expect(r.status).toBe(3)
      expect(r.stdout[0]).toBe('check-draft: THROW-AWAY KEY: the envelope is verified under a throw-away key set, for a dry run only; this run approves nothing for publishing')
      expect(r.stdout.at(-1)).toBe("check-draft: THROW-AWAY KEY: the dry run's checks passed; nothing is approved for publishing")
    },
    testBudgetMs(60_000)
  )

  it(
    'calls gh with the host and the repository pinned in its arguments (api --hostname github.com, --repo github.com/HilbertraumAI/HilbertRaum) and GH_HOST and GH_REPO cleared, whatever the owner’s shell holds (T5.3 review m-8; T5.3 re-check N-4)',
    async () => {
      const w = cdWorld('cli-gh-env')
      const r = runCli(w, preArgv(w), { gh: {}, env: { GH_HOST: 'gh.example.invalid', GH_REPO: 'someone/else' } })
      expect(r.stderr).toEqual(['check-draft: gh could not read the published releases (exit 1); not approved'])
      expect(r.gh).toEqual([{ gh: ['api', '--hostname', 'github.com', '--paginate', `repos/${REPOSITORY}/releases?per_page=100`], GH_HOST: null, GH_REPO: null }])
    },
    testBudgetMs(60_000)
  )

  it(
    'stops reading a supported tag’s published envelope after the 4 MiB cap, never buffers the whole answer (T5.3 review m-10)',
    async () => {
      const w = cdWorld('cli-envelope-cap')
      const fetches = standInFetches(w)
      const url = download(RELEASE1, ENVELOPE_NAME)
      fetches[url] = { ...fetches[url], extra: 3 * envelope.ENVELOPE_MAX_BYTES }
      const r = runCli(w, preArgv(w), { fetch: fetches })
      expect(r.stderr).toEqual([`check-draft: the published envelope of the supported tag v1.0.0 is larger than ${envelope.ENVELOPE_MAX_BYTES} bytes; not approved`])
      expect(r.status).toBe(1)
      expect(r.served[url]).toBeGreaterThan(envelope.ENVELOPE_MAX_BYTES)
      expect(r.served[url]).toBeLessThan(envelope.ENVELOPE_MAX_BYTES + 4 * 65536)
    },
    testBudgetMs(60_000)
  )

  it(
    'stops hashing a published asset after the size GitHub states for it (T5.3 review m-10)',
    async () => {
      const w = cdWorld('cli-asset-cap', { stage: 'post' })
      const fetches = standInFetches(w)
      const url = download(w.tag, 'HilbertRaum-1.2.0.AppImage')
      fetches[url] = { ...fetches[url], extra: 8 * 1_048_576 }
      const r = runCli(w, ['post', '--tag', w.tag, '--kind', 'kit', '--checkout', w.checkout, '--assets', w.assets], { fetch: fetches })
      expect(r.stderr).toEqual([expect.stringMatching(/^check-draft: the published asset HilbertRaum-1\.2\.0\.AppImage does not re-hash to GitHub's sha256 [0-9a-f]{64}; the post-publish check fails$/)])
      expect(r.served[url]).toBeLessThan(4 * 65536)
    },
    testBudgetMs(60_000)
  )
})

// ---- the update-file builder (T5.4; record §2.4, §4.3, §5.5 "Name tables", §6.5, §9.3 step 3, §9.4, §10.8; plan Δ-41,
// Δ-79 rows 13, 17, 38, Δ-81 R7, R13) ----------------------------------------------------------------------------------
//
// scripts/release/build-hrupdate.mjs writes the update files from the signed envelope, the release's apps, the apply
// scripts and the checkout's launchers. The rows run it as the owner does, a child process, over T5.1's golden inputs
// (payload-golden/: the hand-written payload, its apps, apply scripts and launchers) with an envelope signed here by a test
// key made in memory (C8), and a checkout folder holding the launchers under their root names, a keys.json with the test
// keys' public halves and a copy of P6's two golden update files (the read-back compares with them). The expected update
// files are made by tests/helpers/archives.ts (table A.2's writer, held to ustar-writer.json by archives-writer.test.ts),
// never by the tool; the read-back rows run release 1's reader on the tool's files. No row writes a file near 2 GiB: the
// size rows take the size from the payload or hand it to sizeReport (CF-19).

interface SizeReport {
  readonly refusal: string | null
  readonly lines: readonly string[]
}
interface BuildHrupdateModule {
  sizeReport(name: string, size: number, mirrorOnly: boolean): SizeReport
}
interface NameTableModule {
  nameTableOf(text: string, script: string): { readonly table?: Map<string, string>; readonly fault?: string }
}
const buildTool = await load<BuildHrupdateModule>('build-hrupdate.mjs')
const nameTables = await load<NameTableModule>('check-draft.mjs')
const BUILD_HRUPDATE = join(RELEASE, 'build-hrupdate.mjs')
const P6_GOLDENS = join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates')
const P6_GOLDEN_NAMES = ['golden.hrupdate', 'golden-win32-only.hrupdate'] as const
/** T5.4's fixture apply scripts (until P7's launchers/apply/). */
const FIXTURE_APPLY = join(DESKTOP_ROOT, 'tests', 'fixtures', 'release-tooling', 'apply')
/** GitHub's per-asset limit, 2 GiB in bytes (record §9.4; G-27 (a)). */
const LIMIT_2_GIB = 2_147_483_648
const UPDATE_NODE_FS: bundle.BundleFileSystem = { open: (path, flags) => fsp.open(path, flags), rename: fsp.rename, unlink: fsp.unlink }

/**
 * The update files of the golden's 1.2.0 under the owner's names (record §9.4), each with the systems whose app it carries
 * and its members after member 0 in the builder's order (plan T5.4: the apps, then the start files and READ ME FIRST.txt,
 * then the apply scripts). A per-system file keeps whole its system's group, `posix` for macOS and Linux, and every member
 * without a group (record §2.4, the members' row); stated here from the record, not computed.
 */
const UPDATE_FILES_1_2_0: Readonly<Record<string, { readonly systems: readonly System[]; readonly members: readonly string[] }>> = {
  'HilbertRaum_Update_1.2.0.hrupdate': {
    systems: ['win32', 'darwin', 'linux'],
    members: [GOLDEN_APPS.win32, GOLDEN_APPS.darwin, GOLDEN_APPS.linux, 'start-hilbertraum.cmd', 'start-hilbertraum.command', 'start-hilbertraum.sh', 'read-me-first.txt', 'apply.cmd', 'apply.sh']
  },
  'HilbertRaum_Update_1.2.0_windows.hrupdate': { systems: ['win32'], members: [GOLDEN_APPS.win32, 'start-hilbertraum.cmd', 'read-me-first.txt', 'apply.cmd'] },
  'HilbertRaum_Update_1.2.0_mac.hrupdate': { systems: ['darwin'], members: [GOLDEN_APPS.darwin, 'start-hilbertraum.command', 'read-me-first.txt', 'apply.sh'] },
  'HilbertRaum_Update_1.2.0_linux.hrupdate': { systems: ['linux'], members: [GOLDEN_APPS.linux, 'start-hilbertraum.sh', 'read-me-first.txt', 'apply.sh'] }
}
const UPDATE_FILE_NAMES = Object.keys(UPDATE_FILES_1_2_0)

interface BuildScenario {
  readonly root: string
  readonly checkout: string
  readonly envelope: string
  readonly envelopeBytes: Buffer
  readonly artifacts: string
  readonly apply: string
  readonly outDir: string
}
interface BuildScenarioOptions {
  /** The payload the envelope carries, signed here by the first test key; T5.1's golden payload by default. */
  readonly payload?: Buffer
  /** The envelope's bytes as they are (no signing). */
  readonly envelopeBytes?: Buffer
  /** The checkout's keys.json: the public halves it holds, its bytes as they are, or null for none; the test keys' by default. */
  readonly keys?: readonly Buffer[] | Buffer | null
  /** Each P6 golden's copy in the checkout, from its bytes (null: none); P6's own by default. */
  readonly goldens?: (name: string, bytes: Buffer) => Buffer | null
  /** The checkout's apps/desktop/package.json version (the key proof's candidate, T5.7 M-1): the golden's 1.2.0 by default. */
  readonly candidate?: string
}
/** The builder's inputs: an envelope file, a checkout folder (launchers/, keys.json, P6's goldens, the app's package file),
 *  T5.1's apps and apply scripts, an empty out folder. */
function buildScenario(label: string, o: BuildScenarioOptions = {}): BuildScenario {
  const root = tempRoot(`release-tooling-build-${label}`)
  const checkout = join(root, 'checkout')
  const put = (rel: string, bytes: Buffer | string): void => {
    const file = join(checkout, ...rel.split('/'))
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, bytes)
  }
  for (const [fixture, rootName] of LAUNCHERS) put(`launchers/${rootName}`, readFileSync(join(GOLDEN, 'launchers', fixture)))
  put('apps/desktop/package.json', readFileSync(join(GOLDEN, 'desktop-package.json'), 'utf8').replace('"1.2.0"', JSON.stringify(o.candidate ?? '1.2.0')))
  const keys = o.keys === undefined ? TEST_KEYS.map((k) => k.spki) : o.keys
  if (keys !== null) put(KEYS_JSON_PATH.join('/'), Buffer.isBuffer(keys) ? keys : keysJsonText(keys))
  for (const name of P6_GOLDEN_NAMES) {
    const bytes = readFileSync(join(P6_GOLDENS, name))
    const copy = o.goldens === undefined ? bytes : o.goldens(name, bytes)
    if (copy !== null) put(`apps/desktop/tests/fixtures/updates/${name}`, copy)
  }
  const envelopeBytes = o.envelopeBytes ?? handEnvelope(o.payload ?? goldenBytes(), [TEST_KEYS[0]])
  const envelopePath = join(root, ENVELOPE_NAME)
  writeFileSync(envelopePath, envelopeBytes)
  const outDir = join(root, 'out')
  mkdirSync(outDir)
  return { root, checkout, envelope: envelopePath, envelopeBytes, artifacts: join(GOLDEN, 'artifacts'), apply: join(GOLDEN, 'apply'), outDir }
}
type BuildFlag = 'envelope' | 'artifacts' | 'checkout' | 'apply' | 'outDir'
const buildArgv = (s: BuildScenario, change: Partial<Record<BuildFlag, string>> = {}): string[] => {
  const v = { envelope: s.envelope, artifacts: s.artifacts, checkout: s.checkout, apply: s.apply, outDir: s.outDir, ...change }
  return ['--envelope', v.envelope, '--artifacts', v.artifacts, '--checkout', v.checkout, '--apply', v.apply, '--out-dir', v.outDir]
}
interface BuildRun {
  readonly status: number | null
  /** The tool's own lines (Node may add a MODULE_TYPELESS_PACKAGE_JSON warning when it loads the modules). */
  readonly stdout: string[]
  readonly stderr: string[]
  readonly raw: string
}
function runBuilder(argv: string[]): BuildRun {
  const r = spawnSync(process.execPath, [BUILD_HRUPDATE, ...argv], { encoding: 'utf8', env: gitEnv(), windowsHide: true, timeout: hangBudgetMs(40_000) })
  const lines = (text: string): string[] => text.split(/\r?\n/).filter((l) => l.startsWith('build-hrupdate:'))
  return { status: r.status, stdout: lines(r.stdout), stderr: lines(r.stderr), raw: `${r.stdout}\n${r.stderr}` }
}
/** A run that must refuse: exit 1, one line of the tool's own on stderr naming `why`, and the out folder holding `left` only. */
function buildRefused(s: BuildScenario, why: RegExp, argv: string[] = buildArgv(s), left: readonly string[] = []): void {
  const r = runBuilder(argv)
  expect(r.status, r.raw).toBe(1)
  expect(r.stderr, r.raw).toHaveLength(1)
  expect(r.stderr[0]).toMatch(why)
  expect(readdirSync(s.outDir).sort()).toEqual([...left].sort())
}
/** A copy of a fixture folder at `to`, to change a file of it. */
function copiedFolder(from: string, to: string): string {
  cpSync(from, to, { recursive: true })
  return to
}
/** The update file table A.2's writer (tests/helpers/archives.ts) makes of member 0 and the golden's members `names`, in order. */
const expectedUpdateFile = (envelopeBytes: Buffer, names: readonly string[]): Buffer =>
  makeUstarFile({ members: [ustarMember({ name: ENVELOPE_NAME }, envelopeBytes), ...names.map((name) => ustarMember({ name }, goldenMember(name)))] })
/** A copy of an update file with `edit` applied to each header (its index in file order), each checksum made right again. */
function editHeaders(file: Buffer, edit: (header: Buffer, index: number) => void): Buffer {
  const out = Buffer.from(file)
  for (let at = 0, index = 0; out.subarray(at, at + 512).some((b) => b !== 0); index++) {
    const header = out.subarray(at, at + 512)
    const size = Number.parseInt(header.toString('latin1', 124, 135), 8)
    edit(header, index)
    header.fill(0x20, 148, 156)
    const sum = header.reduce((total, b) => total + b, 0)
    header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'latin1')
    at += 512 + Math.ceil(size / 512) * 512
  }
  return out
}
/** The data pass of a checked file into a fresh folder: its answer's kind and the folder it staged into. */
async function stagedInto(file: bundle.CheckedUpdateFile): Promise<{ kind: string; filesDir: string }> {
  const root = tempRoot('release-tooling-build-stage')
  const incomingDir = join(root, 'incoming')
  const filesDir = join(root, 'files')
  mkdirSync(incomingDir)
  mkdirSync(filesDir)
  const staged = await file.stage({ incomingDir, filesDir, cancelled: () => false, progress: () => {} })
  return { kind: staged.kind, filesDir }
}

let sharedBuildRun: { s: BuildScenario; run: BuildRun } | null = null
/** One run over T5.1's golden inputs, which the rows that only read its files share. */
function sharedBuild(): { s: BuildScenario; run: BuildRun } {
  if (sharedBuildRun === null) {
    const s = buildScenario('shared')
    sharedBuildRun = { s, run: runBuilder(buildArgv(s)) }
  }
  return sharedBuildRun
}

describeTools('build-hrupdate writes the update files of record §9.4 (T5.4)', () => {
  it(
    'writes the full file and one per single system under the owner’s names: member 0 the envelope as given, then the apps, the start files and READ ME FIRST.txt, the apply scripts; each per-system file keeps its system’s groups whole; every file the bytes of table A.2’s writer (tests/helpers/archives.ts)',
    () => {
      const { s, run } = sharedBuild()
      expect(run.stderr, run.raw).toEqual([])
      expect(run.status, run.raw).toBe(0)
      expect(readdirSync(s.outDir).sort()).toEqual([...UPDATE_FILE_NAMES].sort())
      for (const [name, f] of Object.entries(UPDATE_FILES_1_2_0)) expect(readFileSync(join(s.outDir, name)).equals(expectedUpdateFile(s.envelopeBytes, f.members)), name).toBe(true)
    },
    testBudgetMs(60_000)
  )

  it(
    'every file passes release 1’s reader on each system whose app it carries: member 0 the envelope byte for byte, exactly its members present, each staged as its source (updates/bundle.ts)',
    async () => {
      const { s, run } = sharedBuild()
      expect(run.status, run.raw).toBe(0)
      const inputs = duties.payloadInputsFor(goldenPayload(), '1.0.0')
      for (const [name, f] of Object.entries(UPDATE_FILES_1_2_0)) {
        for (const os of f.systems) {
          const input = inputs.find((i) => i.os === os)
          expect(input, os).toBeDefined()
          if (input === undefined) continue
          const read = await bundle.readUpdateFile(join(s.outDir, name), { keys: tagKeys(), input, fs: UPDATE_NODE_FS, cancelled: () => false })
          expect(read.kind, `${name} on ${os}: ${JSON.stringify(read)}`).toBe('checked')
          if (read.kind !== 'checked') continue
          try {
            expect(read.file.envelope.equals(s.envelopeBytes), name).toBe(true)
            expect(read.file.present.map((m) => m.name), `${name} on ${os}`).toEqual([...f.members].sort())
            const staged = await stagedInto(read.file)
            expect(staged.kind, `${name} on ${os}`).toBe('staged')
            expect(readdirSync(staged.filesDir).sort()).toEqual([...f.members].sort())
            for (const m of f.members) expect(readFileSync(join(staged.filesDir, m)).equals(goldenMember(m)), m).toBe(true)
          } finally {
            await read.file.close()
          }
        }
      }
    },
    testBudgetMs(60_000)
  )

  it('prints each file’s size and its headroom below GitHub’s 2 GiB per-asset limit, and nothing on stderr (record §9.4; G-27 (a))', () => {
    const { s, run } = sharedBuild()
    expect(run.status, run.raw).toBe(0)
    const gib = (n: number): string => (n / 1_073_741_824).toFixed(2)
    for (const [name, f] of Object.entries(UPDATE_FILES_1_2_0)) {
      const bytes = readFileSync(join(s.outDir, name))
      expect(run.stdout).toContain(`build-hrupdate: wrote ${join(s.outDir, name)}: ${f.members.length} members after member 0 (${f.systems.join(', ')}), sha256 ${hex(bytes)}`)
      expect(run.stdout).toContain(`build-hrupdate: ${name}: ${bytes.length} bytes (${gib(bytes.length)} GiB); ${LIMIT_2_GIB - bytes.length} bytes (${gib(LIMIT_2_GIB - bytes.length)} GiB) below GitHub's 2 GiB per-asset limit`)
    }
    expect(run.stdout.filter((l) => l.includes('warning'))).toEqual([])
    expect(run.stdout.at(-1)).toBe(`build-hrupdate: wrote 4 update files into ${s.outDir}`)
  })

  it(
    'is deterministic: the same inputs give the same bytes, into another out folder and from sources under other folder names (a row builds twice more)',
    () => {
      const { s, run } = sharedBuild()
      expect(run.status, run.raw).toBe(0)
      const again = join(s.root, 'out again')
      mkdirSync(again)
      const second = runBuilder(buildArgv(s, { outDir: again }))
      expect(second.status, second.raw).toBe(0)
      const other = buildScenario('determinism', { envelopeBytes: s.envelopeBytes })
      const artifacts = copiedFolder(s.artifacts, join(other.root, 'Other Release Files'))
      const apply = copiedFolder(s.apply, join(other.root, 'apply scripts'))
      const third = runBuilder(buildArgv(other, { artifacts, apply }))
      expect(third.status, third.raw).toBe(0)
      for (const name of UPDATE_FILE_NAMES) {
        const first = readFileSync(join(s.outDir, name))
        expect(readFileSync(join(again, name)).equals(first), name).toBe(true)
        expect(readFileSync(join(other.outDir, name)).equals(first), name).toBe(true)
      }
    },
    testBudgetMs(60_000)
  )
})

describeTools('build-hrupdate: the members are the payload’s files[], each from its source (T5.4 ruling 1; record §2.4, §6.5)', () => {
  it.each<[string, Record<string, unknown>, RegExp]>([
    [
      'an engine archive (record §6.5’s escape hatch)',
      { name: 'llama-b13000-bin-win-cpu-x64.zip', size: 3, sha256: hex(Buffer.from('abc')), group: 'win32', role: 'engine' },
      /^build-hrupdate: the payload lists "llama-b13000-bin-win-cpu-x64\.zip" \(role "engine", group "win32"\), which is no member make-payload writes, so this builder has no source for it: .*record §6\.5.*; nothing written$/
    ],
    [
      'the drive notices (record §6.2: the app bundles them, no update file carries them)',
      { name: 'DRIVE-NOTICES.md', size: 3, sha256: hex(Buffer.from('abc')), role: 'doc' },
      /^build-hrupdate: the payload lists "DRIVE-NOTICES\.md" \(role "doc", no group\), which is no member make-payload writes, so this builder has no source for it: .*; nothing written$/
    ]
  ])('refuses %s by name, a member it has no source for, and writes nothing', (_label, entry, why) => {
    const s = buildScenario('no-source', { payload: payloadWith((p) => void (p.files as unknown[]).push(entry)) })
    buildRefused(s, why)
  })

  it('refuses an app entry under another system’s group by name: a source is the one make-payload took the member from, by its name, role, group and install_as', () => {
    const s = buildScenario('app-group', {
      payload: payloadWith((p) => {
        const exe = (p.files as Array<Record<string, unknown>>).find((f) => f.name === GOLDEN_APPS.win32)
        if (exe !== undefined) exe.group = 'linux'
      })
    })
    buildRefused(s, /^build-hrupdate: the payload lists "HilbertRaum-1\.2\.0-portable\.exe" \(role "app", group "linux"\), which is no member make-payload writes, so this builder has no source for it: .*; nothing written$/)
  })

  it('refuses a payload that lists no app of a system: each per-system file carries its system’s app', () => {
    const s = buildScenario('no-linux-app', { payload: payloadWith((p) => void (p.files = (p.files as Array<Record<string, unknown>>).filter((f) => f.name !== GOLDEN_APPS.linux))) })
    buildRefused(s, /^build-hrupdate: the payload lists no linux app \(HilbertRaum-1\.2\.0\.AppImage\): each per-system file carries its system's app; nothing written$/)
  })

  it.each<[string, (s: BuildScenario) => string[], RegExp]>([
    [
      'an app the artifacts folder holds in another letter case only',
      (s) => {
        const artifacts = copiedFolder(s.artifacts, join(s.root, 'artifacts'))
        renameSync(join(artifacts, GOLDEN_APPS.win32), join(artifacts, GOLDEN_APPS.win32.toLowerCase()))
        return buildArgv(s, { artifacts })
      },
      /^build-hrupdate: the artifacts folder .+ holds no file named exactly HilbertRaum-1\.2\.0-portable\.exe; nothing written$/
    ],
    [
      'an app the artifacts folder holds as a folder, no regular file',
      (s) => {
        const artifacts = join(s.root, 'artifacts')
        mkdirSync(join(artifacts, GOLDEN_APPS.win32), { recursive: true })
        for (const system of ['darwin', 'linux'] as const) copyFileSync(join(s.artifacts, GOLDEN_APPS[system]), join(artifacts, GOLDEN_APPS[system]))
        return buildArgv(s, { artifacts })
      },
      /^build-hrupdate: the app .+HilbertRaum-1\.2\.0-portable\.exe is not a regular file; nothing written$/
    ],
    [
      'an app of another size than its entry’s',
      (s) => {
        const artifacts = copiedFolder(s.artifacts, join(s.root, 'artifacts'))
        writeFileSync(join(artifacts, GOLDEN_APPS.win32), Buffer.concat([goldenMember(GOLDEN_APPS.win32), Buffer.from('x')]))
        return buildArgv(s, { artifacts })
      },
      /^build-hrupdate: the app .+HilbertRaum-1\.2\.0-portable\.exe is 45 bytes, but the payload's HilbertRaum-1\.2\.0-portable\.exe is 44; nothing written$/
    ],
    [
      'an app of its entry’s size whose bytes are not its entry’s',
      (s) => {
        const artifacts = copiedFolder(s.artifacts, join(s.root, 'artifacts'))
        const bytes = Buffer.from(goldenMember(GOLDEN_APPS.win32))
        bytes[0] ^= 0x01
        writeFileSync(join(artifacts, GOLDEN_APPS.win32), bytes)
        return buildArgv(s, { artifacts })
      },
      /^build-hrupdate: the app .+HilbertRaum-1\.2\.0-portable\.exe is not the payload's HilbertRaum-1\.2\.0-portable\.exe \(its sha256 differs\); nothing written$/
    ],
    [
      'an apply script of the apply folder that is not its entry’s (the fixture scripts, which the golden payload does not list)',
      (s) => buildArgv(s, { apply: FIXTURE_APPLY }),
      /^build-hrupdate: the apply script .+apply\.cmd is \d+ bytes, but the payload's apply\.cmd is 66; nothing written$/
    ],
    [
      'a start file of the checkout’s launchers/ that is not its entry’s',
      (s) => {
        const file = join(s.checkout, 'launchers', 'Start HilbertRaum.cmd')
        const bytes = readFileSync(file)
        bytes[bytes.length - 3] ^= 0x01
        writeFileSync(file, bytes)
        return buildArgv(s)
      },
      /^build-hrupdate: the checkout's file .+Start HilbertRaum\.cmd is not the payload's start-hilbertraum\.cmd \(its sha256 differs\); nothing written$/
    ]
  ])('refuses %s before anything is written', (_label, change, why) => {
    const s = buildScenario('source')
    buildRefused(s, why, change(s))
  })

  it.each<[string, () => Buffer, RegExp]>([
    ['no JSON object', () => Buffer.from('this is no envelope\n'), /^build-hrupdate: the envelope .+ is no JSON object of the writer form \(not-json\); nothing written$/],
    [
      'of another payloadType',
      () => Buffer.from(JSON.stringify({ payloadType: 'application/vnd.hilbertraum.other+json', payload: goldenBytes().toString('base64'), signatures: [] })),
      /^build-hrupdate: the envelope's payloadType is not application\/vnd\.hilbertraum\.release\+json; nothing written$/
    ],
    [
      'one whose payload is no standard base64 text',
      () => Buffer.from(JSON.stringify({ payloadType: RELEASE_PAYLOAD_TYPE, payload: `${goldenBytes().toString('base64')}*`, signatures: [] })),
      /^build-hrupdate: the envelope's payload is no standard base64 text; nothing written$/
    ],
    [
      'one whose payload breaks a writer duty (a version with build metadata, which release 1 accepts)',
      () => handEnvelope(payloadWith((p) => void (p.version = '1.2.0+b')), [TEST_KEYS[0]]),
      /^build-hrupdate: the envelope's payload breaks a writer duty \(version-build-metadata: .+\); nothing written$/
    ],
    [
      'larger than member 0 may be (4 MiB)',
      () => Buffer.alloc(envelope.ENVELOPE_MAX_BYTES + 1, 0x20),
      /^build-hrupdate: the envelope .+ is larger than member 0 may be \(4194304 bytes\); nothing written$/
    ]
  ])('refuses an envelope that is %s, and writes nothing', (_label, bytes, why) => {
    const s = buildScenario('envelope', { envelopeBytes: bytes() })
    buildRefused(s, why)
  })

  it('refuses an --envelope that names a folder, no regular file, and writes nothing', () => {
    const s = buildScenario('envelope-folder')
    const folder = join(s.root, 'a-folder')
    mkdirSync(folder)
    buildRefused(s, /^build-hrupdate: the envelope .+a-folder is not a regular file; nothing written$/, buildArgv(s, { envelope: folder }))
  })
})

describeTools('build-hrupdate: the out folder, the sizes (T5.4 rulings 2 and 4; record §9.4; G-27 (a))', () => {
  it('never writes over a file: an out folder holding one of the four names already is refused, that file kept as it was and nothing else written', () => {
    const s = buildScenario('existing')
    const mac = 'HilbertRaum_Update_1.2.0_mac.hrupdate'
    writeFileSync(join(s.outDir, mac), 'an earlier file\n')
    buildRefused(s, /^build-hrupdate: the out folder .+ holds HilbertRaum_Update_1\.2\.0_mac\.hrupdate already: the builder never writes over a file; nothing written$/, buildArgv(s), [mac])
    expect(readFileSync(join(s.outDir, mac), 'utf8')).toBe('an earlier file\n')
  })

  it('refuses an out folder that does not exist, and makes none', () => {
    const s = buildScenario('no-out')
    const missing = join(s.root, 'missing')
    const r = runBuilder(buildArgv(s, { outDir: missing }))
    expect(r.status, r.raw).toBe(1)
    expect(r.stderr).toEqual([expect.stringMatching(/^build-hrupdate: the out folder .+missing cannot be read \(ENOENT\); nothing written$/)])
    expect(existsSync(missing)).toBe(false)
  })

  it('refuses an --out-dir that names a file, no folder, and leaves that file as it was', () => {
    const s = buildScenario('out-file')
    const file = join(s.root, 'a-file')
    writeFileSync(file, 'not a folder\n')
    const r = runBuilder(buildArgv(s, { outDir: file }))
    expect(r.status, r.raw).toBe(1)
    expect(r.stderr).toEqual([expect.stringMatching(/^build-hrupdate: the out folder .+a-file is no folder; nothing written$/)])
    expect(readFileSync(file, 'utf8')).toBe('not a folder\n')
  })

  // A size stub (CF-19): sizeReport is the tool's own decision for a file of `size` bytes; 1.9 GiB is 2,040,109,465.6 bytes.
  it.each<[number, boolean, string | null, readonly string[]]>([
    [500_000_000, false, null, ["build-hrupdate: x.hrupdate: 500000000 bytes (0.47 GiB); 1647483648 bytes (1.53 GiB) below GitHub's 2 GiB per-asset limit"]],
    [2_040_109_465, false, null, ["build-hrupdate: x.hrupdate: 2040109465 bytes (1.90 GiB); 107374183 bytes (0.10 GiB) below GitHub's 2 GiB per-asset limit"]],
    [
      2_040_109_466,
      false,
      null,
      [
        "build-hrupdate: x.hrupdate: 2040109466 bytes (1.90 GiB); 107374182 bytes (0.10 GiB) below GitHub's 2 GiB per-asset limit",
        "build-hrupdate: warning: x.hrupdate is at or above 1.9 GiB (record §9.4; G-27): 107374182 bytes below GitHub's 2 GiB per-asset limit, above which an update file goes to the project's mirror only"
      ]
    ],
    [
      2_147_483_647,
      true,
      null,
      [
        "build-hrupdate: x.hrupdate: 2147483647 bytes (2.00 GiB); 1 bytes (0.00 GiB) below GitHub's 2 GiB per-asset limit",
        "build-hrupdate: warning: x.hrupdate is at or above 1.9 GiB (record §9.4; G-27): 1 bytes below GitHub's 2 GiB per-asset limit, above which an update file goes to the project's mirror only"
      ]
    ],
    [
      2_147_483_648,
      false,
      "x.hrupdate would be 2147483648 bytes (2.00 GiB), at or above GitHub's 2 GiB per-asset limit (2147483648 bytes): such a file is for the project's mirror only; pass --mirror-only to write it (O14)",
      []
    ],
    [2_147_483_648, true, null, ["build-hrupdate: x.hrupdate: 2147483648 bytes (2.00 GiB), at or above GitHub's 2 GiB per-asset limit (2147483648 bytes): for the project's mirror only (--mirror-only; O14), never a GitHub asset"]],
    [
      2_147_483_649,
      false,
      "x.hrupdate would be 2147483649 bytes (2.00 GiB), at or above GitHub's 2 GiB per-asset limit (2147483648 bytes): such a file is for the project's mirror only; pass --mirror-only to write it (O14)",
      []
    ]
  ])('sizeReport, a size stub: %d bytes, --mirror-only %s', (size, mirrorOnly, refusal, lines) => {
    expect(buildTool.sizeReport('x.hrupdate', size, mirrorOnly)).toEqual({ refusal, lines })
  })

  it(
    'refuses a file at or above 2 GiB before a source is read, and --mirror-only lifts that refusal alone (a size stub: the payload names a 2.2 GB app, no such file exists; CF-19)',
    () => {
      const big = payloadWith((p) => {
        const exe = (p.files as Array<Record<string, unknown>>).find((f) => f.name === GOLDEN_APPS.win32)
        if (exe !== undefined) exe.size = 2_200_000_000
      })
      const s = buildScenario('size-stub', { payload: big })
      buildRefused(s, /^build-hrupdate: HilbertRaum_Update_1\.2\.0\.hrupdate would be \d+ bytes \(2\.05 GiB\), at or above GitHub's 2 GiB per-asset limit \(2147483648 bytes\): such a file is for the project's mirror only; pass --mirror-only to write it \(O14\); nothing written$/)
      buildRefused(s, /^build-hrupdate: the app .+HilbertRaum-1\.2\.0-portable\.exe is 44 bytes, but the payload's HilbertRaum-1\.2\.0-portable\.exe is 2200000000; nothing written$/, [...buildArgv(s), '--mirror-only'])
    },
    testBudgetMs(60_000)
  )
})

describeTools('build-hrupdate reads every file back through release 1’s reader and against P6’s goldens (T5.4 ruling 5; Δ-81 R7; record §10.8)', () => {
  it(
    'removes every file it wrote and exits 1 when release 1’s reader refuses one: the checkout’s keys.json holds no key that signed member 0',
    () => {
      const s = buildScenario('readback-reader', { keys: [OUTSIDE_KEY.spki] })
      buildRefused(s, /^build-hrupdate: release 1's reader \(updates\/bundle\.ts\) refuses HilbertRaum_Update_1\.2\.0\.hrupdate on win32 \(UPD-UNKNOWN-SIGNER\) in the read-back; the files this run wrote are removed$/)
    },
    testBudgetMs(60_000)
  )

  it(
    'removes every file it wrote and exits 1 when one is not of the form of P6’s goldens in a field release 1’s reader ignores (their mtime made 1 here; record §4.3 "Ignored fields")',
    () => {
      const s = buildScenario('readback-form', { goldens: (_name, bytes) => editHeaders(bytes, (h) => void h.write('00000000001\0', 136, 'latin1')) })
      buildRefused(s, /^build-hrupdate: HilbertRaum_Update_1\.2\.0\.hrupdate's header of hilbertraum-release\.dsse\.json \(at byte 0\) is not of the form of P6's goldens \(record §4\.3, §10\.8\); the files this run wrote are removed$/)
    },
    testBudgetMs(60_000)
  )

  it.each<[string, (name: string, bytes: Buffer) => Buffer | null, RegExp]>([
    [
      'the checkout holds no golden-win32-only.hrupdate',
      (name, bytes) => (name === 'golden-win32-only.hrupdate' ? null : bytes),
      /^build-hrupdate: P6's golden .+golden-win32-only\.hrupdate cannot be read \(ENOENT\); nothing written$/
    ],
    [
      'golden.hrupdate is cut short (one of its two end blocks gone)',
      (name, bytes) => (name === 'golden.hrupdate' ? bytes.subarray(0, bytes.length - 512) : bytes),
      /^build-hrupdate: P6's golden .+golden\.hrupdate does not read as an update file of record §4\.3 \(its end is not two zero blocks and then the end of the file\); nothing written$/
    ],
    [
      'golden.hrupdate’s member 0 is named otherwise (its first header renamed in another letter case)',
      (name, bytes) => (name === 'golden.hrupdate' ? editHeaders(bytes, (h, i) => void (i === 0 && h.write('Hilbertraum-Release.dsse.json', 0, 'latin1'))) : bytes),
      /^build-hrupdate: P6's golden .+golden\.hrupdate does not read as an update file of record §4\.3 \(its member 0 is not hilbertraum-release\.dsse\.json\); nothing written$/
    ],
    [
      'golden.hrupdate holds a padding byte that is not zero (after its last member, apply.cmd)',
      (name, bytes) => {
        if (name !== 'golden.hrupdate') return bytes
        const changed = Buffer.from(bytes)
        changed[changed.length - 1024 - 1] = 0x01
        return changed
      },
      /^build-hrupdate: P6's golden .+golden\.hrupdate does not read as an update file of record §4\.3 \(the padding after apply\.cmd is not zero\); nothing written$/
    ],
    [
      'a golden holds a header of another form than golden.hrupdate’s member 0 (one mtime changed)',
      (name, bytes) => (name === 'golden-win32-only.hrupdate' ? editHeaders(bytes, (h, i) => void (i === 2 && h.write('00000000001\0', 136, 'latin1'))) : bytes),
      /^build-hrupdate: P6's golden .+golden-win32-only\.hrupdate holds a header \(.+\) of another form than the member 0 header of .+golden\.hrupdate; nothing written$/
    ]
  ])('refuses before anything is written when %s', (_label, goldens, why) => {
    buildRefused(buildScenario('goldens', { goldens }), why)
  })

  it.each<[string, Buffer | null, RegExp]>([
    ['no keys.json', null, /^build-hrupdate: the checkout's keys\.json .+ cannot be read \(ENOENT\); nothing written$/],
    ['an empty key set', Buffer.from(keysJsonText([])), /^build-hrupdate: the checkout's keys\.json .+ holds no key \(an empty key set\): the read-back verifies member 0 under it; nothing written$/],
    [
      'a keys.json that does not read (a byte-order mark)',
      Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(keysJsonText(TEST_KEYS.map((k) => k.spki)))]),
      /^build-hrupdate: the checkout's keys\.json .+ does not read \(not-json-object\); nothing written$/
    ]
  ])('refuses a checkout with %s before anything is written (the read-back verifies member 0 under the checkout’s keys.json)', (_label, keys, why) => {
    buildRefused(buildScenario('keys', { keys }), why)
  })
})

/** The key-proof mode's command line over `s` (T5.7 M-1): the envelope, the candidate's checkout, the out folder. */
const proofArgv = (s: BuildScenario): string[] => ['--key-proof', '--envelope', s.envelope, '--checkout', s.checkout, '--out-dir', s.outDir]

describeTools('build-hrupdate’s command line (T5.4)', () => {
  it.each<[string, (s: BuildScenario) => string[]]>([
    ['no flag', () => []],
    ['no --out-dir', (s) => buildArgv(s).slice(0, -2)],
    ['a flag twice', (s) => [...buildArgv(s), '--apply', s.apply]],
    ['an unknown flag', (s) => [...buildArgv(s), '--force']],
    ['a value after --mirror-only', (s) => [...buildArgv(s), '--mirror-only', 'yes']],
    // The key-proof mode takes the envelope, the checkout and the out folder only (T5.7 M-1).
    ['--key-proof with --artifacts', (s) => [...proofArgv(s), '--artifacts', s.artifacts]],
    ['--key-proof with --apply', (s) => [...proofArgv(s), '--apply', s.apply]],
    ['--key-proof with --mirror-only', (s) => [...proofArgv(s), '--mirror-only']],
    ['--key-proof twice', (s) => ['--key-proof', ...proofArgv(s)]],
    ['--key-proof without --checkout', (s) => ['--key-proof', '--envelope', s.envelope, '--out-dir', s.outDir]],
    ['a value after --key-proof', (s) => ['--key-proof', 'yes', ...proofArgv(s).slice(1)]]
  ])('answers %s with the usage lines and exit 2, writing nothing', (_label, argv) => {
    const s = buildScenario('usage')
    const r = runBuilder(argv(s))
    expect(r.status, r.raw).toBe(2)
    // Two lines, the release mode's and the key-proof mode's (T5.7 M-1; _Was:_ the release mode's line alone).
    expect(r.stderr).toEqual([
      expect.stringMatching(/^build-hrupdate: usage: node scripts\/release\/build-hrupdate\.mjs --envelope .+ --artifacts .+ --checkout .+ --apply .+ --out-dir .+ \[--mirror-only\]$/),
      expect.stringMatching(/^build-hrupdate: usage: node scripts\/release\/build-hrupdate\.mjs --key-proof --envelope .+ --checkout .+ --out-dir .+$/)
    ])
    expect(readdirSync(s.outDir)).toEqual([])
  })
})

// ---- the key proof's packer (T5.7 M-1; record §2.8 "The packer") ------------------------------------------------------
//
// sign-release --key-proof writes a key proof's envelope (version 0.0.0-keyproof.<n>, files: [], no issued, no engine
// field); build-hrupdate --key-proof packs it into one file, member 0 alone and the end blocks, and reads it back through
// release 1's reader, which must verify the signature and then answer "same or older", never "checked". The proof's
// payload below is written by hand from record §2.8 (C14), the file is held to table A.2's writer in tests/helpers/
// archives.ts, and every key is made at run time (C8).

/** A key proof's payload as record §2.8 has it: release 1's fixed values, the version, no member. */
const keyProofPayload = (v: string): Buffer => Buffer.from(`{"format":1,"product":"hilbertraum","kind":"release","channel":"stable","version":"${v}","files":[]}`, 'utf8')
/** The proof file's name: record §9.4's rule for the version 0.0.0-keyproof.1. */
const KEY_PROOF_FILE = 'HilbertRaum_Update_0.0.0-keyproof.1.hrupdate'
/** Release 1's answer to `file` on each system running `running`, under `keys`: the refusal's code, or the read's kind. */
async function readerAnswers(file: string, keys: ReturnType<typeof tagKeys>, running: string): Promise<string[]> {
  const answers: string[] = []
  for (const os of SYSTEMS) {
    const common = { runningVersion: semver(running), driveAppVersion: null, rootApps: [], maxVersion: null, now: Date.UTC(2027, 2, 16), uiLanguage: 'en' }
    const input: PayloadInput = os === 'linux' ? { ...common, os, osVersion: null, glibc: '2.39' } : { ...common, os, osVersion: '10.0.26300', glibc: null }
    const read = await bundle.readUpdateFile(file, { keys, input, fs: UPDATE_NODE_FS, cancelled: () => false })
    if (read.kind === 'checked') await read.file.close()
    answers.push(read.kind === 'refused' ? read.refusal.code : read.kind)
  }
  return answers
}

describeTools('build-hrupdate --key-proof packs the key proof sign-release writes (T5.7 M-1; record §2.8 "The packer")', () => {
  it(
    'packs the envelope sign-release --key-proof wrote into HilbertRaum_Update_0.0.0-keyproof.1.hrupdate, member 0 alone and the end blocks, which release 1’s reader verifies and answers "same or older" on every system',
    async () => {
      const signed = scenario('keyproof-pack', { keys: TEST_KEYS.map((k) => k.spki), tags: ['v1.2.0'] })
      const out = join(signed.root, 'keyproof-1.dsse.json')
      const sign = await withKey(encryptedPem(TEST_KEYS[2].privateKey), (key) => runSigner({ keyProof: '0.0.0-keyproof.1', checkout: signed.checkout, key: key.path, out }, { typed: '0.0.0-keyproof.1' }))
      expect(sign.refusal).toBeNull()
      const s = buildScenario('keyproof', { envelopeBytes: readFileSync(out) })
      const run = runBuilder(proofArgv(s))
      expect(run.stderr, run.raw).toEqual([])
      expect(run.status, run.raw).toBe(0)
      expect(readdirSync(s.outDir)).toEqual([KEY_PROOF_FILE])
      const file = join(s.outDir, KEY_PROOF_FILE)
      // Table A.2's writer of member 0 alone: its header, the envelope as given, the padding, two zero blocks.
      expect(readFileSync(file).equals(makeUstarFile({ members: [ustarMember({ name: ENVELOPE_NAME }, s.envelopeBytes)] }))).toBe(true)
      expect(await readerAnswers(file, tagKeys(), '1.2.0')).toEqual(['UPD-SAME-OR-OLDER', 'UPD-SAME-OR-OLDER', 'UPD-SAME-OR-OLDER'])
      // That answer follows the signature's check: under a key set without the signer the same file has an unknown signer.
      expect(await readerAnswers(file, keySet([OUTSIDE_KEY.spki.toString('base64')]), '1.2.0')).toEqual(['UPD-UNKNOWN-SIGNER', 'UPD-UNKNOWN-SIGNER', 'UPD-UNKNOWN-SIGNER'])
      expect(run.stdout).toContain(`build-hrupdate: read back: release 1's reader (updates/bundle.ts) verifies member 0 under the checkout's keys.json (3 keys) and answers UPD-SAME-OR-OLDER on win32, darwin, linux running the candidate 1.2.0, never "checked"; the file is of the form of P6's goldens`)
      expect(run.stdout.at(-1)).toBe(`build-hrupdate: wrote 1 key-proof file into ${s.outDir}: never upload or publish it (record §2.8)`)
    },
    testBudgetMs(60_000)
  )

  it.each<[string, Buffer, RegExp]>([
    ['a release envelope (the golden’s payload, 1.2.0)', goldenBytes(), /^build-hrupdate: the envelope's payload is the version 1\.2\.0, no key proof's \(0\.0\.0-keyproof\.<n>, n a number of 1 to 9 digits without a leading zero\): a release is packed without --key-proof; nothing written$/],
    ['a proof version with a leading zero', keyProofPayload('0.0.0-keyproof.01'), /^build-hrupdate: the envelope's payload is the version 0\.0\.0-keyproof\.01, no key proof's \(/],
    ['a proof version in another letter case', keyProofPayload('0.0.0-KEYPROOF.1'), /^build-hrupdate: the envelope's payload is the version 0\.0\.0-KEYPROOF\.1, no key proof's \(/]
  ])('refuses %s in the key-proof mode, before anything is written', (_label, payload, why) => {
    const s = buildScenario('keyproof-version', { payload })
    buildRefused(s, why, proofArgv(s))
  })

  it.each<[string, Buffer]>([
    ['a member listed', Buffer.from(`{"format":1,"product":"hilbertraum","kind":"release","channel":"stable","version":"0.0.0-keyproof.1","files":[{"name":"apply.cmd","size":1,"sha256":"${'0'.repeat(64)}"}]}`, 'utf8')],
    ['an issued date', Buffer.from('{"format":1,"product":"hilbertraum","kind":"release","channel":"stable","version":"0.0.0-keyproof.1","issued":"2027-03-15T09:30:00Z","files":[]}', 'utf8')]
  ])('refuses a key proof’s envelope whose payload is not the one sign-release --key-proof writes (%s), before anything is written', (_label, payload) => {
    const s = buildScenario('keyproof-form', { payload })
    buildRefused(s, /^build-hrupdate: the envelope's payload is not the key proof's payload sign-release --key-proof writes \(record §2\.8: release 1's fixed values, the version 0\.0\.0-keyproof\.1, no member\); nothing written$/, proofArgv(s))
  })

  it.each(['0.0.0-keyproof.1', '0.0.0-KeyProof.7'])('refuses a key proof’s envelope (%s) in the release mode, before anything is written: a key proof is packed with --key-proof only', (v) => {
    const s = buildScenario('keyproof-release-mode', { payload: keyProofPayload(v) })
    buildRefused(s, new RegExp(`^build-hrupdate: the envelope's payload is the version ${v.replace(/\./g, '\\.')}, a key proof's \\(record §2\\.8\\): a key proof is packed with --key-proof, never as a release; nothing written$`))
  })

  it.each<[string, BuildScenarioOptions, RegExp]>([
    [
      'the checkout’s keys.json holds no key that signed member 0: the signature does not verify',
      { keys: [OUTSIDE_KEY.spki] },
      /^build-hrupdate: release 1's reader \(updates\/bundle\.ts\) answers HilbertRaum_Update_0\.0\.0-keyproof\.1\.hrupdate on win32 running the candidate 1\.2\.0 with UPD-UNKNOWN-SIGNER, not UPD-SAME-OR-OLDER, in the read-back; the files this run wrote are removed$/
    ],
    [
      'the candidate is not above the proof (0.0.0-alpha): release 1’s reader takes the file and then finds no apply script in it',
      { candidate: '0.0.0-alpha' },
      /^build-hrupdate: release 1's reader \(updates\/bundle\.ts\) answers HilbertRaum_Update_0\.0\.0-keyproof\.1\.hrupdate on win32 running the candidate 0\.0\.0-alpha with UPD-NO-HELPER, not UPD-SAME-OR-OLDER, in the read-back; the files this run wrote are removed$/
    ]
  ])('removes the proof file and exits 1 when %s', (_label, o, why) => {
    const s = buildScenario('keyproof-readback', { payload: keyProofPayload('0.0.0-keyproof.1'), ...o })
    buildRefused(s, why, proofArgv(s))
  })
})

describeTools('the fixture apply scripts (tests/fixtures/release-tooling/apply/; P7’s launchers/apply/ replaces them; T5.4 ruling 6; record §5.5)', () => {
  const fixture = (name: string): Buffer => readFileSync(join(FIXTURE_APPLY, name))

  it('carry the name table of the payload’s whole install_as map in the form check-draft reads (record §5.5 "Name tables")', () => {
    for (const script of ['apply.cmd', 'apply.sh']) {
      const read = nameTables.nameTableOf(fixture(script).toString('latin1'), script)
      expect(read.fault, script).toBeUndefined()
      expect(read.table, script).toEqual(new Map(INSTALL_AS))
    }
  })

  it('are ASCII only, apply.cmd in CR LF and apply.sh in LF, each saying in its first comment that it is a fixture P7 replaces', () => {
    const cmd = fixture('apply.cmd').toString('latin1')
    const sh = fixture('apply.sh').toString('latin1')
    for (const [name, text] of [['apply.cmd', cmd], ['apply.sh', sh]]) expect(/^[\x20-\x7e\r\n]*$/.test(text), name).toBe(true)
    expect(cmd.endsWith('\r\n')).toBe(true)
    expect(cmd.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/)
    expect(sh.endsWith('\n')).toBe(true)
    expect(sh).not.toContain('\r')
    expect(cmd.split('\r\n').find((l) => /^(?:rem|REM|::)(?: |$)/.test(l))).toMatch(/fixture.*P7 replaces/)
    expect(sh.split('\n').find((l) => l.startsWith('# '))).toMatch(/fixture.*P7 replaces/)
  })

  it.skipIf(process.platform !== 'win32')('apply.cmd does nothing and exits 0 under cmd.exe (Windows)', () => {
    const dir = tempRoot('release-tooling-apply-cmd')
    copyFileSync(join(FIXTURE_APPLY, 'apply.cmd'), join(dir, 'apply.cmd'))
    // `.\` names the folder: cmd does not look in its current folder when NoDefaultCurrentDirectoryInExePath is set.
    const r = spawnSync(process.env.ComSpec ?? 'cmd.exe', ['/d', '/c', '.\\apply.cmd', '1234'], { cwd: dir, encoding: 'utf8', windowsHide: true, timeout: hangBudgetMs(20_000) })
    expect(r.status, `${r.stdout}${r.stderr}`).toBe(0)
    expect(`${r.stdout}${r.stderr}`).toBe('')
    expect(readdirSync(dir)).toEqual(['apply.cmd'])
  })

  it.skipIf(process.platform === 'win32')('apply.sh does nothing and exits 0 under sh (macOS, Linux)', () => {
    const dir = tempRoot('release-tooling-apply-sh')
    copyFileSync(join(FIXTURE_APPLY, 'apply.sh'), join(dir, 'apply.sh'))
    const r = spawnSync('sh', ['apply.sh', '1234'], { cwd: dir, encoding: 'utf8', timeout: hangBudgetMs(20_000) })
    expect(r.status, `${r.stdout}${r.stderr}`).toBe(0)
    expect(`${r.stdout}${r.stderr}`).toBe('')
    expect(readdirSync(dir)).toEqual(['apply.sh'])
  })

  it(
    'a dry run’s chain over them: make-payload, a test key’s signature, build-hrupdate; each file’s staged apply script names the payload’s whole install_as map, as check-draft compares them (T5.8; record §5.5 "Name tables")',
    async () => {
      const ps = scenario('build-dry-chain')
      const made = runTool({ ...ps, apply: FIXTURE_APPLY })
      expect(made.status, made.stderr).toBe(0)
      const payloadBytes = readFileSync(ps.out)
      const payload = JSON.parse(payloadBytes.toString('utf8')) as { files: Array<{ name: string; install_as?: string }> }
      const wanted = new Map(payload.files.flatMap((f) => (f.install_as === undefined ? [] : [[f.name, f.install_as] as const])))
      expect(wanted).toEqual(new Map(INSTALL_AS))
      const s = buildScenario('dry-chain', { payload: payloadBytes })
      const run = runBuilder(buildArgv(s, { apply: FIXTURE_APPLY }))
      expect(run.status, run.raw).toBe(0)
      const inputs = duties.payloadInputsFor(payload, '1.0.0')
      for (const [name, f] of Object.entries(UPDATE_FILES_1_2_0)) {
        const input = inputs.find((i) => i.os === f.systems[0])
        expect(input, name).toBeDefined()
        if (input === undefined) continue
        const read = await bundle.readUpdateFile(join(s.outDir, name), { keys: tagKeys(), input, fs: UPDATE_NODE_FS, cancelled: () => false })
        expect(read.kind, `${name}: ${JSON.stringify(read)}`).toBe('checked')
        if (read.kind !== 'checked') continue
        try {
          const staged = await stagedInto(read.file)
          expect(staged.kind, name).toBe('staged')
          const scripts = ['apply.cmd', 'apply.sh'].filter((script) => f.members.includes(script))
          expect(scripts.length, name).toBeGreaterThan(0)
          for (const script of scripts) {
            const table = nameTables.nameTableOf(readFileSync(join(staged.filesDir, script), 'latin1'), script)
            expect(table.fault, `${name}'s ${script}`).toBeUndefined()
            expect(table.table, `${name}'s ${script}`).toEqual(wanted)
          }
        } finally {
          await read.file.close()
        }
      }
    },
    testBudgetMs(60_000)
  )
})

// ---- the toolchain archive (T5.12; W-60, O14, O16; record §9.9 "The archive tool", §5.10) --------------------------------
//
// scripts/release/archive-toolchain.mjs downloads what a Kit tag pins to a hash and copies what no pin covers. The rows run
// it over a throw-away git checkout made here (its package-lock.json, package.json, release.yml and runtime-sources.yaml
// written by the row, every pin the hash of stand-in bytes made here, never a real file's) with a stand-in io that answers
// each pinned address with those bytes and records every request; the addresses and the expected records are stated here,
// never taken from the tool. The CLI rows run it as the owner does, a child process, with STAND_IN_HOOK in place of node's
// fetch. Nothing reaches the network.

interface ArchiveIo {
  print(line: string): void
  download(url: string, path: string, maxBytes: number): Promise<{ status: number }>
}
interface ArchiveOptions {
  tag: string
  checkout: string
  nodeVersion: string
  /** Each build leg's electron-builder cache, its run artifact's file electron-builder-cache-<leg>.tar (T5.7 M-4; _Was:_ one folder, `electronBuilderCache`). */
  electronBuilderCacheWin?: string
  electronBuilderCacheMac?: string
  electronBuilderCacheLinux?: string
  buildLogs: string
  walkBuild?: string
  out: string
}
interface ArchiveModule {
  archiveToolchain(options: ArchiveOptions, io: ArchiveIo): Promise<{ files: number; missing: number }>
  ArchiveRefusal: new (message: string) => Error
  parseArgs(argv: string[]): unknown
  HELP: string
}
const archiveTool = await load<ArchiveModule>('archive-toolchain.mjs')
const ARCHIVE_TOOLCHAIN = join(RELEASE, 'archive-toolchain.mjs')

const AR_TAG = 'v1.2.0'
const AR_ELECTRON = '43.8.10'
const AR_NODE = '24.11.1'
const AR_MANIFEST = 'toolchain-archive.json'
/**
 * The bytes the stand-in host answers for an address (made here; a pin in the checkout is their hash). The macOS Node
 * installer's are larger than one 64 KiB chunk of STAND_IN_HOOK's answers, so the CLI rows hold that every chunk is kept.
 */
const standInBytes = (url: string): Buffer => {
  const text = Buffer.from(`a stand-in made here for ${url}\n`, 'utf8')
  return url.endsWith('.pkg') ? Buffer.concat([text, Buffer.alloc(200_000, 0x2e)]) : text
}
const sri = (bytes: Buffer, algorithm = 'sha512'): string => `${algorithm}-${createHash(algorithm).update(bytes).digest('base64')}`
const AR_NPM = {
  electron: `https://registry.npmjs.org/electron/-/electron-${AR_ELECTRON}.tgz`,
  tool: 'https://registry.npmjs.org/@scope/tool/-/tool-2.0.0.tgz',
  leftPad: 'https://registry.npmjs.org/left-pad/-/left-pad-1.3.0.tgz'
} as const
const AR_ENGINES = {
  llamaWin: 'https://github.com/ggml-org/llama.cpp/releases/download/b12110/llama-b12110-bin-win-vulkan-x64.zip',
  llamaLinux: 'https://github.com/ggml-org/llama.cpp/releases/download/b12110/llama-b12110-bin-ubuntu-x64.tar.gz',
  whisperWin: 'https://github.com/ggml-org/whisper.cpp/releases/download/v1.8.6/whisper-bin-x64.zip',
  kiwixLinux: 'https://download.kiwix.org/release/kiwix-tools/kiwix-tools_linux-x86_64-3.8.1.tar.gz',
  kiwixSource: 'https://download.openzim.org/release/libzim/libzim-9.4.0.tar.xz',
  ocrEng: 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng@1.0.0/4.0.0_best_int/eng.traineddata.gz'
} as const
/** The Electron zips of the systems a release ships, and Node's files for the release legs' systems (record §9.9). */
const AR_ELECTRON_FILES = [`electron-v${AR_ELECTRON}-win32-x64.zip`, `electron-v${AR_ELECTRON}-darwin-arm64.zip`, `electron-v${AR_ELECTRON}-linux-x64.zip`]
const AR_NODE_FILES = [`node-v${AR_NODE}-win-x64.zip`, `node-v${AR_NODE}-x64.msi`, `node-v${AR_NODE}-darwin-arm64.tar.gz`, `node-v${AR_NODE}.pkg`, `node-v${AR_NODE}-linux-x64.tar.xz`]
const electronAt = (name: string): string => `https://github.com/electron/electron/releases/download/v${AR_ELECTRON}/${name}`
const nodeAt = (name: string): string => `https://nodejs.org/dist/v${AR_NODE}/${name}`
/** A download's place in the archive, downloads/<host>/<the address's path> (record §9.9), for these plain addresses. */
const archivedAt = (url: string): string => `downloads/${url.slice('https://'.length)}`
const AR_ACTIONS = [
  { uses: 'actions/checkout', ref: '34e114876b0b11c390a56381ad16ebd13914f8d5', comment: 'v4.3.1' },
  { uses: 'actions/setup-node', ref: '49933ea5288caeca8642d1e84afbd3f7d6820020', comment: 'v4.4.0' },
  { uses: 'softprops/action-gh-release', ref: '3bb12739c298aeb8a4eeaf626c5b8d85266b0e65', comment: null }
] as const
/**
 * The recorded "Set up job" heads of three real GitHub job logs (tests/fixtures/release-tooling/runner-logs/, its
 * PROVENANCE.md, which says why they are named .joblog; T5.7 M-2: _Was:_ a hand-written stand-in in the form the tool
 * expected): GitHub's raw job log and two of
 * `gh run view --log`'s form, each with its byte-order mark, a "Runner Image Provisioner" group before the "Runner Image"
 * one. The runner image each names, read from the files by eye (the PROVENANCE.md table), never by the tool.
 */
const RUNNER_LOGS = join(DESKTOP_ROOT, 'tests', 'fixtures', 'release-tooling', 'runner-logs')
const runnerLog = (name: string): Buffer => readFileSync(join(RUNNER_LOGS, name))
const RECORDED_IMAGES = {
  'windows-raw-head.joblog': { image: 'windows-2025-vs2026', version: '20261123.321.1' },
  'linux-ghview-head.joblog': { image: 'ubuntu-24.04', version: '20261122.23.1' },
  'mac-ghview-head.joblog': { image: 'macos-15-arm64', version: '20261123.0558.1' }
} as const
/**
 * The line setup-node prints for the Node it installed, in its "Environment details" group (`node: v<x.y.z>`), in the raw
 * job-log form. Its form is cited from a real log, not recorded here: impl/p5/T5.14/run-1/log-pins.txt lines 48-49 (run
 * 46290418885, `gh run view --log`: "##[group]Environment details", then "node: v24.22.3"; T5.7 m-4).
 */
const setupNodeLog = (v: string): Buffer => Buffer.from(`\u{FEFF}2026-11-28T10:08:20.1000000Z ##[group]Environment details\n2026-11-28T10:08:20.2000000Z node: v${v}\n2026-11-28T10:08:20.3000000Z ##[endgroup]\n`, 'utf8')
/**
 * Each build leg's electron-builder cache as its run artifact holds it (record §9.9; T5.7 M-4, amended): one tar of the
 * cache folder, `electron-builder-cache-<leg>.tar`, which the leg packs after its last build (pax, so modes and links
 * survive; a run artifact keeps neither). Here a ustar of stand-in files under names electron-builder uses, made by
 * tests/helpers/archives.ts: the tool copies the tar whole and reads nothing inside it.
 */
const cacheTar = (files: Readonly<Record<string, string>>): Buffer => makeUstarFile({ members: Object.entries(files).map(([name, text]) => ustarMember({ name: `./${name}` }, Buffer.from(text))) })
const AR_CACHES = {
  win: cacheTar({ 'nsis-3.0.4.1/nsis.7z': 'a stand-in nsis archive\n', 'winCodeSign-2.6.0/winCodeSign.7z': 'a stand-in winCodeSign archive\n' }),
  mac: cacheTar({ 'dmg-builder@1.2.0/dmgbuild-bundle.tar.gz': 'a stand-in dmgbuild archive\n' }),
  linux: cacheTar({ 'appimage@1.0.3/appimage-tools-runtime-20251108.tar.gz': 'a stand-in AppImage tools archive\n' })
} as const
type CacheLeg = keyof typeof AR_CACHES
const CACHE_LEGS: readonly CacheLeg[] = ['win', 'mac', 'linux']
const cacheOption = { win: 'electronBuilderCacheWin', mac: 'electronBuilderCacheMac', linux: 'electronBuilderCacheLinux' } as const
/** A leg's artifact file name, as release.yml packs it and archive-toolchain takes it. */
const cacheTarName = (leg: CacheLeg): string => `electron-builder-cache-${leg}.tar`
const AR_LOGS: Readonly<Record<string, Buffer>> = {
  '0_build-win.txt': runnerLog('windows-raw-head.joblog'),
  'build-win/3_setup-node.txt': setupNodeLog(AR_NODE),
  'gh-run-view-linux.txt': runnerLog('linux-ghview-head.joblog'),
  'gh-run-view-mac.txt': runnerLog('mac-ghview-head.joblog')
}
const AR_WALK: Readonly<Record<string, string>> = { 'HilbertRaum-1.1.0-portable.exe': 'a stand-in walk build\n' }

/** The electron package's checksums.json (its form: zip name → sha256), here the three zips' stand-ins and one other line. */
const arChecksums = (names: readonly string[] = AR_ELECTRON_FILES): Record<string, string> => ({
  [`chromedriver-v${AR_ELECTRON}-linux-x64.zip`]: '0'.repeat(64),
  ...Object.fromEntries(names.map((f) => [f, hex(standInBytes(electronAt(f)))]))
})
const ELECTRON_PACKAGE_JSON: TarEntry = { name: 'package/package.json', data: Buffer.from('{"name":"electron","version":"43.8.10"}\n') }
/** The electron package's npm tarball (gzipped ustar, made here by tests/helpers/archives.ts): package.json, checksums.json. */
const electronTarball = (members: TarEntry[] = [ELECTRON_PACKAGE_JSON, { name: 'package/checksums.json', data: Buffer.from(`${JSON.stringify(arChecksums(), null, 2)}\n`) }]): Buffer => makeTarGz(members)
const AR_ELECTRON_TGZ = electronTarball()
/** The bytes the stand-in registry answers for a lockfile address: the electron package's tarball, or stand-in bytes. */
const npmBytes = (url: string, tgz: Buffer = AR_ELECTRON_TGZ): Buffer => (url === AR_NPM.electron ? tgz : standInBytes(url))

/** The checkout's package-lock.json (version 3): a workspace link, three tarballs (left-pad under two keys), a bundled package. */
function arLockfile(tgz: Buffer = AR_ELECTRON_TGZ): Record<string, unknown> {
  const pkg = (url: string, v: string): Record<string, unknown> => ({ version: v, resolved: url, integrity: sri(npmBytes(url, tgz)) })
  return {
    name: 'hilbertraum',
    version: '1.2.0',
    lockfileVersion: 3,
    requires: true,
    packages: {
      '': { name: 'hilbertraum', version: '1.2.0', workspaces: ['apps/*'] },
      'apps/desktop': { name: '@hilbertraum/desktop', version: '1.2.0' },
      'node_modules/@hilbertraum/desktop': { resolved: 'apps/desktop', link: true },
      'node_modules/electron': pkg(AR_NPM.electron, AR_ELECTRON),
      'node_modules/@scope/tool': pkg(AR_NPM.tool, '2.0.0'),
      'node_modules/@scope/tool/node_modules/inner': { version: '0.1.0', inBundle: true },
      'node_modules/left-pad': pkg(AR_NPM.leftPad, '1.3.0'),
      'apps/desktop/node_modules/left-pad': pkg(AR_NPM.leftPad, '1.3.0')
    }
  }
}
/** The checkout's runtime-sources.yaml (the app's validator reads it): engine builds, a kiwix source tarball, an OCR file. */
function arYaml(sha: (url: string) => string = (url) => hex(standInBytes(url))): string {
  const build = (os: string, backend: string, url: string, extractTo: string): string[] => [`    - os: ${os}`, '      arch: x64', `      backend: ${backend}`, `      url: ${url}`, `      sha256: ${sha(url)}`, `      extract_to: ${extractTo}`]
  return [
    'llama_cpp:',
    '  version: b12110',
    '  builds:',
    ...build('win', 'vulkan', AR_ENGINES.llamaWin, 'runtime/llama.cpp/win'),
    ...build('linux', 'cpu', AR_ENGINES.llamaLinux, 'runtime/llama.cpp/linux/cpu'),
    'whisper_cpp:',
    '  version: v1.8.6',
    '  builds:',
    ...build('win', 'cpu', AR_ENGINES.whisperWin, 'runtime/whisper.cpp/win'),
    'kiwix_tools:',
    "  version: '3.8.1'",
    '  optional: true',
    '  executables: [kiwix-serve, kiwix-manage, kiwix-search]',
    '  source_bundle:',
    '    dir: runtime/kiwix-tools/source',
    '    files:',
    '      - component: libzim',
    "        version: '9.4.0'",
    '        license: GPL-2.0-or-later, with GPL-3.0-or-later files',
    '        name: libzim-9.4.0.tar.xz',
    `        sha256: ${sha(AR_ENGINES.kiwixSource)}`,
    `        url: ${AR_ENGINES.kiwixSource}`,
    '  builds:',
    ...build('linux', 'cpu', AR_ENGINES.kiwixLinux, 'runtime/kiwix-tools/linux'),
    'ocr:',
    '  version: 4.0.0_best_int',
    '  files:',
    '    - lang: eng',
    `      url: ${AR_ENGINES.ocrEng}`,
    `      sha256: ${sha(AR_ENGINES.ocrEng)}`,
    '      dest: ocr/eng.traineddata.gz',
    ''
  ].join('\n')
}
/** The checkout's release.yml: three action refs, the second job's setup-node without a comment; `node`: its node-version. */
function arWorkflow(node: string | null = '24'): string {
  const [checkout, setupNode, release] = AR_ACTIONS
  return [
    'name: release',
    'jobs:',
    '  build-win:',
    '    runs-on: windows-2025',
    '    steps:',
    `      - uses: ${checkout.uses}@${checkout.ref} # ${checkout.comment}`,
    `      - uses: ${setupNode.uses}@${setupNode.ref} # ${setupNode.comment}`,
    ...(node === null ? [] : [`        with: { node-version: ${node}, cache: npm }`]),
    '  release:',
    '    runs-on: ubuntu-24.04',
    '    steps:',
    `      - uses: ${checkout.uses}@${checkout.ref} # ${checkout.comment}`,
    `      - uses: ${release.uses}@${release.ref}`,
    ''
  ].join('\n')
}

interface ArchiveWorldOptions {
  readonly lock?: (lock: Record<string, unknown>) => void
  /** package-lock.json's bytes as they are. */
  readonly lockText?: string
  /** The electron package's tarball (the lockfile's integrity is its own): AR_ELECTRON_TGZ by default. */
  readonly electronTarball?: Buffer
  /** The Kit tag an annotated tag (a tag object that peels to the commit). */
  readonly annotated?: boolean
  readonly yaml?: string
  /** release.yml's text; null: the tag holds none. */
  readonly workflow?: string | null
  readonly packageManager?: string
  readonly logs?: Readonly<Record<string, string | Buffer>>
  /** A leg's electron-builder cache tar (AR_CACHES' by default); null: the leg's file not given. */
  readonly caches?: Partial<Record<CacheLeg, Buffer | null>>
}
interface ArchiveWorld {
  readonly root: string
  readonly checkout: string
  readonly out: string
  /** The stand-in host's answers by address: a status, and the bytes it writes (null: none written). */
  readonly answers: Map<string, { status: number; bytes: Buffer | null }>
  readonly options: ArchiveOptions
}
const arCheckouts = new Map<string, string>()
/** The checkout's first commit's file (no pin reads it; the bundle carries its blob). */
const AR_NOTES = 'notes.txt'
/**
 * A throw-away checkout of the Kit tag (HEAD at it, a clean tree), shared by shape unless `fresh` (a row that changes it):
 * a first commit (notes.txt), the tag's commit (the pins), and a later commit on another branch that no bundle of the tag
 * may hold (record §9.9; R10).
 */
function arCheckout(o: ArchiveWorldOptions, fresh: boolean): string {
  const files: Record<string, string> = {
    'package-lock.json': o.lockText ?? `${JSON.stringify(((lock) => (o.lock?.(lock), lock))(arLockfile(o.electronTarball)), null, 2)}\n`,
    'package.json': `${JSON.stringify({ name: 'hilbertraum', private: true, ...(o.packageManager === undefined ? {} : { packageManager: o.packageManager }) }, null, 2)}\n`,
    'model-manifests/runtime-sources.yaml': o.yaml ?? arYaml(),
    ...(o.workflow === null ? {} : { '.github/workflows/release.yml': o.workflow ?? arWorkflow() })
  }
  const shape = JSON.stringify({ files, annotated: o.annotated === true })
  const cached = arCheckouts.get(shape)
  if (cached !== undefined && !fresh) return cached
  const checkout = join(tempRoot('release-tooling-archive-clone'), 'checkout')
  mkdirSync(checkout)
  gitIn(checkout, ['init', '-q'])
  writeFileSync(join(checkout, AR_NOTES), 'the first commit\n')
  gitIn(checkout, ['add', '-A'])
  gitIn(checkout, ['commit', '-q', '-m', 'the first commit'])
  for (const [rel, text] of Object.entries(files)) {
    const file = join(checkout, ...rel.split('/'))
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, text)
  }
  gitIn(checkout, ['add', '-A'])
  gitIn(checkout, ['commit', '-q', '-m', 'the Kit tag'])
  gitIn(checkout, o.annotated === true ? ['tag', '-a', '-m', 'the Kit tag', AR_TAG] : ['tag', AR_TAG])
  // A later commit on another branch, then back to the tag's branch (HEAD at the tag, the tree clean).
  gitIn(checkout, ['checkout', '-q', '-b', 'later'])
  writeFileSync(join(checkout, 'later.txt'), 'a later commit\n')
  gitIn(checkout, ['add', '-A'])
  gitIn(checkout, ['commit', '-q', '-m', 'a later commit'])
  gitIn(checkout, ['checkout', '-q', '-'])
  if (!fresh) arCheckouts.set(shape, checkout)
  return checkout
}
function arWorld(label: string, o: ArchiveWorldOptions = {}, fresh = false): ArchiveWorld {
  const root = tempRoot(`release-tooling-archive-${label}`)
  const checkout = arCheckout(o, fresh)
  const folder = (name: string, files: Readonly<Record<string, string | Buffer>>): string => {
    const dir = join(root, name)
    mkdirSync(dir)
    for (const [rel, text] of Object.entries(files)) {
      const file = join(dir, ...rel.split('/'))
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, text)
    }
    return dir
  }
  const caches: Partial<Record<(typeof cacheOption)[CacheLeg], string>> = {}
  for (const leg of CACHE_LEGS) {
    const tar = o.caches?.[leg] === undefined ? AR_CACHES[leg] : o.caches[leg]
    if (tar !== null) caches[cacheOption[leg]] = join(folder(`eb-cache-${leg}`, { [cacheTarName(leg)]: tar }), cacheTarName(leg))
  }
  const answers = new Map<string, { status: number; bytes: Buffer | null }>()
  for (const url of Object.values(AR_NPM)) answers.set(url, { status: 200, bytes: npmBytes(url, o.electronTarball) })
  for (const url of [...Object.values(AR_ENGINES), ...AR_ELECTRON_FILES.map(electronAt), ...AR_NODE_FILES.map(nodeAt)]) answers.set(url, { status: 200, bytes: standInBytes(url) })
  // Electron's list in its own form (`<sha256> *<name>`), nodejs.org's in sha256sum's (`<sha256>  <name>`), each with a line
  // for a file the archive does not take.
  const sums = (files: readonly string[], at: (name: string) => string, sep: string, other: string): Buffer => Buffer.from(`${[other, ...files.map((f) => `${hex(standInBytes(at(f)))}${sep}${f}`)].join('\n')}\n`)
  answers.set(electronAt('SHASUMS256.txt'), { status: 200, bytes: sums(AR_ELECTRON_FILES, electronAt, ' *', `${'0'.repeat(64)} *chromedriver-v${AR_ELECTRON}-linux-x64.zip`) })
  answers.set(nodeAt('SHASUMS256.txt'), { status: 200, bytes: sums(AR_NODE_FILES, nodeAt, '  ', `${'1'.repeat(64)}  node-v${AR_NODE}-headers.tar.gz`) })
  const out = join(root, 'archive')
  return {
    root,
    checkout,
    out,
    answers,
    options: { tag: AR_TAG, checkout, nodeVersion: AR_NODE, ...caches, buildLogs: folder('logs', o.logs ?? AR_LOGS), walkBuild: folder('walk', AR_WALK), out }
  }
}
interface ArchiveRun {
  readonly refusal: string | null
  readonly lines: string[]
  readonly requests: Array<{ url: string; maxBytes: number }>
}
/** One run of the API over `w` (git without this box's settings): the refusal's text or null, the lines, every request. */
async function runArchive(w: ArchiveWorld, more: Partial<ArchiveOptions> = {}): Promise<ArchiveRun> {
  const lines: string[] = []
  const requests: Array<{ url: string; maxBytes: number }> = []
  const io: ArchiveIo = {
    print: (line) => lines.push(line),
    download: async (url, path, maxBytes) => {
      requests.push({ url, maxBytes })
      const answer = w.answers.get(url) ?? { status: 404, bytes: null }
      if (answer.status === 200 && answer.bytes !== null) writeFileSync(path, answer.bytes, { flag: 'wx' })
      return { status: answer.status }
    }
  }
  vi.stubEnv('GIT_CONFIG_GLOBAL', emptyGitConfig())
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '1')
  try {
    await archiveTool.archiveToolchain({ ...w.options, ...more }, io)
    return { refusal: null, lines, requests }
  } catch (err) {
    if (err instanceof archiveTool.ArchiveRefusal) return { refusal: err.message, lines, requests }
    throw err
  } finally {
    vi.unstubAllEnvs()
  }
}
interface ArchiveEntry {
  readonly path: string
  readonly size: number
  readonly sha256: string
  readonly source: string
  readonly pin: string
}
const readArchive = (w: ArchiveWorld): Record<string, unknown> & { files: ArchiveEntry[]; missing: Array<{ part: string; why: string }> } =>
  JSON.parse(readFileSync(join(w.out, AR_MANIFEST), 'utf8')) as Record<string, unknown> & { files: ArchiveEntry[]; missing: Array<{ part: string; why: string }> }
const HASH_LIST_PIN = 'no pin: the hash list the files beside it are checked against'

describeTools('archive-toolchain writes the toolchain archive of a Kit tag (T5.12; W-60; record §9.9)', () => {
  it('downloads exactly what the checkout pins, each checked against its pin, copies the owner’s folders, and records every file, the action refs and the runner images in toolchain-archive.json', async () => {
    const w = arWorld('ok')
    const run = await runArchive(w)
    expect(run.refusal, run.lines.join('\n')).toBeNull()
    const commit = gitIn(w.checkout, ['rev-parse', 'HEAD']).trim()
    // Exactly the pinned addresses, each once (left-pad's two entries one download): no other request.
    const pinned = [electronAt('SHASUMS256.txt'), ...AR_ELECTRON_FILES.map(electronAt), nodeAt('SHASUMS256.txt'), ...AR_NODE_FILES.map(nodeAt), ...Object.values(AR_ENGINES), ...Object.values(AR_NPM)]
    expect(run.requests.map((r) => r.url).sort()).toEqual([...pinned].sort())
    for (const r of run.requests) expect(r.maxBytes, r.url).toBeLessThanOrEqual(r.url.endsWith('/SHASUMS256.txt') ? 1_048_576 : 4_294_967_296)
    const fetched = (url: string, pin: string, bytes = standInBytes(url)): ArchiveEntry => ({ path: archivedAt(url), size: bytes.length, sha256: hex(bytes), source: url, pin })
    const list = (url: string): ArchiveEntry => {
      const bytes = w.answers.get(url)!.bytes!
      return { path: archivedAt(url), size: bytes.length, sha256: hex(bytes), source: url, pin: HASH_LIST_PIN }
    }
    const copied = (folder: string, flag: string, files: Readonly<Record<string, string | Buffer>>): ArchiveEntry[] =>
      Object.entries(files).map(([rel, text]) => ({ path: `${folder}/${rel}`, size: Buffer.from(text).length, sha256: hex(Buffer.from(text)), source: `${flag} ${rel}`, pin: 'no pin: copied' }))
    // The bundle's bytes are git's (not made here): its record names the file the run wrote; what it holds is proven by
    // the clone below.
    const bundle = readFileSync(join(w.out, 'source', `${AR_TAG}.bundle`))
    const expected: ArchiveEntry[] = [
      { path: `source/${AR_TAG}.bundle`, size: bundle.length, sha256: hex(bundle), source: `git bundle create of refs/tags/${AR_TAG} (--checkout)`, pin: `the tag ${AR_TAG} at ${commit}: a git bundle of that ref alone, fetched by git into an empty repository` },
      list(electronAt('SHASUMS256.txt')),
      ...AR_ELECTRON_FILES.map((f) => fetched(electronAt(f), `the electron package's checksums.json and Electron's SHASUMS256.txt: ${hex(standInBytes(electronAt(f)))}`)),
      list(nodeAt('SHASUMS256.txt')),
      ...AR_NODE_FILES.map((f) => fetched(nodeAt(f), `nodejs.org's SHASUMS256.txt: ${hex(standInBytes(nodeAt(f)))}`)),
      ...Object.values(AR_ENGINES).map((url) => fetched(url, `model-manifests/runtime-sources.yaml: ${hex(standInBytes(url))}`)),
      ...Object.values(AR_NPM).map((url) => fetched(url, `package-lock.json: ${sri(npmBytes(url))}`, npmBytes(url))),
      // Each leg's cache tar, one file each (T5.7 M-4, amended: _Was:_ one --electron-builder-cache folder copied file by
      // file into electron-builder-cache/).
      ...CACHE_LEGS.flatMap((leg) => copied('electron-builder-cache', `--electron-builder-cache-${leg}`, { [cacheTarName(leg)]: AR_CACHES[leg] })),
      ...copied('build-logs', '--build-logs', AR_LOGS),
      ...copied('walk-build', '--walk-build', AR_WALK)
    ].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
    const text = readFileSync(join(w.out, AR_MANIFEST), 'utf8')
    const manifest = JSON.parse(text) as Record<string, unknown>
    expect(manifest).toEqual({
      format: 1,
      tool: 'archive-toolchain',
      tag: AR_TAG,
      commit,
      electron: AR_ELECTRON,
      node: AR_NODE,
      actions: AR_ACTIONS,
      // From the recorded logs, in the order the folder is walked (T5.7 M-2; _Was:_ the stand-in's windows-2025 20251117.1.0
      // and ubuntu-24.04 20251117.2.0).
      runner_images: [
        { ...RECORDED_IMAGES['windows-raw-head.joblog'], log: 'build-logs/0_build-win.txt' },
        { ...RECORDED_IMAGES['linux-ghview-head.joblog'], log: 'build-logs/gh-run-view-linux.txt' },
        { ...RECORDED_IMAGES['mac-ghview-head.joblog'], log: 'build-logs/gh-run-view-mac.txt' }
      ],
      files: expected,
      missing: []
    })
    expect(text).toBe(`${JSON.stringify(manifest, null, 2)}\n`)
    // Every file on disk is the one its entry names, and the folder holds nothing else.
    for (const f of expected) expect(hex(readFileSync(join(w.out, ...f.path.split('/')))), f.path).toBe(f.sha256)
    expect(filesUnder(w.out, /./).length).toBe(expected.length + 1)
    // The electron package's tarball before any Electron zip: its checksums.json is read from it (ruling Q6).
    const order = run.requests.map((r) => r.url)
    expect(order.indexOf(AR_NPM.electron)).toBeLessThan(Math.min(...AR_ELECTRON_FILES.map((f) => order.indexOf(electronAt(f)))))
    expect(run.lines).toEqual([
      `archive-toolchain: the checkout ${w.checkout} is at the tag ${AR_TAG} (${commit}), its tree clean; the pins are read from git at the tag`,
      `archive-toolchain: source/${AR_TAG}.bundle: a git bundle of the tag ${AR_TAG} (${commit}) alone, read back whole by git`,
      `archive-toolchain: Electron ${AR_ELECTRON}: 3 files (${AR_ELECTRON_FILES.join(', ')}), each checked against the electron package's checksums.json (its tarball checked by its integrity) and SHASUMS256.txt, which agree`,
      `archive-toolchain: Node ${AR_NODE}: SHASUMS256.txt and 5 files (${AR_NODE_FILES.join(', ')}), each checked against it`,
      'archive-toolchain: 6 files model-manifests/runtime-sources.yaml pins (the engine builds, the kiwix source, the OCR data), each checked against its sha256',
      'archive-toolchain: 3 npm tarballs of package-lock.json, each checked against its integrity',
      // T5.7 M-4: a line per leg, its tar (_Was:_ 'copied 2 files from --electron-builder-cache into electron-builder-cache/ (no pin)').
      'archive-toolchain: copied 1 file from --electron-builder-cache-win into electron-builder-cache/ (no pin)',
      'archive-toolchain: copied 1 file from --electron-builder-cache-mac into electron-builder-cache/ (no pin)',
      'archive-toolchain: copied 1 file from --electron-builder-cache-linux into electron-builder-cache/ (no pin)',
      'archive-toolchain: copied 4 files from --build-logs into build-logs/ (no pin)',
      'archive-toolchain: copied 1 file from --walk-build into walk-build/ (no pin)',
      // T5.7 M-2: the recorded logs' images (_Was:_ the stand-in's 'windows-2025 20251117.1.0, ubuntu-24.04 20251117.2.0').
      'archive-toolchain: the runner images in the build logs: windows-2025-vs2026 20261123.321.1, ubuntu-24.04 20261122.23.1, macos-15-arm64 20261123.0558.1',
      // T5.7 m-4: the Node version --node-version names, shown in a log (_Was:_ no such line).
      `archive-toolchain: the Node version ${AR_NODE} is shown in build-logs/build-win/3_setup-node.txt`,
      `archive-toolchain: .github/workflows/release.yml pins 3 action refs: ${AR_ACTIONS.map((a) => `${a.uses}@${a.ref}${a.comment === null ? '' : ` (${a.comment})`}`).join(', ')}`,
      `archive-toolchain: wrote ${join(w.out, AR_MANIFEST)}: ${expected.length} files recorded, 0 parts missing`
    ])
  })

  it('names every part missing and downloads none of them: no walk build, a lockfile entry without an address or an integrity, a yaml pin that is a placeholder, the npm the packageManager names by version only, logs without a runner image or the Node version', async () => {
    const noIntegrity = 'https://registry.npmjs.org/no-integrity/-/no-integrity-1.0.0.tgz'
    const w = arWorld('missing', {
      lock: (l) => {
        const packages = l.packages as Record<string, unknown>
        packages['node_modules/no-integrity'] = { version: '1.0.0', resolved: noIntegrity }
        packages['node_modules/no-address'] = { version: '2.0.0' }
      },
      yaml: arYaml((url) => (url === AR_ENGINES.llamaLinux ? 'to-be-pinned' : hex(standInBytes(url)))),
      packageManager: 'npm@11.6.2',
      logs: { 'build-win/1_Set up job.txt': "2026-11-28T10:00:00.1234567Z Current runner version: '2.330.0'\n" }
    })
    const run = await runArchive(w, { walkBuild: undefined })
    expect(run.refusal, run.lines.join('\n')).toBeNull()
    const missing = [
      { part: noIntegrity, why: 'package-lock.json gives node_modules/no-integrity no integrity this tool checks: not downloaded' },
      { part: 'package-lock.json node_modules/no-address', why: 'no resolved address: not downloaded' },
      { part: AR_ENGINES.llamaLinux, why: 'model-manifests/runtime-sources.yaml gives llama_cpp b12110 linux-x64-cpu no sha256 (a placeholder): not downloaded' },
      { part: 'npm@11.6.2 (package.json packageManager)', why: "pinned by version only, no hash at the tag: not downloaded (release.yml's SBOM step installs it)" },
      // T5.7 M-2: the group as GitHub names it (_Was:_ 'no "Runner Image" block in --build-logs').
      { part: 'the runner image versions', why: 'no "Runner Image" group in --build-logs' },
      // T5.7 m-4 (_Was:_ not named; 6 parts missing).
      { part: `the Node version of the release run (--node-version ${AR_NODE})`, why: `no file of --build-logs shows ${AR_NODE}, the version setup-node prints ("node: v${AR_NODE}"): the Node files kept are of the version given, unconfirmed` },
      { part: "the walk's test-key build (--walk-build)", why: 'not given (P11a builds it)' }
    ]
    const manifest = readArchive(w)
    expect(manifest.missing).toEqual(missing)
    expect(manifest.runner_images).toEqual([])
    expect(run.requests.map((r) => r.url)).not.toContain(noIntegrity)
    expect(run.requests.map((r) => r.url)).not.toContain(AR_ENGINES.llamaLinux)
    expect(manifest.files.filter((f) => f.path.startsWith('walk-build/') || f.source === AR_ENGINES.llamaLinux || f.source === noIntegrity)).toEqual([])
    expect(run.lines.filter((l) => l.startsWith('archive-toolchain: warning: '))).toEqual(missing.map((m) => `archive-toolchain: warning: missing: ${m.part}: ${m.why}`))
    expect(run.lines.at(-1)).toBe(`archive-toolchain: wrote ${join(w.out, AR_MANIFEST)}: ${manifest.files.length} files recorded, 7 parts missing`)
  })

  // T5.7 M-2: each recorded log alone (GitHub's raw job log; `gh run view --log`'s `<job>\t<step>\t` form), its image and
  // version read from the "Runner Image" group up to its "##[endgroup]", never from the "Runner Image Provisioner" group
  // before it, whose own Version line is 20261111.635.
  it.each(Object.keys(RECORDED_IMAGES) as Array<keyof typeof RECORDED_IMAGES>)('reads the runner image of the recorded job log %s, in the form GitHub writes it (T5.7 M-2)', async (name) => {
    const w = arWorld('runner-image', { logs: { [name]: runnerLog(name), 'setup-node.txt': setupNodeLog(AR_NODE) } })
    const run = await runArchive(w)
    expect(run.refusal, run.lines.join('\n')).toBeNull()
    expect(readArchive(w).runner_images).toEqual([{ ...RECORDED_IMAGES[name], log: `build-logs/${name}` }])
    expect(readArchive(w).missing).toEqual([])
  })

  it('never takes the "Runner Image Provisioner" group for the runner image: the recorded Windows log with its "Runner Image" group cut out and an Image line added to the Provisioner group names no runner image (T5.7 M-2)', async () => {
    const lines = runnerLog('windows-raw-head.joblog').toString('utf8').split('\n')
    const start = lines.findIndex((l) => l.endsWith(' ##[group]Runner Image'))
    expect(start).toBeGreaterThan(0)
    const kept = [...lines.slice(0, start), ...lines.slice(start + lines.slice(start).findIndex((l) => l.endsWith(' ##[endgroup]')) + 1)]
    const provisioner = kept.findIndex((l) => l.endsWith(' ##[group]Runner Image Provisioner'))
    kept.splice(provisioner + 1, 0, '2026-11-28T10:08:00.0074000Z Image: windows-2025-vs2026')
    expect(kept.join('\n')).not.toContain('##[group]Runner Image\n')
    const w = arWorld('runner-image-provisioner', { logs: { '0_build-win.txt': Buffer.from(kept.join('\n'), 'utf8'), 'setup-node.txt': setupNodeLog(AR_NODE) } })
    const run = await runArchive(w)
    expect(run.refusal, run.lines.join('\n')).toBeNull()
    expect(readArchive(w).runner_images).toEqual([])
    expect(readArchive(w).missing).toEqual([{ part: 'the runner image versions', why: 'no "Runner Image" group in --build-logs' }])
  })

  it('reads Image and Version up to the group’s ##[endgroup] only: the recorded Linux log with the group’s Version line moved after its end names no runner image (T5.7 M-2)', async () => {
    const lines = runnerLog('linux-ghview-head.joblog').toString('utf8').split('\n')
    const start = lines.findIndex((l) => l.endsWith(' ##[group]Runner Image'))
    const version = lines.findIndex((l, i) => i > start && / Version: 20261122\.23\.1$/.test(l))
    const end = lines.findIndex((l, i) => i > start && l.endsWith(' ##[endgroup]'))
    expect({ start: start > 0, inside: version > start && version < end }).toEqual({ start: true, inside: true })
    const moved = [...lines.slice(0, version), ...lines.slice(version + 1, end + 1), lines[version], ...lines.slice(end + 1)]
    const w = arWorld('runner-image-end', { logs: { 'gh-run-view-linux.txt': Buffer.from(moved.join('\n'), 'utf8'), 'setup-node.txt': setupNodeLog(AR_NODE) } })
    const run = await runArchive(w)
    expect(run.refusal, run.lines.join('\n')).toBeNull()
    expect(readArchive(w).runner_images).toEqual([])
  })

  // T5.7 m-4 (record §9.9): --node-version is held to a log that shows that exact x.y.z, as setup-node prints it (its form
  // cited at setupNodeLog); a longer number that holds it, or a log of another version, shows nothing.
  it.each<[string, Buffer, boolean]>([
    ['the raw job log’s "node: v24.11.1"', setupNodeLog(AR_NODE), true],
    [
      'gh run view --log’s form, the tool cache path setup-node prints (impl/p5/T5.14/run-1/log-pins.txt line 45)',
      Buffer.from('build-linux\tRun actions/setup-node@49933ea5288caeca8642d1e84afbd3f7d6820020\t2026-11-28T10:08:14.4353276Z Found in cache @ /opt/hostedtoolcache/node/24.11.1/x64\n', 'utf8'),
      true
    ],
    ['a longer patch number, 24.11.10', setupNodeLog('24.11.10'), false],
    ['a longer major, 124.11.1', setupNodeLog('124.11.1'), false],
    ['a fourth component, 24.11.1.5', setupNodeLog('24.11.1.5'), false],
    ['another version, 24.13.0', setupNodeLog('24.13.0'), false]
  ])('names the Node version missing unless a --build-logs file shows %s exactly (T5.7 m-4)', async (_label, log, shown) => {
    const w = arWorld('node-version', { logs: { '0_build-win.txt': runnerLog('windows-raw-head.joblog'), 'build-win/3_setup-node.txt': log } })
    const run = await runArchive(w)
    expect(run.refusal, run.lines.join('\n')).toBeNull()
    expect(readArchive(w).missing.map((m) => m.part)).toEqual(shown ? [] : [`the Node version of the release run (--node-version ${AR_NODE})`])
    expect(run.lines).toContain(shown ? `archive-toolchain: the Node version ${AR_NODE} is shown in build-logs/build-win/3_setup-node.txt` : `archive-toolchain: the Node version ${AR_NODE} is shown in no file of --build-logs`)
  })

  // T5.7 M-4 (record §9.9, amended 2026-11-30): each build leg's electron-builder cache, the tar the leg packs after its
  // last build and uploads as the run artifact electron-builder-cache-<leg>; copied whole, one file per leg. A leg not
  // given is named missing; a tar of an empty cache is that leg's fact, never a part missing (_Was:_ a cache folder per
  // leg, and a folder that held no file named missing).
  it('takes the electron-builder cache tar per build leg, copies each whole, and names each leg not given missing (T5.7 M-4)', async () => {
    const emptyCache = cacheTar({})
    const w = arWorld('caches', { caches: { mac: emptyCache, linux: null } })
    expect(w.options.electronBuilderCacheLinux).toBeUndefined()
    const run = await runArchive(w)
    expect(run.refusal, run.lines.join('\n')).toBeNull()
    const manifest = readArchive(w)
    const missingLinux = { part: 'the electron-builder cache of build-linux (--electron-builder-cache-linux)', why: "not given: give the release run's artifact electron-builder-cache-linux, its file electron-builder-cache-linux.tar (release.yml packs it after the leg's last build)" }
    expect(manifest.missing).toEqual([missingLinux])
    expect(manifest.files.filter((f) => f.path.startsWith('electron-builder-cache/'))).toEqual([
      { path: 'electron-builder-cache/electron-builder-cache-mac.tar', size: emptyCache.length, sha256: hex(emptyCache), source: '--electron-builder-cache-mac electron-builder-cache-mac.tar', pin: 'no pin: copied' },
      { path: 'electron-builder-cache/electron-builder-cache-win.tar', size: AR_CACHES.win.length, sha256: hex(AR_CACHES.win), source: '--electron-builder-cache-win electron-builder-cache-win.tar', pin: 'no pin: copied' }
    ])
    expect(readFileSync(join(w.out, 'electron-builder-cache', 'electron-builder-cache-win.tar')).equals(AR_CACHES.win)).toBe(true)
    expect(run.lines).toContain('archive-toolchain: copied 1 file from --electron-builder-cache-mac into electron-builder-cache/ (no pin)')
    expect(run.lines.filter((l) => l.includes('--electron-builder-cache-linux'))).toEqual([`archive-toolchain: warning: missing: ${missingLinux.part}: ${missingLinux.why}`])
  })

  it('never writes into an out folder that exists, and leaves it as it was', async () => {
    const w = arWorld('out-exists')
    mkdirSync(w.out)
    writeFileSync(join(w.out, 'kept.txt'), 'the owner’s\n')
    const run = await runArchive(w)
    expect(run.refusal).toBe(`the out folder ${w.out} exists already: name a new folder`)
    expect(run.requests).toEqual([])
    expect(readdirSync(w.out)).toEqual(['kept.txt'])
  })
})

/** A clone of a bundle at the Kit tag, as the drill makes one (record §9.9; R10): its HEAD, status and refs, and a probe of its objects. */
function cloneOfBundle(bundle: string): { head: string; status: string; refs: string[]; has: (object: string) => boolean } {
  const dir = join(tempRoot('release-tooling-archive-bundle-clone'), 'clone')
  gitIn(dirname(dir), ['clone', '-q', '--branch', AR_TAG, bundle, dir])
  const has = (object: string): boolean => spawnSync('git', ['-C', dir, 'cat-file', '-e', object], { env: gitEnv(), windowsHide: true }).status === 0
  return { head: gitIn(dir, ['rev-parse', 'HEAD']).trim(), status: gitIn(dir, ['status', '--porcelain']), refs: gitIn(dir, ['for-each-ref', '--format=%(refname)']).split('\n').filter((l) => l !== ''), has }
}
/** The run's own empty repositories (`archive-toolchain-*` in the OS temp folder): none may stay. */
const toolScratch = (): string[] => readdirSync(tmpdir()).filter((n) => n.startsWith('archive-toolchain-'))

describeTools('archive-toolchain writes the source: a git bundle of the tag alone (T5.12 fix F1; R10; record §9.9)', () => {
  it('writes source/<tag>.bundle, which clones to the tag’s commit with a clean tree and holds no other ref: the later branch and its commit are absent, the first commit present', async () => {
    const w = arWorld('bundle')
    const before = toolScratch()
    expect((await runArchive(w)).refusal).toBeNull()
    expect(toolScratch()).toEqual(before)
    const commit = gitIn(w.checkout, ['rev-parse', `refs/tags/${AR_TAG}^{commit}`]).trim()
    const later = gitIn(w.checkout, ['rev-parse', 'refs/heads/later']).trim()
    const bundle = join(w.out, 'source', `${AR_TAG}.bundle`)
    expect(gitIn(w.checkout, ['bundle', 'list-heads', bundle]).trim()).toBe(`${commit} refs/tags/${AR_TAG}`)
    const clone = cloneOfBundle(bundle)
    expect(clone.head).toBe(commit)
    expect(clone.status).toBe('')
    expect(clone.refs).toEqual([`refs/tags/${AR_TAG}`])
    expect(clone.has(later)).toBe(false)
    expect(clone.has(gitIn(w.checkout, ['rev-parse', `${commit}~1`]).trim())).toBe(true)
  })

  it('takes an annotated tag: the bundle’s one ref is the tag object, which peels to the commit the record names', async () => {
    const w = arWorld('bundle-annotated', { annotated: true })
    expect((await runArchive(w)).refusal).toBeNull()
    const commit = gitIn(w.checkout, ['rev-parse', `refs/tags/${AR_TAG}^{commit}`]).trim()
    const tagObject = gitIn(w.checkout, ['rev-parse', `refs/tags/${AR_TAG}`]).trim()
    expect(tagObject).not.toBe(commit)
    const bundle = join(w.out, 'source', `${AR_TAG}.bundle`)
    expect(gitIn(w.checkout, ['bundle', 'list-heads', bundle]).trim()).toBe(`${tagObject} refs/tags/${AR_TAG}`)
    expect(cloneOfBundle(bundle).head).toBe(commit)
    expect(readArchive(w).files.find((f) => f.path === `source/${AR_TAG}.bundle`)?.pin).toBe(`the tag ${AR_TAG} at ${commit}: a git bundle of that ref alone, fetched by git into an empty repository`)
  })

  it.each<[string, () => Promise<{ w: ArchiveWorld; checkout: string }>, RegExp]>([
    [
      'a shallow clone (git bundles it without the history it lacks, and git bundle verify takes that bundle), after the bundle was written',
      async () => {
        const w = arWorld('bundle-shallow')
        const checkout = join(tempRoot('release-tooling-archive-shallow'), 'checkout')
        gitIn(dirname(checkout), ['clone', '-q', '--depth', '1', '--branch', AR_TAG, pathToFileURL(w.checkout).href, checkout])
        return { w, checkout }
      },
      /^the bundle source\/v1\.2\.0\.bundle does not fetch into an empty repository \(git exit \d+\): its history is not complete \(a shallow clone\?\), so a clone could not be made from the archive$/
    ],
    [
      'a checkout that lacks an object of the tag’s history',
      async () => {
        const w = arWorld('bundle-corrupt', {}, true)
        const blob = gitIn(w.checkout, ['rev-parse', `${AR_TAG}:${AR_NOTES}`]).trim()
        const file = join(w.checkout, '.git', 'objects', blob.slice(0, 2), blob.slice(2))
        await fsp.chmod(file, 0o644)
        await fsp.unlink(file)
        return { w, checkout: w.checkout }
      },
      /^git could not write the bundle source\/v1\.2\.0\.bundle of the tag v1\.2\.0 \(git exit \d+\): its history cannot be read whole$/
    ]
  ])('refuses %s, before any download, and leaves nothing behind', async (_name, make, why) => {
    const { w, checkout } = await make()
    const before = toolScratch()
    const run = await runArchive(w, { checkout })
    expect(run.refusal ?? '(written)').toMatch(why)
    expect(run.requests).toEqual([])
    expect(existsSync(w.out)).toBe(false)
    expect(toolScratch()).toEqual(before)
  })
})

describeTools('archive-toolchain checks the Electron zips against the electron package’s checksums.json and SHASUMS256.txt (T5.12 fix F2; ruling Q6; record §9.9)', () => {
  const checksumsJson = (value: unknown): TarEntry => ({ name: 'package/checksums.json', data: Buffer.from(JSON.stringify(value)) })
  const zipRequests = (run: ArchiveRun): string[] => run.requests.map((r) => r.url).filter((u) => AR_ELECTRON_FILES.some((f) => u === electronAt(f)))

  it('checks the electron package’s tarball by its integrity before it reads its checksums.json: a tarball of other bytes refuses as an npm file, before any Electron zip or line', async () => {
    const w = arWorld('electron-integrity')
    w.answers.set(AR_NPM.electron, { status: 200, bytes: electronTarball([ELECTRON_PACKAGE_JSON, checksumsJson({})]) })
    const run = await runArchive(w)
    expect(run.refusal).toBe(`${AR_NPM.electron} does not match its integrity in package-lock.json (${sri(AR_ELECTRON_TGZ)}): a hash mismatch refuses the run`)
    expect(zipRequests(run)).toEqual([])
    expect(run.lines.filter((l) => l.startsWith('archive-toolchain: Electron'))).toEqual([])
    expect(existsSync(w.out)).toBe(false)
  })

  it.each<[string, () => Buffer, (url: string) => string]>([
    ['a package that holds no checksums.json', () => electronTarball([ELECTRON_PACKAGE_JSON]), (url) => `the electron package ${url} holds no package/checksums.json`],
    ['a checksums.json without one of the three zips', () => electronTarball([ELECTRON_PACKAGE_JSON, checksumsJson(arChecksums([AR_ELECTRON_FILES[0], AR_ELECTRON_FILES[2]]))]), () => `the electron package's checksums.json lists no sha256 for ${AR_ELECTRON_FILES[1]}`],
    [
      'a checksums.json that disagrees with SHASUMS256.txt on the last zip',
      () => electronTarball([ELECTRON_PACKAGE_JSON, checksumsJson({ ...arChecksums(), [AR_ELECTRON_FILES[2]]: 'e'.repeat(64) })]),
      () => `the electron package's checksums.json and Electron's SHASUMS256.txt disagree on ${AR_ELECTRON_FILES[2]} (${'e'.repeat(64)}, ${hex(standInBytes(electronAt(AR_ELECTRON_FILES[2])))})`
    ],
    ['a checksums.json that is no JSON', () => electronTarball([ELECTRON_PACKAGE_JSON, { name: 'package/checksums.json', data: Buffer.from('{"electron-v') }]), () => "the electron package's checksums.json is no JSON"],
    ['a tarball that is no gzip', () => Buffer.from('a tarball that is no gzip\n'), (url) => `the electron package ${url} cannot be read as a gzipped tarball (Z_DATA_ERROR)`],
    ['a damaged tar header', () => gzipSync(makeUstarFile({ members: [ustarMember({ name: 'package/checksums.json', checksum: '000000\0 ' }, Buffer.from('{}'))] })), (url) => `the electron package ${url} cannot be read as a tarball (a damaged header at byte 0)`],
    ['a member that runs past the tarball’s end', () => gzipSync(makeUstarFile({ members: [ustarMember({ name: 'package/package.json', size: 8192 }, Buffer.from('{}'))] })), (url) => `the electron package ${url} cannot be read as a tarball (the member package/package.json runs past its end)`],
    ['checksums.json twice', () => electronTarball([checksumsJson(arChecksums()), checksumsJson(arChecksums())]), (url) => `the electron package ${url} holds package/checksums.json twice`],
    ['a checksums.json that is no regular file (a link)', () => electronTarball([ELECTRON_PACKAGE_JSON, { name: 'package/checksums.json', symlink: 'package.json' }]), (url) => `the electron package ${url}'s package/checksums.json is no regular file`],
    ['a checksums.json over the 1 MiB cap', () => electronTarball([ELECTRON_PACKAGE_JSON, { name: 'package/checksums.json', data: Buffer.alloc(1_048_577, 0x20) }]), (url) => `the electron package ${url}'s package/checksums.json is larger than 1048576 bytes`]
  ])('refuses %s, by name, before any Electron zip is requested, and leaves nothing behind', async (_name, tgz, why) => {
    const w = arWorld('electron-checksums', { electronTarball: tgz() })
    const run = await runArchive(w)
    expect(run.refusal).toBe(why(AR_NPM.electron))
    expect(zipRequests(run)).toEqual([])
    expect(existsSync(w.out)).toBe(false)
  })
})

describeTools('archive-toolchain refuses before any download: the checkout, the pins, the owner’s folders, every address (T5.12; record §9.9, §5.10)', () => {
  const at = (w: ArchiveWorld, ...rel: string[]): string => join(w.root, ...rel)
  const lockWith = (url: string): ArchiveWorldOptions => ({
    lock: (l) => {
      const packages = l.packages as Record<string, Record<string, unknown>>
      for (const key of ['node_modules/left-pad', 'apps/desktop/node_modules/left-pad']) packages[key] = { ...packages[key], resolved: url }
    }
  })
  it.each<[string, () => { w: ArchiveWorld; more?: Partial<ArchiveOptions> }, (w: ArchiveWorld) => string | RegExp]>([
    [
      'an out folder whose parent is no folder',
      () => {
        const w = arWorld('pre-parent')
        return { w, more: { out: at(w, 'none', 'archive') } }
      },
      (w) => `the out folder's parent ${at(w, 'none')} is no folder`
    ],
    [
      'a folder that is no git checkout',
      () => {
        const w = arWorld('pre-no-git')
        return { w, more: { checkout: at(w, 'logs') } }
      },
      (w) => `the checkout ${at(w, 'logs')} is no git checkout at a commit`
    ],
    ['a tag the checkout lacks', () => ({ w: arWorld('pre-no-tag'), more: { tag: 'v9.9.9' } }), () => 'the checkout holds no tag v9.9.9: fetch every tag (git fetch --tags) first'],
    [
      'a checkout whose HEAD is a commit after the tag',
      () => {
        const w = arWorld('pre-head', {}, true)
        gitIn(w.checkout, ['commit', '-q', '--allow-empty', '-m', 'after the tag'])
        return { w }
      },
      () => /^the checkout's HEAD [0-9a-f]{40} is not the commit [0-9a-f]{40} of the tag v1\.2\.0: check the tag out first \(git checkout v1\.2\.0\)$/
    ],
    [
      'a checkout with a tracked change',
      () => {
        const w = arWorld('pre-tracked', {}, true)
        writeFileSync(join(w.checkout, 'package.json'), '{}\n')
        return { w }
      },
      (w) => `the checkout ${w.checkout} has tracked changes (git status): the archive is made at the tag with a clean tree (record §5.10, §9.9)`
    ],
    [
      'a checkout with a skip-worktree entry, which hides a change from git status',
      () => {
        const w = arWorld('pre-hidden', {}, true)
        gitIn(w.checkout, ['update-index', '--skip-worktree', 'package.json'])
        writeFileSync(join(w.checkout, 'package.json'), '{}\n')
        return { w }
      },
      (w) => `the checkout ${w.checkout} holds an assume-unchanged or skip-worktree entry (git ls-files -v), which hides a change from git: use a fresh clone`
    ],
    [
      'a tag that holds no release.yml, though the working tree holds an untracked one (the pins are git’s at the tag)',
      () => {
        const w = arWorld('pre-no-workflow', { workflow: null }, true)
        mkdirSync(join(w.checkout, '.github', 'workflows'), { recursive: true })
        writeFileSync(join(w.checkout, '.github', 'workflows', 'release.yml'), arWorkflow())
        return { w }
      },
      () => 'the tag v1.2.0 holds no .github/workflows/release.yml'
    ],
    ['a lockfile that is no JSON', () => ({ w: arWorld('pre-lock-json', { lockText: '{"lockfileVersion": 3,\n' }) }), () => 'package-lock.json at v1.2.0 is no JSON'],
    ['a lockfile of version 1', () => ({ w: arWorld('pre-lock-v1', { lock: (l) => (l.lockfileVersion = 1) }) }), () => 'package-lock.json at v1.2.0 is no lockfile of version 2 or 3 (a "packages" object)'],
    ['a lockfile that locks no electron', () => ({ w: arWorld('pre-lock-electron', { lock: (l) => delete (l.packages as Record<string, unknown>)['node_modules/electron'] }) }), () => 'package-lock.json at v1.2.0 locks no electron version (node_modules/electron)'],
    [
      'a lockfile that gives the electron package no integrity (its checksums.json pins the zips; T5.12 fix F2)',
      () => ({ w: arWorld('pre-lock-electron-integrity', { lock: (l) => delete (l.packages as Record<string, Record<string, unknown>>)['node_modules/electron'].integrity }) }),
      () => 'package-lock.json at v1.2.0 gives the electron package (node_modules/electron) no address and integrity this tool checks: its checksums.json pins the Electron zips'
    ],
    [
      'a tag whose name no file of the archive may take (its bundle, source/<tag>.bundle; T5.12 fix F1)',
      () => {
        const w = arWorld('pre-tag-name', {}, true)
        gitIn(w.checkout, ['tag', 'v1.2.0#k'])
        return { w, more: { tag: 'v1.2.0#k' } }
      },
      () => 'the tag v1.2.0#k names no file the archive may take (source/v1.2.0#k.bundle)'
    ],
    [
      'one address under two integrities',
      () => ({ w: arWorld('pre-lock-twice', { lock: (l) => ((l.packages as Record<string, Record<string, unknown>>)['apps/desktop/node_modules/left-pad'].integrity = sri(Buffer.from('other'))) }) }),
      () => `package-lock.json at v1.2.0 pins ${AR_NPM.leftPad} with two integrities`
    ],
    ['an address that is no URL', () => ({ w: arWorld('pre-url-none', lockWith('left-pad-1.3.0.tgz')) }), () => 'package-lock.json at v1.2.0 names "left-pad-1.3.0.tgz", which is no URL'],
    ['an http address', () => ({ w: arWorld('pre-url-http', lockWith(AR_NPM.leftPad.replace('https:', 'http:'))) }), () => `package-lock.json at v1.2.0 names ${AR_NPM.leftPad.replace('https:', 'http:')}, which is no anonymous https download this tool keeps (not https)`],
    ['an address with a credential', () => ({ w: arWorld('pre-url-user', lockWith(AR_NPM.leftPad.replace('https://', 'https://owner@'))) }), () => `package-lock.json at v1.2.0 names ${AR_NPM.leftPad.replace('https://', 'https://owner@')}, which is no anonymous https download this tool keeps (a credential)`],
    ['an address with a port', () => ({ w: arWorld('pre-url-port', lockWith(AR_NPM.leftPad.replace('.org/', '.org:8443/'))) }), () => `package-lock.json at v1.2.0 names ${AR_NPM.leftPad.replace('.org/', '.org:8443/')}, which is no anonymous https download this tool keeps (a port)`],
    ['an address with a query', () => ({ w: arWorld('pre-url-query', lockWith(`${AR_NPM.leftPad}?token=1`)) }), () => `package-lock.json at v1.2.0 names ${AR_NPM.leftPad}?token=1, which is no anonymous https download this tool keeps (a query or a fragment)`],
    [
      // (An encoded dot segment, %2e%2e, is resolved by the URL parser itself, as fetch resolves it: no escape.)
      'an address whose path segment decodes to dots and slashes',
      () => ({ w: arWorld('pre-url-dots', lockWith('https://registry.npmjs.org/left-pad/-/..%2f..%2fleft-pad-1.3.0.tgz')) }),
      () => 'package-lock.json at v1.2.0 names https://registry.npmjs.org/left-pad/-/..%2f..%2fleft-pad-1.3.0.tgz, which is no anonymous https download this tool keeps (the path segment "../../left-pad-1.3.0.tgz", which no file of the archive may take)'
    ],
    [
      'an address whose path does not decode',
      () => ({ w: arWorld('pre-url-undecodable', lockWith('https://registry.npmjs.org/left-pad/-/left-pad-%E0%A4%A.tgz')) }),
      () => 'package-lock.json at v1.2.0 names https://registry.npmjs.org/left-pad/-/left-pad-%E0%A4%A.tgz, which is no anonymous https download this tool keeps (a path that does not decode)'
    ],
    [
      'an address whose path holds a Windows device name',
      () => ({ w: arWorld('pre-url-device', lockWith('https://registry.npmjs.org/con/-/con-1.0.0.tgz')) }),
      () => 'package-lock.json at v1.2.0 names https://registry.npmjs.org/con/-/con-1.0.0.tgz, which is no anonymous https download this tool keeps (the path segment "con", which no file of the archive may take)'
    ],
    [
      'an address whose path segment ends with a dot',
      () => ({ w: arWorld('pre-url-dot-end', lockWith('https://registry.npmjs.org/left-pad./-/left-pad-1.3.0.tgz')) }),
      () => 'package-lock.json at v1.2.0 names https://registry.npmjs.org/left-pad./-/left-pad-1.3.0.tgz, which is no anonymous https download this tool keeps (the path segment "left-pad.", which no file of the archive may take)'
    ],
    ['a yaml that does not read', () => ({ w: arWorld('pre-yaml-text', { yaml: 'llama_cpp: [\n' }) }), () => /^model-manifests\/runtime-sources\.yaml at v1\.2\.0 does not read as YAML \([A-Za-z_]+\)$/],
    ['a yaml the app’s validator refuses', () => ({ w: arWorld('pre-yaml-valid', { yaml: 'whisper_cpp: {}\n' }) }), () => /^model-manifests\/runtime-sources\.yaml at v1\.2\.0 is refused by the app's validator: /],
    [
      'a yaml that pins one address with two sha256 values',
      () => ({ w: arWorld('pre-yaml-twice', { yaml: arYaml().replace(`url: ${AR_ENGINES.whisperWin}`, `url: ${AR_ENGINES.llamaWin}`) }) }),
      () => `model-manifests/runtime-sources.yaml at v1.2.0 pins ${AR_ENGINES.llamaWin} with two sha256 values`
    ],
    ['a Node version release.yml does not ask for', () => ({ w: arWorld('pre-node'), more: { nodeVersion: '22.20.0' } }), () => '.github/workflows/release.yml at v1.2.0 asks for Node 24, which --node-version 22.20.0 is not'],
    ['a node-version that names no version (lts/*)', () => ({ w: arWorld('pre-node-lts', { workflow: arWorkflow("'lts/*'") }) }), () => '.github/workflows/release.yml at v1.2.0 asks for Node lts/*, which --node-version 24.11.1 is not'],
    ['a release.yml that names no node-version', () => ({ w: arWorld('pre-node-none', { workflow: arWorkflow(null) }) }), () => '.github/workflows/release.yml at v1.2.0 names no node-version'],
    [
      // T5.7 M-4, amended: a leg's flag names its artifact's tar (_Was:_ 'an --electron-builder-cache that is a file',
      // refused as "is no folder").
      'an --electron-builder-cache-win that names a file of another name',
      () => {
        const w = arWorld('pre-cache-file')
        writeFileSync(at(w, 'a-file'), '')
        return { w, more: { electronBuilderCacheWin: at(w, 'a-file') } }
      },
      (w) => `--electron-builder-cache-win ${at(w, 'a-file')} is not the release run's artifact file electron-builder-cache-win.tar (its name is a-file)`
    ],
    [
      'an --electron-builder-cache-win that names another leg’s tar (T5.7 M-4)',
      () => {
        const w = arWorld('pre-cache-other-leg')
        return { w, more: { electronBuilderCacheWin: w.options.electronBuilderCacheMac } }
      },
      (w) => `--electron-builder-cache-win ${w.options.electronBuilderCacheMac} is not the release run's artifact file electron-builder-cache-win.tar (its name is electron-builder-cache-mac.tar)`
    ],
    [
      'an --electron-builder-cache-linux that names its tar’s name in another letter case (T5.7 M-4)',
      () => {
        const w = arWorld('pre-cache-case')
        const file = at(w, 'case', 'Electron-Builder-Cache-linux.tar')
        mkdirSync(dirname(file))
        writeFileSync(file, AR_CACHES.linux)
        return { w, more: { electronBuilderCacheLinux: file } }
      },
      (w) => `--electron-builder-cache-linux ${at(w, 'case', 'Electron-Builder-Cache-linux.tar')} is not the release run's artifact file electron-builder-cache-linux.tar (its name is Electron-Builder-Cache-linux.tar)`
    ],
    [
      'an --electron-builder-cache-mac that names a folder of its tar’s name (T5.7 M-4)',
      () => {
        const w = arWorld('pre-cache-folder')
        mkdirSync(at(w, 'folder', 'electron-builder-cache-mac.tar'), { recursive: true })
        return { w, more: { electronBuilderCacheMac: at(w, 'folder', 'electron-builder-cache-mac.tar') } }
      },
      (w) => `--electron-builder-cache-mac ${at(w, 'folder', 'electron-builder-cache-mac.tar')} is no regular file`
    ],
    [
      'a --build-logs folder that does not exist',
      () => {
        const w = arWorld('pre-logs-none')
        return { w, more: { buildLogs: at(w, 'no-such-logs') } }
      },
      (w) => `--build-logs ${at(w, 'no-such-logs')} cannot be read (ENOENT)`
    ]
  ])('refuses %s, before any request, and makes no out folder', async (_name, make, why) => {
    const { w, more = {} } = make()
    const run = await runArchive(w, more)
    const expected = why(w)
    if (typeof expected === 'string') expect(run.refusal).toBe(expected)
    else expect(run.refusal ?? '(written)').toMatch(expected)
    expect(run.requests).toEqual([])
    expect(existsSync(more.out ?? w.out)).toBe(false)
  })

  it('refuses a link inside a folder it copies (a junction on Windows), before any request: copy what it points to into the folder first', async () => {
    const w = arWorld('pre-link')
    // T5.7 M-4, amended: the logs' folder (a cache is a tar now; _Was:_ the cache folder, '--electron-builder-cache holds
    // linked, …').
    const link = join(w.options.buildLogs, 'linked')
    symlinkSync(w.options.walkBuild!, link, process.platform === 'win32' ? 'junction' : 'dir')
    try {
      const run = await runArchive(w)
      expect(run.refusal).toBe('--build-logs holds linked, which is no regular file or folder (a link?): copy what it points to into the folder first')
      expect(run.requests).toEqual([])
      expect(existsSync(w.out)).toBe(false)
    } finally {
      // The link itself, never what it points to (unlink removes a junction or a directory link by its name).
      await fsp.unlink(link)
    }
  })

  // T5.7 m-5 (record §9.9): every copied file's path can be restored on Windows and exFAT: each segment 1 to 255 bytes of
  // UTF-8, no control character, none of < > : " / \ | ? *, no trailing dot or space, no Windows device name, no two
  // siblings equal after the A-Z fold; refused before any request, by flag and relative path. A name with ':' cannot be
  // made on Windows (NTFS takes it for a stream), so that row runs on macOS and Linux; a trailing dot is made there
  // through the \\?\ prefix, which keeps it; the fold twins need a case-sensitive folder (fsutil on Windows; a
  // case-insensitive macOS volume cannot hold them, and the row says so and skips).
  const RESTORE = "cannot be restored on Windows or exFAT"
  it.skipIf(process.platform === 'win32')('refuses a log named with ":", before any request: Windows and exFAT hold no such name (T5.7 m-5)', async () => {
    const w = arWorld('m5-colon')
    mkdirSync(join(w.options.buildLogs, 'build-mac'))
    writeFileSync(join(w.options.buildLogs, 'build-mac', '2_Run a:b.txt'), 'a log\n')
    const run = await runArchive(w)
    expect(run.refusal).toBe(`--build-logs holds build-mac/2_Run a:b.txt, whose name "2_Run a:b.txt" ${RESTORE} (one of < > : " / \\ | ? *): rename it before the archive is made`)
    expect(run.requests).toEqual([])
    expect(existsSync(w.out)).toBe(false)
  })

  it('refuses a walk-build file whose name ends with a dot, before any request (T5.7 m-5)', async () => {
    const w = arWorld('m5-dot')
    const name = 'HilbertRaum-1.1.0-portable.exe.'
    // \\?\ keeps a trailing dot on Windows (Win32 drops it); elsewhere the name is made as it is.
    const file = process.platform === 'win32' ? `\\\\?\\${join(w.options.walkBuild!, name)}` : join(w.options.walkBuild!, name)
    writeFileSync(file, 'a stand-in walk build\n')
    try {
      expect(readdirSync(w.options.walkBuild!)).toContain(name)
      const run = await runArchive(w)
      expect(run.refusal).toBe(`--walk-build holds ${name}, whose name "${name}" ${RESTORE} (a trailing dot or space): rename it before the archive is made`)
      expect(run.requests).toEqual([])
      expect(existsSync(w.out)).toBe(false)
    } finally {
      // By the same name it was made under (on Windows the \\?\ form, which keeps the dot).
      await fsp.unlink(file)
    }
  })

  it('refuses two logs whose names are one after the A-Z fold, before any request (T5.7 m-5)', async (ctx) => {
    const w = arWorld('m5-fold')
    const dir = join(w.options.buildLogs, 'build-mac')
    mkdirSync(dir)
    // An empty folder made case-sensitive on Windows (no elevation needed); Linux's folders are.
    if (process.platform === 'win32') expect(spawnSync('fsutil.exe', ['file', 'setCaseSensitiveInfo', dir, 'enable'], { windowsHide: true }).status).toBe(0)
    writeFileSync(join(dir, '1_Set-up-job.txt'), 'a log\n')
    writeFileSync(join(dir, '1_set-up-job.txt'), 'another log\n')
    // A volume that folds letter case (macOS's default) holds one of the two: nothing to check there.
    if (readdirSync(dir).length !== 2) ctx.skip()
    const run = await runArchive(w)
    expect(run.refusal).toBe(`--build-logs holds build-mac/1_Set-up-job.txt and build-mac/1_set-up-job.txt, one name after the A-Z fold: they ${RESTORE} side by side`)
    expect(run.requests).toEqual([])
    expect(existsSync(w.out)).toBe(false)
  })

  it('copies names Windows and exFAT restore: a space, a leading dot, parentheses, a non-ASCII letter, a device name only begun (T5.7 m-5)', async () => {
    // As GitHub names a step's log in a run's log archive, and as the Windows cache holds them (`Contrib/Language files`,
    // `.DS_Store`; impl/p5/T5.7/fix-1/m5-stop-evidence.txt).
    const logs = { ...AR_LOGS, 'build-win/1_Set up job.txt': 'a log\n', 'build-win/.DS_Store': 'x', 'build-mac (arm64)/Schritt ü.txt': 'a log\n', 'build-linux/CON SOLE.txt': 'a log\n' }
    const w = arWorld('m5-pass', { logs })
    const run = await runArchive(w)
    expect(run.refusal, run.lines.join('\n')).toBeNull()
    expect(readArchive(w).files.filter((f) => f.path.startsWith('build-logs/')).map((f) => f.path).sort()).toEqual(Object.keys(logs).map((rel) => `build-logs/${rel}`).sort())
  })
})

describeTools('archive-toolchain refuses a download that is not its pin’s, and leaves nothing behind (T5.12; record §9.9)', () => {
  const other = Buffer.from('other bytes than the pin names\n')
  const electronSums = (lines: (sums: string[]) => string[]): Buffer => {
    const text = `${lines(AR_ELECTRON_FILES.map((f) => `${hex(standInBytes(electronAt(f)))} *${f}`)).join('\n')}\n`
    return Buffer.from(text)
  }
  it.each<[string, ArchiveWorldOptions, (w: ArchiveWorld) => void, string]>([
    ['an npm tarball of other bytes', {}, (w) => w.answers.set(AR_NPM.tool, { status: 200, bytes: other }), `${AR_NPM.tool} does not match its integrity in package-lock.json (${sri(standInBytes(AR_NPM.tool))}): a hash mismatch refuses the run`],
    [
      'an npm tarball whose sha512 matches but whose second integrity (sha1) does not: every entry is checked',
      {
        lock: (l) => {
          const packages = l.packages as Record<string, Record<string, unknown>>
          for (const key of ['node_modules/left-pad', 'apps/desktop/node_modules/left-pad']) packages[key].integrity = `${sri(standInBytes(AR_NPM.leftPad))} ${sri(other, 'sha1')}`
        }
      },
      () => {},
      `${AR_NPM.leftPad} does not match its integrity in package-lock.json (${sri(standInBytes(AR_NPM.leftPad))} ${sri(other, 'sha1')}): a hash mismatch refuses the run`
    ],
    [
      'an Electron zip of other bytes',
      {},
      (w) => w.answers.set(electronAt(AR_ELECTRON_FILES[1]), { status: 200, bytes: other }),
      // T5.12 fix F2: both lists named (_Was:_ "does not match Electron's SHASUMS256.txt (sha256 …)").
      `${electronAt(AR_ELECTRON_FILES[1])} does not match the electron package's checksums.json and Electron's SHASUMS256.txt (sha256 ${hex(standInBytes(electronAt(AR_ELECTRON_FILES[1])))}): a hash mismatch refuses the run`
    ],
    ['a Node file of other bytes', {}, (w) => w.answers.set(nodeAt(AR_NODE_FILES[3]), { status: 200, bytes: other }), `${nodeAt(AR_NODE_FILES[3])} does not match nodejs.org's SHASUMS256.txt (sha256 ${hex(standInBytes(nodeAt(AR_NODE_FILES[3])))}): a hash mismatch refuses the run`],
    ['an engine archive of other bytes', {}, (w) => w.answers.set(AR_ENGINES.kiwixSource, { status: 200, bytes: other }), `${AR_ENGINES.kiwixSource} does not match its sha256 in model-manifests/runtime-sources.yaml (${hex(standInBytes(AR_ENGINES.kiwixSource))}): a hash mismatch refuses the run`],
    ['an answer other than HTTP 200', {}, (w) => w.answers.set(AR_ENGINES.ocrEng, { status: 503, bytes: null }), `${AR_ENGINES.ocrEng} answers HTTP 503: nothing is kept (run the tool again once the host answers)`],
    ['an answer the io reports but never wrote', {}, (w) => w.answers.set(AR_NPM.leftPad, { status: 200, bytes: null }), `${AR_NPM.leftPad} was not written into the archive (ENOENT)`],
    [
      'a hash list longer than its cap',
      {},
      (w) => w.answers.set(electronAt('SHASUMS256.txt'), { status: 200, bytes: Buffer.concat([electronSums((s) => s), Buffer.alloc(1_048_576, 0x0a)]) }),
      `${electronAt('SHASUMS256.txt')} is larger than 1048576 bytes`
    ],
    ['a hash list that lists no file of the three', {}, (w) => w.answers.set(electronAt('SHASUMS256.txt'), { status: 200, bytes: electronSums((s) => [s[0], s[2]]) }), `Electron's SHASUMS256.txt lists no ${AR_ELECTRON_FILES[1]}`],
    [
      'a hash list that lists a file twice with two sha256 values',
      {},
      (w) => w.answers.set(electronAt('SHASUMS256.txt'), { status: 200, bytes: electronSums((s) => [...s, `${'2'.repeat(64)} *${AR_ELECTRON_FILES[2]}`]) }),
      `Electron's SHASUMS256.txt lists ${AR_ELECTRON_FILES[2]} twice, with two sha256 values`
    ]
  ])('refuses %s, and removes everything the run wrote, the out folder included', async (_name, options, change, why) => {
    const w = arWorld('refused', options)
    change(w)
    const run = await runArchive(w)
    expect(run.refusal).toBe(why)
    expect(run.requests.length).toBeGreaterThan(0)
    expect(existsSync(w.out)).toBe(false)
  })
})

/** archive-toolchain's CLI over `w` with STAND_IN_HOOK answering the world's addresses; its lines and what was served. */
function runArchiveCli(w: ArchiveWorld, argv: string[], fetches: Record<string, StandInFetch>): { status: number | null; stdout: string[]; stderr: string[]; served: Record<string, number> } {
  const dir = tempRoot('release-tooling-archive-standin')
  const hook = join(dir, 'stand-in-hook.mjs')
  writeFileSync(hook, STAND_IN_HOOK)
  const log = join(dir, 'log.jsonl')
  writeFileSync(log, '')
  const world = join(dir, 'world.json')
  writeFileSync(world, JSON.stringify({ log, gh: {}, fetch: fetches }))
  const env: NodeJS.ProcessEnv = {}
  for (const [name, value] of Object.entries(gitEnv())) if (name.toUpperCase() !== 'NODE_OPTIONS') env[name] = value
  env.NODE_OPTIONS = `${process.env.NODE_OPTIONS ?? ''} --import=${pathToFileURL(hook).href}`.trim()
  env.HR_TEST_STAND_IN_WORLD = world
  const r = spawnSync(process.execPath, [ARCHIVE_TOOLCHAIN, ...argv], { encoding: 'utf8', env, windowsHide: true, timeout: hangBudgetMs(40_000) })
  const lines = (text: string): string[] => text.split(/\r?\n/).filter((l) => l.startsWith('archive-toolchain:'))
  const entries = readFileSync(log, 'utf8').split('\n').filter((l) => l !== '').map((l) => JSON.parse(l) as Record<string, unknown>)
  return { status: r.status, stdout: lines(r.stdout), stderr: lines(r.stderr), served: Object.assign({}, ...entries.filter((e) => e.served !== undefined).map((e) => e.served as Record<string, number>)) as Record<string, number> }
}
const archiveArgv = (w: ArchiveWorld): string[] => [
  '--tag', AR_TAG, '--checkout', w.checkout, '--node-version', AR_NODE,
  '--electron-builder-cache-win', w.options.electronBuilderCacheWin!, '--electron-builder-cache-mac', w.options.electronBuilderCacheMac!, '--electron-builder-cache-linux', w.options.electronBuilderCacheLinux!,
  '--build-logs', w.options.buildLogs, '--walk-build', w.options.walkBuild!, '--out', w.out
]
const standInAnswers = (w: ArchiveWorld): Record<string, StandInFetch> =>
  Object.fromEntries([...w.answers].map(([url, a]) => [url, { status: a.status, base64: (a.bytes ?? Buffer.alloc(0)).toString('base64') }]))

describeTools('archive-toolchain’s command line (T5.12)', () => {
  // T5.7 M-4: one cache flag per build leg, each optional (a leg not given is named missing); the single
  // --electron-builder-cache is gone (_Was:_ the rows below with '--electron-builder-cache', 'e', valid).
  const legs = ['--electron-builder-cache-win', 'ew', '--electron-builder-cache-mac', 'em', '--electron-builder-cache-linux', 'el']
  it.each<[string[], boolean]>([
    [['--tag', 'v1.2.0', '--checkout', 'c', '--node-version', '24.11.1', ...legs, '--build-logs', 'l', '--out', 'o'], true],
    [['--tag', 'v1.2.0', '--checkout', 'c', '--node-version', '24.11.1', ...legs, '--build-logs', 'l', '--walk-build', 'w', '--out', 'o'], true],
    [['--tag', 'v1.2.0', '--checkout', 'c', '--node-version', '24.11.1', '--electron-builder-cache-win', 'ew', '--build-logs', 'l', '--out', 'o'], true],
    [['--tag', 'v1.2.0', '--checkout', 'c', '--node-version', '24.11.1', '--build-logs', 'l', '--out', 'o'], true],
    [['--tag', 'v1.2.0', '--checkout', 'c', '--node-version', '24.11.1', '--electron-builder-cache', 'e', '--build-logs', 'l', '--out', 'o'], false],
    [['--tag', 'v1.2.0', '--checkout', 'c', '--node-version', '24.11.1', ...legs, '--electron-builder-cache-win', 'ew2', '--build-logs', 'l', '--out', 'o'], false],
    [['--tag', 'v1.2.0', '--checkout', 'c', '--node-version', '24', ...legs, '--build-logs', 'l', '--out', 'o'], false],
    [['--tag', 'v1.2.0', '--checkout', 'c', '--node-version', '24.11.1', ...legs, '--out', 'o'], false],
    [['--tag', '-v1.2.0', '--checkout', 'c', '--node-version', '24.11.1', ...legs, '--build-logs', 'l', '--out', 'o'], false],
    [['--tag', 'v1.2.0', '--tag', 'v1.2.1', '--checkout', 'c', '--node-version', '24.11.1', ...legs, '--build-logs', 'l', '--out', 'o'], false],
    [['--tag', 'v1.2.0', '--checkout', 'c', '--node-version', '24.11.1', ...legs, '--build-logs', 'l', '--out', 'o', '--mirror', 'm'], false]
  ])('parses %j as %s', (argv, valid) => {
    const parsed = archiveTool.parseArgs(argv)
    expect(parsed !== null && parsed !== 'help').toBe(valid)
  })

  it('prints its help (exit 0) and its usage on a usage error (exit 2)', () => {
    const help = spawnSync(process.execPath, [ARCHIVE_TOOLCHAIN, '--help'], { encoding: 'utf8', env: gitEnv(), windowsHide: true })
    expect(help.status).toBe(0)
    expect(help.stdout.trim()).toBe(archiveTool.HELP)
    const usage = spawnSync(process.execPath, [ARCHIVE_TOOLCHAIN, '--tag', AR_TAG], { encoding: 'utf8', env: gitEnv(), windowsHide: true })
    expect(usage.status).toBe(2)
    expect(usage.stderr).toMatch(/^archive-toolchain: usage: /)
  })

  it(
    'writes the archive as the owner runs it, node’s fetch answering each pinned address once, and nothing on stderr',
    () => {
      const w = arWorld('cli')
      const r = runArchiveCli(w, archiveArgv(w), standInAnswers(w))
      expect(r.stderr).toEqual([])
      expect(r.status).toBe(0)
      // 26 with the bundle (T5.12 fix F1; _Was:_ 25); 28 with a cache tar per leg (3 files for the 2 of one cache folder)
      // and the setup-node log (T5.7 M-4, m-4; _Was:_ 26).
      expect(r.stdout.at(-1)).toMatch(/^archive-toolchain: wrote .*toolchain-archive\.json: 28 files recorded, 0 parts missing$/)
      const pinned = [electronAt('SHASUMS256.txt'), ...AR_ELECTRON_FILES.map(electronAt), nodeAt('SHASUMS256.txt'), ...AR_NODE_FILES.map(nodeAt), ...Object.values(AR_ENGINES), ...Object.values(AR_NPM)]
      expect(Object.keys(r.served).sort()).toEqual([...pinned].sort())
      for (const url of pinned) expect(readFileSync(join(w.out, ...archivedAt(url).split('/')))).toEqual(w.answers.get(url)!.bytes)
    },
    testBudgetMs(60_000)
  )

  it(
    'stops reading an answer past its cap, never buffers or keeps the whole answer, and leaves nothing behind',
    () => {
      const w = arWorld('cli-cap')
      const fetches = standInAnswers(w)
      const url = nodeAt('SHASUMS256.txt')
      fetches[url] = { ...fetches[url], extra: 8 * 1_048_576 }
      const r = runArchiveCli(w, archiveArgv(w), fetches)
      expect(r.stderr).toEqual([`archive-toolchain: ${url} is larger than 1048576 bytes; nothing left behind`])
      expect(r.status).toBe(1)
      expect(r.served[url]).toBeGreaterThan(1_048_576)
      expect(r.served[url]).toBeLessThan(1_048_576 + 4 * 65536)
      expect(existsSync(w.out)).toBe(false)
    },
    testBudgetMs(60_000)
  )

  it('imports node built-ins, its siblings and the shared hook only (no tests/helpers/, no generator; CF-45)', () => {
    const specifiers = [...readFileSync(ARCHIVE_TOOLCHAIN, 'utf8').matchAll(/^import\s[^']*'([^']+)'/gm)].map((m) => m[1])
    expect(specifiers.length).toBeGreaterThan(0)
    for (const s of specifiers) expect(s).toMatch(/^(?:node:[a-z/_]+|\.\/(?:trust-core|walk-build)\.mjs)$/)
  })
})
