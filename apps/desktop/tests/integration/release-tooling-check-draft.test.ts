import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import * as envelope from '../../src/main/services/updates/envelope'
import * as payloadModule from '../../src/main/services/updates/payload'
import { REGISTRATION_ADDRESS, SUPPORT_CONTACT, UPDATE_ADDRESS } from '../../src/shared/update-address'
import { makeUstarFile, ustarMember } from '../helpers/archives'
import { tempRoot } from '../helpers/db-fixtures'
import { hangBudgetMs, testBudgetMs } from '../helpers/hang-budget'
import { REPO_ROOT } from '../helpers/repo-files'
import { makeBundleSigner } from '../helpers/update-bundles'
import { semver } from '../helpers/update-inputs'
import {
  applyCmd,
  applySh,
  approved,
  assetOf,
  bytesOf,
  CD_FIXTURES,
  cdWorld,
  CF52_DUTIES,
  cf52Payloads,
  checkTool,
  core,
  describeTools,
  download,
  duties,
  ENVELOPE_NAME,
  expectLine,
  GH_HOSTNAME,
  GH_REPO_ARG,
  ghApi,
  ghApiPaginated,
  ghReleaseView,
  ghRunList,
  gitEnv,
  gitIn,
  goldenPayload,
  handEnvelope,
  hex,
  INSTALL_AS,
  KEYS_JSON_PATH,
  keysJsonText,
  LATEST_DOWNLOAD,
  MIRROR,
  mirrorDownload,
  OUTSIDE_KEY,
  PAYLOAD_ASSET,
  PAYLOAD_DUTY_TABLE,
  pinsYaml,
  recorded,
  RECORDED_TAGS,
  refusedCheck,
  RELEASE,
  RELEASE1,
  REPOSITORY,
  runCheck,
  STAND_IN_HOOK,
  SUPPORTED_FILE,
  supportedEntry,
  tagPayload,
  TEST_KEYS,
  type CdOptions,
  type CdWorld,
  type GhAnswer,
  type StandInFetch,
  UPDATE_ADDRESS_FILE,
  type UpdateFileSpec,
  WALK_RUN_CAPTURE
} from '../helpers/release-tooling-scenarios'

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

const CHECK_DRAFT = join(RELEASE, 'check-draft.mjs')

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
const matching = (re: RegExp): RegExp => re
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
    // A tag from before shared/update-address.ts stays checkable (the wave review's M-1).
    expect(run.lines).toContain(`check-draft: ${UPDATE_ADDRESS_FILE} at v1.2.0: no such file, so no address to check`)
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
    expect(run.lines).toContain('check-draft:   https://hilbertraum.ai/updates/update/1.2.0')
    expect(run.lines.some((l) => l.includes('still the placeholder'))).toBe(false)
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

// The wave review's M-1 (record §3.3; O4, O15): the app names these three addresses, and a build tagged with one still on
// the reserved `.invalid` domain would send its owner nowhere, for as long as that build is used. Each row's module is
// the committed one with the row's values typed into its constants, so the tool is held to the form the file really has.
const ADDRESSES: Record<'UPDATE_ADDRESS' | 'REGISTRATION_ADDRESS' | 'SUPPORT_CONTACT', string> = { UPDATE_ADDRESS, REGISTRATION_ADDRESS, SUPPORT_CONTACT }
const TYPED: typeof ADDRESSES = { UPDATE_ADDRESS: 'https://kits.example.org', REGISTRATION_ADDRESS: 'https://kits.example.org/register', SUPPORT_CONTACT: 'help@kits.example.org' }
const addressModule = (values: Partial<typeof ADDRESSES> = {}): string =>
  (Object.keys(ADDRESSES) as Array<keyof typeof ADDRESSES>).reduce(
    (text, name) => text.replace(`${name} = '${ADDRESSES[name]}'`, () => `${name} = '${values[name] ?? TYPED[name]}'`),
    readFileSync(join(REPO_ROOT, ...UPDATE_ADDRESS_FILE.split('/')), 'utf8')
  )

describeTools('check-draft pre: the owner’s addresses at the release tag (record §3.3; the wave review’s M-1)', () => {
  const placeholder = (tag: string, name: string, value: string): string =>
    `${UPDATE_ADDRESS_FILE} at ${tag}: ${name} is still the placeholder ${value}: no release of any kind ships before the owner's addresses are typed (record §3.3; O4, O15)`

  it.each<[string, CdOptions, string]>([
    ['a Kit release whose update address is', { updateAddress: addressModule({ UPDATE_ADDRESS: 'https://updates.invalid' }) }, placeholder('v1.2.0', 'UPDATE_ADDRESS', 'https://updates.invalid')],
    ['a fix release whose registration address, with a path, is', { kind: 'fix', version: '1.0.1', updateAddress: addressModule({ REGISTRATION_ADDRESS: 'https://updates.invalid/register' }) }, placeholder('v1.0.1', 'REGISTRATION_ADDRESS', 'https://updates.invalid/register')],
    ['a DIY release whose support contact, an email address, is', { kind: 'diy', updateFiles: [], updateAddress: addressModule({ SUPPORT_CONTACT: 'help@updates.invalid' }) }, placeholder('v1.2.0', 'SUPPORT_CONTACT', 'help@updates.invalid')],
    ['a release tagged before the addresses were typed, which HEAD holds typed: its update address is', { updateAddress: addressModule({ UPDATE_ADDRESS: 'https://updates.invalid' }), headUpdateAddress: addressModule() }, placeholder('v1.2.0', 'UPDATE_ADDRESS', 'https://updates.invalid')],
    [
      'a release whose module holds a fourth address, of a name the tool does not know, that is',
      { updateAddress: `${addressModule()}export const FEEDBACK_ADDRESS = 'mailto:help@updates.invalid'\n` },
      `${UPDATE_ADDRESS_FILE} at v1.2.0: a placeholder still stands in the line export const FEEDBACK_ADDRESS = 'mailto:help@updates.invalid': no release of any kind ships before the owner's addresses are typed (record §3.3; O4, O15)`
    ]
  ])('refuses %s on the reserved .invalid domain', async (_name, options, why) => {
    await refusedCheck(cdWorld('address', options), why)
  })

  it('refuses a dry run whose update address is on the reserved .invalid domain: the throw-away key passes no address by', async () => {
    const throwaway = makeBundleSigner()
    const w = cdWorld('address-dry-run', { tag: 'dryrun-1.2.0', signers: [throwaway], walk: 'missing', updateAddress: addressModule({ UPDATE_ADDRESS: 'https://updates.invalid' }) })
    const keys = join(w.root, 'throwaway-keys.json')
    writeFileSync(keys, keysJsonText([throwaway.spki]))
    await refusedCheck(w, placeholder('dryrun-1.2.0', 'UPDATE_ADDRESS', 'https://updates.invalid'), { throwawayKeys: keys, walkWaiver: 'a dry run' })
  })

  it.each<[string, CdOptions, string]>([
    [
      'it cannot read a constant of',
      { updateAddress: addressModule().replace('export const SUPPORT_CONTACT = ', 'export const SUPPORT_CONTACT =\n  ') },
      "SUPPORT_CONTACT cannot be read (the tool reads one line: export const SUPPORT_CONTACT = '<address>')"
    ],
    [
      'that writes a constant twice, the first time in a block comment',
      { updateAddress: `/*\nexport const SUPPORT_CONTACT = 'help@old.example.org'\n*/\n${addressModule()}` },
      'SUPPORT_CONTACT is written 2 times, and the tool cannot tell which one the app holds: write it once'
    ],
    [
      'the tagged tree holds and the clone does not (a partial clone), which HEAD holds typed',
      { updateAddress: addressModule({ UPDATE_ADDRESS: 'https://updates.invalid' }), headUpdateAddress: addressModule(), addressNotInClone: true },
      'the tag holds this file, but the checkout does not hold its content (a partial clone, or a damaged one): run the check from a full clone'
    ]
  ])('refuses an address module %s, rather than passing it by', async (_name, options, why) => {
    await refusedCheck(cdWorld('address-unread', options), `${UPDATE_ADDRESS_FILE} at v1.2.0: ${why}`)
  })

  it('approves a DIY draft whose three addresses are typed, and prints them', async () => {
    const w = cdWorld('address-typed', { kind: 'diy', updateFiles: [], updateAddress: addressModule() })
    w.releases.get(w.tag)!.assets = (w.releases.get(w.tag)!.assets as Array<Record<string, unknown>>).filter((a) => a.name !== ENVELOPE_NAME)
    const run = await approved(w)
    expect(run.lines).toContain(`check-draft: ${UPDATE_ADDRESS_FILE} at v1.2.0: UPDATE_ADDRESS https://kits.example.org, REGISTRATION_ADDRESS https://kits.example.org/register, SUPPORT_CONTACT help@kits.example.org`)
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
    // Read inside {"list": …} before the fix, this file read as the empty list (P5 exit review A L-1).
    ['members after the array (P5 exit review A L-1)', Buffer.from('[] , "x": 1\n'), /^scripts\/release\/supported-tags\.json at v1\.2\.0 is no JSON array$/],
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

// ---- the update files for the mirror only (#1078; record §9.4): GitHub's list names none, so --mirror-only names their folder

/** The full update file's name (record §9.4): the one that passes 2 GiB first. */
const FULL_FILE = 'HilbertRaum_Update_1.2.0.hrupdate'
/** One update file per system, as the draft carries them beside a full file that is for the mirror only. */
const PER_SYSTEM: readonly UpdateFileSpec[] = [
  { name: 'HilbertRaum_Update_1.2.0_windows.hrupdate', members: ['HilbertRaum-1.2.0-portable.exe', 'start-hilbertraum.cmd', 'read-me-first.txt', 'apply.cmd'] },
  { name: 'HilbertRaum_Update_1.2.0_mac.hrupdate', members: ['HilbertRaum-1.2.0-mac-arm64.app.zip', 'start-hilbertraum.command', 'read-me-first.txt', 'apply.sh'] },
  { name: 'HilbertRaum_Update_1.2.0_linux.hrupdate', members: ['HilbertRaum-1.2.0.AppImage', 'start-hilbertraum.sh', 'read-me-first.txt', 'apply.sh'] }
]
/**
 * A world whose release carries the per-system files, and a mirror-only folder holding the full file, its bytes changed by
 * `change`. (Ed25519 signs deterministically, so another world of these inputs has this one's envelope as member 0.)
 */
function mirrorOnlyWorld(stage: 'pre' | 'post', change?: UpdateFileSpec['change']): { w: CdWorld; folder: string; full: Buffer } {
  const w = cdWorld('mirror-only', { stage, updateFiles: PER_SYSTEM })
  const full = readFileSync(join(cdWorld('mirror-only-full', { stage, updateFiles: [{ name: FULL_FILE, change }] }).assets, FULL_FILE))
  const folder = join(w.root, 'mirror only')
  mkdirSync(folder)
  writeFileSync(join(folder, FULL_FILE), full)
  return { w, folder, full }
}
const release1File = (w: CdWorld): Buffer => makeUstarFile({ members: [ustarMember({ name: ENVELOPE_NAME }, w.fetches.get(download(RELEASE1, ENVELOPE_NAME))!.bytes)] })

describeTools('check-draft --mirror-only: the update files at or above GitHub’s 2 GiB limit, which no release lists (#1078; record §9.4)', () => {
  it('pre: reads each file as it reads the draft’s update files, and prints its size and sha256', async () => {
    const { w, folder, full } = mirrorOnlyWorld('pre')
    const run = await approved(w, { mirrorOnly: folder })
    expect(run.lines).toContain(`check-draft: ${FULL_FILE}: for the mirror only, on no GitHub release (record §9.4): ${full.length} bytes, sha256 ${hex(full)}`)
    expectLine(run.lines, matching(/^check-draft: HilbertRaum_Update_1\.2\.0\.hrupdate: the stand-in snapshot .* checks it on win32, darwin, linux running 1\.0\.0 and stages every member; the name table of apply\.cmd and apply\.sh is the payload's install_as; /))
  })

  it('pre: refuses a file with a damaged member, which the data pass finds and which is approved unseen without the option', async () => {
    const { w, folder } = mirrorOnlyWorld('pre', (n, b) => (n === 'start-hilbertraum.sh' ? Buffer.from(b.toString('latin1').toUpperCase(), 'latin1') : b))
    await approved(w)
    await refusedCheck(w, `the update file ${FULL_FILE}'s data pass ends UPD-FILE-DAMAGED, not staged`, { mirrorOnly: folder })
  })

  it('pre: takes no mirror-only file for the draft’s own: a draft that lacks a system’s app stays refused beside a full mirror-only file', async () => {
    const { folder } = mirrorOnlyWorld('pre')
    await refusedCheck(cdWorld('mirror-only-uncarried', { updateFiles: PER_SYSTEM.slice(1) }), "no update file carries the win32 app: together the update files carry every system's (one full file does)", { mirrorOnly: folder })
  })

  const refusals: Array<[string, (folder: string, w: CdWorld, full: Buffer) => void, (folder: string, of: string) => string]> = [
    [
      'an empty folder',
      (folder) => unlinkSync(join(folder, FULL_FILE)),
      (folder) => `the mirror-only folder ${folder} is empty: it holds the update files for the mirror only (record §9.4); leave --mirror-only out when the release has none`
    ],
    [
      'a file under the name of one of the release’s assets, in another letter case',
      (folder, _w, full) => writeFileSync(join(folder, 'HilbertRaum_Update_1.2.0_MAC.hrupdate'), full),
      (_folder, of) => `the mirror-only folder holds HilbertRaum_Update_1.2.0_MAC.hrupdate, and ${of} carries the asset HilbertRaum_Update_1.2.0_mac.hrupdate: a mirror-only file is on no GitHub release (record §9.4)`
    ],
    [
      'another release’s update file (release 1’s own, under this release’s name)',
      (folder, w) => writeFileSync(join(folder, FULL_FILE), release1File(w)),
      () => `the mirror-only folder's ${FULL_FILE} is no update file of this release: its member 0 is not the release's ${ENVELOPE_NAME} byte for byte`
    ],
    ['a file that ends inside member 0', (folder, _w, full) => writeFileSync(join(folder, FULL_FILE), full.subarray(0, 600)), () => `the mirror-only folder's ${FULL_FILE} is no update file of this release: its member 0 is not the release's ${ENVELOPE_NAME} byte for byte`],
    ['a file that is no update file', (folder) => writeFileSync(join(folder, 'notes.txt'), 'a note\n'), () => 'the mirror-only folder holds notes.txt, which is no update file (*.hrupdate)'],
    [
      'an update file inside the HilbertRaum-* prefix',
      (folder, _w, full) => writeFileSync(join(folder, 'HilbertRaum-1.2.0.hrupdate'), full),
      () => 'the update file HilbertRaum-1.2.0.hrupdate is named inside the HilbertRaum-* prefix that the start files and the sell gate scan (record §4.2)'
    ]
  ]
  it.each(refusals.flatMap(([name, change, why]) => (['pre', 'post'] as const).map((stage) => ({ stage, name, change, why }))))('$stage: refuses $name', async ({ stage, change, why }) => {
    const { w, folder, full } = mirrorOnlyWorld(stage)
    change(folder, w, full)
    const run = await refusedCheck(w, why(folder, stage === 'pre' ? 'the draft' : 'the published release'), { mirrorOnly: folder })
    expect(run.hashed).toEqual([])
  })

  it('post: fetches each file from <mirror>/<tag>/<file name>, read no further than the local file’s size, and passes when it is the local file', async () => {
    const { w, folder, full } = mirrorOnlyWorld('post')
    const url = mirrorDownload(w.tag, FULL_FILE)
    w.hashes.set(url, { status: 200, size: full.length, sha256: hex(full) })
    const run = await approved(w, { mirrorOnly: folder })
    expect(run.hashed.filter((h) => h.url.endsWith(`/${FULL_FILE}`))).toEqual([{ url, maxBytes: full.length }])
    expect(run.lines.slice(-2)).toEqual([
      `check-draft: the mirror ${MIRROR}: ${FULL_FILE}, for the mirror only (record §9.4): the local file's ${full.length} bytes and sha256 ${hex(full)}`,
      'check-draft: post-publish check passed: v1.2.0 (kit)'
    ])
  })

  it('post: reads a fix release’s mirror-only file against the fix’s own envelope, not Latest’s', async () => {
    const fix: CdOptions = { stage: 'post', kind: 'fix', version: '1.0.1', laterTags: [{ tag: 'v1.1.0' }], latestTag: 'v1.1.0' }
    const w = cdWorld('mirror-only-fix', fix)
    const folder = join(w.root, 'mirror only')
    mkdirSync(folder)
    const name = 'HilbertRaum_Update_1.0.1.hrupdate'
    const full = readFileSync(join(w.assets, 'update-1.0.1.hrupdate'))
    writeFileSync(join(folder, name), full)
    w.hashes.set(mirrorDownload(w.tag, name), { status: 200, size: full.length, sha256: hex(full) })
    await approved(w, { mirrorOnly: folder })
  })

  it.each<[string, (w: CdWorld, url: string, full: Buffer) => void, (url: string, full: Buffer) => string]>([
    ['the mirror lacks (HTTP 404)', () => {}, (url) => `the mirror has no ${FULL_FILE} at ${url} (HTTP 404): the release's second home lacks it (record §9.9; O14)`],
    [
      'the mirror holds with other bytes of the same size',
      (w, url, full) => w.hashes.set(url, { status: 200, size: full.length, sha256: 'd'.repeat(64) }),
      (url, full) => `the mirror's ${FULL_FILE} at ${url} is not the mirror-only folder's file (its size or sha256 differs from the local file's ${hex(full)})`
    ]
  ])('post: refuses a file %s', async (_name, change, why) => {
    const { w, folder, full } = mirrorOnlyWorld('post')
    const url = mirrorDownload(w.tag, FULL_FILE)
    change(w, url, full)
    await refusedCheck(w, why(url, full), { mirrorOnly: folder })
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

  // The red run is gh's real answer for the first hosted walk (run 49436639116, failed; P11a T11.1 review S3-7), its
  // commit made the tag's: the refusal names no other run, so its conclusion alone refused it (a failed walk is no walk).
  it('refuses a red update-walk run (gh’s answer for the first hosted walk, which failed), and a tag whose commit on GitHub is not the checkout’s', async () => {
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

  // CF-92 (P11a T11.1): a green run counts only under the name update-walk.yml gives itself and the events it runs on, a
  // push (its trigger names walk/** only) or a dispatch (T11.15's, on master's head); update-walk-workflow.test.ts reads
  // both from check-draft.mjs. A push or dispatch run of the tag's commit ran that commit's workflow; a pull request's run
  // ran another commit's. The push row is the approved run's above. _Was:_ one row, which counted and printed a green run
  // of the workflow "something-else" from a pull_request (the name and the event were printed only, until P11a; the
  // review's P9; T5.3 review m-5).
  it('counts a green update-walk run started by a dispatch, and names its workflow and event (CF-92; T5.3 review m-5)', async () => {
    const w = cdWorld('walk-event')
    const run = recorded<Array<Record<string, unknown>>>('run-list-release-v0.1.66.json')[0]
    w.walk = (sha) => ({ status: 0, stdout: JSON.stringify([{ ...run, headSha: sha, workflowName: 'update-walk', event: 'workflow_dispatch' }]), stderr: '' })
    expectLine((await approved(w)).lines, matching(/^check-draft: update walk: run 44951740461 of update-walk\.yml \(workflow "update-walk", event "workflow_dispatch"\) on [0-9a-f]{40} is green$/))
  })

  // Review S3-7: a commit's run list may hold a green run the gate never counts (a pull request's) before the walk's own:
  // the gate must find the counted one, not take the first green. The counted run is gh's real answer for the first
  // hosted walk, made green (no green walk is recorded yet).
  it('counts the green walk run that comes after a green run it does not count, and names the one it counted (S3-7)', async () => {
    const w = cdWorld('walk-two-green')
    const run = recorded<Array<Record<string, unknown>>>('run-list-release-v0.1.66.json')[0]
    const walkRun = recorded<Array<Record<string, unknown>>>(WALK_RUN_CAPTURE)[0]
    w.walk = (sha) => ({ status: 0, stdout: JSON.stringify([{ ...run, headSha: sha, workflowName: walkRun!.workflowName, event: 'pull_request' }, { ...walkRun, headSha: sha, conclusion: 'success' }]), stderr: '' })
    expectLine((await approved(w)).lines, matching(/^check-draft: update walk: run 49436639116 of update-walk\.yml \(workflow "update-walk", event "push"\) on [0-9a-f]{40} is green$/))
  })

  it.each<[string, string, string]>([
    ['of another workflow name', 'something-else', 'push'],
    ['of a pull request', 'update-walk', 'pull_request'],
    ['of a schedule', 'update-walk', 'schedule']
  ])('refuses a green run %s on the tag’s commit, and names it (CF-92)', async (_name, workflowName, event) => {
    const w = cdWorld('walk-event-other')
    const run = recorded<Array<Record<string, unknown>>>('run-list-release-v0.1.66.json')[0]
    w.walk = (sha) => ({ status: 0, stdout: JSON.stringify([{ ...run, headSha: sha, workflowName, event }]), stderr: '' })
    await refusedCheck(
      w,
      new RegExp(
        `^no green update-walk\\.yml run on [0-9a-f]{40} of the workflow "update-walk" started by push or workflow_dispatch \\(not counted: run 44951740461, workflow "${workflowName}", event "${event}"\\): a release offered to Kits needs a green update walk on the tag's commit, or the owner's reason with --walk-waiver$`
      )
    )
  })
})

const KEYS_FILE = KEYS_JSON_PATH.join('/')
/** A real partial clone of `source`, over file://, which git filters as it filters a remote's; no network. */
function partialClone(source: string, clone: string, filter: string): void {
  gitIn(source, ['config', 'uploadpack.allowFilter', 'true'])
  gitIn(source, ['clone', '-q', `--filter=${filter}`, pathToFileURL(source).href, clone])
}
/** A whole clone of `source` that lost one file's content, `<rev>:<path>`. */
function cloneWithout(source: string, clone: string, file: string): void {
  // The source's loose objects, copied: unlinkSync throws where git had packed them, so the row never runs on a whole clone.
  gitIn(source, ['clone', '-q', '--no-hardlinks', source, clone])
  const blob = gitIn(clone, ['rev-parse', file]).trim()
  unlinkSync(join(clone, '.git', 'objects', blob.slice(0, 2), blob.slice(2)))
}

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

  // git answers "missing" for release 1's keys.json in these clones, as for a tag without one: read so, the check finds no
  // release 1 and approves the release under its own keys alone. Release 1's set is not the release's own here, whose
  // file every clone holds (HEAD's).
  const CONTENT = 'the tag holds this file, but the checkout does not hold its content (a partial clone, or a damaged one): run the check from a full clone'
  it.each<[string, (source: string, clone: string) => void, string]>([
    ['a partial clone, which lacks the files of older tags (git clone --filter=blob:none)', (source, clone) => partialClone(source, clone, 'blob:none'), `${KEYS_FILE} at ${RELEASE1}: ${CONTENT}`],
    ['a partial clone that lacks the folders of older tags too (--filter=tree:0)', (source, clone) => partialClone(source, clone, 'tree:0'), `${KEYS_FILE} at ${LOWEST_RECORDED}: the checkout does not hold the tag's file list (a partial clone, or a damaged one): run the check from a full clone`],
    ['a clone made without a filter that lost the content of release 1’s keys.json', (source, clone) => cloneWithout(source, clone, `refs/tags/${RELEASE1}:${KEYS_FILE}`), `${KEYS_FILE} at ${RELEASE1}: ${CONTENT}`]
  ])('refuses %s, never reads release 1 as a tag without a keys.json (#1076)', async (_name, makeClone, why) => {
    const w = cdWorld('tags-partial', { supported: [], release1Keys: [TEST_KEYS[0].spki] })
    const checkout = join(w.root, 'clone')
    makeClone(w.checkout, checkout)
    await refusedCheck(w, why, { checkout })
  })

  // The two files the check reads on their own at the release tag. The partial clone's own commit is a later one here, with
  // another list; the release tag's keys.json is read on its own when the tag is no v* tag (a dry run's).
  it.each<[string, CdOptions, (source: string, clone: string) => void, string]>([
    ['the supported tags’ list', { headList: [] }, (source, clone) => partialClone(source, clone, 'blob:none'), `${SUPPORTED_FILE.join('/')} at v1.2.0`],
    ['the keys.json of a tag that is no v* tag', { tag: 'dryrun-1.2.0', supported: [], release1Keys: [], ownKeys: [TEST_KEYS[0].spki] }, (source, clone) => cloneWithout(source, clone, `refs/tags/dryrun-1.2.0:${KEYS_FILE}`), `${KEYS_FILE} at dryrun-1.2.0`]
  ])('refuses a clone that lacks %s, and never says that the release tag holds none (#1076)', async (_name, options, makeClone, where) => {
    const w = cdWorld('tags-own-files', options)
    const checkout = join(w.root, 'clone')
    makeClone(w.checkout, checkout)
    await refusedCheck(w, `${where}: ${CONTENT}`, { checkout })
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
    // Latest above the fix but of its own line (a later fix of the line published as Latest by mistake), serving its own
    // genuine envelope: post holds the line rule of pre's kind check, so this is refused (P5 exit review A L-2).
    ['a later release of the fix’s own line as Latest (P5 exit review A L-2)', { stage: 'post', kind: 'fix', version: '1.0.1', laterTags: [{ tag: 'v1.0.2' }], latestTag: 'v1.0.2' }, () => {}, /^Latest is v1\.0\.2: an older line's fix release never becomes Latest; re-point Latest at the newer line's release \(record §9\.6\)$/],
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
    [['pre', '--tag', 'v1.2.0', '--kind', 'kit', '--checkout', 'c', '--assets', 'a', '--mirror-only', 'm'], true],
    [['post', '--tag', 'v1.2.0', '--kind', 'fix', '--checkout', 'c', '--assets', 'a', '--mirror', 'https://mirror.example.invalid/hilbertraum', '--mirror-only', 'm'], true],
    [['pre', '--tag', 'v1.2.0', '--kind', 'diy', '--checkout', 'c', '--mirror-only', 'm'], false],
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
