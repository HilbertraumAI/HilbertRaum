import { describe, expect, it, vi } from 'vitest'
// Step (1) in the start step and in "Continue the update", through the update service of this process (app-update
// T7.1 part A1; record docs/app-updates.md §5.4 "Step (1)'s place in the start step", "A finished or dead `applying/`",
// "A3"): a scratch drive, node:fs, the real appender, on this host's system (the appender writes process.platform; a
// case of another system is counted and skipped). The goldens are the oracle: tests/fixtures/updates/step1-removal/
// (decision.json, removal.json): the update.log lines, `removed`, the next status's `offer`, `staged`, `inProgress` and
// `sweeping`, the import's code before its dialog and what `continue` answers. A case whose `during` interleaves
// another process with the removal's steps runs here too, each change placed between the same two steps as at step
// (1)'s own boundary (tests/unit/updates-step1.test.ts; T7.1 A1 review T-1).
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync, lstatSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { log } from '../../src/main/services/logging'
import { readUpdatePolicy } from '../../src/main/services/policy'
import { readDriveRelease, rootApps } from '../../src/main/services/updates/drive-release'
import { createStep1, NODE_APPLYING_IO, NODE_APPLYING_SYNC_IO } from '../../src/main/services/updates/handoff'
import { readKitSupport } from '../../src/main/services/updates/kit-support'
import { olderThanDrive } from '../../src/main/services/updates/older-than-drive'
import { createUpdateService, NODE_BUNDLE_FS, NODE_START_FS } from '../../src/main/services/updates/service'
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
const ALL_BASES = { ...BASES.bases, ...read<{ bases: typeof BASES.bases }>('step1-removal/removal-bases.json').bases }
const SIGNERS = makeBundleSigners()
const KEYS = keySet([SIGNERS.test.spki.toString('base64')])
const OS = process.platform as Os
const SCRIPT: Record<Os, string> = { win32: 'apply.cmd', darwin: 'apply.sh', linux: 'apply.sh' }
const PIDS = { own: 41_001, parent: 41_000, dead: 41_999, live: 41_555 }
const BOOT = 1_764_000_000

interface During {
  after: string
  set?: Record<string, Json | null>
  touch?: string
  held?: string[]
}
interface Case {
  id: string
  host?: { os?: Os | Os[]; driveApp?: boolean }
  drive: { base: string; set?: Json }
  atStart?: { folder: string; set?: Json }
  event?: { action?: string; during?: During[]; held?: string[]; pids?: Record<string, string> }
  faults?: Array<{ op: string; path: string; code: string; syscall: string }>
  pids?: Record<string, string>
  expect: { removed?: boolean; log?: string[]; status?: Json; import?: string | null; continueAnswers?: string; answer?: string; code?: string }
}

const fill = (text: string): string =>
  text
    .replace(/\{artifact:([^}]+)\}/g, (_m, v: string) => BASES.artifact[OS].replace('<v>', v))
    .replaceAll('{other.script}', SCRIPT[OS] === 'apply.cmd' ? 'apply.sh' : 'apply.cmd')
    .replaceAll('{script}', SCRIPT[OS])
    .replaceAll('{os}', OS)
    .replaceAll('{pid.dead}', String(PIDS.dead))
    .replaceAll('{pid.live}', String(PIDS.live))
    .replaceAll('{ppid}', String(PIDS.parent))
    .replaceAll('{pid}', String(PIDS.own))
    .replace(/\{boot([+-]\d+)?\}/g, (_m, d: string | undefined) => String(BOOT + Number(d ?? 0)))

function entriesOf(base: string): Map<string, Json | null> {
  const b = ALL_BASES[base]!
  const out = b.extends ? entriesOf(b.extends) : new Map<string, Json | null>()
  for (const [path, value] of Object.entries(b.entries)) setPath(out, path, value as Json | null)
  return out
}
function setPath(entries: Map<string, Json | null>, path: string, value: Json | null): void {
  for (const key of [...entries.keys()]) if (key === path || key.startsWith(`${path}/`)) entries.delete(key)
  if (value !== null) entries.set(path, value)
}
const memberBytes = (name: string): Buffer => Buffer.from(`${name}: a member of the test drive\n`.repeat(3), 'latin1')

function writeEntry(root: string, outside: string, rawPath: string, spec: Json): void {
  const path = join(root, ...fill(rawPath).split('/'))
  mkdirSync(dirname(path), { recursive: true })
  if (spec.dir === true) mkdirSync(path, { recursive: true })
  else if (typeof spec.text === 'string') writeFileSync(path, Buffer.from(fill(spec.text), 'latin1'))
  else if (Array.isArray(spec.lines)) writeFileSync(path, Buffer.from((spec.lines as string[]).map((l) => fill(l) + (spec.eol === 'crlf' ? '\r\n' : '\n')).join(''), 'latin1'))
  else if (spec.empty === true) writeFileSync(path, '')
  else if (typeof spec.hex === 'string') writeFileSync(path, Buffer.from(spec.hex, 'hex'))
  else if (typeof spec.file === 'string') writeFileSync(path, Buffer.from(`file ${spec.file}\n`, 'latin1'))
  else if (typeof spec.script === 'string') writeFileSync(path, memberBytes(spec.script))
  else if (typeof spec.link === 'string' || typeof spec.junction === 'string') {
    const target = spec.outside === true ? join(outside, (spec.link ?? spec.junction) as string) : join(root, (spec.link ?? spec.junction) as string)
    mkdirSync(target, { recursive: true })
    symlinkSync(target, path, process.platform === 'win32' ? 'junction' : 'dir')
  } else if (typeof spec.stagedUpdate === 'object' && spec.stagedUpdate !== null) {
    const version = (spec.stagedUpdate as { version: string }).version
    mkdirSync(join(path, 'files'), { recursive: true })
    const files = BASES.members.map((m) => {
      const name = m.replace('1.1.0', version)
      const bytes = memberBytes(name)
      writeFileSync(join(path, 'files', name), bytes)
      return { name, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }
    })
    const payload = { format: 1, product: 'hilbertraum', kind: 'release', channel: 'stable', version, issued: '2026-11-20T08:00:00Z', files }
    writeFileSync(join(path, 'hilbertraum-release.dsse.json'), envelopeBytes(Buffer.from(JSON.stringify(payload)), { sign: 'test' }, SIGNERS))
    writeFileSync(join(path, 'staged.json'), JSON.stringify({ format: 1, version, files }))
    writeFileSync(join(path, 'staged.txt'), files.map((f) => `${f.size} ${f.name}\n`).join(''))
  } else throw new Error(`an entry this harness does not build: ${JSON.stringify(spec)}`)
}

const injected = (code: string, syscall: string): Error => Object.assign(new Error(`injected ${code}`), { code, syscall })
const lines = (path: string): string[] => {
  try {
    return readFileSync(path, 'latin1').split('\n').filter((l) => l !== '').map((l) => l.replace(/ t=\S+$/, ''))
  } catch {
    return []
  }
}

async function runCase(c: Case): Promise<void> {
  const dir = tempRoot('updates-step1-removal')
  const root = join(dir, 'drive')
  const outside = join(dir, 'outside')
  mkdirSync(outside, { recursive: true })
  const entries = entriesOf(c.drive.base)
  // `given`'s words for A3 (1)'s limit: 59 (or 58) more names of the list, `._m01` on.
  const more = { 's1-not-stuck-65-entries': 59, 's1-stuck-64-entries': 58 }[c.id] ?? 0
  const given = Object.fromEntries(Array.from({ length: more }, (_x, i) => [`updates/applying/._m${String(i + 1).padStart(2, '0')}`, { empty: true }]))
  for (const [path, value] of Object.entries({ ...(c.drive.set ?? {}), ...given })) setPath(entries, fill(path), value as Json | null)
  const atStart = new Map(entries)
  for (const [path, value] of Object.entries(c.atStart?.set ?? {})) setPath(atStart, fill(path), (value as Json | null)?.asBase === true ? (entriesOf(c.drive.base).get(fill(path)) ?? null) : (value as Json | null))
  for (const [path, spec] of [...atStart].sort(([a], [b]) => a.localeCompare(b))) if (spec !== null) writeEntry(root, outside, path, spec)
  const rel = (path: string): string => path.slice(root.length + 1).split(/[\\/]/).join('/')
  const fault = (op: string, path: string): Error | null => {
    const f = (c.faults ?? []).find((x) => x.op === op && x.path === rel(path))
    return f ? injected(f.code, f.syscall) : null
  }
  const held = new Set(c.event?.held ?? [])
  // The schema puts a case's `pids` under its event (`s1-finished-bash-lock-eperm`); read both places, as
  // tests/unit/updates-step1.test.ts does. _Was:_ `c.pids` alone, so on Linux and macOS that case's EPERM pid read as
  // dead and the folder was removed (PR-7b's first CI run).
  const pids = { ...(c.pids ?? {}), ...(c.event?.pids ?? {}) }
  const live = new Set([PIDS.live, ...Object.entries(pids).filter(([, v]) => v !== 'ESRCH').map(([k]) => Number(fill(k)))])
  const asRead = (e: Error | null): { kind: 'failed'; cause: { code: string; syscall: string } } | null => (e ? { kind: 'failed', cause: { code: (e as Error & { code: string }).code, syscall: (e as Error & { syscall: string }).syscall } } : null)
  // What another process does meanwhile (`during`, T7.1 A1 review T-1): placed between the removal's steps as
  // tests/unit/updates-step1.test.ts places it, here through the service: after the decision (the start step's
  // synchronous part), at the first look's wait, after (i), before (iv)'s and (v)'s listings, after journal.txt and
  // (v)'s listing, and right before the rename of an `owner`.
  const during = (c.event?.during ?? []) as During[]
  const applyDuring = (step: string): void => {
    for (const d of during.filter((x) => x.after === step)) {
      for (const [path, value] of Object.entries(d.set ?? {})) {
        rmSync(join(root, ...fill(path).split('/')), { recursive: true, force: true })
        if (value !== null) writeEntry(root, outside, path, value)
      }
      if (d.touch !== undefined) {
        const at = join(root, ...d.touch.split('/'))
        writeFileSync(at, readFileSync(at))
        const later = new Date(Date.now() + 60_000)
        utimesSync(at, later, later)
      }
      for (const path of d.held ?? []) held.add(path)
    }
  }
  const applying = join(root, 'updates', 'applying')
  let scriptsGone = 0
  let journalGone = false
  let listingsAfter = 0
  const step1 = createStep1({
    platform: OS,
    computer: () => ({ os: OS, boot: BOOT }),
    pids: { own: PIDS.own, parent: PIDS.parent },
    driveApp: () => c.host?.driveApp !== false,
    signal: (pid) => (live.has(pid) ? 'live' : 'dead'),
    delay: async () => applyDuring('first-look'),
    sync: {
      ...NODE_APPLYING_SYNC_IO,
      lstat: (p) => {
        const e = fault('lstat', p)
        if (e) throw e
        return NODE_APPLYING_SYNC_IO.lstat(p)
      },
      readText: (p) => asRead(fault('read', p)) ?? NODE_APPLYING_SYNC_IO.readText(p),
      openForAppend: (p) => {
        if (held.has(rel(p))) throw injected('EBUSY', 'open')
        NODE_APPLYING_SYNC_IO.openForAppend(p)
      }
    },
    io: {
      ...NODE_APPLYING_IO,
      readdir: async (p, max) => {
        if (p === applying && scriptsGone >= 2) {
          listingsAfter++
          if (listingsAfter === 2) applyDuring('iii')
          if (listingsAfter === 3) applyDuring('iv')
        }
        const names = await NODE_APPLYING_IO.readdir(p, max)
        if (p === applying && journalGone) {
          journalGone = false
          applyDuring('v-listing')
        }
        return names
      },
      readText: async (p) => asRead(fault('read', p)) ?? NODE_APPLYING_IO.readText(p),
      openForAppend: async (p) => {
        if (held.has(rel(p))) throw injected('EBUSY', 'open')
        return NODE_APPLYING_IO.openForAppend(p)
      },
      unlink: async (p) => {
        const name = rel(p)
        const script = name === 'updates/applying/apply.cmd' || name === 'updates/applying/apply.sh'
        const e = fault('unlink', p) ?? (held.has(name) ? injected('EBUSY', 'unlink') : null)
        if (e) throw e
        try {
          await NODE_APPLYING_IO.unlink(p)
        } catch (error) {
          if (script && (error as { code?: string }).code === 'ENOENT') scriptsGone++
          throw error
        }
        if (name === 'updates/applying/handoff.txt') applyDuring('i')
        if (name === 'updates/applying/journal.txt') {
          journalGone = true
          applyDuring('v-journal')
        }
        if (script) scriptsGone++
      },
      rmdir: async (p) => {
        const e = fault('rmdir', p)
        if (e) throw e
        return NODE_APPLYING_IO.rmdir(p)
      },
      rename: async (a, b) => {
        if (rel(a) === 'updates/applying/apply.lock.d/owner') applyDuring('iii-judged')
        const e = fault('rename', a)
        if (e) throw e
        return NODE_APPLYING_IO.rename(a, b)
      }
    }
  })
  const startHook: typeof step1 = {
    ...step1,
    decide: (facts) => {
      const decision = step1.decide(facts)
      if (decision.kind === 'remove') applyDuring('decision')
      return decision
    }
  }
  const log = join(root, 'updates', 'update.log')
  const before = lines(log).length
  const mono = { value: 1_000 }
  // T7.9 part B (record row "Older than the drive": "the start's answer and the service's are one read"): the start's
  // older-than-drive answer, from one listing of the root made before the service is built, as the deps module makes it
  // (`update-service-deps.ts`); the service's step (0) takes it. _Was:_ `olderThanDrive: () => null`.
  const startAnswer = olderThanDrive({ platform: OS, runningVersion: semver('1.0.0'), rootApps: rootApps(root) })
  const service = createUpdateService({
    paths: { rootPath: root, configPath: join(root, 'config'), isPreparedDrive: true },
    keys: KEYS,
    runningVersion: semver('1.0.0'),
    host: { platform: OS, osVersion: () => (OS === 'linux' ? null : '10.0.26300'), glibc: () => (OS === 'linux' ? '2.39' : null), uiLanguage: () => 'en' },
    clock: { now: () => Date.parse('2026-11-27T10:00:00Z'), monotonic: () => mono.value },
    reads: { policy: readUpdatePolicy, driveRelease: readDriveRelease, rootApps, kitSupport: readKitSupport, buildDate: () => null },
    chooseFile: async () => null,
    appendLog: appendUpdateLogLine,
    fs: { bundle: NODE_BUNDLE_FS, staging: NODE_STAGING_FS, start: NODE_START_FS },
    startHook,
    handoff: { step1, olderThanDrive: () => startAnswer, driveApp: () => c.host?.driveApp !== false, syncedFolder: async () => false, computer: () => ({ os: OS, boot: BOOT }) }
  })
  const first = await service.status()
  // A call case: its drive in place once the start step has ended (both parts).
  if (c.atStart !== undefined) {
    for (const [path] of Object.entries(c.atStart.set ?? {})) {
      rmSync(join(root, ...fill(path).split('/')), { recursive: true, force: true })
      const spec = entries.get(fill(path))
      if (spec) writeEntry(root, outside, path, spec)
    }
  }
  const e = c.expect
  let answer: Json | null = null
  if (c.event?.action === 'continue') answer = (await service.handoff({ action: 'continue' })) as unknown as Json
  void first
  if (e.log !== undefined) expect(lines(log).slice(before), 'update.log').toEqual(e.log.map(fill))
  if (e.removed !== undefined) {
    let gone = false
    try {
      lstatSync(join(root, 'updates', 'applying'))
    } catch {
      gone = true
    }
    expect(gone, 'removed').toBe(e.removed)
  }
  if (e.answer !== undefined) expect(answer?.kind).toBe(e.answer)
  if (e.code !== undefined) expect((answer?.refusal as { code?: string } | undefined)?.code).toBe(e.code)
  mono.value += 1_000
  const status = (await service.status()).drive as unknown as Json
  // T7.9 part B builds `olderThanDrive`: every status key of the case is compared. _Was:_ `olderThanDrive` skipped.
  // P8 (T7.5b; record 5.7 `offer` (P8 adds)): `continue` gains `mode` and `to`, `forward` and null where handoff.txt reads
  // no `mode back`, as no case here does (the golden holds P7's shape).
  const p8 = (key: string, value: unknown): unknown =>
    key === 'offer' && (value as { kind?: unknown } | null)?.kind === 'continue' ? { ...(value as object), mode: 'forward', to: null } : value
  for (const [key, value] of Object.entries(e.status ?? {})) expect(status[key], `status ${key}`).toEqual(p8(key, value))
  if (e.continueAnswers !== undefined) expect((await service.handoff({ action: 'continue' })).kind, 'continue').toBe(e.continueAnswers)
  if (e.import !== undefined) {
    const imported = (await service.importFile()) as unknown as { kind: string; refusal?: { code: string } }
    if (e.import === null) expect(imported.kind, 'import goes on to its dialog').toBe('closed')
    else expect(imported.refusal?.code).toBe(e.import)
  }
}

const hostsOf = (c: Case): Os[] => (c.host?.os === undefined ? ['win32', 'darwin', 'linux'] : Array.isArray(c.host.os) ? c.host.os : [c.host.os])
// T7.9 part B: `s1-older-than-drive-start-removes-nothing` runs (the start step's (0) is built). _Was:_ a `LATER` map
// that skipped it as T7.9's.
for (const [file, cases] of [
  ['decision.json', read<{ cases: Case[] }>('step1-removal/decision.json').cases],
  ['removal.json', read<{ cases: Case[] }>('step1-removal/removal.json').cases]
] as const)
  describe(`step (1) through the service (${file})`, () => {
    for (const c of cases) {
      if (!hostsOf(c).includes(OS)) it.skip(`${c.id}: runs on the ${hostsOf(c).join(' and ')} legs`, () => undefined)
      else it(c.id, () => runCase(c))
    }
  })

// This file's own row (T7.1 A1 review A-6; the row "Step (1)'s place in the start step": "its listing (at most 64
// entries; a folder that holds more decides nothing, as a failed read of `handoff.txt` does"): no removal, no sweep, no
// confirmation, `offer` null, and `app.log` says why.
describe('step (1) through the service: an updates/applying/ of more than 64 entries', () => {
  it('a finished folder of 64 more names decides nothing: it stays, offer null, import UPD-IN-PROGRESS, continue none, an app.log line', async () => {
    const warn = vi.spyOn(log, 'warn').mockImplementation(() => undefined)
    try {
      const more = Object.fromEntries(Array.from({ length: 64 }, (_x, i) => [`updates/applying/x-${String(i + 1).padStart(2, '0')}`, { empty: true }]))
      await runCase({ id: 'more-than-64', drive: { base: 'finished', set: more }, expect: { removed: false, log: [], status: { offer: null, inProgress: true, staged: null }, import: 'UPD-IN-PROGRESS', continueAnswers: 'none' } })
      expect(warn.mock.calls.filter(([text]) => text === 'Update service: step (1) found more than 64 entries in updates/applying/')).toHaveLength(1)
    } finally {
      warn.mockRestore()
    }
  })
})

// OS-B (P11a T11.8; plan :1278, A3 (3); T7.8 review 2, "What no row holds" 2): one past each bound of `os` and `boot` as
// step (1) reads them, through runCase and the goldens' host rule. The verdicts are the record's (docs/app-updates.md),
// not the code's:
// - the bounds, :1545: "an `os` that is not 1 to 16 of `[a-z0-9]`, or a `boot` that is not 1 to 12 decimal digits, is
//   unusable and reads as absent, so the file names no computer"; :1605 ("Reading `handoff.txt`"): "an unusable `pid`,
//   `os` or `boot` reads as absent"; an `owner` is read in "§5.3's `key value` form" (:1577 A3 (3));
// - an absent `boot`, :1577 A3 (b) (4): every try is spent only when `handoff.txt` "names this system's `os` and a `boot`
//   within 300 s of this computer's" and finish-1 to finish-3 all exist (or launch-1 to launch-3 do), and the first
//   condition that fails leaves "the folder as it is": no removal, no `applying-removed` line;
// - an absent `os` in a lock folder's `owner`, :1577 A3 (3): "A lock folder with no readable `owner`, or whose `owner`
//   names no `os` or no usable `pid`, counts as live at the first look and as dead when a second look, at least 2 s later
//   and in the same removal, finds it the same"; an `owner` written meanwhile is not the same, so the folder stays. On
//   Windows no lock folder counts as live (:1577, RM3 (a)): that row runs on the macOS and Linux legs.
describe('step (1) through the service: one past the bounds of `os` and `boot` (OS-B)', () => {
  const owner = (os: string): Json => ({ lines: ['pid {pid.live}', `os ${os}`, 'boot {boot}', 'lstart Mon Nov 30 10:00:00 2026'], eol: 'lf' })
  const rows: Case[] = [
    {
      id: 'os-b-owner-os-of-17-characters-names-no-os',
      host: { os: ['darwin', 'linux'] },
      drive: { base: 'finished', set: { 'updates/applying/apply.lock.d/owner': owner('abcdefghijklmnopq') } },
      event: { during: [{ after: 'first-look', set: { 'updates/applying/apply.lock.d/owner': owner('{os}') } }] },
      expect: { removed: false, log: [] }
    },
    {
      // 13 digits whose number is this computer's boot (leading zeros dropped, :1545): only the length is out of bounds.
      id: 'os-b-handoff-boot-of-13-digits-names-no-computer',
      drive: { base: 'stuck', set: { 'updates/applying/handoff.txt': { lines: ['pid {pid.dead}', 'version 1.1.0', 'budget 30', 'os {os}', `boot ${String(BOOT).padStart(13, '0')}`], eol: 'lf' } } },
      expect: { removed: false, log: [] }
    }
  ]
  for (const c of rows) {
    if (!hostsOf(c).includes(OS)) it.skip(`${c.id}: runs on the ${hostsOf(c).join(' and ')} legs`, () => undefined)
    else it(c.id, () => runCase(c))
  }
})
