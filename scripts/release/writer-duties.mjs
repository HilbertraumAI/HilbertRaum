// The writer duties of the release payload (app-update P5, T5.1; plan Δ-79 rows 10, 11, 19, 24 (2), 28; Δ-81 R9; CF-52;
// docs/app-updates.md §2.3 "Writers: the form", §2.4 "Later writers", `engines`, `engine_min`, §5.3 "The 24-byte
// version cap"): what release 1's reader accepts but no writer may write, as pure functions that answer with a typed
// refusal (`{ duty, message }`, `duty` one of DUTIES) or null. make-payload runs them on its own inputs and on the bytes
// it is about to write, so it never writes a forbidden value; the signer (T5.2) and check-draft (T5.3) run them on a
// payload they are handed. The rules release 1 enforces are not restated here: the functions are made over the trust
// core (trust-core.mjs's `loadTrustCore`, or the same modules as a test loads them) and call its parseSemver,
// parseFloor, parseIssued, isReleaseVersion, rootArtifactOf, isMemberName, hasFoldedDuplicate, foldMemberName and the
// payload's constants. What is stated here is only what release 1 does not hold: release 1's ten summary codes (frozen
// with release 1, so never read from a later version's UI list), the floors' component counts, the nine-digit bound,
// the JSON form (no byte-order mark, strict UTF-8, no duplicate key, no lone surrogate, at most 64 levels), the members'
// root names (`install_as` a root name of 1 to 99 bytes of ASCII 0x20-0x7E without the characters, the edge spaces,
// the dots and the names record §2.4 "Later writers: `install_as` and `role`" forbids, and every root name unique after
// the A-Z fold; T5.1 review, F10; re-check, N-8), the engine fields' family keys (no two that differ only in letter
// case; re-check, N-5) and the engine fields' definition (record §2.4), whose version shapes are F-24's
// (`compareRuntimeVersions` in assets.ts, which a tool cannot load; release-tooling-payload.test.ts holds the two equal).
//
// What they do not check: the members' bytes, sizes and hashes against the files (make-payload computes them, the
// signer recomputes them, check-draft re-hashes the assets); that `engines` equals a tag's yaml (the signer's,
// sign-release.mjs, T5.2); that `engine_min` is not above the lowest of its family's pins over every release tag from
// release 1 on, nor a pair F-24 cannot order against them, and that `engines` names every family release 1 or a later
// release tag names unless the owner confirms the break (check-draft's, planned T5.3; record §2.4 `engine_min`, "Later
// writers: the engine fields"); the case-only twin of a version or `min_upgrade_from` against releases the caller does
// not name (`otherVersions`: make-payload and the signer name the checkout's release tags, check-draft the published
// releases; payloadDuties itself looks for each of the two among the other: re-check, N-7); a `version` of 25 to 64
// bytes is a warning (`versionLogWarning`), never a refusal (R9).

/** Release 1's UI language codes (`shared/i18n/languages.ts` at release 1): a `summary` key must be one of them. */
export const RELEASE1_SUMMARY_CODES = Object.freeze(['en', 'de', 'es', 'fr', 'it', 'nl', 'pl', 'tr', 'ru', 'uk'])

/** The most components a floor may have per system (record §2.4 "Later writers: floors"). */
export const FLOOR_MAX_COMPONENTS = Object.freeze({ win32: 3, darwin: 3, linux: 2 })

/** The systems release 1 reads a floor for, in release 1's order of the form check (§2.4 "A floor that breaks it"). */
const FLOOR_ORDER = Object.freeze(['linux', 'win32', 'darwin'])

/** The systems in release 1's order (§2.10's `floors`), for the payload inputs per declared system. */
const SYSTEMS = Object.freeze(['win32', 'darwin', 'linux'])

/** The most digits of a numeric version identifier (§2.4 "Later writers: `version`"). */
export const NUMBER_MAX_DIGITS = 9

/** The deepest nesting a writer writes (§2.4 "Later writers: the rest"). */
export const JSON_MAX_DEPTH = 64

/** The engine families a payload names (record §2.4 `engines`): the yaml's sidecar families, in the payload's order. */
export const ENGINE_FAMILIES = Object.freeze(['llama_cpp', 'whisper_cpp', 'kiwix_tools'])

/** An engine version's longest text (record §2.4 `engines`). */
export const ENGINE_VERSION_MAX_BYTES = 64

/** An `install_as`'s longest text (record §2.4 "Later writers: `install_as` and `role`"). */
export const INSTALL_AS_MAX_BYTES = 99

/** The characters an `install_as` may hold: ASCII 0x20 (space) to 0x7E (`~`). */
const INSTALL_AS_CHARACTERS = /^[ -~]*$/

/** The characters an `install_as` never holds, of those: `<`, `>`, `:`, `"`, `/`, `\`, `|`, `?` and `*`. */
const INSTALL_AS_RESERVED = /[<>:"\/\\|?*]/

/**
 * The Windows device names the record lists (CON, PRN, AUX, NUL, COM0-COM9, LPT0-LPT9, as the member-name rule has
 * them: `com[0-9]`, `lpt[0-9]`), alone or before a dot, spaces before the dot included (Windows drops them: `NUL .txt`
 * is NUL), compared after the A-Z fold (record §2.4 "Later writers: `install_as` and `role`"; T5.2, T5.1 fix round 2
 * Q1, Q2). A name that only begins like one (`COM10.txt`, `CON SOLE.txt`) is none.
 */
const INSTALL_AS_DEVICE_NAME = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9]) *(?:\.|$)/

/** Every refusal's `duty`, one code per rule. */
export const DUTIES = Object.freeze([
  'not-utf8',
  'byte-order-mark',
  'not-json',
  'not-an-object',
  'too-deep',
  'duplicate-key',
  'lone-surrogate',
  'fixed-value',
  'version-unreadable',
  'version-build-metadata',
  'version-long-number',
  'version-case-twin',
  'min-upgrade-from-unreadable',
  'issued-unreadable',
  'requires-not-object',
  'floor-unreadable',
  'floor-too-many-components',
  'summary-not-object',
  'summary-no-en',
  'summary-unknown-code',
  'summary-not-string',
  'summary-empty',
  'summary-too-long',
  'summary-line-break-or-control',
  'files-not-array',
  'files-too-many',
  'file-entry',
  'file-name',
  'file-size',
  'file-sha256',
  'group-null',
  'group-not-text',
  'install-as-not-text',
  'install-as-length',
  'install-as-not-ascii',
  'install-as-reserved-character',
  'install-as-edge-space',
  'install-as-dot-name',
  'install-as-trailing-dot',
  'install-as-device-name',
  'install-as-member-0',
  'file-name-duplicate',
  'root-name-duplicate',
  'engines-missing',
  'engines-not-object',
  'engines-empty',
  'engine-family-case-twin',
  'engine-family-unknown',
  'engine-version-shape',
  'engine-min-missing',
  'engine-min-keys',
  'engine-min-shape',
  'engine-min-newer'
])

/** A refusal: the duty's code and one line for the owner's terminal (it may quote the payload's own text). */
function refusal(duty, message) {
  return Object.freeze({ duty, message })
}

/** A JSON object: never an array, never null. */
function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const own = (object, key) => (Object.hasOwn(object, key) ? object[key] : undefined)

// ---- the JSON form (§2.3 "Writers: the form", §2.4 "Later writers: the rest") -----------------------------------------

class FormFault extends Error {
  constructor(duty, message) {
    super(message)
    this.duty = duty
  }
}

const NUMBER = /-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/y
const ESCAPES = Object.freeze({ '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' })

/**
 * Walks one JSON text (RFC 8259's grammar, as JSON.parse reads it) and throws FormFault at the first duplicate key (keys
 * compared after their escapes are decoded, code unit for code unit), the first string holding a lone surrogate (keys
 * included), a nesting deeper than JSON_MAX_DEPTH, or a text that is no JSON. A path names where (`/files/3/group`).
 */
function walkJson(text) {
  let i = 0
  const n = text.length
  const noJson = () => {
    throw new FormFault('not-json', `the text is no JSON (at character ${i})`)
  }
  const space = () => {
    while (i < n) {
      const c = text.charCodeAt(i)
      if (c !== 0x20 && c !== 0x09 && c !== 0x0a && c !== 0x0d) break
      i++
    }
  }
  const string = (where) => {
    i++ // the opening quote
    let out = ''
    for (;;) {
      if (i >= n) noJson()
      const c = text.charCodeAt(i)
      if (c === 0x22) break
      if (c < 0x20) noJson()
      if (c !== 0x5c) {
        out += text[i++]
        continue
      }
      const e = text[i + 1]
      if (e === 'u') {
        const hex = text.slice(i + 2, i + 6)
        if (!/^[0-9A-Fa-f]{4}$/.test(hex)) noJson()
        out += String.fromCharCode(Number.parseInt(hex, 16))
        i += 6
      } else if (e !== undefined && Object.hasOwn(ESCAPES, e)) {
        out += ESCAPES[e]
        i += 2
      } else noJson()
    }
    i++ // the closing quote
    if (!out.isWellFormed()) throw new FormFault('lone-surrogate', `a string at ${where || '/'} holds a lone surrogate`)
    return out
  }
  const value = (depth, where) => {
    space()
    const c = text[i]
    if (c === '{' || c === '[') {
      if (depth >= JSON_MAX_DEPTH) throw new FormFault('too-deep', `the text nests deeper than ${JSON_MAX_DEPTH} levels at ${where || '/'}`)
      const close = c === '{' ? '}' : ']'
      i++
      space()
      if (text[i] === close) {
        i++
        return
      }
      const keys = new Set()
      for (let index = 0; ; index++) {
        let at = `${where}/${index}`
        if (c === '{') {
          space()
          if (text[i] !== '"') noJson()
          const key = string(where)
          at = `${where}/${key}`
          if (keys.has(key)) throw new FormFault('duplicate-key', `the key ${JSON.stringify(key)} stands twice in ${where || '/'}`)
          keys.add(key)
          space()
          if (text[i] !== ':') noJson()
          i++
        }
        value(depth + 1, at)
        space()
        if (text[i] === ',') {
          i++
          continue
        }
        if (text[i] === close) {
          i++
          return
        }
        noJson()
      }
    }
    if (c === '"') {
      string(where)
      return
    }
    for (const literal of ['true', 'false', 'null']) {
      if (text.startsWith(literal, i)) {
        i += literal.length
        return
      }
    }
    NUMBER.lastIndex = i
    if (!NUMBER.test(text)) noJson()
    i = NUMBER.lastIndex
  }
  value(0, '')
  space()
  if (i !== n) noJson()
}

/**
 * A JSON file's bytes as a writer must write them (§2.3, §2.4 "Later writers: the rest"): no byte-order mark, strict
 * UTF-8 (RFC 3629), one JSON text with no duplicate key, no lone surrogate in any string and at most 64 levels, whose top
 * level is an object. `{ ok: true, value }` (JSON.parse's value), or `{ ok: false, refusal }`.
 */
export function readStrictJson(bytes) {
  const fail = (duty, message) => ({ ok: false, refusal: refusal(duty, message) })
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return fail('byte-order-mark', 'the text starts with a byte-order mark')
  let text
  try {
    text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch {
    return fail('not-utf8', 'the bytes are not UTF-8')
  }
  try {
    walkJson(text)
  } catch (err) {
    if (err instanceof FormFault) return fail(err.duty, err.message)
    throw err
  }
  const value = JSON.parse(text)
  return isObject(value) ? { ok: true, value } : fail('not-an-object', 'the top level is no JSON object')
}

// ---- the duties over the trust core --------------------------------------------------------------------------------

/** An engine version's shape (F-24's two tag shapes, each number of 1 to 9 digits) and its numbers, or null. */
function engineVersionParts(text) {
  if (typeof text !== 'string' || Buffer.byteLength(text, 'utf8') > ENGINE_VERSION_MAX_BYTES) return null
  const build = /^b([0-9]{1,9})$/.exec(text)
  if (build) return { kind: 'build', parts: [Number(build[1])] }
  const dotted = /^v?([0-9]{1,9}(?:\.[0-9]{1,9})*)$/.exec(text)
  return dotted ? { kind: 'dotted', parts: dotted[1].split('.').map(Number) } : null
}

/**
 * Two engine versions of one family in F-24's order (`compareRuntimeVersions`, assets.ts): -1, 0 or 1, missing trailing
 * parts counting 0; null when either has no shape of `engineVersionParts` or the two shapes differ.
 */
export function compareEngineVersions(a, b) {
  const x = engineVersionParts(a)
  const y = engineVersionParts(b)
  if (x === null || y === null || x.kind !== y.kind) return null
  for (let i = 0; i < Math.max(x.parts.length, y.parts.length); i++) {
    const d = (x.parts[i] ?? 0) - (y.parts[i] ?? 0)
    if (d !== 0) return d < 0 ? -1 : 1
  }
  return 0
}

/**
 * The duties, made over the trust core `core` (`{ payload, version, memberName, driveRelease, staging, … }`, as
 * trust-core.mjs's loadTrustCore gives it). Each function is pure.
 */
export function makeWriterDuties(core) {
  const { parseIssued, PAYLOAD_FORMAT, PAYLOAD_PRODUCT, RELEASE_KIND, STABLE_CHANNEL, SUMMARY_MAX_CODE_POINTS, FILES_MAX_ENTRIES, MEMBER_SIZE_MAX } = core.payload
  const { parseSemver, parseFloor } = core.version
  const { isMemberName, hasFoldedDuplicate, foldMemberName, ENVELOPE_MEMBER_NAME } = core.memberName
  const { isReleaseVersion, rootArtifactOf } = core.driveRelease
  const { logVersion } = core.staging

  /**
   * `version` (§2.4 "`version`", "Later writers: `version`"; CF-52): a release version (SemVer 2.0.0 of at most 64
   * bytes); no build metadata; every numeric identifier at most nine digits; and no case-only twin among
   * `otherVersions` (a version equal to it after the ASCII fold but not byte for byte; the drive holds both as one folder).
   */
  function versionDuty(version, otherVersions = []) {
    if (!isReleaseVersion(version) || parseSemver(version) === null) return refusal('version-unreadable', `the version ${JSON.stringify(version)} is no SemVer 2.0.0 of at most 64 bytes`)
    const v = parseSemver(version)
    if (v.build.length > 0) return refusal('version-build-metadata', `the version ${version} carries build metadata (no root artifact can carry a +)`)
    const numbers = [v.major, v.minor, v.patch, ...v.prerelease.filter((id) => /^[0-9]+$/.test(id))]
    if (numbers.some((id) => id.length > NUMBER_MAX_DIGITS)) return refusal('version-long-number', `the version ${version} has a number of more than ${NUMBER_MAX_DIGITS} digits`)
    const folded = foldMemberName(version)
    const twin = otherVersions.find((other) => typeof other === 'string' && other !== version && foldMemberName(other) === folded)
    if (twin !== undefined) return refusal('version-case-twin', `the version ${version} differs from the release ${twin} only in letter case`)
    return null
  }

  /**
   * `min_upgrade_from` (§2.4; "Later writers: `version`", which covers it: T5.1 review, F6): absent, or a release version
   * (`null` refused: a writer omits the field) that keeps versionDuty's three rules, its case-only twin looked for among
   * `otherVersions`; a refusal of those rules carries versionDuty's code. The payload's `version` and `min_upgrade_from`
   * are each looked for among the other (T5.1 re-check, N-7): a caller names the payload's `version` in `otherVersions`
   * here, and its `min_upgrade_from` in versionDuty's, as payloadDuties does.
   */
  function minUpgradeFromDuty(value, otherVersions = []) {
    if (value === undefined) return null
    if (!isReleaseVersion(value) || parseSemver(value) === null) return refusal('min-upgrade-from-unreadable', `min_upgrade_from ${JSON.stringify(value)} is no SemVer 2.0.0 of at most 64 bytes`)
    const asVersion = versionDuty(value, otherVersions)
    return asVersion === null ? null : refusal(asVersion.duty, `min_upgrade_from: ${asVersion.message}`)
  }

  /** `issued` (§2.4 "`issued`", "Later writers: `issued` and `summary`"): a text parseIssued reads. */
  function issuedDuty(issued) {
    return parseIssued(issued) === null ? refusal('issued-unreadable', `issued ${JSON.stringify(issued)} is not YYYY-MM-DDTHH:MM:SSZ naming a real time`) : null
  }

  /** `requires` (§2.4 "`requires`", "A floor's grammar", "Later writers: floors"; Δ-39, Δ-79 row 10). */
  function requiresDuty(requires) {
    if (requires === undefined) return null
    if (!isObject(requires)) return refusal('requires-not-object', 'requires is no JSON object')
    for (const system of FLOOR_ORDER) {
      if (!Object.hasOwn(requires, system)) continue
      const floor = parseFloor(requires[system])
      if (floor === null) return refusal('floor-unreadable', `the ${system} floor ${JSON.stringify(requires[system])} is outside the floor grammar`)
      if (floor.length > FLOOR_MAX_COMPONENTS[system]) return refusal('floor-too-many-components', `the ${system} floor ${requires[system]} has more than ${FLOOR_MAX_COMPONENTS[system]} components`)
    }
    return null
  }

  /** `summary` (§2.4 "`summary`", "Later writers: `issued` and `summary`"; owner 2026-11-26: code points). */
  function summaryDuty(summary) {
    if (summary === undefined) return null
    if (!isObject(summary)) return refusal('summary-not-object', 'summary is no JSON object')
    if (!Object.hasOwn(summary, 'en')) return refusal('summary-no-en', 'summary has no en text')
    for (const code of Object.keys(summary)) {
      if (!RELEASE1_SUMMARY_CODES.includes(code)) return refusal('summary-unknown-code', `summary names ${JSON.stringify(code)}, none of release 1's ten codes`)
      const text = summary[code]
      if (typeof text !== 'string') return refusal('summary-not-string', `the ${code} summary is no string`)
      if (text.length === 0) return refusal('summary-empty', `the ${code} summary is empty`)
      if (!text.isWellFormed()) return refusal('lone-surrogate', `the ${code} summary holds a lone surrogate`)
      if ([...text].length > SUMMARY_MAX_CODE_POINTS) return refusal('summary-too-long', `the ${code} summary has more than ${SUMMARY_MAX_CODE_POINTS} code points`)
      if (/[\p{Cc}\u{2028}\u{2029}]/u.test(text)) return refusal('summary-line-break-or-control', `the ${code} summary holds a line break or a control character`)
    }
    return null
  }

  /**
   * One member's `install_as` (record §2.4 "Later writers: `install_as` and `role`"; T5.1 review, F10; re-check, N-8): a
   * string of 1 to 99 bytes of ASCII 0x20-0x7E, without `<`, `>`, `:`, `"`, `/`, `\`, `|`, `?` or `*`, with no leading
   * or trailing space and no trailing dot, not `.` or `..`, not a Windows device name alone or before a dot (spaces
   * before the dot included; COM0-COM9, LPT0-LPT9) and not member 0's name (both after the A-Z fold). Its uniqueness
   * among the root names is filesDuty's.
   */
  function installAsDuty(name, installAs) {
    if (typeof installAs !== 'string') return refusal('install-as-not-text', `${name}'s install_as is no string`)
    const bytes = Buffer.byteLength(installAs, 'utf8')
    if (bytes < 1 || bytes > INSTALL_AS_MAX_BYTES) return refusal('install-as-length', `${name}'s install_as is ${bytes} bytes, not 1 to ${INSTALL_AS_MAX_BYTES}`)
    if (!INSTALL_AS_CHARACTERS.test(installAs)) return refusal('install-as-not-ascii', `${name}'s install_as ${JSON.stringify(installAs)} holds a character outside ASCII 0x20-0x7E`)
    if (INSTALL_AS_RESERVED.test(installAs)) return refusal('install-as-reserved-character', `${name}'s install_as ${JSON.stringify(installAs)} holds one of < > : " / \\ | ? *`)
    if (installAs.startsWith(' ') || installAs.endsWith(' ')) return refusal('install-as-edge-space', `${name}'s install_as ${JSON.stringify(installAs)} starts or ends with a space`)
    if (installAs === '.' || installAs === '..') return refusal('install-as-dot-name', `${name}'s install_as is ${JSON.stringify(installAs)}`)
    if (installAs.endsWith('.')) return refusal('install-as-trailing-dot', `${name}'s install_as ${JSON.stringify(installAs)} ends with a dot`)
    const folded = foldMemberName(installAs)
    if (INSTALL_AS_DEVICE_NAME.test(folded)) return refusal('install-as-device-name', `${name}'s install_as ${JSON.stringify(installAs)} is a Windows device name, alone or before a dot`)
    if (folded === foldMemberName(ENVELOPE_MEMBER_NAME)) return refusal('install-as-member-0', `${name}'s install_as ${JSON.stringify(installAs)} is member 0's name after the A-Z fold`)
    return null
  }

  /**
   * `files[]` (§2.4 `files`, `group`, `install_as`; §4.3 "`files[]` entries"; §4.4): what release 1 reads, `group` never
   * null, and the later-writer duty for `install_as` (installAsDuty; T5.1 review, F10), and every member's root name
   * (its `install_as`, else its name) unique after the A-Z fold, so never another member's root name.
   */
  function filesDuty(files) {
    if (!Array.isArray(files)) return refusal('files-not-array', 'files is no JSON array')
    if (files.length > FILES_MAX_ENTRIES) return refusal('files-too-many', `files has more than ${FILES_MAX_ENTRIES} entries`)
    for (const [index, entry] of files.entries()) {
      if (!isObject(entry)) return refusal('file-entry', `files[${index}] is no JSON object`)
      const name = own(entry, 'name')
      if (!isMemberName(name)) return refusal('file-name', `files[${index}]'s name ${JSON.stringify(name)} breaks the member-name rule`)
      const size = own(entry, 'size')
      if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0 || size > MEMBER_SIZE_MAX) return refusal('file-size', `${name}'s size is no integer from 0 to ${MEMBER_SIZE_MAX}`)
      const sha256 = own(entry, 'sha256')
      if (typeof sha256 !== 'string' || !/^[0-9A-Fa-f]{64}$/.test(sha256)) return refusal('file-sha256', `${name}'s sha256 is not 64 hex characters`)
      if (Object.hasOwn(entry, 'group')) {
        if (entry.group === null) return refusal('group-null', `${name}'s group is null (a required member omits group)`)
        if (typeof entry.group !== 'string' || entry.group.length === 0) return refusal('group-not-text', `${name}'s group is no string of at least one character`)
      }
      if (Object.hasOwn(entry, 'install_as')) {
        const installAs = installAsDuty(name, entry.install_as)
        if (installAs !== null) return installAs
      }
    }
    if (hasFoldedDuplicate(files.map((entry) => entry.name))) return refusal('file-name-duplicate', 'two member names are equal after the A-Z fold')
    const seen = new Map()
    for (const entry of files) {
      const root = Object.hasOwn(entry, 'install_as') ? entry.install_as : entry.name
      const other = seen.get(foldMemberName(root))
      if (other !== undefined) return refusal('root-name-duplicate', `${entry.name}'s root name ${JSON.stringify(root)} equals ${other}'s after the A-Z fold (an install_as is never another member's root name)`)
      seen.set(foldMemberName(root), entry.name)
    }
    return null
  }

  /** Two keys of `object` that differ only in letter case (equal after the A-Z fold, not byte for byte), or null. */
  function caseTwinKeys(object) {
    const seen = new Map()
    for (const key of Object.keys(object)) {
      const folded = foldMemberName(key)
      if (seen.has(folded)) return [seen.get(folded), key]
      seen.set(folded, key)
    }
    return null
  }

  /**
   * `engines` and `engine_min` (record §2.4, their rows and "Later writers: the engine fields"): both present, `engines`
   * never empty (T5.1 review, F3), no two family keys of either that differ only in letter case (T5.1 re-check, N-5),
   * keyed by ENGINE_FAMILIES, F-24's shapes, `engine_min` in its family's tag shape (a family keeps its tag shape for
   * ever: T5.1 review, F1) and never above the family's own pin.
   */
  function engineDuty(engines, engineMin) {
    if (engines === undefined) return refusal('engines-missing', 'the payload names no engines')
    if (!isObject(engines)) return refusal('engines-not-object', 'engines is no JSON object')
    if (Object.keys(engines).length === 0) return refusal('engines-empty', 'engines names no engine family (it is never empty)')
    const enginesTwin = caseTwinKeys(engines)
    if (enginesTwin !== null) return refusal('engine-family-case-twin', `engines names the family keys ${JSON.stringify(enginesTwin[0])} and ${JSON.stringify(enginesTwin[1])}, which differ only in letter case`)
    for (const family of Object.keys(engines)) {
      if (!ENGINE_FAMILIES.includes(family)) return refusal('engine-family-unknown', `engines names ${JSON.stringify(family)}, no engine family of ${ENGINE_FAMILIES.join(', ')}`)
      if (engineVersionParts(engines[family]) === null) return refusal('engine-version-shape', `the ${family} engine ${JSON.stringify(engines[family])} is in neither of F-24's shapes`)
    }
    if (engineMin === undefined) return refusal('engine-min-missing', 'the payload names no engine_min')
    const engineMinTwin = isObject(engineMin) ? caseTwinKeys(engineMin) : null
    if (engineMinTwin !== null) return refusal('engine-family-case-twin', `engine_min names the family keys ${JSON.stringify(engineMinTwin[0])} and ${JSON.stringify(engineMinTwin[1])}, which differ only in letter case`)
    const families = Object.keys(engines).sort()
    if (!isObject(engineMin) || Object.keys(engineMin).sort().join(',') !== families.join(',')) {
      return refusal('engine-min-keys', `engine_min must name exactly the families engines names (${families.join(', ')})`)
    }
    for (const family of families) {
      const order = compareEngineVersions(engineMin[family], engines[family])
      if (order === null && engineVersionParts(engineMin[family]) !== null) {
        return refusal('engine-min-shape', `the ${family} engine ${engines[family]} and its engine_min ${engineMin[family]} are in two tag shapes: a family keeps its tag shape for ever; a pin under another shape is a new family key`)
      }
      if (order === null) return refusal('engine-min-shape', `the ${family} engine_min ${JSON.stringify(engineMin[family])} is not in the shape of its engine ${engines[family]}`)
      if (order > 0) return refusal('engine-min-newer', `the ${family} engine_min ${engineMin[family]} is newer than its engine ${engines[family]}`)
    }
    return null
  }

  /** The fixed values every release payload keeps (§2.4 "Later writers: the fixed values"). */
  function fixedValuesDuty(payload) {
    const fixed = { format: PAYLOAD_FORMAT, product: PAYLOAD_PRODUCT, kind: RELEASE_KIND, channel: STABLE_CHANNEL }
    for (const [field, expected] of Object.entries(fixed)) {
      if (own(payload, field) !== expected) return refusal('fixed-value', `${field} is ${JSON.stringify(own(payload, field))}, not ${JSON.stringify(expected)}`)
    }
    return null
  }

  /**
   * Every duty over a payload's bytes, the first that fails deciding: the form, the fixed values, `version` and
   * `min_upgrade_from` (each with `otherVersions` and the other of the two for the case-only twin: T5.1 re-check, N-7),
   * `issued`, `requires`, `summary`, `files[]`, the engine fields. Null when the payload keeps every duty.
   */
  function payloadDuties(bytes, { otherVersions = [] } = {}) {
    const read = readStrictJson(bytes)
    if (!read.ok) return read.refusal
    const p = read.value
    return (
      fixedValuesDuty(p) ??
      versionDuty(own(p, 'version'), [own(p, 'min_upgrade_from'), ...otherVersions]) ??
      minUpgradeFromDuty(own(p, 'min_upgrade_from'), [own(p, 'version'), ...otherVersions]) ??
      issuedDuty(own(p, 'issued')) ??
      requiresDuty(own(p, 'requires')) ??
      summaryDuty(own(p, 'summary')) ??
      filesDuty(own(p, 'files')) ??
      engineDuty(own(p, 'engines'), own(p, 'engine_min'))
    )
  }

  /**
   * The warning, never a refusal, for a version whose update.log token is `unknown` (more than 24 bytes; staging.ts's
   * logVersion, record §5.3; R9): such a version imports, but support then cannot see it in the log. Null otherwise.
   */
  function versionLogWarning(version) {
    if (typeof version !== 'string' || logVersion(version) !== 'unknown') return null
    const bytes = Buffer.byteLength(version, 'utf8')
    return Object.freeze({
      warning: 'version-over-24-bytes',
      bytes,
      message: `the version ${version} is ${bytes} bytes: it imports, but every update.log line then says version=unknown (record §5.3), so support cannot see the version`
    })
  }

  /**
   * One PayloadInput per system the payload declares (a system with a `files[]` app of the payload's version by release
   * 1's root globs), in the order win32, darwin, linux, as Δ-79 row 24 (2) builds them: the payload's own floor of that
   * system as the host's value (none: `0` on Windows and macOS, no glibc on Linux, which no floor then asks for),
   * `runningVersion` as the running version (a supported tag), the payload's `issued` as the clock, no drive version, no
   * root apps, no cap, `en`. The caller runs checkPayload with each.
   */
  function payloadInputsFor(payload, runningVersion) {
    const running = parseSemver(runningVersion)
    if (running === null) throw new TypeError(`the running version ${JSON.stringify(runningVersion)} is no SemVer`)
    const files = Array.isArray(payload.files) ? payload.files : []
    const requires = isObject(payload.requires) ? payload.requires : {}
    const declared = SYSTEMS.filter((system) =>
      files.some((f) => {
        const artifact = isObject(f) && typeof f.name === 'string' ? rootArtifactOf(f.name, 'file') : null
        return artifact !== null && artifact.system === system && artifact.version === payload.version
      })
    )
    const common = { runningVersion: running, driveAppVersion: null, rootApps: [], maxVersion: null, now: parseIssued(payload.issued) ?? 0, uiLanguage: 'en' }
    return declared.map((os) => {
      const floor = typeof requires[os] === 'string' ? requires[os] : null
      return os === 'linux' ? { ...common, os, osVersion: null, glibc: floor } : { ...common, os, osVersion: floor ?? '0', glibc: null }
    })
  }

  return Object.freeze({
    versionDuty,
    minUpgradeFromDuty,
    issuedDuty,
    requiresDuty,
    summaryDuty,
    filesDuty,
    engineDuty,
    fixedValuesDuty,
    payloadDuties,
    versionLogWarning,
    payloadInputsFor
  })
}
