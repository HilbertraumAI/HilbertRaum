import { describe, it, expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { assertCommercialDrive, type CommercialAssertion, type CommercialGateOptions } from '../../src/main/services/commercial-drive'
import { buildPolicyJson } from '../../src/main/services/drive'
import { authenticodeTimestamps } from '../../src/main/services/updates/authenticode'
import { checkPayload } from '../../src/main/services/updates/payload'
import { verifyEnvelope } from '../../src/main/services/updates/envelope'
import { parseSemver } from '../../src/main/services/updates/version'
import type { ModelManifest } from '../../src/shared/manifest'
import type { KitPlatform } from '../../src/shared/runtime-sources'
import { validManifest, writeDriveFile } from '../helpers/manifest-fixtures'
import { allowReading, denyReading } from '../helpers/binary-fixtures'
import { DESKTOP_ROOT } from '../helpers/repo-files'
import { testBudgetMs } from '../helpers/hang-budget'
import { makeBundleSigner } from '../helpers/update-bundles'
import {
  appName,
  assetFile,
  defaultFiles,
  envelopeOf,
  keySetOf,
  KIT_RUNTIME_SOURCES,
  makeKitRelease,
  NODE_CERT_TABLE,
  peStandIn,
  pinsYaml,
  PLATFORMS,
  READ_ME,
  START_FILE,
  tableWithBadImprint,
  writeKitCopies,
  writeKitRootFiles,
  type KitRelease,
  type KitReleaseFiles
} from '../helpers/kit-release'

// The sell gate's envelope half (app-update T5.10, W-33; docs/app-updates.md §9.5 "The envelope half's design"; T5.10's
// sheet decisions D2, D3, D5, D8, D10, D11, D13, D14): every refusal and line it adds, in process, with the key set as an
// argument (no test-only seam: the gate takes the set as the tool hands it embeddedKeySet). Every key pair is made here
// in memory (tests/helpers/kit-release.ts); the payload is written out by that helper, never by the code it judges. The
// lines are spelled here as literals, so a reworded line is a change made on purpose.

const VERSION = '0.1.59'
/**
 * The definitions the drive holds and the gate is handed as its tool's copies (D8): the helper's yaml, whose engine pins
 * the payload's `engines` name by default (T5.10 review M-2).
 */
const DEFINITIONS = { runtimeSources: Buffer.from(KIT_RUNTIME_SOURCES), driveNotices: Buffer.from('DRIVE-NOTICES.md text') }
const WRITE_RECORD = 'node --no-warnings scripts/lib/write-drive-release.mjs --target <drive root>'

/** One release for the whole file: the drive files every row starts from, signed once (a key made here). */
const RELEASE = makeKitRelease({ version: VERSION, definitions: DEFINITIONS })

/** A drive every check passes for `platforms`, carrying `release`'s root files, and its weight. */
function kitDrive(release: KitRelease = RELEASE, platforms: readonly KitPlatform[] = PLATFORMS): { root: string; chat: ModelManifest } {
  const root = mkdtempSync(join(tmpdir(), 'hilbertraum-commercial-envelope-'))
  writeDriveFile(root, 'config/policy.json', JSON.stringify(buildPolicyJson({ kit: true })))
  writeKitCopies(root, release) // T8.9: the app skills (and manifests) its gate tool carries
  for (const name of ['LICENSE', 'THIRD-PARTY-NOTICES.md']) writeFileSync(join(root, name), `${name} text`)
  writeFileSync(join(root, 'DRIVE-NOTICES.md'), release.definitions.driveNotices)
  const chat = validManifest({
    id: 'chat',
    local_path: 'models/chat/qwen.gguf',
    sha256: writeDriveFile(root, 'models/chat/qwen.gguf', 'chat-weights'),
    license_review: { status: 'approved', reviewed_by: 'legal', reviewed_at: '2026-06-09', notes: '' },
    bundled_on_preconfigured_drive: true
  })
  writeKitRootFiles(root, release, platforms)
  writeDriveFile(root, 'config/drive-release.json', JSON.stringify({ format: 1, app_version: release.version }))
  writeDriveFile(root, 'config/kit-support.txt', '2031-12\n')
  return { root, chat }
}

const gate = (root: string, chat: ModelManifest, o: Partial<CommercialGateOptions> = {}, release: KitRelease = RELEASE): Promise<CommercialAssertion> =>
  assertCommercialDrive(root, [chat], null, null, null, { platforms: [...PLATFORMS], appVersion: VERSION, ...release.gate, ...o })

/** The names of the checks that failed, in the result's order. */
const failed = (res: CommercialAssertion): string[] => Object.entries(res.checks).flatMap(([name, ok]) => (ok ? [] : [name]))

/** A release made like RELEASE whose payload `edit` changes before it is signed (its own key). */
const editedRelease = (edit: (payload: Record<string, unknown>) => void, files?: KitReleaseFiles): KitRelease =>
  makeKitRelease({ version: VERSION, definitions: DEFINITIONS, edit, ...(files ? { files } : {}) })

/** The payload's `files[]` entry of `name`. */
const fileEntry = (payload: Record<string, unknown>, name: string): Record<string, unknown> => {
  const found = (payload.files as Array<Record<string, unknown>>).find((f) => f.name === name)
  if (!found) throw new Error(`no payload entry ${name}`)
  return found
}
const dropEntry = (payload: Record<string, unknown>, name: string): void => {
  payload.files = (payload.files as Array<Record<string, unknown>>).filter((f) => f.name !== name)
}

const ENVELOPE_LINES = {
  E1:
    'no release keys yet: the key ceremony comes first — this gate tool embeds an empty key set, so it can sell no drive; ' +
    'after the ceremony, check out the release tag and run npm run build',
  E2: 'the release key set in this gate tool does not read — check out the release tag and run npm run build',
  E3: "no release envelope given — pass the release's hilbertraum-release.dsse.json: build-commercial-drive -ReleaseEnvelope / --release-envelope <path>",
  E4: (why: string) => `the release envelope could not be read (${why}) — download hilbertraum-release.dsse.json again from the release`,
  E5: 'the release envelope is damaged (UPD-FILE-DAMAGED) — download it again from the release',
  E5other: (code: string) => `the release envelope is not one this gate reads (${code}) — download it again from the release`,
  E6:
    'the release envelope is signed by no key this gate tool embeds (UPD-UNKNOWN-SIGNER) — a Kit is built with the builders ' +
    "of its own release: check out that release's tag, run npm run build, and pass that release's envelope",
  E7: "the release envelope's signature does not verify (UPD-NOT-GENUINE) — download it again from the release",
  E8: (field: string) => `the release envelope's payload is not a stable release this gate reads (${field})`,
  E9: (v: string) => `the release envelope is for version ${v}, the kit is being built as ${VERSION}`
}

describe('the release envelope: verified with the embedded keys, a stable release of the Kit version (§9.5; D5)', () => {
  it('a drive whose envelope verifies and whose root files are the release’s passes, every check true', async () => {
    const { root, chat } = kitDrive()
    const res = await gate(root, chat)
    expect(res.problems).toEqual([])
    expect(failed(res)).toEqual([])
    expect(res.ok).toBe(true)
  })

  /** A file standing in for the envelope at a path of its own. */
  const envelopeAt = (bytes: Buffer): string => assetFile('hilbertraum-release.dsse.json', bytes)
  const other = makeBundleSigner()
  const signedPayload = (payload: Buffer, o: Parameters<typeof envelopeOf>[2] = {}): string => envelopeAt(envelopeOf(payload, RELEASE.signer, o))
  it.each<[string, () => Partial<CommercialGateOptions>, string]>([
    ['an empty embedded key set (before the key ceremony)', () => ({ releaseKeys: { keys: [], valid: true } }), ENVELOPE_LINES.E1],
    ['no key set at all', () => ({ releaseKeys: undefined }), ENVELOPE_LINES.E1],
    ['an embedded key set that does not read', () => ({ releaseKeys: { keys: [], valid: false } }), ENVELOPE_LINES.E2],
    ['no envelope given', () => ({ releaseEnvelope: undefined }), ENVELOPE_LINES.E3],
    ['an empty envelope path', () => ({ releaseEnvelope: '' }), ENVELOPE_LINES.E3],
    ['an envelope path that names nothing', () => ({ releaseEnvelope: join(mkdtempSync(join(tmpdir(), 'hilbertraum-envelope-none-')), 'gone.dsse.json') }), ENVELOPE_LINES.E4('ENOENT')],
    ['a folder at the envelope path', () => ({ releaseEnvelope: mkdtempSync(join(tmpdir(), 'hilbertraum-envelope-dir-')) }), ENVELOPE_LINES.E4('not-a-file')],
    ['an envelope above the 4 MiB cap', () => ({ releaseEnvelope: envelopeAt(Buffer.alloc(4_194_305, 0x20)) }), ENVELOPE_LINES.E4('too-large')],
    ['an envelope that is no JSON', () => ({ releaseEnvelope: envelopeAt(Buffer.from('not json')) }), ENVELOPE_LINES.E5],
    [
      'an envelope of more signatures than release 1 reads',
      () => ({ releaseEnvelope: envelopeAt(Buffer.from(JSON.stringify({ payloadType: 'x', payload: '', signatures: Array.from({ length: 65 }, () => ({})) }))) }),
      ENVELOPE_LINES.E5other('UPD-TOO-NEW')
    ],
    [
      'an envelope of a later HilbertRaum payload type',
      () => ({ releaseEnvelope: signedPayload(RELEASE.payload, { payloadType: 'application/vnd.hilbertraum.kit+json' }) }),
      ENVELOPE_LINES.E5other('UPD-FOR-NEWER-HILBERTRAUM')
    ],
    ['an envelope of another payload type', () => ({ releaseEnvelope: signedPayload(RELEASE.payload, { payloadType: 'application/json' }) }), ENVELOPE_LINES.E5other('UPD-NOT-AN-UPDATE')],
    // A walk build's, a throw-away key's and a rotated-key release's envelope: no key this tool embeds signed it.
    ['an envelope signed by a key this tool does not embed', () => ({ releaseEnvelope: signedPayload(RELEASE.payload, { signer: other }) }), ENVELOPE_LINES.E6],
    ['a signature under the embedded key’s id that does not verify', () => ({ releaseEnvelope: signedPayload(RELEASE.payload, { tamper: true }) }), ENVELOPE_LINES.E7],
    ['a payload that is no JSON object', () => ({ releaseEnvelope: signedPayload(Buffer.from('[1]')) }), ENVELOPE_LINES.E8('format')],
    ['a payload of format 2', () => editedRelease((p) => (p.format = 2)).gate, ENVELOPE_LINES.E8('format')],
    ['a payload of another product', () => editedRelease((p) => (p.product = 'other')).gate, ENVELOPE_LINES.E8('product')],
    ['a payload of another kind', () => editedRelease((p) => (p.kind = 'pin')).gate, ENVELOPE_LINES.E8('kind')],
    ['a payload of another channel', () => editedRelease((p) => (p.channel = 'beta')).gate, ENVELOPE_LINES.E8('channel')],
    ['a payload whose version is no release version', () => editedRelease((p) => (p.version = 'latest')).gate, ENVELOPE_LINES.E8('version')],
    ['a payload whose files[] release 1 does not read', () => editedRelease((p) => (fileEntry(p, 'apply.sh').name = 'apply sh')).gate, ENVELOPE_LINES.E8('files')],
    [
      // A writer duty (root-name-duplicate): two entries whose root names are one name on NTFS, exFAT and APFS.
      'a payload naming one root file twice, in another letter case',
      () =>
        editedRelease((p) => {
          const copy = { ...fileEntry(p, 'start-hilbertraum.cmd'), name: 'start-hilbertraum-2.cmd', install_as: 'start hilbertraum.cmd' }
          ;(p.files as unknown[]).push(copy)
        }).gate,
      ENVELOPE_LINES.E8('files')
    ],
    [
      // T8.9: judged by this checkout's gate tool, which carries the Kit's version. _Was:_ the release's own copies.
      'a release of another version',
      () => makeKitRelease({ version: '0.1.60', definitions: DEFINITIONS, files: RELEASE.files, copies: { appVersion: VERSION } }).gate,
      ENVELOPE_LINES.E9('0.1.60')
    ]
  ])('refuses %s with one line, and no release-files line', async (_title, options, line) => {
    const { root, chat } = kitDrive()
    const res = await gate(root, chat, options())
    expect(res.problems).toEqual([line])
    expect(failed(res)).toEqual(['releaseEnvelopeVerified', 'releaseFilesMatch'])
    expect(res.ok).toBe(false)
  })

  it('a link at the envelope path is no regular file (lstat): refused, never followed (§9.5)', async (ctx) => {
    const { root, chat } = kitDrive()
    const link = join(mkdtempSync(join(tmpdir(), 'hilbertraum-envelope-link-')), 'hilbertraum-release.dsse.json')
    try {
      symlinkSync(RELEASE.envelopePath, link, 'file')
    } catch (err) {
      // A Windows account without the symbolic-link privilege (no Developer Mode) cannot make one; CI's do.
      if ((err as NodeJS.ErrnoException).code === 'EPERM') return ctx.skip()
      throw err
    }
    expect((await gate(root, chat, { releaseEnvelope: link })).problems).toEqual([ENVELOPE_LINES.E4('not-a-file')])
  })

  it('the first cause decides: an empty key set before a missing envelope (D5)', async () => {
    const { root, chat } = kitDrive()
    const res = await gate(root, chat, { releaseKeys: { keys: [], valid: true }, releaseEnvelope: undefined })
    expect(res.problems).toEqual([ENVELOPE_LINES.E1])
  })

  it('any one embedded key verifies the envelope (K1)', async () => {
    const { root, chat } = kitDrive()
    const res = await gate(root, chat, { releaseKeys: keySetOf(makeBundleSigner(), RELEASE.signer, makeBundleSigner()) })
    expect(res.problems).toEqual([])
  })

  it('a root file that differs gets no release-files line while the envelope does not verify', async () => {
    const { root, chat } = kitDrive()
    writeFileSync(join(root, START_FILE['linux-x64']), 'another launcher')
    const res = await gate(root, chat, { releaseEnvelope: signedPayload(RELEASE.payload, { signer: other }) })
    expect(res.problems).toEqual([ENVELOPE_LINES.E6])
  })
})

describe('the release files: each root file found by its root name, byte for byte, and its sha256 the payload’s (§9.5; D2, D10)', () => {
  const STARTS: KitPlatform[] = ['win-x64', 'mac-arm64', 'linux-x64']
  const startLine = (name: string, what: string): string => `start file "${name}" ${what}`
  const DIFFERS = "is not the release's file (its SHA-256 differs from the signed payload) — build the Kit from a checkout of the release tag"

  it.each(PLATFORMS)('refuses a %s app with one byte changed (F3)', async (platform) => {
    const { root, chat } = kitDrive()
    const name = appName(platform, VERSION)
    const bytes = readFileSync(join(root, name))
    bytes[2] ^= 0x01 // byte 2 of the PE stand-in is no field the timestamp reader reads
    writeFileSync(join(root, name), bytes)
    const res = await gate(root, chat)
    expect(res.problems).toEqual([
      `${platform}: app artifact "${name}" is not the release's file (its SHA-256 differs from the signed payload) — copy the app from the release's assets, never from a local build`
    ])
    expect(failed(res)).toEqual(['releaseFilesMatch'])
  })

  // T5.10 review m-3: the macOS and Linux apps are hashed only when their size is the payload's; a size that differs is a
  // mismatch without a read (the rows above keep the length).
  it.each<KitPlatform>(['mac-arm64', 'linux-x64'])('refuses a %s app with one byte appended: its size differs (F3; review m-3)', async (platform) => {
    const { root, chat } = kitDrive()
    const name = appName(platform, VERSION)
    appendFileSync(join(root, name), Buffer.from([0x0a]))
    const res = await gate(root, chat)
    expect(res.problems).toEqual([
      `${platform}: app artifact "${name}" is not the release's file (its SHA-256 differs from the signed payload) — copy the app from the release's assets, never from a local build`
    ])
    expect(failed(res)).toEqual(['releaseFilesMatch'])
  })

  // T5.10 review m-4: a declared platform's app entry is the payload's entry of that system and of the Kit's version, so a
  // payload that also lists an older Windows app (first, in the writer's name order) passes the Kit of its own version.
  it('a payload that also lists an older Windows app passes the Kit of its own version (review m-4)', async () => {
    const release = editedRelease((p) => {
      const files = p.files as Array<Record<string, unknown>>
      files.push({ ...fileEntry(p, appName('win-x64', VERSION)), name: 'HilbertRaum-0.1.58-portable.exe' })
      files.sort((a, b) => (String(a.name) < String(b.name) ? -1 : 1))
    })
    expect((JSON.parse(release.payload.toString('utf8')) as { files: Array<{ name: string }> }).files[0]!.name).toBe('HilbertRaum-0.1.58-portable.exe')
    const { root, chat } = kitDrive(release)
    const res = await gate(root, chat, {}, release)
    expect(res.problems).toEqual([])
    expect(res.ok).toBe(true)
  })

  it.each(STARTS)('refuses the %s start file with other bytes (F4)', async (platform) => {
    const { root, chat } = kitDrive()
    writeFileSync(join(root, START_FILE[platform]), 'a launcher from another checkout')
    const res = await gate(root, chat)
    expect(res.problems).toEqual([startLine(START_FILE[platform], DIFFERS)])
    expect(failed(res)).toEqual(['releaseFilesMatch'])
  })

  it('refuses READ ME FIRST.txt with other bytes (F4)', async () => {
    const { root, chat } = kitDrive()
    writeFileSync(join(root, READ_ME), 'another read-me')
    expect((await gate(root, chat)).problems).toEqual([`READ ME FIRST.txt ${DIFFERS}`])
  })

  it.each<[string, string, string]>([
    ['a start file', 'start-hilbertraum.sh', startLine('start-hilbertraum.sh', 'is not listed by the release — build the Kit from a checkout of the release tag')],
    ['READ ME FIRST.txt', 'read-me-first.txt', 'READ ME FIRST.txt is not listed by the release — build the Kit from a checkout of the release tag']
  ])('refuses %s the payload does not list (F4)', async (_title, member, line) => {
    const { root, chat } = kitDrive()
    const res = await gate(root, chat, editedRelease((p) => dropEntry(p, member)).gate)
    expect(res.problems).toEqual([line])
  })

  it('refuses a declared platform the payload lists no app for (F1)', async () => {
    const { root, chat } = kitDrive()
    const res = await gate(root, chat, editedRelease((p) => dropEntry(p, appName('linux-x64', VERSION))).gate)
    expect(res.problems).toEqual(['linux-x64: the release lists no app for this platform'])
  })

  it('a platform the Kit is not declared for needs no app in the payload', async () => {
    const { root, chat } = kitDrive(RELEASE, ['win-x64'])
    const res = await gate(root, chat, { platforms: ['win-x64'], ...editedRelease((p) => dropEntry(p, appName('linux-x64', VERSION))).gate })
    expect(res.problems).toEqual([])
  })

  // D2 (R4): the root name byte for byte. The Windows start file finds an app in any case, so the classifier calls it the
  // win-x64 app (appArtifactsPresent stays true), but the release never wrote that name.
  it.each(['hilbertraum-0.1.59-portable.exe', 'HilbertRaum-0.1.59-PORTABLE.EXE'])('refuses the Windows app named %s, its bytes the release’s (F2)', async (name) => {
    const { root, chat } = kitDrive()
    renameSync(join(root, appName('win-x64', VERSION)), join(root, `${name}.tmp`))
    renameSync(join(root, `${name}.tmp`), join(root, name))
    const res = await gate(root, chat)
    expect(res.problems).toEqual([
      `win-x64: app artifact "${name}" is not named as the release names it (HilbertRaum-0.1.59-portable.exe) — rename it, then write the record again: ${WRITE_RECORD}`
    ])
    expect(failed(res)).toEqual(['releaseFilesMatch'])
  })

  // D10: the builders copy all four start files whatever the platforms; one of a platform the Kit is not declared for is
  // checked when it is there and never required.
  it('a start file of an undeclared platform must match when present, and is not required', async () => {
    const { root, chat } = kitDrive(RELEASE, ['win-x64'])
    const opts = { platforms: ['win-x64'] as KitPlatform[] }
    expect((await gate(root, chat, opts)).problems).toEqual([])
    writeFileSync(join(root, START_FILE['mac-arm64']), 'another launcher')
    expect((await gate(root, chat, opts)).problems).toEqual([startLine(START_FILE['mac-arm64'], DIFFERS)])
  })

  // T5.10 review m-2: one of an undeclared platform is found after the A-Z fold too (on exFAT and NTFS that file is the
  // Windows start file to anyone who opens the drive on Windows), and in another letter case it is no file of that name,
  // whatever its bytes, on every file system.
  it.each<[string, Buffer]>([
    ['the release’s bytes', RELEASE.files.startFiles['win-x64']],
    ['other bytes', Buffer.from('@echo off\r\necho not the release\r\n')]
  ])('a start file of an undeclared platform in another letter case is refused by name, with %s (D10; review m-2)', async (_title, bytes) => {
    const platforms: KitPlatform[] = ['mac-arm64', 'linux-x64']
    const { root, chat } = kitDrive(RELEASE, platforms)
    writeFileSync(join(root, START_FILE['win-x64'].toLowerCase()), bytes)
    const res = await gate(root, chat, { platforms })
    expect(res.problems).toEqual([startLine(START_FILE['win-x64'], 'is not at the drive root under exactly that name — build the Kit from a checkout of the release tag')])
    expect(failed(res)).toEqual(['releaseFilesMatch'])
  })

  it('a start file in another letter case is no file of that name (D2; on a file system that folds case, by its own line)', async () => {
    const { root, chat } = kitDrive()
    const lower = START_FILE['win-x64'].toLowerCase()
    renameSync(join(root, START_FILE['win-x64']), join(root, `${lower}.tmp`))
    renameSync(join(root, `${lower}.tmp`), join(root, lower))
    const foldsCase = existsSync(join(root, START_FILE['win-x64']))
    const res = await gate(root, chat)
    expect(res.problems).toEqual([
      foldsCase
        ? startLine(START_FILE['win-x64'], 'is not at the drive root under exactly that name — build the Kit from a checkout of the release tag')
        : `win-x64: launcher "${START_FILE['win-x64']}" missing or empty at the drive root — re-run build-commercial-drive`
    ])
  })

  it('a link at a start file’s name is no regular file: refused (§9.5)', async (ctx) => {
    const { root, chat } = kitDrive()
    const target = assetFile('launcher', Buffer.from('launcher'))
    rmSync(join(root, START_FILE['linux-x64']))
    try {
      symlinkSync(target, join(root, START_FILE['linux-x64']), 'file')
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EPERM') return ctx.skip()
      throw err
    }
    expect((await gate(root, chat)).problems).toEqual([
      startLine(START_FILE['linux-x64'], 'is not a regular file — delete it, then build the Kit from a checkout of the release tag')
    ])
  })

  it('a start file it cannot read just now is named with its errno token', async () => {
    const { root, chat } = kitDrive()
    const file = join(root, START_FILE['mac-arm64'])
    denyReading(file)
    try {
      const res = await gate(root, chat)
      expect(res.problems).toEqual([expect.stringMatching(/^start file "Start HilbertRaum\.command" could not be read \(E[A-Z]+\) — check the drive, then run the gate again$/)])
    } finally {
      allowReading(file)
    }
  })

  it('a platform whose app lines already failed gets no hash line (the app line says it)', async () => {
    const { root, chat } = kitDrive()
    writeFileSync(join(root, appName('mac-arm64', VERSION)), Buffer.alloc(0))
    const res = await gate(root, chat)
    expect(res.problems).toEqual([`mac-arm64: app artifact "${appName('mac-arm64', VERSION)}" is zero bytes`])
    expect(failed(res)).toEqual(['appArtifactsPresent', 'releaseFilesMatch'])
  })
})

describe('READ ME FIRST.txt at the drive root (R1)', () => {
  const R1 = 'READ ME FIRST.txt missing or empty at the drive root — re-run build-commercial-drive'
  it.each<[string, (root: string) => void]>([
    ['missing', (root) => rmSync(join(root, READ_ME))],
    ['empty', (root) => writeFileSync(join(root, READ_ME), '')]
  ])('refuses a Kit whose read-me is %s, with no hash line for it', async (_title, edit) => {
    const { root, chat } = kitDrive()
    edit(root)
    const res = await gate(root, chat)
    expect(res.problems).toEqual([R1])
    expect(failed(res)).toEqual(['releaseFilesMatch', 'readMeFirstPresent'])
  })
})

describe('the Windows app carries an Authenticode signature whose every signer is RFC 3161 timestamped (T1, T2; D3)', () => {
  /** A release whose Windows app is `exe` (its hash the payload's, so only the timestamp can refuse it). */
  const withExe = (exe: Buffer): KitRelease => makeKitRelease({ version: VERSION, definitions: DEFINITIONS, files: { ...defaultFiles(), apps: { ...defaultFiles().apps, 'win-x64': exe } } })
  const name = appName('win-x64', VERSION)

  it.each<[string, Buffer, string]>([
    ['an unsigned program (a PE file without a certificate table)', peStandIn(null), `win-x64: app artifact "${name}" carries no Authenticode signature — a Kit's Windows app is signed and timestamped`],
    ['a file that is no PE file', Buffer.from('app-bytes'), `win-x64: app artifact "${name}" carries no Authenticode signature — a Kit's Windows app is signed and timestamped`],
    [
      'a timestamp whose messageImprint is not the hash of the signature',
      peStandIn(tableWithBadImprint()),
      `win-x64: app artifact "${name}": its messageImprint is not the hash of the signature it countersigns — without a valid RFC 3161 timestamp its signature ends with its certificate`
    ],
    [
      // The reader threw ERR_OUT_OF_RANGE for this file, so the gate rejected with a stack trace instead of naming the app.
      'a signed program cut short inside its optional header, without a throw (P5 exit review B L-1)',
      peStandIn(NODE_CERT_TABLE).subarray(0, 0x40 + 24 + 60),
      `win-x64: app artifact "${name}" carries no Authenticode signature — a Kit's Windows app is signed and timestamped`
    ]
  ])('refuses %s', async (_title, exe, line) => {
    const release = withExe(exe)
    const { root, chat } = kitDrive(release)
    const res = await gate(root, chat, {}, release)
    expect(res.problems).toEqual([line])
    expect(failed(res)).toEqual(['windowsAppTimestamped'])
  })

  // P5 exit review B L-1: a program that ends anywhere inside its optional header (the fixed part, then the data
  // directories up to the end of the security directory's entry) holds no certificate table the reader can find. It reads
  // as one without (`signed: false`, the answer the gate refuses as unsigned), never as a throw, in both header formats,
  // whose fixed parts differ in length (96 bytes for PE32, 112 for PE32+). Each cut is taken from a whole program that
  // reads as signed: node.exe's certificate table behind a header made here.
  function signedProgram(magic: 0x10b | 0x20b): { bytes: Buffer; optional: number; directoriesEnd: number } {
    const optional = 0x40 + 24
    const directories = optional + (magic === 0x20b ? 112 : 96)
    const head = Buffer.alloc(directories + 16 * 8)
    head.write('MZ', 0, 'latin1')
    head.writeUInt32LE(0x40, 0x3c)
    head.write('PE\u{0}\u{0}', 0x40, 'latin1')
    head.writeUInt16LE(magic === 0x20b ? 0x8664 : 0x14c, 0x40 + 4)
    head.writeUInt16LE(head.length - optional, 0x40 + 20)
    head.writeUInt16LE(magic, optional)
    head.writeUInt32LE(16, directories - 4)
    head.writeUInt32LE(head.length, directories + 32)
    head.writeUInt32LE(NODE_CERT_TABLE.length, directories + 36)
    return { bytes: Buffer.concat([head, NODE_CERT_TABLE]), optional, directoriesEnd: directories + 40 }
  }
  it.each<[string, 0x10b | 0x20b]>([
    ['PE32', 0x10b],
    ['PE32+', 0x20b]
  ])('reads a %s program cut anywhere inside its optional header or data directories as one without a certificate table, never throwing (P5 exit review B L-1)', (_format, magic) => {
    const { bytes, optional, directoriesEnd } = signedProgram(magic)
    expect(authenticodeTimestamps(bytes)).toEqual({ signed: true, stamps: [{ genTime: '2026-01-12T18:54:58Z', tsa: 'CN=Microsoft Public RSA Time Stamping Authority' }] })
    for (let length = optional; length < directoriesEnd; length++) {
      const answer = authenticodeTimestamps(bytes.subarray(0, length))
      expect(answer.signed, `cut at byte ${length}: ${JSON.stringify(answer)}`).toBe(false)
    }
  })

  it('a Kit not declared for win-x64 has no Windows app to check', async () => {
    const release = withExe(peStandIn(null))
    const { root, chat } = kitDrive(release, ['mac-arm64', 'linux-x64'])
    const res = await gate(root, chat, { platforms: ['mac-arm64', 'linux-x64'] }, release)
    expect(res.problems).toEqual([])
    expect(res.checks.windowsAppTimestamped).toBe(true)
  })

  it('the check does not wait for the envelope: an unsigned app is named while the envelope is missing', async () => {
    const release = withExe(peStandIn(null))
    const { root, chat } = kitDrive(release)
    const res = await gate(root, chat, { releaseEnvelope: undefined }, release)
    expect(res.problems).toEqual([ENVELOPE_LINES.E3, `win-x64: app artifact "${name}" carries no Authenticode signature — a Kit's Windows app is signed and timestamped`])
  })
})

describe("the definitions: the drive's runtime-sources.yaml and DRIVE-NOTICES.md are the gate tool's copies, byte for byte (D8, PA-227)", () => {
  const DIFFERS = (rel: string): string =>
    `${rel} differs from the copy this gate tool carries — build the Kit from a checkout of the release tag (its first step copies the definitions), with the gate tool built there`
  it.each<[string, (root: string) => void, Partial<CommercialGateOptions>, string[]]>([
    ['a runtime-sources.yaml of other bytes', (root) => writeDriveFile(root, 'model-manifests/runtime-sources.yaml', 'llama_cpp:\n  version: b2\n'), {}, [DIFFERS('model-manifests/runtime-sources.yaml')]],
    ['a runtime-sources.yaml with CR LF line ends', (root) => writeDriveFile(root, 'model-manifests/runtime-sources.yaml', KIT_RUNTIME_SOURCES.replace(/\n/g, '\r\n')), {}, [DIFFERS('model-manifests/runtime-sources.yaml')]],
    ['a DRIVE-NOTICES.md of other bytes', (root) => writeFileSync(join(root, 'DRIVE-NOTICES.md'), 'notices of another checkout'), {}, [DIFFERS('DRIVE-NOTICES.md')]],
    [
      'both, the yaml first',
      (root) => {
        writeFileSync(join(root, 'DRIVE-NOTICES.md'), 'x')
        writeDriveFile(root, 'model-manifests/runtime-sources.yaml', 'x')
      },
      {},
      [DIFFERS('model-manifests/runtime-sources.yaml'), DIFFERS('DRIVE-NOTICES.md')]
    ],
    [
      'no runtime-sources.yaml',
      (root) => rmSync(join(root, 'model-manifests', 'runtime-sources.yaml')),
      {},
      ['model-manifests/runtime-sources.yaml is missing at the drive — build the Kit from a checkout of the release tag (its first step copies the definitions)']
    ],
    [
      'a folder where runtime-sources.yaml belongs',
      (root) => {
        rmSync(join(root, 'model-manifests', 'runtime-sources.yaml'))
        mkdirSync(join(root, 'model-manifests', 'runtime-sources.yaml'))
      },
      {},
      ['model-manifests/runtime-sources.yaml is not a regular file — delete it, then build the Kit from a checkout of the release tag (its first step copies the definitions)']
    ],
    // The licence line already names a missing DRIVE-NOTICES.md: one cause, one line.
    ['no DRIVE-NOTICES.md', (root) => rmSync(join(root, 'DRIVE-NOTICES.md')), {}, ['license/attribution artifact missing or empty at the drive root: DRIVE-NOTICES.md — re-run prepare-drive (it copies LICENSE + THIRD-PARTY-NOTICES.md + DRIVE-NOTICES.md)']],
    [
      'a gate given no copies',
      () => undefined,
      { kitDefinitions: undefined },
      [
        "this gate tool carries no copy of model-manifests/runtime-sources.yaml to compare the drive's with — build it with npm run build in a checkout of the release tag",
        "this gate tool carries no copy of DRIVE-NOTICES.md to compare the drive's with — build it with npm run build in a checkout of the release tag"
      ]
    ],
    [
      'a gate tool that carries the yaml only',
      () => undefined,
      { kitDefinitions: { runtimeSources: DEFINITIONS.runtimeSources, driveNotices: null } },
      ["this gate tool carries no copy of DRIVE-NOTICES.md to compare the drive's with — build it with npm run build in a checkout of the release tag"]
    ]
  ])('refuses %s', async (_title, edit, options, lines) => {
    const { root, chat } = kitDrive()
    edit(root)
    const res = await gate(root, chat, options)
    expect(res.problems).toEqual(lines)
    expect(res.checks.kitDefinitionsMatch).toBe(false)
  })
})

// T5.10 review M-2: the byte comparison above proves "the drive is the tool's checkout", and nothing proves that checkout
// is the release's. So the engine families and versions the drive's runtime-sources.yaml declares (as the app's validator
// reads it) must be the signed payload's `engines` (record §2.4), family for family, the same set: a Kit built from a later
// checkout of the same version after a pin moved, its gate tool built there, is refused by name. Each row hands the gate
// the drive's own yaml as its tool's copy (the tool and the drive from one checkout, as in the review's scenario).
describe("the engines: the drive's runtime-sources.yaml declares the signed payload's engines, family for family (review M-2)", () => {
  const WAY = 'build the Kit from a checkout of the release tag (its first step copies the definitions), with the gate tool built there'
  const ENGINE_LINES = {
    differs: (family: string, pinned: string, named: string) => `engine ${family}: the drive's definitions pin ${pinned}, the signed release names ${named} — ${WAY}`,
    releaseLacks: (family: string, pinned: string) => `engine ${family}: the drive's definitions pin ${pinned}, the signed release names none — ${WAY}`,
    driveLacks: (family: string, named: string) => `engine ${family}: the signed release names ${named}, the drive's definitions pin none — ${WAY}`,
    none: "the signed release names no engines (its payload's engines is missing or no object) — a Kit is built only from a release whose payload names its engine pins"
  }
  /** A release whose drive yaml (and its tool's copy) is `yaml`, its payload naming `engines` (or edited by `edit`). */
  const releaseOf = (yaml: string, o: { engines?: Record<string, string>; edit?: (payload: Record<string, unknown>) => void } = {}): KitRelease =>
    makeKitRelease({ version: VERSION, definitions: { ...DEFINITIONS, runtimeSources: Buffer.from(yaml) }, ...o })
  const THREE = { llama_cpp: 'b13000', whisper_cpp: 'v1.9.0', kiwix_tools: '3.9.0' }

  it('a Kit whose yaml declares exactly the families and versions the payload names passes, every check true', async () => {
    const release = releaseOf(pinsYaml(THREE), { engines: { kiwix_tools: '3.9.0', llama_cpp: 'b13000', whisper_cpp: 'v1.9.0' } })
    const { root, chat } = kitDrive(release)
    const res = await gate(root, chat, {}, release)
    expect(res.problems).toEqual([])
    expect(failed(res)).toEqual([])
    expect(res.ok).toBe(true)
  })

  it.each<[string, () => KitRelease, string[]]>([
    ['a pin moved on the drive', () => releaseOf(pinsYaml({ ...THREE, llama_cpp: 'b13001' }), { engines: THREE }), [ENGINE_LINES.differs('llama_cpp', 'b13001', 'b13000')]],
    ['a family the payload lacks', () => releaseOf(pinsYaml({ llama_cpp: 'b1', whisper_cpp: 'v1.8.6' }), { engines: { llama_cpp: 'b1' } }), [ENGINE_LINES.releaseLacks('whisper_cpp', 'v1.8.6')]],
    ['a family the drive lacks', () => releaseOf(pinsYaml({ llama_cpp: 'b1' }), { engines: { llama_cpp: 'b1', kiwix_tools: '3.9.0' } }), [ENGINE_LINES.driveLacks('kiwix_tools', '3.9.0')]],
    // Record §2.4's reader rule (a): a family's value a reader cannot read names nothing for that family.
    ['a family whose payload value is no string', () => releaseOf(KIT_RUNTIME_SOURCES, { edit: (p) => (p.engines = { llama_cpp: ['b1'] }) }), [ENGINE_LINES.releaseLacks('llama_cpp', 'b1')]],
    // Exact text, family key for key (record §9.5): the payload's side as signed, the yaml's the validator's trimmed
    // version. No letter case is folded and no white space is trimmed, in a version or in a family key (re-check N-2).
    ['a version in another letter case', () => releaseOf(pinsYaml({ llama_cpp: 'b13000' }), { engines: { llama_cpp: 'B13000' } }), [ENGINE_LINES.differs('llama_cpp', 'b13000', 'B13000')]],
    ['a version with a trailing space', () => releaseOf(KIT_RUNTIME_SOURCES, { engines: { llama_cpp: 'b1 ' } }), [ENGINE_LINES.differs('llama_cpp', 'b1', 'b1 ')]],
    ['a family key in upper case', () => releaseOf(KIT_RUNTIME_SOURCES, { engines: { LLAMA_CPP: 'b1' } }), [ENGINE_LINES.releaseLacks('llama_cpp', 'b1'), ENGINE_LINES.driveLacks('LLAMA_CPP', 'b1')]],
    // An empty object is an object that names no family: each family the drive declares gets its line, not the one below.
    ['a payload whose engines is an empty object', () => releaseOf(KIT_RUNTIME_SOURCES, { engines: {} }), [ENGINE_LINES.releaseLacks('llama_cpp', 'b1')]],
    ['a payload without engines', () => releaseOf(KIT_RUNTIME_SOURCES, { edit: (p) => delete p.engines }), [ENGINE_LINES.none]],
    ['a payload whose engines is a list', () => releaseOf(KIT_RUNTIME_SOURCES, { edit: (p) => (p.engines = ['b1']) }), [ENGINE_LINES.none]],
    ['a payload whose engines is null', () => releaseOf(KIT_RUNTIME_SOURCES, { edit: (p) => (p.engines = null) }), [ENGINE_LINES.none]],
    // The yaml as the app reads it: a block the validator refuses (no builds) declares no family, whatever its keys say.
    ['a yaml the app’s validator does not read', () => releaseOf('llama_cpp:\n  version: b1\n', { engines: { llama_cpp: 'b1' } }), [ENGINE_LINES.driveLacks('llama_cpp', 'b1')]],
    [
      // The drive's families in the app's family order (whatever the file's), then the payload's other ones in its order.
      'all three at once, the drive’s families first',
      () => releaseOf(pinsYaml({ whisper_cpp: 'v1.8.6', llama_cpp: 'b2' }), { engines: { kiwix_tools: '3.9.0', llama_cpp: 'b1' } }),
      [ENGINE_LINES.differs('llama_cpp', 'b2', 'b1'), ENGINE_LINES.releaseLacks('whisper_cpp', 'v1.8.6'), ENGINE_LINES.driveLacks('kiwix_tools', '3.9.0')]
    ]
  ])('refuses %s, one line per family, under kitDefinitionsMatch', async (_title, make, lines) => {
    const release = make()
    const { root, chat } = kitDrive(release)
    const res = await gate(root, chat, {}, release)
    expect(res.problems).toEqual(lines)
    expect(failed(res)).toEqual(['kitDefinitionsMatch'])
    expect(res.ok).toBe(false)
  })

  it('the engines are compared over a verified envelope only: without one, the envelope’s line alone', async () => {
    const release = releaseOf(pinsYaml({ llama_cpp: 'b2' }))
    const { root, chat } = kitDrive(release)
    const res = await gate(root, chat, { releaseEnvelope: undefined }, release)
    expect(res.problems).toEqual([ENVELOPE_LINES.E3])
    expect(failed(res)).toEqual(['releaseEnvelopeVerified', 'releaseFilesMatch'])
  })

  it('a drive yaml that is not the tool’s copy gets its own line, and no engine line (one cause, one line)', async () => {
    const { root, chat } = kitDrive()
    writeDriveFile(root, 'model-manifests/runtime-sources.yaml', pinsYaml({ llama_cpp: 'b2' }))
    const res = await gate(root, chat)
    expect(res.problems).toEqual([
      'model-manifests/runtime-sources.yaml differs from the copy this gate tool carries — build the Kit from a checkout of the release tag (its first step copies the definitions), with the gate tool built there'
    ])
    expect(failed(res)).toEqual(['kitDefinitionsMatch'])
  })
})

describe('a root link named like an app is refused (CF-42; D13)', () => {
  /** A link to a folder: a junction on Windows (no privilege needed), a symbolic link elsewhere. */
  const linkFolder = (link: string): void => symlinkSync(mkdtempSync(join(tmpdir(), 'hilbertraum-envelope-target-')), link, process.platform === 'win32' ? 'junction' : 'dir')
  it.each(['HilbertRaum-0.1.58-portable.exe', 'hilbertraum-old', 'HILBERTRAUM-OLD', 'Extracted.app', 'Extracted.APP'])('refuses a link named %s', async (name) => {
    const { root, chat } = kitDrive()
    linkFolder(join(root, name))
    const res = await gate(root, chat)
    expect(res.problems).toEqual([`"${name}" at the drive root is a link named like an app — delete it: a Kit carries the app as a file`])
    expect(failed(res)).toEqual(['appArtifactsPresent'])
  })

  it('a root link named like nothing the start files look for passes (it is no app to them)', async () => {
    const { root, chat } = kitDrive()
    linkFolder(join(root, 'manuals'))
    expect((await gate(root, chat)).problems).toEqual([])
  })
})

describe('the order of the problems: apps (links with them), start files, read-me, definitions, record, support end, envelope, release files, timestamp (D11)', () => {
  it('before the envelope: the link, the start file, the read-me, the definitions, the record, the support end, then the envelope', async () => {
    const { root, chat } = kitDrive()
    symlinkSync(mkdtempSync(join(tmpdir(), 'hilbertraum-envelope-target-')), join(root, 'hilbertraum-old'), process.platform === 'win32' ? 'junction' : 'dir')
    rmSync(join(root, START_FILE['win-x64']))
    rmSync(join(root, READ_ME))
    writeDriveFile(root, 'model-manifests/runtime-sources.yaml', 'other')
    rmSync(join(root, 'config', 'drive-release.json'))
    rmSync(join(root, 'config', 'kit-support.txt'))
    const res = await gate(root, chat, { releaseKeys: { keys: [], valid: true } })
    expect(res.problems).toEqual([
      '"hilbertraum-old" at the drive root is a link named like an app — delete it: a Kit carries the app as a file',
      'win-x64: launcher "Start HilbertRaum.cmd" missing or empty at the drive root — re-run build-commercial-drive',
      'READ ME FIRST.txt missing or empty at the drive root — re-run build-commercial-drive',
      'model-manifests/runtime-sources.yaml differs from the copy this gate tool carries — build the Kit from a checkout of the release tag (its first step copies the definitions), with the gate tool built there',
      `config/drive-release.json is missing — write it: ${WRITE_RECORD}, then run the check again (-VerifyOnly / --verify-only writes nothing)`,
      "config/kit-support.txt is missing — stamp the Kit's support end: run build-commercial-drive with -SupportEnd / --support-end <YYYY-MM> (it writes the stamp once per Kit)",
      ENVELOPE_LINES.E1
    ])
  })

  it('after the support end: the release files, then the timestamp', async () => {
    const release = makeKitRelease({ version: VERSION, definitions: DEFINITIONS, files: { ...defaultFiles(), apps: { ...defaultFiles().apps, 'win-x64': peStandIn(null) } } })
    const { root, chat } = kitDrive(release)
    writeFileSync(join(root, START_FILE['linux-x64']), 'another launcher')
    writeFileSync(join(root, 'config', 'kit-support.txt'), '2031-12')
    const res = await gate(root, chat, {}, release)
    expect(res.problems).toEqual([
      "config/kit-support.txt holds a month, but not in the builder's bytes (YYYY-MM and one line feed) — delete the file on purpose and stamp it again with build-commercial-drive -SupportEnd / --support-end",
      "start file \"start-hilbertraum.sh\" is not the release's file (its SHA-256 differs from the signed payload) — build the Kit from a checkout of the release tag",
      `win-x64: app artifact "${appName('win-x64', VERSION)}" carries no Authenticode signature — a Kit's Windows app is signed and timestamped`
    ])
  })
})

// D14: over the fields the gate reads for the envelope and the release files (`format`, `product`, `kind`, `channel`,
// `version`, `files[]`), what the gate accepts at sale, release 1 reads. Not in general: `requires`, `min_upgrade_from`
// and `issued` are not compared at sale (what older Kits make of a release is the draft check's, §9.3; T5.10 review m-6),
// and `engines`, which release 1 ignores, is the definitions' check. T5.1's golden payload
// (tests/fixtures/release-tooling/payload-golden/, written by hand) signed here, a drive carrying the golden's files under
// their root names: the gate's reading accepts the envelope and the files, and release 1's checkPayload accepts the same
// verified bytes on each system's host one version below (running 1.1.0, at the payload's own floors), as make-payload's
// self-check runs it.
describe('the gate and release 1 agree on the golden payload, over the fields the gate reads (D14)', () => {
  const GOLDEN = join(DESKTOP_ROOT, 'tests', 'fixtures', 'release-tooling', 'payload-golden')
  it('the gate accepts the golden release on a drive of its files, and checkPayload accepts it one version below on every system, over the fields the gate reads', async () => {
    const payload = readFileSync(join(GOLDEN, 'expected-payload.json'))
    const signer = makeBundleSigner()
    const envelope = envelopeOf(payload, signer)
    const root = mkdtempSync(join(tmpdir(), 'hilbertraum-commercial-envelope-golden-'))
    for (const name of readdirSync(join(GOLDEN, 'artifacts'))) writeFileSync(join(root, name), readFileSync(join(GOLDEN, 'artifacts', name)))
    const launchers: Array<[string, string]> = [
      ['read-me-first.txt', 'READ ME FIRST.txt'],
      ['start-hilbertraum.cmd', 'Start HilbertRaum.cmd'],
      ['start-hilbertraum.command', 'Start HilbertRaum.command'],
      ['start-hilbertraum.sh', 'start-hilbertraum.sh']
    ]
    for (const [member, rootName] of launchers) writeFileSync(join(root, rootName), readFileSync(join(GOLDEN, 'launchers', member)))
    const res = await assertCommercialDrive(root, [], null, null, null, {
      platforms: [...PLATFORMS],
      appVersion: '1.2.0',
      releaseEnvelope: assetFile('hilbertraum-release.dsse.json', envelope),
      releaseKeys: keySetOf(signer),
      kitDefinitions: DEFINITIONS
    })
    expect(res.checks.releaseEnvelopeVerified, res.problems.join('\n')).toBe(true)
    expect(res.checks.releaseFilesMatch, res.problems.join('\n')).toBe(true)

    const verified = verifyEnvelope(envelope, keySetOf(signer).keys, '1.1.0')
    expect(verified.verified).toBe(true)
    if (!verified.verified) return
    const below = parseSemver('1.1.0')!
    const common = { runningVersion: below, driveAppVersion: null, rootApps: null, maxVersion: null, now: Date.parse('2027-03-15T09:30:00Z'), uiLanguage: 'en' }
    for (const input of [
      { ...common, os: 'win32' as const, osVersion: '10.0.19045', glibc: null },
      { ...common, os: 'darwin' as const, osVersion: '13.0', glibc: null },
      { ...common, os: 'linux' as const, osVersion: null, glibc: '2.31' }
    ]) {
      expect(checkPayload(verified, input), input.os).toMatchObject({ accepted: true, payload: { version: '1.2.0' } })
    }
  })
})


// D15 (R11): the gate tool's bundle takes in, from the app's update modules, exactly the trust core it needs and never
// the build-date step (its import.meta.glob needs the build step the tools config does not run), the update service or
// its main-process wiring. A static walk of the tool's imports (relative specifiers, `import type` left out: it is
// erased), from src/main/tools/assert-commercial-drive.ts.
describe('the gate tool imports, of the update modules, exactly the trust core it needs (D15, R11)', () => {
  const SRC = join(DESKTOP_ROOT, 'src')
  const IMPORT = /^import\s+(type\s+)?(?:[\w*{}\s,]+?\s+from\s+)?['"]([^'"]+)['"]/gm
  const REEXPORT = /^export\s+(type\s+)?(?:\*|\{[\w\s,]*\})\s+from\s+['"]([^'"]+)['"]/gm
  function resolveImport(from: string, specifier: string): string | null {
    if (!specifier.startsWith('.')) return null
    const base = resolve(dirname(from), specifier)
    for (const candidate of [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts')]) {
      if (existsSync(candidate) && !statSync(candidate).isDirectory()) return candidate
    }
    throw new Error(`${relative(SRC, from)}: ${specifier} resolves to no file`)
  }
  function reachable(entry: string): Set<string> {
    const seen = new Set<string>([entry])
    const queue = [entry]
    while (queue.length > 0) {
      const file = queue.shift()!
      if (!file.endsWith('.ts') && !file.endsWith('.tsx')) continue
      const text = readFileSync(file, 'utf8')
      for (const m of [...text.matchAll(IMPORT), ...text.matchAll(REEXPORT)]) {
        if (m[1] !== undefined) continue
        const target = resolveImport(file, m[2]!)
        if (target !== null && !seen.has(target)) {
          seen.add(target)
          queue.push(target)
        }
      }
    }
    return seen
  }

  it('the static imports reachable from the tool under services/updates/ are the list, none of build-date, service or update-service-deps', () => {
    const files = [...reachable(join(SRC, 'main', 'tools', 'assert-commercial-drive.ts'))].map((f) => relative(SRC, f).split(sep).join('/'))
    expect(files.length).toBeGreaterThan(10)
    expect(files.filter((f) => f.startsWith('main/services/updates/')).sort()).toEqual(
      ['authenticode.ts', 'drive-release.ts', 'envelope.ts', 'keys.json', 'keys.ts', 'kit-support.ts', 'member-name.ts', 'payload.ts', 'version.ts'].map(
        (f) => `main/services/updates/${f}`
      )
    )
    for (const never of ['main/services/updates/build-date.ts', 'main/services/updates/service.ts', 'main/update-service-deps.ts', 'main/index.ts']) {
      expect(files).not.toContain(never)
    }
  })
})

// D15: the built tool (out/tools, `npm run build`): the key set's marker exactly once (the release guard reads out/main
// only, CF-48 (1)), no build-date reader, nothing of the app's main process, no electron import.
const BUILT_TOOL = join(DESKTOP_ROOT, 'out', 'tools', 'assert-commercial-drive.mjs')
const toolBuilt = existsSync(BUILT_TOOL)
describe('the built gate tool (out/tools; D15)', () => {
  it.skipIf(!toolBuilt)('carries the key set once, no build-date reader, no requestSingleInstanceLock and no electron import', () => {
    const text = readFileSync(BUILT_TOOL, 'utf8')
    expect(text.split('hilbertraum-key-set-1:').length - 1).toBe(1)
    expect(text).not.toContain('embeddedBuildDate')
    expect(text).not.toContain('build-date.json')
    expect(text).not.toContain('requestSingleInstanceLock')
    expect(text).not.toMatch(/^import\s[^;]*['"]electron['"]/m)
    expect(text).not.toMatch(/\bimport\(\s*['"]electron['"]\s*\)|\brequire\(\s*['"]electron['"]\s*\)/)
    // The definitions are taken in at build time: no glob call is left for run time.
    expect(text).not.toMatch(/import\.meta\.glob|\.glob\(/)
  })

  // D8: what the built tool carries is the checkout's own pair. A drive holding exactly these two files passes the check;
  // either one changed by a byte fails it. (Every other check may fail on this bare drive: only this one is read.)
  it.skipIf(!toolBuilt)("carries the checkout's runtime-sources.yaml and DRIVE-NOTICES.md, byte for byte", () => {
    const REPO = join(DESKTOP_ROOT, '..', '..')
    const verdict = (edit?: (root: string) => void): Record<string, boolean> => {
      const root = mkdtempSync(join(tmpdir(), 'hilbertraum-commercial-envelope-defs-'))
      mkdirSync(join(root, 'model-manifests'))
      writeFileSync(join(root, 'model-manifests', 'runtime-sources.yaml'), readFileSync(join(REPO, 'model-manifests', 'runtime-sources.yaml')))
      writeFileSync(join(root, 'DRIVE-NOTICES.md'), readFileSync(join(REPO, 'DRIVE-NOTICES.md')))
      edit?.(root)
      const r = spawnSync(process.execPath, [BUILT_TOOL, '--target', root, '--platforms', 'win-x64', '--app-version', '0.0.1', '--json'], { encoding: 'utf8' })
      expect(r.status, `${r.stdout}${r.stderr}`).toBe(1)
      return (JSON.parse(r.stdout) as { checks: Record<string, boolean> }).checks
    }
    expect(verdict().kitDefinitionsMatch).toBe(true)
    expect(verdict((root) => writeFileSync(join(root, 'DRIVE-NOTICES.md'), Buffer.concat([readFileSync(join(root, 'DRIVE-NOTICES.md')), Buffer.from(' ')]))).kitDefinitionsMatch).toBe(false)
  })

  // T8.9 (W-33's M2 half; §9.5): what the built tool carries besides the definitions is its checkout's own. A drive holding
  // a copy of the checkout's model-manifests/ and app-skills/, path for path and byte for byte, passes both checks (the
  // gate holds the drive to the carried set by path and bytes, both ways), so the carried set is the checkout's; one byte
  // changed, a file added or a file taken away fails each. The version it carries is apps/desktop/package.json's:
  // --app-version that version passes gateToolVersionMatch, another fails it. (Every other check may fail on this drive.)
  it.skipIf(!toolBuilt)("carries the checkout's model-manifests/ and app-skills/ by path and bytes, and apps/desktop/package.json's version", () => {
    const REPO = join(DESKTOP_ROOT, '..', '..')
    const packageVersion = (JSON.parse(readFileSync(join(DESKTOP_ROOT, 'package.json'), 'utf8')) as { version: string }).version
    /** Every file under `dir`, drive-relative with `/`, sorted. */
    const filesUnder = (dir: string, rel = ''): string[] =>
      readdirSync(join(dir, ...rel.split('/').filter(Boolean)), { withFileTypes: true })
        .flatMap((e) => (e.isDirectory() ? filesUnder(dir, `${rel}${e.name}/`) : [`${rel}${e.name}`]))
        .sort()
    const verdict = (edit?: (root: string) => void, appVersion = packageVersion): Record<string, boolean> => {
      const root = mkdtempSync(join(tmpdir(), 'hilbertraum-commercial-envelope-copies-'))
      for (const folder of ['model-manifests', 'app-skills']) {
        for (const rel of filesUnder(join(REPO, folder))) {
          mkdirSync(dirname(join(root, folder, ...rel.split('/'))), { recursive: true })
          writeFileSync(join(root, folder, ...rel.split('/')), readFileSync(join(REPO, folder, ...rel.split('/'))))
        }
      }
      edit?.(root)
      const r = spawnSync(process.execPath, [BUILT_TOOL, '--target', root, '--platforms', 'win-x64', '--app-version', appVersion, '--json'], {
        encoding: 'utf8',
        timeout: testBudgetMs(15_000)
      })
      expect(r.status, `${r.stdout}${r.stderr}`).toBe(1)
      return (JSON.parse(r.stdout) as { checks: Record<string, boolean> }).checks
    }
    const copied = verdict()
    expect(copied.kitManifestsMatch).toBe(true)
    expect(copied.appSkillsPresent).toBe(true)
    expect(copied.gateToolVersionMatch).toBe(true)
    expect(verdict(undefined, `${packageVersion}-other`).gateToolVersionMatch).toBe(false)
    for (const [folder, check] of [['model-manifests', 'kitManifestsMatch'], ['app-skills', 'appSkillsPresent']] as const) {
      // A file of the folder other than the definition (kitDefinitionsMatch's), and a path no checkout file has.
      const rel = filesUnder(join(REPO, folder)).find((f) => f !== 'runtime-sources.yaml')!
      const at = (root: string, path: string): string => join(root, folder, ...path.split('/'))
      expect(verdict((root) => appendFileSync(at(root, rel), ' '))[check], `${folder}/${rel} one byte longer`).toBe(false)
      expect(verdict((root) => rmSync(at(root, rel)))[check], `${folder}/${rel} taken away`).toBe(false)
      expect(verdict((root) => writeFileSync(at(root, 't8-9-added.txt'), 'x'))[check], `${folder}/t8-9-added.txt added`).toBe(false)
    }
  }, testBudgetMs(120_000))

  it('CI built the tool before the tests, so the row above ran', () => {
    if (process.env.CI) expect(toolBuilt).toBe(true)
  })
})
