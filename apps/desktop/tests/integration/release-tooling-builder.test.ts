import { expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import * as fsp from 'node:fs/promises'
import { dirname, join } from 'node:path'
import * as bundle from '../../src/main/services/updates/bundle'
import * as envelope from '../../src/main/services/updates/envelope'
import type { PayloadInput } from '../../src/main/services/updates/payload'
import { makeUstarFile, ustarMember } from '../helpers/archives'
import { tempRoot } from '../helpers/db-fixtures'
import { hangBudgetMs, testBudgetMs } from '../helpers/hang-budget'
import { DESKTOP_ROOT, REPO_ROOT } from '../helpers/repo-files'
import { makeBundleSigner, RELEASE_PAYLOAD_TYPE } from '../helpers/update-bundles'
import { keySet, semver } from '../helpers/update-inputs'
import {
  describeTools,
  duties,
  encryptedPem,
  ENVELOPE_NAME,
  gitEnv,
  gitIn,
  GOLDEN,
  GOLDEN_APPS,
  goldenBytes,
  goldenMember,
  goldenPayload,
  handEnvelope,
  hex,
  INSTALL_AS,
  KEYS_JSON_PATH,
  keysJsonText,
  LAUNCHERS,
  load,
  OUTSIDE_KEY,
  payloadWith,
  RELEASE,
  runSigner,
  runTool,
  scenario,
  SYSTEMS,
  tagKeys,
  TEST_KEYS,
  withKey,
  type System
} from '../helpers/release-tooling-scenarios'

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
interface MakePayloadNames {
  readonly APP_MEMBER_NAMES: Readonly<Record<System, (version: string) => string>>
  readonly START_MEMBERS: readonly { readonly root: string; readonly name: string; readonly group: System | null }[]
}
const buildTool = await load<BuildHrupdateModule>('build-hrupdate.mjs')
const nameTables = await load<NameTableModule>('check-draft.mjs')
const payloadNames = await load<MakePayloadNames>('make-payload.mjs')
const BUILD_HRUPDATE = join(RELEASE, 'build-hrupdate.mjs')
const P6_GOLDENS = join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates')
const P6_GOLDEN_NAMES = ['golden.hrupdate', 'golden-win32-only.hrupdate'] as const
/**
 * The apply scripts every update file carries, launchers/apply/ (P7: T7.2's apply.cmd, T7.3's apply.sh). T7.13 retired
 * T5.4's fixture stand-ins (tests/fixtures/release-tooling/apply/) and points the release tooling's `--apply` here.
 */
const LAUNCHERS_APPLY = join(REPO_ROOT, 'launchers', 'apply')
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
      'an apply script of the apply folder that is not its entry’s (launchers/apply/’s scripts, which the golden payload does not list)',
      (s) => buildArgv(s, { apply: LAUNCHERS_APPLY }),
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

// ---- --keys-of: an envelope only an older release tag's key set verifies (issue #1074; record §2.2 "The custody case") ----

/** A key the release's own keys.json no longer holds, while v1.1.0's still does. */
const RETIRED_KEY = makeBundleSigner()
/**
 * The builder's inputs with the checkout a git clone of three release tags: v1.0.0 (an empty key set), v1.1.0 (RETIRED_KEY
 * and TEST_KEYS[0]; the tag files-1 beside it, no release tag) and the release's own v1.2.0 at HEAD (`own`, TEST_KEYS by
 * default); the envelope is signed by `signers`.
 */
function custodyBuild(label: string, signers: Parameters<typeof handEnvelope>[1], own: readonly Buffer[] = TEST_KEYS.map((k) => k.spki)): BuildScenario {
  const s = buildScenario(label, { envelopeBytes: handEnvelope(goldenBytes(), signers) })
  gitIn(s.checkout, ['init', '-q'])
  const release = (tag: string, keys: readonly Buffer[]): void => {
    writeFileSync(join(s.checkout, ...KEYS_JSON_PATH), keysJsonText(keys))
    gitIn(s.checkout, ['add', '-A'])
    gitIn(s.checkout, ['commit', '-q', '-m', `release ${tag}`])
    gitIn(s.checkout, ['tag', tag])
  }
  release('v1.0.0', [])
  release('v1.1.0', [RETIRED_KEY.spki, TEST_KEYS[0].spki])
  gitIn(s.checkout, ['tag', 'files-1'])
  release('v1.2.0', own)
  return s
}
const keysOfArgv = (s: BuildScenario, tag: string): string[] => [...buildArgv(s), '--keys-of', tag]

describeTools('build-hrupdate --keys-of <tag>: the read-back under the key set sign-release --keys-of signed with (#1074; record §2.2)', () => {
  it(
    'packs an envelope that only an older tag’s key signed, which it refuses without the option; names the set, says that it shows nothing about a supported version, and warns that the release’s own set does not verify it',
    () => {
      const s = custodyBuild('keys-of', [RETIRED_KEY])
      buildRefused(s, /^build-hrupdate: release 1's reader \(updates\/bundle\.ts\) refuses HilbertRaum_Update_1\.2\.0\.hrupdate on win32 \(UPD-UNKNOWN-SIGNER\) in the read-back; the files this run wrote are removed$/)
      const run = runBuilder(keysOfArgv(s, 'v1.1.0'))
      expect(run.stderr, run.raw).toEqual([])
      expect(run.status, run.raw).toBe(0)
      expect(readdirSync(s.outDir).sort()).toEqual([...UPDATE_FILE_NAMES].sort())
      for (const [name, f] of Object.entries(UPDATE_FILES_1_2_0)) expect(readFileSync(join(s.outDir, name)).equals(expectedUpdateFile(s.envelopeBytes, f.members)), name).toBe(true)
      expect(run.stdout.slice(-4)).toEqual([
        expect.stringMatching(/^build-hrupdate: read back: each file through release 1's reader \(updates\/bundle\.ts\) on the systems whose app it carries, under the keys\.json of tag v1\.1\.0 \(2 keys\), not the checkout's own \(--keys-of\), and member by member /),
        "build-hrupdate: --keys-of: the keys.json of tag v1.1.0 is the set you named; that it verifies member 0 does not show that a supported version does: check-draft pre refuses the release when a supported tag's key set verifies no signature of it (record §9.3 step 4)",
        "build-hrupdate: warning: no key of the checkout's own keys.json (3 keys) verifies member 0 (UPD-UNKNOWN-SIGNER): the app 1.2.0 cannot verify its own release, and the sell gate builds no Kit from it; a second signature by a key of that set ends both (sign-release --add-to; record §2.2)",
        `build-hrupdate: wrote 4 update files into ${s.outDir}`
      ])
    },
    testBudgetMs(60_000)
  )

  it(
    'writes the same bytes with and without the option for an envelope both sets verify, and then warns of nothing',
    () => {
      const s = custodyBuild('keys-of-both', [TEST_KEYS[1], RETIRED_KEY])
      const without = runBuilder(buildArgv(s))
      expect(without.status, without.raw).toBe(0)
      const outDir = join(s.root, 'out with --keys-of')
      mkdirSync(outDir)
      const run = runBuilder([...buildArgv(s, { outDir }), '--keys-of', 'v1.1.0'])
      expect(run.status, run.raw).toBe(0)
      for (const name of UPDATE_FILE_NAMES) expect(readFileSync(join(outDir, name)).equals(readFileSync(join(s.outDir, name))), name).toBe(true)
      expect(run.stdout).toContain("build-hrupdate: the checkout's own keys.json (3 keys) verifies member 0 too")
      expect(run.stdout.filter((l) => l.includes('warning'))).toEqual([])
    },
    testBudgetMs(60_000)
  )

  let refusals: BuildScenario | null = null
  it.each<[string, string, RegExp]>([
    ['a tag that is no release tag', 'files-1', /^build-hrupdate: --keys-of files-1 is no release tag \(a v\* tag of the checkout\); nothing written$/],
    ['the release’s own tag', 'v1.2.0', /^build-hrupdate: --keys-of v1\.2\.0 is the release's own tag: its keys\.json is the one used without --keys-of; nothing written$/],
    ['a tag the checkout does not hold', 'v0.9.0', /^build-hrupdate: --keys-of v0\.9\.0 is no release tag of the checkout; nothing written$/],
    ['a tag whose key set is empty', 'v1.0.0', /^build-hrupdate: the keys\.json of tag v1\.0\.0 holds no key \(an empty key set\); nothing written$/]
  ])('refuses --keys-of naming %s in the signer’s words, before anything is written', (_label, tag, why) => {
    refusals ??= custodyBuild('keys-of-refusals', [RETIRED_KEY])
    buildRefused(refusals, why, keysOfArgv(refusals, tag))
  })

  it(
    'removes every file it wrote when the named set holds no key that signed member 0, though the checkout’s own does: only the named set is read back under',
    () => {
      const s = custodyBuild('keys-of-other', [TEST_KEYS[1]])
      buildRefused(s, /^build-hrupdate: release 1's reader \(updates\/bundle\.ts\) refuses HilbertRaum_Update_1\.2\.0\.hrupdate on win32 \(UPD-UNKNOWN-SIGNER\) in the read-back; the files this run wrote are removed$/, keysOfArgv(s, 'v1.1.0'))
    },
    testBudgetMs(60_000)
  )

  it('still refuses a checkout whose own keys.json holds no key: the option names a second set, it does not replace the release’s own', () => {
    const s = custodyBuild('keys-of-own-empty', [RETIRED_KEY], [])
    buildRefused(s, /^build-hrupdate: the checkout's keys\.json .+ holds no key \(an empty key set\): the read-back verifies member 0 under it; nothing written$/, keysOfArgv(s, 'v1.1.0'))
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
    ['--keys-of twice', (s) => [...buildArgv(s), '--keys-of', 'v1.1.0', '--keys-of', 'v1.0.0']],
    // The key-proof mode takes the envelope, the checkout and the out folder only (T5.7 M-1).
    ['--key-proof with --artifacts', (s) => [...proofArgv(s), '--artifacts', s.artifacts]],
    ['--key-proof with --apply', (s) => [...proofArgv(s), '--apply', s.apply]],
    ['--key-proof with --mirror-only', (s) => [...proofArgv(s), '--mirror-only']],
    ['--key-proof with --keys-of', (s) => [...proofArgv(s), '--keys-of', 'v1.1.0']],
    ['--key-proof twice', (s) => ['--key-proof', ...proofArgv(s)]],
    ['--key-proof without --checkout', (s) => ['--key-proof', '--envelope', s.envelope, '--out-dir', s.outDir]],
    ['a value after --key-proof', (s) => ['--key-proof', 'yes', ...proofArgv(s).slice(1)]]
  ])('answers %s with the usage lines and exit 2, writing nothing', (_label, argv) => {
    const s = buildScenario('usage')
    const r = runBuilder(argv(s))
    expect(r.status, r.raw).toBe(2)
    // Two lines, the release mode's and the key-proof mode's (T5.7 M-1; _Was:_ the release mode's line alone).
    expect(r.stderr).toEqual([
      expect.stringMatching(/^build-hrupdate: usage: node scripts\/release\/build-hrupdate\.mjs --envelope .+ --artifacts .+ --checkout .+ --apply .+ --out-dir .+ \[--mirror-only\] \[--keys-of .+\]$/),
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

// T7.13 (plan Δ-93 rows 6, 9): T5.4's fixture stand-ins are retired and these rows read the scripts every update file
// carries, launchers/apply/. The stand-ins' own row ("each saying in its first comment that it is a fixture P7 replaces")
// lost that assertion with them; the two "does nothing" rows hold record §5.5 "Arguments" on the real scripts.
describeTools('the apply scripts (launchers/apply/, P7; record §5.5)', () => {
  const script = (name: string): Buffer => readFileSync(join(LAUNCHERS_APPLY, name))

  it('carry the name table of the payload’s whole install_as map in the form check-draft reads (record §5.5 "Name tables")', () => {
    for (const name of ['apply.cmd', 'apply.sh']) {
      const read = nameTables.nameTableOf(script(name).toString('latin1'), name)
      expect(read.fault, name).toBeUndefined()
      expect(read.table, name).toEqual(new Map(INSTALL_AS))
    }
  })

  it('are ASCII only, apply.cmd in CR LF and apply.sh in LF', () => {
    const cmd = script('apply.cmd').toString('latin1')
    const sh = script('apply.sh').toString('latin1')
    for (const [name, text] of [['apply.cmd', cmd], ['apply.sh', sh]]) expect(/^[\x20-\x7e\r\n]*$/.test(text), name).toBe(true)
    expect(cmd.endsWith('\r\n')).toBe(true)
    expect(cmd.replace(/\r\n/g, '')).not.toMatch(/[\r\n]/)
    expect(sh.endsWith('\n')).toBe(true)
    expect(sh).not.toContain('\r')
  })

  // Record §5.5 "Name tables", "The row" (T7.13): no tool writes into the scripts, so their name constants are committed
  // text that this row holds equal to the release tooling's data (make-payload.mjs's APP_MEMBER_NAMES and START_MEMBERS).
  // A rename there (or in drive-release.ts's START_FILE_NAMES, which make-payload checks against) turns it red until the
  // scripts follow.
  it('hold the twelve name constants at column 0, once each and in the record’s order, equal in both scripts and to make-payload’s names (record §5.5 "Name tables")', () => {
    const NAMES = ['HRA_APP_PRE', 'HRA_APP_SUF_win32', 'HRA_APP_SUF_darwin', 'HRA_APP_SUF_linux', 'HRA_START_win32', 'HRA_ROOT_win32', 'HRA_START_darwin', 'HRA_ROOT_darwin', 'HRA_START_linux', 'HRA_ROOT_linux', 'HRA_DOC', 'HRA_DOC_ROOT']
    const forms = {
      // `set "<NAME>=<value>"` at column 0; any other assignment of the family (indented, `set /a`, unquoted) is a stray.
      'apply.cmd': { line: /^set "(HRA_(?:APP_|START_|ROOT_|DOC)[A-Za-z0-9_]*)=([^"]*)"$/, any: /\bset\s+(?:\/a\s+)?"?HRA_(?:APP_|START_|ROOT_|DOC)/i },
      // `<NAME>='<value>'` at column 0; any other `NAME=` or `NAME+=` of the family is a stray.
      'apply.sh': { line: /^(HRA_(?:APP_|START_|ROOT_|DOC)[A-Za-z0-9_]*)='([^']*)'$/, any: /(?:^|[\s;&|(])HRA_(?:APP_|START_|ROOT_|DOC)[A-Za-z0-9_]*\+?=/ }
    } as const
    const values = new Map<string, Map<string, string>>()
    for (const [name, form] of Object.entries(forms)) {
      const found: [string, string][] = []
      const strays: string[] = []
      script(name)
        .toString('latin1')
        .split(/\r?\n/)
        .forEach((line, i) => {
          const m = form.line.exec(line)
          if (m) found.push([m[1]!, m[2]!])
          else if (form.any.test(line)) strays.push(`${i + 1}: ${line}`)
        })
      expect(found.map(([n]) => n), `${name}: the twelve names, once each, in this order`).toEqual(NAMES)
      expect(strays, `${name}: no other line assigns a name of the family`).toEqual([])
      values.set(name, new Map(found))
    }
    const cmd = values.get('apply.cmd')!
    expect(Object.fromEntries(values.get('apply.sh')!), 'the two scripts give each name the same value').toEqual(Object.fromEntries(cmd))
    const v = (n: string): string => cmd.get(n) ?? ''
    for (const version of ['1.2.0', '10.0.0-rc.1+build.7']) {
      for (const system of SYSTEMS) expect(`${v('HRA_APP_PRE')}${version}${v(`HRA_APP_SUF_${system}`)}`, `${system} ${version}`).toBe(payloadNames.APP_MEMBER_NAMES[system](version))
    }
    for (const m of payloadNames.START_MEMBERS) {
      expect([v(m.group === null ? 'HRA_DOC' : `HRA_START_${m.group}`), v(m.group === null ? 'HRA_DOC_ROOT' : `HRA_ROOT_${m.group}`)], m.root).toEqual([m.name, m.root])
    }
    const renamed = new Map(payloadNames.START_MEMBERS.filter((m) => m.name !== m.root).map((m) => [m.name, m.root]))
    expect(renamed.size).toBe(3)
    for (const name of ['apply.cmd', 'apply.sh']) expect(nameTables.nameTableOf(script(name).toString('latin1'), name).table, name).toEqual(renamed)
  })

  // Record §5.5 "Arguments": started from a folder that is not <root>\updates\applying (with <root>\config\drive.json
  // there), as a double-click on a staged copy starts it, the script exits 0 having written nothing.
  it.skipIf(process.platform !== 'win32')('apply.cmd outside <root>\\updates\\applying does nothing and exits 0 under cmd.exe (Windows; record §5.5 "Arguments")', () => {
    const dir = tempRoot('release-tooling-apply-cmd')
    copyFileSync(join(LAUNCHERS_APPLY, 'apply.cmd'), join(dir, 'apply.cmd'))
    // `.\` names the folder: cmd does not look in its current folder when NoDefaultCurrentDirectoryInExePath is set.
    const r = spawnSync(process.env.ComSpec ?? 'cmd.exe', ['/d', '/c', '.\\apply.cmd', '1234'], { cwd: dir, encoding: 'utf8', windowsHide: true, timeout: hangBudgetMs(20_000) })
    expect(r.status, `${r.stdout}${r.stderr}`).toBe(0)
    expect(`${r.stdout}${r.stderr}`).toBe('')
    expect(readdirSync(dir)).toEqual(['apply.cmd'])
  })

  it.skipIf(process.platform === 'win32')('apply.sh outside <root>/updates/applying does nothing and exits 0 under sh (macOS, Linux; record §5.5 "Arguments")', () => {
    const dir = tempRoot('release-tooling-apply-sh')
    copyFileSync(join(LAUNCHERS_APPLY, 'apply.sh'), join(dir, 'apply.sh'))
    const r = spawnSync('sh', ['apply.sh', '1234'], { cwd: dir, encoding: 'utf8', timeout: hangBudgetMs(20_000) })
    expect(r.status, `${r.stdout}${r.stderr}`).toBe(0)
    expect(`${r.stdout}${r.stderr}`).toBe('')
    expect(readdirSync(dir)).toEqual(['apply.sh'])
  })

  it(
    'a dry run’s chain over them: make-payload, a test key’s signature, build-hrupdate; each file’s staged apply script names the payload’s whole install_as map, as check-draft compares them (T5.8; record §5.5 "Name tables")',
    async () => {
      const ps = scenario('build-dry-chain')
      const made = runTool({ ...ps, apply: LAUNCHERS_APPLY })
      expect(made.status, made.stderr).toBe(0)
      const payloadBytes = readFileSync(ps.out)
      const payload = JSON.parse(payloadBytes.toString('utf8')) as { files: Array<{ name: string; install_as?: string }> }
      const wanted = new Map(payload.files.flatMap((f) => (f.install_as === undefined ? [] : [[f.name, f.install_as] as const])))
      expect(wanted).toEqual(new Map(INSTALL_AS))
      const s = buildScenario('dry-chain', { payload: payloadBytes })
      const run = runBuilder(buildArgv(s, { apply: LAUNCHERS_APPLY }))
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
