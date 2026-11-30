import { describe, expect, it, vi } from 'vitest'
import { spawn, spawnSync } from 'node:child_process'
import { createCipheriv, generateKeyPairSync, pbkdf2Sync, randomBytes, scryptSync, type KeyObject } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import * as fsp from 'node:fs/promises'
import { connect, createServer, type Socket } from 'node:net'
import { join } from 'node:path'
import * as bundle from '../../src/main/services/updates/bundle'
import * as bundleCheck from '../../src/main/services/updates/bundle-check'
import * as envelope from '../../src/main/services/updates/envelope'
import * as memberName from '../../src/main/services/updates/member-name'
import * as payloadModule from '../../src/main/services/updates/payload'
import type { PayloadInput } from '../../src/main/services/updates/payload'
import { makeUstarFile, ustarMember } from '../helpers/archives'
import { tempRoot } from '../helpers/db-fixtures'
import { hangBudgetMs } from '../helpers/hang-budget'
import { filesUnder } from '../helpers/repo-files'
import { makeBundleSigner, RELEASE_PAYLOAD_TYPE } from '../helpers/update-bundles'
import { keySet, MARKER, semver } from '../helpers/update-inputs'
import {
  CF52_DUTIES,
  cf52Payloads,
  core,
  describeTools,
  duties,
  emptyGitConfig,
  encryptedPem,
  gitEnv,
  GOLDEN,
  goldenBytes,
  goldenEdited,
  goldenInputs,
  goldenPayload,
  handEnvelope,
  KEYS_JSON_PATH,
  keysJsonText,
  LAUNCHERS,
  OUTSIDE_KEY,
  PASSPHRASE,
  PAYLOAD_DUTY_TABLE,
  payloadWith,
  refused,
  RELEASE,
  runSigner,
  runTool,
  scenario,
  signTool,
  SYSTEMS,
  tagKeys,
  TEST_KEYS,
  withKey,
  written,
  type KeyFile,
  type Scenario,
  type ScenarioOptions,
  type SignatureEntry,
  type SignIo,
  type SignOptions,
  type SignRun,
  type TerminalSession
} from '../helpers/release-tooling-scenarios'

// ---- the signer (T5.2; record §2.3 "Writers", §2.7, §2.8, §9.3 step 2; plan Δ-79 rows 10, 11, 21, 24, 28) ------------
//
// scripts/release/sign-release.mjs, the owner's offline signer: it rebuilds the payload through make-payload from the
// smoke-tested files and the tag checkout, and signs only a rebuild that equals CI's payload byte for byte. Most rows call
// its API in this process with the terminal answers handed in (the CLI reads the confirmation and the passphrase from a
// terminal only, which no child process here has); the CLI rows run it as a child process up to the confirmation. Every
// key pair is made in memory at test time; the encrypted PEM the tool reads lives in a temp folder of its own that the
// row deletes (C8); the tag checkout is a throw-away git repository whose keys.json holds the test keys' public halves
// only (never the committed keys.json). "CI's payload" is the golden (make-payload writes it from these inputs, the
// first row of release-tooling-payload.test.ts), changed where a row says so.

/** The start settings under which the signer refuses to run (T5.2 ruling F6, re-check N-4; a contributor's shell may
 *  hold one: scripts/setup-dev.ps1 sets NODE_OPTIONS=--use-system-ca). */
const SIGNER_REFUSED_ENV = ['NODE_OPTIONS', 'NODE_PATH', 'NODE_COMPILE_CACHE', 'OPENSSL_CONF', 'OPENSSL_MODULES']
/** A sign-release child's environment: gitEnv()'s without the start settings under which the signer refuses to run. */
function signerEnv(): NodeJS.ProcessEnv {
  const env = gitEnv()
  for (const name of SIGNER_REFUSED_ENV) delete env[name]
  return env
}
const SIGN_RELEASE = join(RELEASE, 'sign-release.mjs')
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
/** A refused run: the refusal matches `why`, nothing is written, and the owner was asked only `asked`. */
function expectRefused(run: SignRun, out: string, why: RegExp | string, asked = { confirm: 0, passphrase: 0 }): void {
  expect(run.result).toBeNull()
  if (typeof why === 'string') expect(run.refusal).toBe(why)
  else expect(run.refusal ?? '(signed)').toMatch(why)
  expect(existsSync(out)).toBe(false)
  expect(run.asked).toEqual(asked)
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

/** A local socket's end marked as a terminal, its raw-mode changes kept (TERMINAL_HARNESS does the same to a pipe). */
type SocketTerminal = Socket & { readonly isTTY: true; readonly rawModes: boolean[]; setRawMode(on: boolean): Socket }
/**
 * A real stream in this process (T5.2 re-check 2, m-1): the two ends of a local socket, a named pipe on Windows and a Unix
 * socket in a temp folder elsewhere (no network). What `writer` writes reaches `terminal` as a terminal's keys reach the
 * program: only when the event loop looks for input, never while code runs. `close()` ends both and the server.
 */
async function socketTerminal(): Promise<{ terminal: SocketTerminal; writer: Socket; close(): Promise<void> }> {
  const name = `hilbertraum-release-tooling-${randomBytes(6).toString('hex')}`
  const path = process.platform === 'win32' ? `\\\\.\\pipe\\${name}` : join(tempRoot('rt-stream'), 's')
  const server = createServer()
  const accepted = new Promise<Socket>((resolve) => server.once('connection', resolve))
  await new Promise<void>((resolve, reject) => server.once('error', reject).listen(path, resolve))
  const reader = connect(path)
  await new Promise<void>((resolve, reject) => reader.once('error', reject).once('connect', () => resolve()))
  const writer = await accepted
  const rawModes: boolean[] = []
  const setRawMode = (on: boolean): Socket => {
    rawModes.push(on)
    return reader
  }
  const terminal = Object.assign(reader, { isTTY: true as const, rawModes, setRawMode })
  return {
    terminal,
    writer,
    close: async () => {
      reader.destroy()
      writer.destroy()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  }
}
/**
 * Longer than the reader's quiet time (TERMINAL_QUIET_MS, 100 ms) on any timer's granularity: the stall of a process that
 * is not run for that long (suspended, stopped, a starved computer; T5.2 re-check 2, m-1, measured 110 to 300 ms).
 */
const STALL_MS = 250
/** The program does not run for `ms`: a synchronous wait, so its event loop cannot turn (no timer, no look for input). */
const stall = (ms: number): void => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)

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
 * once the confirmation prompt is on its standard error, and `atPassphrase`, when given, once the passphrase prompt is.
 * A child that does not end is killed (rawModes null).
 */
async function runAtTerminal(argv: string[], atStart: string, atPrompt: string | null, atPassphrase: string | null = null): Promise<CliTerminalRun> {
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
  let askedPassphrase = false
  child.stdout.setEncoding('utf8').on('data', (chunk: string) => (stdout += chunk))
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
    stderr += chunk
    if (atPrompt !== null && !prompted && stderr.includes('sign-release: type the version')) {
      prompted = true
      child.stdin.write(atPrompt)
    }
    if (atPassphrase !== null && !askedPassphrase && stderr.includes('sign-release: the passphrase of ')) {
      askedPassphrase = true
      child.stdin.write(atPassphrase)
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

  // T5.2 re-check 2, m-2: an escape state begun before a prompt ate keys typed at it: a lone Esc pressed while the checks
  // ran dropped the version's first key (`.2.0`, not confirmed), an unfinished `ESC [` swallowed the whole version and
  // its Enter (the prompt seemed dead). The state starts afresh where a prompt is armed. Its cost (re-check 2): the tail of
  // a sequence begun before the prompt is text at it; a terminal sends a sequence in one write (re-check N-7's row, the
  // third, expected the tail dropped).
  it.each([
    ['a lone ESC typed ahead (an Esc pressed while the checks ran): the version typed at the prompt is read whole', '\u{1b}', '1.2.0\r', '1.2.0'],
    ['an unfinished ESC [ typed ahead: the version and its Enter typed at the prompt are read, not swallowed', '\u{1b}[', '1.2.0\r', '1.2.0'],
    ['an arrow key’s ESC [ typed ahead and its tail D typed at the prompt: the tail is text there', '\u{1b}[', 'D1.2.0\r', 'D1.2.0']
  ])('carries no escape sequence begun before a prompt into it: %s (T5.2 re-check N-7, re-check 2, m-2; T5.8)', async (_label, ahead, atPrompt, typed) => {
    const terminal = new FakeTerminal()
    const shown = screen()
    const session = signTool.openTerminal(terminal, shown)
    terminal.emit('data', Buffer.from(ahead, 'utf8'))
    const read = session.read('Type: ', { echo: true, what: 'the confirmation' })
    await shown.shows('Type: ')
    terminal.emit('data', Buffer.from(atPrompt, 'utf8'))
    // The chunk ends the line, or nothing does (a swallowed Enter leaves the read waiting): the outcome on the next turn.
    const outcome = await Promise.race([read.then((bytes) => bytes.toString('utf8')), new Promise<string>((resolve) => setImmediate(() => resolve('(the read still waits)')))])
    expect(outcome).toBe(typed)
    expect(shown.text()).toBe(`Type: ${typed}\n`)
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

  // T5.2 re-check 2, m-1: the drain trusted a timer the event loop runs before it looks for input. When the program did
  // not run for the quiet time or longer once a read had begun, the timer came due with no chunk counted, the prompt was
  // printed and armed, and the text that had waited in the stream since before was delivered next and taken. Over a real
  // stream (an emitter hands its chunks over inside the row, so it cannot show the loop's order).
  it.each([
    ['in the stream before the read began', 'before'],
    // A terminal can hand keys over a moment after the program runs again (Windows' console and pipes deliver them through
    // a thread: in re-check 2's runs over a pipe, the verdict taken one setImmediate later still took the text in 5 of 9
    // stalled runs); here they reach the stream on the loop's first turn after the stall, before a quiet time was listened through.
    ['reaching the stream as the loop turns again, before the drain has listened for a quiet time', 'resume']
  ] as const)('takes no text typed before a prompt when the program stalls longer than the quiet time straight after a read begins: the text %s (T5.2 re-check 2, m-1; T5.8)', async (_label, when) => {
    const { terminal, writer, close } = await socketTerminal()
    try {
      const shown = screen()
      const session = signTool.openTerminal(terminal, shown)
      await new Promise((resolve) => setImmediate(resolve)) // the stream is read from: its resume takes a loop turn
      if (when === 'before') writer.write('1.2.0\r')
      const read = session.read('Type: ', { echo: true, what: 'the confirmation' })
      stall(STALL_MS)
      if (when === 'resume') setImmediate(() => writer.write('1.2.0\r'))
      await shown.shows('Type: ')
      setImmediate(() => writer.write('1.2.1\r')) // typed at the prompt on a later turn, as a person types after seeing it
      expect((await read).toString('utf8')).toBe('1.2.1')
      expect(shown.text()).toBe('Type: 1.2.1\n')
      session.close()
      expect(terminal.rawModes).toEqual([true, false])
    } finally {
      await close()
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

  const cliArgs = (s: SignScenario, key: KeyFile): string[] => ['--checkout', s.checkout, '--artifacts', s.artifacts, '--apply', s.apply, '--inputs', s.inputs, '--payload', s.ci, '--key', key.path, '--out', s.envelope]

  // T5.2 re-check 2, "the CLI rows": a signature after text typed ahead, in the program itself (probe run 3).
  it('the CLI at a terminal: text typed ahead at its start is not taken, and the right answers typed at the two prompts sign: the envelope verifies under the key made at run time (T5.2 re-check 2; T5.8)', async () => {
    const s = withCi(shared(), goldenBytes())
    await withKey(encryptedPem(TEST_KEYS[0].privateKey), async (key) => {
      // Typed ahead: a wrong version and a wrong passphrase, each of which, taken, would refuse (exit 1).
      const r = await runAtTerminal(cliArgs(s, key), '1.2.1\rnot the passphrase\r', '1.2.0\r', `${PASSPHRASE}\r`)
      expect(r.status, `${r.stdout}\n${r.stderr}`).toBe(0)
      // The whole screen: the two prompts and the version typed at the first; nothing typed ahead is echoed.
      expect(r.stderr).toBe(`sign-release: type the version 1.2.0 to sign it: 1.2.0\nsign-release: the passphrase of ${key.path}: \n`)
      expect(r.rawModes).toEqual([true, false])
      expect(r.stdout).toContain(`sign-release: wrote ${s.envelope}: `)
      for (const text of [PASSPHRASE, 'not the passphrase']) expect(r.stdout).not.toContain(text)
      // Its one signature verifies under the run-time key alone, and under no other of the tag's keys.
      const bytes = readFileSync(s.envelope)
      const own = envelope.verifyEnvelope(bytes, keySet([TEST_KEYS[0].spki.toString('base64')]), '1.0.0')
      expect(own.verified).toBe(true)
      if (own.verified) expect(own.payload.equals(goldenBytes())).toBe(true)
      expect(envelope.verifyEnvelope(bytes, keySet([TEST_KEYS[1].spki.toString('base64'), TEST_KEYS[2].spki.toString('base64')]), '1.0.0')).toMatchObject({ verified: false, refusal: { code: 'UPD-UNKNOWN-SIGNER' } })
    })
  })

  // T5.2 re-check 2, m-3: the passphrase's Enter handed the line on before the Ctrl-C later in the same chunk was read, so
  // the key was decrypted and the envelope written (exit 0). A line is handed on only at its chunk's end; a Ctrl-C there wins.
  it('the CLI at a terminal: the passphrase, its Enter and a Ctrl-C in one chunk: the Ctrl-C ends it (exit 130), nothing written, the passphrase never echoed (T5.2 re-check 2, m-3; T5.8)', async () => {
    const s = withCi(shared(), goldenBytes())
    await withKey(encryptedPem(TEST_KEYS[0].privateKey), async (key) => {
      const r = await runAtTerminal(cliArgs(s, key), '', '1.2.0\r', `${PASSPHRASE}\r\u{3}`)
      expect(r.status, `${r.stdout}\n${r.stderr}`).toBe(130)
      expect(r.stderr).toBe(`sign-release: type the version 1.2.0 to sign it: 1.2.0\nsign-release: the passphrase of ${key.path}: \n${CTRL_C_LINE}\n`)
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
