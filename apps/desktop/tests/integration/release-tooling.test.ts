import { describe, expect, it, vi } from 'vitest'
import { execFileSync, spawnSync } from 'node:child_process'
import { sign } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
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
import { DESKTOP_ROOT, REPO_ROOT } from '../helpers/repo-files'
import { dssePae, makeBundleSigner, RELEASE_PAYLOAD_TYPE } from '../helpers/update-bundles'
import { keySet, semver } from '../helpers/update-inputs'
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
    const specifiers = ['make-payload.mjs', 'trust-core.mjs', 'writer-duties.mjs'].flatMap((name) =>
      [...readFileSync(join(RELEASE, name), 'utf8').matchAll(/^import\s[^']*'([^']+)'/gm)].map((m) => `${name}: ${m[1]}`)
    )
    expect(specifiers.length).toBeGreaterThan(0)
    for (const s of specifiers) expect(s).toMatch(/: (?:node:[a-z/_]+|\.\/(?:trust-core|writer-duties|walk-build)\.mjs|\.\.\/lib\/ts-sibling-imports\.mjs)$/)
  })
})
