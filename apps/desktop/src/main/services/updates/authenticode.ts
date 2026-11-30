// A Windows program's RFC 3161 timestamps (app-update W-33, T5.3's reader moved here by T5.10; docs/app-updates.md §9.3
// step 4 and §9.5 "The timestamp"): what the draft check (scripts/release/check-draft.mjs, through trust-core.mjs) and
// the sell gate (commercial-drive.ts) read from a program's Authenticode signature. One reader serves both tools; its
// behaviour is T5.3's, line for line, but for a PE file cut inside its optional header (P5 exit review B L-1, below).
//
// What it reads: the PE file's certificate table (the security directory), each WIN_CERTIFICATE a PKCS#7 SignedData with
// at least one signer; every signer, nested signatures included (1.3.6.1.4.1.311.2.4.1), must carry an RFC 3161 timestamp
// (1.3.6.1.4.1.311.3.3.1) whose TSTInfo's messageImprint is the hash of that signer's signature, whose signed attributes'
// messageDigest is the hash of the TSTInfo, signed by the certificate the token carries (its sid), with the timeStamping
// purpose, genTime inside that certificate's validity; a table that yields no timestamp is a fault, never "signed". A
// legacy PKCS#9 countersignature is no RFC 3161 timestamp. A file without a certificate table (unsigned, no PE file, or
// a PE file that ends before its security directory's entry, inside its optional header or its data directories: P5
// exit review B L-1) answers `signed: false`; what that means is the caller's (the draft check prints it, the sell gate
// refuses it).
//
// What it does not check: which authority issued the token (any authority's passes), its chain to a root and revocation,
// the code-signing certificate and its chain, genTime against the code-signing certificate's validity, and the
// Authenticode digest of the file (Windows checks those when it runs the file).
//
// The release tools load this file through Node's own type stripping (trust-core.mjs), so it imports only `node:crypto`
// and holds only TypeScript that stripping can erase (no `enum`, no namespace, no parameter property). Main's bundle
// never imports it (the gate tool does, built by vite.tools.config.ts).

import { constants as cryptoConstants, createHash, verify as verifySignature, X509Certificate } from 'node:crypto'

/** One RFC 3161 timestamp: its genTime (ISO 8601, UTC, to the second) and the authority's name (its CN, else its first RDN). */
export interface RfcTimestamp {
  readonly genTime: string
  readonly tsa: string
}

/**
 * The reader's answer: no certificate table (`why`: `no PE file`, `its PE optional header is cut short` or `no certificate
 * table`), the stamps, or a fault.
 */
export type AuthenticodeAnswer =
  | { readonly signed: false; readonly why: string; readonly fault?: undefined }
  | { readonly signed: true; readonly stamps: readonly RfcTimestamp[]; readonly fault?: undefined }
  | { readonly signed?: undefined; readonly fault: string }

const OID = Object.freeze({
  signedData: '2a864886f70d010702',
  rfc3161: '2b060104018237030301',
  nested: '2b060104018237020401',
  pkcs9CounterSignature: '2a864886f70d010906',
  tstInfo: '2a864886f70d0109100104',
  messageDigest: '2a864886f70d010904',
  contentType: '2a864886f70d010903',
  subjectKeyIdentifier: '551d0e'
})
const DIGESTS: Readonly<Record<string, string>> = Object.freeze({ '2b0e03021a': 'sha1', '608648016503040201': 'sha256', '608648016503040202': 'sha384', '608648016503040203': 'sha512' })
const SIGNATURE_ALGORITHMS: Readonly<Record<string, { readonly kind: 'rsa' | 'ecdsa'; readonly hash: string | null }>> = Object.freeze({
  '2a864886f70d010101': { kind: 'rsa', hash: null },
  '2a864886f70d010105': { kind: 'rsa', hash: 'sha1' },
  '2a864886f70d01010b': { kind: 'rsa', hash: 'sha256' },
  '2a864886f70d01010c': { kind: 'rsa', hash: 'sha384' },
  '2a864886f70d01010d': { kind: 'rsa', hash: 'sha512' },
  '2a8648ce3d040302': { kind: 'ecdsa', hash: 'sha256' },
  '2a8648ce3d040303': { kind: 'ecdsa', hash: 'sha384' },
  '2a8648ce3d040304': { kind: 'ecdsa', hash: 'sha512' }
})
const TIME_STAMPING = '1.3.6.1.5.5.7.3.8'

/** One DER element: its tag, where it starts (`at`), where its content starts and ends. */
interface Der {
  readonly tag: number
  readonly at: number
  readonly start: number
  readonly end: number
}

/** The thrown error's code, for a fault's text: never its message. */
function codeOf(err: unknown): string {
  const e = err as { code?: unknown; name?: unknown } | null | undefined
  return typeof e?.code === 'string' ? e.code : ((e?.name as string | undefined) ?? 'error')
}

class DerFault extends Error {}
const derFault = (why: string): never => {
  throw new DerFault(why)
}
/** One DER element at `at` inside `[at, end)`: `{ tag, at, start, end }` (definite lengths of at most 4 bytes). */
function der(buf: Buffer, at: number, end: number): Der {
  if (at + 2 > end) derFault('a DER element runs past its parent')
  const tag = buf[at]!
  let length = buf[at + 1]!
  let start = at + 2
  if (length & 0x80) {
    const n = length & 0x7f
    if (n === 0 || n > 4 || start + n > end) derFault('a DER length does not read')
    length = 0
    for (let i = 0; i < n; i++) length = length * 256 + buf[start + i]!
    start += n
  }
  if (start + length > end) derFault('a DER element runs past its parent')
  return { tag, at, start, end: start + length }
}
function kids(buf: Buffer, el: Der): Der[] {
  const out: Der[] = []
  for (let p = el.start; p < el.end; ) {
    const c = der(buf, p, el.end)
    out.push(c)
    p = c.end
  }
  return out
}
const hexOf = (buf: Buffer, el: Der): string => buf.toString('hex', el.start, el.end)
function expectTag(el: Der | undefined, tag: number, what: string): Der {
  if (el?.tag !== tag) derFault(`${what} is not where the structure has it`)
  return el!
}

/** The SignedData of a ContentInfo element (OID signedData, [0] EXPLICIT SignedData). */
function signedDataOf(buf: Buffer, contentInfo: Der): { encap: Der; certificates: Der | null; signers: Der[] } {
  const [type, wrapped] = kids(buf, expectTag(contentInfo, 0x30, 'a ContentInfo'))
  if (hexOf(buf, expectTag(type, 0x06, "a ContentInfo's type")) !== OID.signedData) derFault('a ContentInfo is no SignedData')
  const [sd] = kids(buf, expectTag(wrapped, 0xa0, "a ContentInfo's content"))
  const parts = kids(buf, expectTag(sd, 0x30, 'a SignedData'))
  const signerInfos = expectTag(parts[parts.length - 1], 0x31, "a SignedData's signer infos")
  return { encap: expectTag(parts[2], 0x30, "a SignedData's content"), certificates: parts.find((p) => p.tag === 0xa0) ?? null, signers: kids(buf, signerInfos) }
}

/** A SignerInfo's parts: sid, digest algorithm, signed and unsigned attributes, signature algorithm, signature. */
function signerParts(buf: Buffer, signer: Der): { sid: Der; digestAlgorithm: Der; signedAttrs: Der | null; signatureAlgorithm: Der; signature: Der; unsignedAttrs: Der | null } {
  const p = kids(buf, expectTag(signer, 0x30, 'a SignerInfo'))
  let i = 1
  const sid = p[i++]!
  const digestAlgorithm = p[i++]!
  const signedAttrs = p[i]?.tag === 0xa0 ? p[i++]! : null
  const signatureAlgorithm = expectTag(p[i++], 0x30, "a SignerInfo's signature algorithm")
  const signature = expectTag(p[i++], 0x04, "a SignerInfo's signature")
  const unsignedAttrs = p[i]?.tag === 0xa1 ? p[i]! : null
  return { sid, digestAlgorithm, signedAttrs, signatureAlgorithm, signature, unsignedAttrs }
}
/** An attribute list's `{ type (hex), values: [element] }`. */
function attributes(buf: Buffer, el: Der): Array<{ type: string; values: Der[] }> {
  return kids(buf, el).map((attr) => {
    const [type, values] = kids(buf, expectTag(attr, 0x30, 'an attribute'))
    return { type: hexOf(buf, expectTag(type, 0x06, "an attribute's type")), values: kids(buf, expectTag(values, 0x31, "an attribute's values")) }
  })
}
const algorithmOf = (buf: Buffer, el: Der): string => hexOf(buf, expectTag(kids(buf, expectTag(el, 0x30, 'an algorithm'))[0], 0x06, "an algorithm's identifier"))

/** A certificate's serial number and issuer bytes, and its subject key identifier (or null), from its DER. */
function certificateIds(buf: Buffer, cert: Der): { serial: Buffer; issuer: Buffer; ski: Buffer | null } {
  const [tbs] = kids(buf, cert)
  const t = kids(buf, expectTag(tbs, 0x30, 'a TBSCertificate'))
  const i = t[0]!.tag === 0xa0 ? 1 : 0
  const serial = buf.subarray(t[i]!.start, t[i]!.end)
  const issuer = buf.subarray(t[i + 2]!.at, t[i + 2]!.end)
  let ski: Buffer | null = null
  const extensions = t.find((e) => e.tag === 0xa3)
  if (extensions) {
    for (const ext of kids(buf, kids(buf, extensions)[0]!)) {
      const e = kids(buf, ext)
      if (hexOf(buf, e[0]!) === OID.subjectKeyIdentifier) {
        const inner = der(buf, e[e.length - 1]!.start, e[e.length - 1]!.end)
        ski = buf.subarray(inner.start, inner.end)
      }
    }
  }
  return { serial, issuer, ski }
}

/** A GeneralizedTime's instant (UTC, `YYYYMMDDHHMMSS[.f]Z`). */
function generalizedTime(text: string): Date {
  const m = /^([0-9]{4})([0-9]{2})([0-9]{2})([0-9]{2})([0-9]{2})([0-9]{2})(?:\.[0-9]+)?Z$/.exec(text)
  if (m === null) derFault('genTime is no GeneralizedTime in UTC')
  return new Date(Date.UTC(Number(m![1]), Number(m![2]) - 1, Number(m![3]), Number(m![4]), Number(m![5]), Number(m![6])))
}

/** One RFC 3161 token (a ContentInfo element) checked against the signature value it countersigns: `{ genTime, tsa }`. */
function checkTimestampToken(buf: Buffer, token: Der, countersigned: Buffer): RfcTimestamp {
  const sd = signedDataOf(buf, token)
  const [eContentType, wrapped] = kids(buf, sd.encap)
  if (hexOf(buf, expectTag(eContentType, 0x06, "the token's content type")) !== OID.tstInfo) derFault("the token's content is no TSTInfo")
  const [octets] = kids(buf, expectTag(wrapped, 0xa0, "the token's content"))
  expectTag(octets, 0x04, "the token's TSTInfo")
  const tstInfoBytes = buf.subarray(octets!.start, octets!.end)
  const tst = kids(buf, expectTag(der(buf, octets!.start, octets!.end), 0x30, 'the TSTInfo'))
  const [imprintAlgorithm, hashed] = kids(buf, expectTag(tst[2], 0x30, "the TSTInfo's messageImprint"))
  const imprintHash = DIGESTS[algorithmOf(buf, imprintAlgorithm!)]
  if (imprintHash === undefined) derFault("the messageImprint's hash is none this check reads")
  if (!createHash(imprintHash!).update(countersigned).digest().equals(buf.subarray(expectTag(hashed, 0x04, 'the messageImprint').start, hashed!.end))) {
    derFault('its messageImprint is not the hash of the signature it countersigns')
  }
  const genTime = generalizedTime(buf.toString('latin1', expectTag(tst[4], 0x18, "the TSTInfo's genTime").start, tst[4]!.end))
  if (sd.signers.length === 0) derFault('the token has no signer')
  const s = signerParts(buf, sd.signers[0]!)
  const digest = DIGESTS[algorithmOf(buf, s.digestAlgorithm)]
  if (digest === undefined) derFault("the token signer's digest is none this check reads")
  if (s.signedAttrs === null) derFault('the token signer has no signed attributes')
  const signedAttrs = s.signedAttrs!
  const attrs = attributes(buf, signedAttrs)
  const type = attrs.find((a) => a.type === OID.contentType)
  if (type === undefined || hexOf(buf, type.values[0]!) !== OID.tstInfo) derFault("the token's signed content type is no TSTInfo")
  const md = attrs.find((a) => a.type === OID.messageDigest)
  if (md === undefined || !createHash(digest!).update(tstInfoBytes).digest().equals(buf.subarray(md.values[0]!.start, md.values[0]!.end))) derFault("the token's messageDigest is not the hash of its TSTInfo")
  // The signer's certificate among the token's (its sid: issuer and serial number, or [0] subject key identifier).
  if (sd.certificates === null) derFault('the token carries no certificate')
  let cert: X509Certificate | null = null
  for (const c of kids(buf, sd.certificates!)) {
    if (c.tag !== 0x30) continue
    const ids = certificateIds(buf, c)
    const match =
      s.sid.tag === 0x30
        ? (() => {
            const [issuer, serial] = kids(buf, s.sid)
            return ids.issuer.equals(buf.subarray(issuer!.at, issuer!.end)) && ids.serial.equals(buf.subarray(serial!.start, serial!.end))
          })()
        : s.sid.tag === 0x80 && ids.ski !== null && ids.ski.equals(buf.subarray(s.sid.start, s.sid.end))
    if (match) cert = new X509Certificate(buf.subarray(c.at, c.end))
  }
  if (cert === null) derFault("the token does not carry its signer's certificate")
  const signer = cert!
  const algorithm = SIGNATURE_ALGORITHMS[algorithmOf(buf, s.signatureAlgorithm)]
  if (algorithm === undefined) derFault("the token's signature algorithm is none this check reads")
  const signedBytes = Buffer.concat([Buffer.from([0x31]), buf.subarray(signedAttrs.at + 1, signedAttrs.end)])
  const key = algorithm!.kind === 'rsa' ? { key: signer.publicKey, padding: cryptoConstants.RSA_PKCS1_PADDING } : signer.publicKey
  let good = false
  try {
    good = verifySignature(algorithm!.hash ?? digest!, signedBytes, key, buf.subarray(s.signature.start, s.signature.end))
  } catch {
    good = false
  }
  if (!good) derFault("the token's signature does not verify under its signer's certificate")
  const purposes: readonly string[] = signer.keyUsage ?? []
  if (!purposes.includes(TIME_STAMPING)) derFault("the token's certificate has no timeStamping purpose")
  if (genTime < new Date(signer.validFrom) || genTime > new Date(signer.validTo)) derFault("its genTime is outside the token certificate's validity")
  return { genTime: genTime.toISOString().replace('.000Z', 'Z'), tsa: signer.subject.split('\n').find((l) => l.startsWith('CN=')) ?? signer.subject.split('\n')[0]! }
}

/** Every signer of a SignedData (nested signatures included) and its RFC 3161 tokens' answers. */
function timestampsOfSignedData(buf: Buffer, contentInfo: Der, depth = 0): RfcTimestamp[] {
  if (depth > 4) derFault('the signatures nest too deep')
  const out: RfcTimestamp[] = []
  const { signers } = signedDataOf(buf, contentInfo)
  if (signers.length === 0) derFault('a signature block has no signer')
  for (const signer of signers) {
    const s = signerParts(buf, signer)
    const attrs = s.unsignedAttrs === null ? [] : attributes(buf, s.unsignedAttrs)
    const tokens = attrs.filter((a) => a.type === OID.rfc3161).flatMap((a) => a.values)
    if (tokens.length === 0) {
      derFault(attrs.some((a) => a.type === OID.pkcs9CounterSignature) ? 'a signature carries a legacy countersignature, no RFC 3161 timestamp' : 'a signature carries no RFC 3161 timestamp')
    }
    const countersigned = buf.subarray(s.signature.start, s.signature.end)
    out.push(...tokens.map((t) => checkTimestampToken(buf, t, countersigned)))
    for (const nested of attrs.filter((a) => a.type === OID.nested).flatMap((a) => a.values)) out.push(...timestampsOfSignedData(buf, nested, depth + 1))
  }
  return out
}

/**
 * A Windows program's RFC 3161 timestamps (the rules in this file's header): `{ signed: false, why }` for a file without
 * a certificate table, `{ signed: true, stamps: [{ genTime, tsa }] }` (never empty), or `{ fault }` naming what does not
 * hold. Every fault is fixed text, or an error's code (never its message). Never throws.
 */
export function authenticodeTimestamps(file: Uint8Array): AuthenticodeAnswer {
  const b = Buffer.from(file)
  if (b.length < 0x40 || b.toString('latin1', 0, 2) !== 'MZ') return { signed: false, why: 'no PE file' }
  const pe = b.readUInt32LE(0x3c)
  if (pe + 24 > b.length || b.toString('latin1', pe, pe + 4) !== 'PE\u{0}\u{0}') return { signed: false, why: 'no PE file' }
  const optional = pe + 24
  // A file that ends inside its optional header (before the data directories' count) holds no certificate table: it
  // answers as one without, never a throw (P5 exit review B L-1; _Was:_ a fault for a cut before the magic, and an
  // ERR_OUT_OF_RANGE throw for a cut between the magic and the count). A cut inside the directories reads so below.
  if (optional + 2 > b.length) return { signed: false, why: 'its PE optional header is cut short' }
  const magic = b.readUInt16LE(optional)
  const directories = optional + (magic === 0x20b ? 112 : magic === 0x10b ? 96 : NaN)
  if (Number.isNaN(directories)) return { fault: 'its PE optional header has no known magic' }
  if (directories > b.length) return { signed: false, why: 'its PE optional header is cut short' }
  const count = b.readUInt32LE(directories - 4)
  if (count < 5 || directories + 40 > b.length) return { signed: false, why: 'no certificate table' }
  const offset = b.readUInt32LE(directories + 32)
  const size = b.readUInt32LE(directories + 36)
  if (offset === 0 && size === 0) return { signed: false, why: 'no certificate table' }
  if (offset + size > b.length || size < 8) return { fault: 'its certificate table runs past the file' }
  const stamps: RfcTimestamp[] = []
  try {
    for (let at = offset; at < offset + size; ) {
      const length = b.readUInt32LE(at)
      if (length < 8 || at + length > offset + size) return { fault: 'a WIN_CERTIFICATE entry runs past the table' }
      if (b.readUInt16LE(at + 4) !== 0x0200 || b.readUInt16LE(at + 6) !== 0x0002) return { fault: 'a WIN_CERTIFICATE entry is no PKCS#7 SignedData (revision 2.0, type 2)' }
      stamps.push(...timestampsOfSignedData(b, der(b, at + 8, at + length)))
      at += Math.ceil(length / 8) * 8
    }
  } catch (err) {
    if (err instanceof DerFault) return { fault: err.message }
    return { fault: `its signature does not read (${codeOf(err)})` }
  }
  if (stamps.length === 0) return { fault: 'its certificate table carries no RFC 3161 timestamp' }
  return { signed: true, stamps }
}
