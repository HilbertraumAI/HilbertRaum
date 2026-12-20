import { describe, expect, it } from 'vitest'
// `updates:status`'s `outcome` and `lastAttempt` (app-update T7.9 part A; record docs/app-updates.md §5.7 "`updates:status`'s
// PR-7b fields", "'Last update attempt'", "The outcome notices' buttons"; §5.3 `last-result.txt`, `last-result.seen`;
// §5.8 table B.9; §5.1 G0): the update service of this process over a scratch drive and node:fs, through its `status`
// alone. The golden is the oracle: tests/fixtures/updates/notices/outcome.json, every vector by its id, written from the
// record before the outcome module existed (`schema.md`: `lines` LF-framed or `{crlf}`, `seen` the file's bytes, `drive`
// a base of ../handoff/bases.json, default `staged`). Its `notPinned` point is ruled (T7.9 rulings Q9 (b)) and runs as
// the last row. The vectors name no system, so they hold on each; here they run on this host's (process.platform, the
// system token `{os}` stands for). How the reads are made (one read per status call, the 250 ms rule, held while a run
// goes, null after a counted close) is updates-service.test.ts's; the notice channel is updates-notice.test.ts's.
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { readUpdatePolicy } from '../../src/main/services/policy'
import { readDriveRelease, rootApps } from '../../src/main/services/updates/drive-release'
import { createStep1, NODE_APPLYING_IO, NODE_APPLYING_SYNC_IO } from '../../src/main/services/updates/handoff'
import { readKitSupport } from '../../src/main/services/updates/kit-support'
import { createUpdateService, NODE_BUNDLE_FS, NODE_START_FS, type UpdateService } from '../../src/main/services/updates/service'
import { withOffer } from '../../src/main/services/updates/outcome'
import { NODE_STAGING_FS } from '../../src/main/services/updates/staging'
import { appendUpdateLogLine } from '../../src/main/services/updates/update-log'
import { tempRoot } from '../helpers/db-fixtures'
import { DESKTOP_ROOT } from '../helpers/repo-files'
import { envelopeBytes, makeBundleSigners } from '../helpers/update-bundles'
import { keySet, semver } from '../helpers/update-inputs'

type Os = 'win32' | 'darwin' | 'linux'
type Json = Record<string, unknown>
const FIXTURES = join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates')
const read = <T = Json>(path: string): T => JSON.parse(readFileSync(join(FIXTURES, path), 'utf8')) as T
const BASES = read<{ members: string[]; artifact: Record<Os, string>; bases: Record<string, { extends?: string; entries: Json }> }>('handoff/bases.json')

type Line = string | { crlf: string }
interface Vector {
  id: string
  host?: { running?: string }
  drive?: string | { base: string; set?: Json }
  lines: Line[] | null
  seen: string | null
  outcome: Json | null
  lastAttempt: Json | null
}
const OUTCOME = read<{ vectors: Vector[]; notPinned: string[] }>('notices/outcome.json')

const SIGNERS = makeBundleSigners()
const KEYS = keySet([SIGNERS.test.spki.toString('base64')])
const OS = process.platform as Os
const OTHER_OS: Record<Os, Os> = { win32: 'linux', darwin: 'win32', linux: 'darwin' }
const PIDS = { own: 41_001, parent: 41_000, dead: 41_999 }
const BOOT = 1_764_000_000
const COMPUTER = { os: OS, boot: BOOT }

// ---- the drive (the shared schema's words), the builder of updates-handoff.test.ts cut to what these vectors use (no
// shared helper: T7.1 rulings Q15)

const fill = (text: string): string =>
  text
    .replaceAll('{other.os}', OTHER_OS[OS])
    .replaceAll('{os}', OS)
    .replaceAll('{pid.dead}', String(PIDS.dead))
    .replace(/\{boot([+-]\d+)?\}/g, (_m, d: string | undefined) => String(BOOT + Number(d ?? 0)))

function entriesOf(base: string): Map<string, Json | null> {
  const b = BASES.bases[base]
  if (b === undefined) throw new Error(`no base ${base}`)
  const out = b.extends ? entriesOf(b.extends) : new Map<string, Json | null>()
  for (const [path, value] of Object.entries(b.entries)) setPath(out, path, value as Json | null)
  return out
}
function setPath(entries: Map<string, Json | null>, path: string, value: Json | null): void {
  for (const key of [...entries.keys()]) if (key === path || key.startsWith(`${path}/`)) entries.delete(key)
  if (value !== null) entries.set(path, value)
}
const memberBytes = (name: string): Buffer => Buffer.from(`${name}: a member of the test drive\n`.repeat(3), 'latin1')
const GROUP: Record<string, string> = { 'apply.cmd': 'win32', 'apply.sh': 'posix', 'start-hilbertraum.cmd': 'win32', 'start-hilbertraum.command': 'darwin', 'start-hilbertraum.sh': 'linux' }
const groupOf = (name: string): string | undefined => GROUP[name] ?? (name.endsWith('.exe') ? 'win32' : name.endsWith('.app.zip') ? 'darwin' : name.endsWith('.AppImage') ? 'linux' : undefined)

/** `updates/staging/<version>/` as release 1's import leaves it, its envelope signed by the key the build embeds. */
function stagedUpdate(dir: string, version: string): void {
  mkdirSync(join(dir, 'files'), { recursive: true })
  const files = BASES.members.map((raw) => {
    const name = raw.replace('1.1.0', version)
    const bytes = memberBytes(name)
    writeFileSync(join(dir, 'files', name), bytes)
    const group = groupOf(name)
    return { name, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), ...(group === undefined ? {} : { group }) }
  })
  const payload = { format: 1, product: 'hilbertraum', kind: 'release', channel: 'stable', version, issued: '2026-11-20T08:00:00Z', files }
  writeFileSync(join(dir, 'hilbertraum-release.dsse.json'), envelopeBytes(Buffer.from(JSON.stringify(payload)), { sign: 'test' }, SIGNERS))
  writeFileSync(join(dir, 'staged.json'), JSON.stringify({ format: 1, version, files }))
  writeFileSync(join(dir, 'staged.txt'), files.map((f) => `${f.size} ${f.name}\n`).join(''))
}

function writeEntry(root: string, rawPath: string, spec: Json): void {
  const path = join(root, ...fill(rawPath).split('/'))
  mkdirSync(dirname(path), { recursive: true })
  if (typeof spec.text === 'string') writeFileSync(path, Buffer.from(fill(spec.text), 'latin1'))
  else if (Array.isArray(spec.lines)) {
    const eol = spec.eol === 'crlf' ? '\r\n' : '\n'
    writeFileSync(path, Buffer.from((spec.lines as string[]).map((l) => fill(l) + eol).join(''), 'latin1'))
  } else if (spec.empty === true) writeFileSync(path, '')
  else if (typeof spec.file === 'string') writeFileSync(path, Buffer.from(`file ${spec.file}\n`, 'latin1'))
  else if (typeof spec.script === 'string') writeFileSync(path, memberBytes(spec.script))
  else if (typeof spec.stagedUpdate === 'object' && spec.stagedUpdate !== null) stagedUpdate(path, (spec.stagedUpdate as { version: string }).version)
  else throw new Error(`an entry this harness does not build: ${JSON.stringify(spec)}`)
}

/** The vector's drive: its base and `set`, `updates/last-result.txt` from `lines` and `updates/last-result.seen` from
 *  `seen` (schema.md); nothing else. */
function vectorDrive(v: Pick<Vector, 'drive' | 'lines' | 'seen'>): string {
  const root = join(tempRoot('updates-outcome'), 'drive')
  mkdirSync(root)
  const drive = typeof v.drive === 'string' || v.drive === undefined ? { base: v.drive ?? 'staged' } : v.drive
  const entries = entriesOf(drive.base)
  for (const [raw, value] of Object.entries(drive.set ?? {})) setPath(entries, fill(raw), value as Json | null)
  if (v.lines !== null) entries.set('updates/last-result.txt', { text: v.lines.map((l) => (typeof l === 'string' ? `\n${l}\n` : `\r\n${l.crlf}\r\n`)).join('') })
  if (v.seen !== null) entries.set('updates/last-result.seen', { text: v.seen })
  for (const [path, spec] of [...entries].sort(([a], [b]) => a.localeCompare(b))) if (spec !== null) writeEntry(root, path, spec)
  return root
}

/** The service of one start on `root`, this host's system, the vector's running version, with this computer and boot
 *  (COMPUTER) and step (1) over node:fs (a dead process for `{pid.dead}`). */
function startService(root: string, running = '1.0.0'): UpdateService {
  const step1 = createStep1({
    platform: OS,
    computer: () => COMPUTER,
    pids: { own: PIDS.own, parent: PIDS.parent },
    driveApp: () => true,
    signal: () => 'dead',
    delay: async () => undefined,
    sync: NODE_APPLYING_SYNC_IO,
    io: NODE_APPLYING_IO
  })
  const mono = { value: 1_000 }
  return createUpdateService({
    paths: { rootPath: root, configPath: join(root, 'config'), isPreparedDrive: true },
    keys: KEYS,
    runningVersion: semver(running),
    host: { platform: OS, osVersion: () => null, glibc: () => (OS === 'linux' ? '2.39' : null), uiLanguage: () => 'en' },
    clock: { now: () => Date.parse('2026-11-27T10:00:00Z'), monotonic: () => (mono.value += 1_000) },
    reads: { policy: readUpdatePolicy, driveRelease: readDriveRelease, rootApps, kitSupport: readKitSupport, buildDate: () => null },
    chooseFile: async () => null,
    appendLog: appendUpdateLogLine,
    fs: { bundle: NODE_BUNDLE_FS, staging: NODE_STAGING_FS, start: NODE_START_FS },
    startHook: step1,
    handoff: { step1, olderThanDrive: () => null, driveApp: () => true, syncedFolder: async () => false, computer: () => COMPUTER }
  })
}

async function statusFields(service: UpdateService): Promise<{ outcome: unknown; lastAttempt: unknown }> {
  const drive = (await service.status()).drive
  if (drive.kind !== 'prepared') throw new Error('no prepared drive')
  return { outcome: drive.outcome, lastAttempt: drive.lastAttempt }
}

describe('F-20 golden: status.outcome and status.lastAttempt (outcome.json)', () => {
  it('holds the 37 vectors this file runs, each id once', () => {
    const ids = OUTCOME.vectors.map((v) => v.id)
    expect(ids).toHaveLength(37)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it.each(OUTCOME.vectors.map((v) => [v.id, v] as const))('%s', async (_id, v) => {
    const service = startService(vectorDrive(v), v.host?.running)
    // P8 (T7.5b; record 5.7 "Last update attempt" (P8 adds)): `lastAttempt` gains `mode` and `to`, `forward` and null
    // for a line F-20 (P8 adds) does not read as a reverse apply's, as no vector here is (the golden holds P7's shape).
    const lastAttempt = v.lastAttempt === null ? null : { ...v.lastAttempt, mode: 'forward', to: null }
    expect(await statusFields(service)).toEqual({ outcome: v.outcome, lastAttempt })
  })

  // notPinned, ruled (T7.9 rulings Q9 (b); record §5.7 `outcome`, its ruling clause): the count behind UPD-FALLBACK-AGAIN
  // takes every `fallback` and `blocked` line naming that version in G0's window, a `cleared` line between them included
  // (a re-import resets no count).
  it('Q9 (b): two fallback lines of one version with a cleared line between them still give UPD-FALLBACK-AGAIN', async () => {
    expect(OUTCOME.notPinned).toHaveLength(1)
    expect(OUTCOME.notPinned[0]).toContain('`cleared` line between them')
    const lines = ['fallback 1.1.0 271828182845', 'cleared 1.1.0 0123456789abcdef', 'fallback 1.1.0 314159265358']
    const service = startService(vectorDrive({ lines, seen: null }))
    expect(await statusFields(service)).toEqual({
      outcome: { code: 'UPD-FALLBACK-AGAIN', version: '1.1.0', params: {} },
      lastAttempt: { code: 'fallback', version: '1.1.0', mode: 'forward', to: null }
    })
  })
})

// T7.9 part A fix round 1 (impl/p7/T7.9/A/review/disposition.md R-13; record §5.7 "The outcome notices' buttons"): a
// reading the golden leaves open, ruled in the safe direction from the record's own examples and reported to the owner as
// one they may overrule. Not golden: `retry` is true only when the offer of the same answer names the line's version (or
// is a `continue` that names none); an offer of another version stays where offers show, and the notice has no button.
describe('UPD-HELPER-BLOCKED\u{2019}s retry: only for an offer of the line\u{2019}s version (T7.9 part A fix round, R-13)', () => {
  const LINE = 'helper-blocked 1.2.0 aaaaaaaaaaaaaaa1 os={os} boot={boot}'
  it.each([
    ['an offer of another version: the notice, no button', '1.3.0', false],
    ['an offer of the line\u{2019}s version: the button', '1.2.0', true]
  ] as const)('%s', async (_label, staged, retry) => {
    const drive = { base: 'staged', set: { 'updates/staging/1.1.0': null, [`updates/staging/${staged}`]: { stagedUpdate: { version: staged } } } }
    const status = (await startService(vectorDrive({ drive, lines: [LINE], seen: null })).status()).drive
    expect(status.kind === 'prepared' ? { offer: status.offer, outcome: status.outcome } : 'no prepared drive').toEqual({
      offer: { kind: 'ready', version: staged },
      outcome: { code: 'UPD-HELPER-BLOCKED', version: '1.2.0', params: { retry } }
    })
  })

  // The rule itself, over each kind of offer (withOffer takes it again for the offer a held answer carries, R-2): a
  // `continue` that names no version resumes the interrupted try, so it keeps the button.
  it.each([
    ['ready, the line’s version', { kind: 'ready', version: '1.2.0' }, true],
    ['ready, another version', { kind: 'ready', version: '1.3.0' }, false],
    ['continue, the line’s version', { kind: 'continue', version: '1.2.0', mode: 'forward', to: null }, true],
    ['continue, another version', { kind: 'continue', version: '1.3.0', mode: 'forward', to: null }, false],
    ['continue, no version', { kind: 'continue', version: null, mode: 'forward', to: null }, true],
    ['no offer', null, false]
  ] as const)('withOffer: %s', (_label, offer, retry) => {
    const read = { line: 'helper-blocked 1.2.0 aaaaaaaaaaaaaaa1', outcome: { code: 'UPD-HELPER-BLOCKED', version: '1.2.0', params: { retry: !retry } } } as const
    expect(withOffer(read, offer)?.outcome.params).toEqual({ retry })
  })
})
