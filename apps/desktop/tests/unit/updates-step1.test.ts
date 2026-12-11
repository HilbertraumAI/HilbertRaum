import { describe, expect, it } from 'vitest'
// Step (1) at its own boundary (app-update T7.1 part A1; record docs/app-updates.md §5.4 "A finished or dead
// `applying/`", "A3", "Step (1)'s place in the start step"): handoff.ts's createStep1, its decision and its staged
// removal, over real scratch folders and node:fs, for each of the three systems (the system is handed in, so a case of
// any system runs on any host). The goldens are the oracle: tests/fixtures/updates/step1-removal/ (decision.json,
// removal.json) on the drive states of ../handoff/bases.json and removal-bases.json. What a case says another process
// does (`during`), a held file (`held`), a call that fails (`faults`) and what `process.kill(pid, 0)` answers (`pids`)
// are placed by wrappers around the node:fs calls the module is handed (the module reads no test-only seam). The lines
// of update.log, the offer, the import's answer and "Continue the update"'s answer are the service's, held on this
// host's system in tests/integration/updates-step1-removal.test.ts.
import { createHash } from 'node:crypto'
import { lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readlinkSync, symlinkSync, utimesSync, writeFileSync, writeSync, closeSync, rmSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import {
  createStep1,
  NODE_APPLYING_IO,
  NODE_APPLYING_SYNC_IO,
  SECOND_LOOK_MS,
  type ApplyingIo,
  type ApplyingSyncIo,
  type Step1Decision,
  type Step1End
} from '../../src/main/services/updates/handoff'
import { tempRoot } from '../helpers/db-fixtures'
import { DESKTOP_ROOT } from '../helpers/repo-files'
import { envelopeBytes, makeBundleSigners } from '../helpers/update-bundles'

type Os = 'win32' | 'darwin' | 'linux'
type Json = Record<string, unknown>
const FIXTURES = join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates')
const read = (path: string): Json => JSON.parse(readFileSync(join(FIXTURES, path), 'utf8')) as Json
const BASES = read('handoff/bases.json') as { members: string[]; artifact: Record<Os, string>; bases: Record<string, { extends?: string; entries: Json }> }
const REMOVAL_BASES = read('step1-removal/removal-bases.json') as { bases: Record<string, { extends?: string; entries: Json }> }
const DECISION = read('step1-removal/decision.json') as { cases: Case[] }
const REMOVAL = read('step1-removal/removal.json') as { cases: Case[] }
const ALL_BASES = { ...BASES.bases, ...REMOVAL_BASES.bases }
const SIGNERS = makeBundleSigners() // in memory; nothing of them is written but the envelope's public signature
const OSES: Os[] = ['win32', 'darwin', 'linux']
const OTHER_OS: Record<Os, Os> = { win32: 'linux', darwin: 'win32', linux: 'darwin' }
const SCRIPT: Record<Os, string> = { win32: 'apply.cmd', darwin: 'apply.sh', linux: 'apply.sh' }
/** The pids a case names: the app's own and its parent's, one no process has, one that lives. */
const PIDS = { own: 41_001, parent: 41_000, dead: 41_999, live: 41_555 }
const BOOT = 1_764_000_000

interface During {
  after: string
  set?: Json
  touch?: string
  held?: string[]
}
interface Case {
  id: string
  host?: { os?: Os | Os[]; driveApp?: boolean }
  drive: { base: string; set?: Json }
  event?: { start?: boolean; action?: 'continue'; during?: During[]; held?: string[]; pids?: Record<string, string> }
  faults?: Array<{ op: string; path: string; code: string; syscall: string }>
  pids?: Record<string, string>
  expect: {
    decides?: string
    removed?: boolean
    cutShort?: boolean
    appLog?: 'code-and-syscall' | 'live-lock'
    log?: Array<string | { line: string }>
    order?: Array<[string, string]>
    never?: string[]
    secondLookAfterAtLeastSeconds?: number
    after?: { paths?: Record<string, Json>; rest?: string; only?: Record<string, string[]> }
  }
}

// ---- the drive, as the shared schema builds it

const fill = (text: string, os: Os): string =>
  text
    .replace(/\{artifact:([^}]+)\}/g, (_m, v: string) => BASES.artifact[os].replace('<v>', v))
    .replaceAll('{other.script}', SCRIPT[os] === 'apply.cmd' ? 'apply.sh' : 'apply.cmd')
    .replaceAll('{script}', SCRIPT[os])
    .replaceAll('{other.os}', OTHER_OS[os])
    .replaceAll('{os}', os)
    .replaceAll('{pid.dead}', String(PIDS.dead))
    .replaceAll('{pid.live}', String(PIDS.live))
    .replaceAll('{ppid}', String(PIDS.parent))
    .replaceAll('{pid}', String(PIDS.own))
    .replace(/\{boot([+-]\d+)?\}/g, (_m, d: string | undefined) => String(BOOT + Number(d ?? 0)))

function entriesOf(base: string): Map<string, Json | null> {
  const b = ALL_BASES[base]
  if (b === undefined) throw new Error(`no base ${base}`)
  const out = b.extends ? entriesOf(b.extends) : new Map<string, Json | null>()
  for (const [path, value] of Object.entries(b.entries)) setPath(out, path, value as Json | null)
  return out
}

function setPath(entries: Map<string, Json | null>, path: string, value: Json | null): void {
  for (const key of [...entries.keys()]) if (key === path || key.startsWith(`${path}/`)) entries.delete(key)
  if (value !== null) entries.set(path, value)
}

/** A member's bytes (each its own), as the staged update and a `script` entry hold them. */
const memberBytes = (name: string): Buffer => Buffer.from(`${name}: a member of the test drive\n`.repeat(3), 'latin1')

interface Drive {
  dir: string
  root: string
  outside: string
  os: Os
  at(rel: string): string
  rel(path: string): string
}

function makeDrive(os: Os): Drive {
  const dir = tempRoot('updates-step1')
  const root = join(dir, 'drive')
  const outside = join(dir, 'outside')
  mkdirSync(root)
  mkdirSync(outside)
  return { dir, root, outside, os, at: (rel) => join(root, ...rel.split('/')), rel: (path) => relative(root, path).split(sep).join('/') }
}

function stagedUpdate(drive: Drive, rel: string, version: string): void {
  const dir = drive.at(rel)
  mkdirSync(join(dir, 'files'), { recursive: true })
  const files = BASES.members.map((name) => {
    const real = name.replace('1.1.0', version)
    const bytes = memberBytes(real)
    writeFileSync(join(dir, 'files', real), bytes)
    return { name: real, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }
  })
  const payload = { format: 1, product: 'hilbertraum', kind: 'release', channel: 'stable', version, issued: '2026-11-20T08:00:00Z', files }
  writeFileSync(join(dir, 'hilbertraum-release.dsse.json'), envelopeBytes(Buffer.from(JSON.stringify(payload)), { sign: 'test' }, SIGNERS))
  writeFileSync(join(dir, 'staged.json'), JSON.stringify({ format: 1, version, files }))
  writeFileSync(join(dir, 'staged.txt'), files.map((f) => `${f.size} ${f.name}\n`).join(''))
}

/** A folder outside the drive that a link or junction reaches: it holds what a script's folder would. */
function outsideFolder(drive: Drive, name: string): string {
  const target = join(drive.outside, name)
  mkdirSync(target, { recursive: true })
  writeFileSync(join(target, 'handoff.txt'), fill('pid {pid.dead}\nversion 1.1.0\n', drive.os))
  for (const script of ['apply.cmd', 'apply.sh', 'done']) writeFileSync(join(target, script), memberBytes(script))
  writeFileSync(join(target, 'owner'), fill('pid {pid.live}\nos {os}\nboot {boot}\n', drive.os))
  return target
}

function writeEntry(drive: Drive, rawPath: string, spec: Json): void {
  const path = drive.at(fill(rawPath, drive.os))
  mkdirSync(dirname(path), { recursive: true })
  if (spec.dir === true) mkdirSync(path, { recursive: true })
  else if (typeof spec.text === 'string') writeFileSync(path, Buffer.from(fill(spec.text, drive.os), 'latin1'))
  else if (Array.isArray(spec.lines)) {
    const eol = spec.eol === 'crlf' ? '\r\n' : '\n'
    writeFileSync(path, Buffer.from((spec.lines as string[]).map((l) => fill(l, drive.os) + eol).join(''), 'latin1'))
  } else if (typeof spec.hex === 'string') writeFileSync(path, Buffer.from(spec.hex, 'hex'))
  else if (spec.empty === true) writeFileSync(path, '')
  else if (typeof spec.file === 'string') writeFileSync(path, Buffer.from(`file ${spec.file}\n`, 'latin1'))
  else if (typeof spec.script === 'string') writeFileSync(path, memberBytes(spec.script))
  else if (typeof spec.link === 'string' || typeof spec.junction === 'string') {
    const name = (spec.link ?? spec.junction) as string
    const target = spec.outside === true ? outsideFolder(drive, name) : drive.at(name)
    mkdirSync(target, { recursive: true })
    symlinkSync(target, path, process.platform === 'win32' ? 'junction' : 'dir')
  } else if (typeof spec.stagedUpdate === 'object' && spec.stagedUpdate !== null) stagedUpdate(drive, rawPath, (spec.stagedUpdate as { version: string }).version)
  else throw new Error(`an entry this harness does not build: ${JSON.stringify(spec)}`)
}

function buildDrive(drive: Drive, entries: Map<string, Json | null>): void {
  for (const [path, spec] of [...entries].sort(([a], [b]) => a.localeCompare(b))) if (spec !== null) writeEntry(drive, path, spec)
}

/** A tree as lstat sees it, never through a link (bytes by their hash). */
function snapshot(path: string): unknown {
  let info
  try {
    info = lstatSync(path)
  } catch {
    return 'absent'
  }
  if (info.isSymbolicLink()) return { link: readlinkSync(path) }
  if (info.isDirectory()) return { dir: readdirSync(path).sort().map((name) => [name, snapshot(join(path, name))]) }
  return { file: createHash('sha256').update(readFileSync(path)).digest('hex') }
}

function flat(path: string, prefix: string, out: Map<string, string>): Map<string, string> {
  const s = snapshot(path) as { dir?: Array<[string, unknown]> } | string
  if (typeof s === 'object' && s !== null && Array.isArray(s.dir)) {
    out.set(prefix, 'dir')
    for (const [name] of s.dir) flat(join(path, name), prefix === '' ? name : `${prefix}/${name}`, out)
  } else out.set(prefix, JSON.stringify(s))
  return out
}

// ---- the wrappers: faults, held files, what another process does meanwhile, and every removal in order

interface Run {
  drive: Drive
  events: string[]
  delays: number[]
  during: During[]
  held: Set<string>
  /** What another process wrote meanwhile, as it wrote it (its `unchanged` is these bytes). */
  written: Map<string, string>
}

const failure = (code: string, syscall: string): Error => Object.assign(new Error(`injected ${code}`), { code, syscall })

function applyDuring(run: Run, step: string): void {
  for (const d of run.during.filter((x) => x.after === step)) {
    for (const [path, value] of Object.entries(d.set ?? {})) {
      const at = run.drive.at(fill(path, run.drive.os))
      if (value === null) rmSync(at, { recursive: true, force: true })
      else writeEntry(run.drive, path, value as Json)
      run.written.set(fill(path, run.drive.os), JSON.stringify(snapshot(at)))
    }
    if (d.touch !== undefined) {
      const at = run.drive.at(d.touch)
      const fd = openSync(at, 'r+')
      writeSync(fd, readFileSync(at), 0, readFileSync(at).length, 0)
      closeSync(fd)
      const later = new Date(Date.now() + 60_000)
      utimesSync(at, later, later)
    }
    for (const path of d.held ?? []) run.held.add(path)
  }
}

function wrap(run: Run, c: Case): { sync: ApplyingSyncIo; io: ApplyingIo } {
  const faults = c.faults ?? []
  const fault = (op: string, path: string): Error | null => {
    const f = faults.find((x) => x.op === op && x.path === run.drive.rel(path))
    return f === undefined ? null : failure(f.code, f.syscall)
  }
  const held = (path: string): boolean => run.held.has(run.drive.rel(path))
  const applying = run.drive.at('updates/applying')
  // The staged removal's listings of updates/applying/, counted from the scripts' removal in (iii): the first is (iii)'s
  // own (its lock forms), the second (iv)'s look, the third (v)'s.
  let scriptsGone = 0
  let journalGone = false
  let listingsAfter = 0
  const beforeListing = (path: string): void => {
    if (path !== applying) return
    if (scriptsGone >= 2) {
      listingsAfter++
      if (listingsAfter === 2) applyDuring(run, 'iii')
      if (listingsAfter === 3) applyDuring(run, 'iv')
    }
  }
  const afterListing = (path: string): void => {
    if (path === applying && journalGone) {
      journalGone = false
      applyDuring(run, 'v-listing')
    }
  }
  const sync: ApplyingSyncIo = {
    lstat: (path) => {
      const e = fault('lstat', path)
      if (e) throw e
      return NODE_APPLYING_SYNC_IO.lstat(path)
    },
    readdir: (path) => NODE_APPLYING_SYNC_IO.readdir(path),
    realFolder: (root, path) => NODE_APPLYING_SYNC_IO.realFolder(root, path),
    readText: (path) => {
      const e = fault('read', path) as (Error & { code: string; syscall: string }) | null
      return e ? { kind: 'failed', cause: { code: e.code, syscall: e.syscall } } : NODE_APPLYING_SYNC_IO.readText(path)
    },
    openForAppend: (path) => {
      if (held(path)) throw failure('EBUSY', 'open')
      NODE_APPLYING_SYNC_IO.openForAppend(path)
    }
  }
  const io: ApplyingIo = {
    lstat: async (path) => {
      const e = fault('lstat', path)
      if (e) throw e
      return NODE_APPLYING_IO.lstat(path)
    },
    readdir: async (path) => {
      beforeListing(path)
      const names = await NODE_APPLYING_IO.readdir(path)
      afterListing(path)
      return names
    },
    realFolder: (root, path) => NODE_APPLYING_IO.realFolder(root, path),
    readText: async (path) => {
      const e = fault('read', path) as (Error & { code: string; syscall: string }) | null
      return e ? { kind: 'failed', cause: { code: e.code, syscall: e.syscall } } : NODE_APPLYING_IO.readText(path)
    },
    openForAppend: async (path) => {
      if (held(path)) throw failure('EBUSY', 'open')
      await NODE_APPLYING_IO.openForAppend(path)
    },
    unlink: async (path) => {
      const rel = run.drive.rel(path)
      const e = fault('unlink', path) ?? (held(path) ? failure('EBUSY', 'unlink') : null)
      run.events.push(rel)
      if (e) throw e
      await NODE_APPLYING_IO.unlink(path)
      if (rel === 'updates/applying/handoff.txt') applyDuring(run, 'i')
      if (rel === 'updates/applying/journal.txt') {
        journalGone = true
        applyDuring(run, 'v-journal')
      }
      if (rel === 'updates/applying/apply.cmd' || rel === 'updates/applying/apply.sh') scriptsGone++
    },
    rmdir: async (path) => {
      run.events.push(`rmdir ${run.drive.rel(path)}`)
      const e = fault('rmdir', path)
      if (e) throw e
      await NODE_APPLYING_IO.rmdir(path)
    },
    rename: async (from, to) => {
      if (run.drive.rel(from) === 'updates/applying/apply.lock.d/owner') applyDuring(run, 'iii-judged')
      run.events.push(`rename ${run.drive.rel(from)} to ${to.split(/[\\/]/).at(-1)}`)
      const e = fault('rename', from)
      if (e) throw e
      await NODE_APPLYING_IO.rename(from, to)
    }
  }
  // (iii)'s script removals count even when a script is already gone (ENOENT from the real unlink).
  const unlink = io.unlink
  io.unlink = async (path) => {
    try {
      await unlink(path)
    } catch (error) {
      if ((error as { code?: string }).code === 'ENOENT' && /apply\.(cmd|sh)$/.test(path)) scriptsGone++
      throw error
    }
  }
  return { sync, io }
}

// ---- one case

const hostsOf = (c: Case): Os[] => (c.host?.os === undefined ? OSES : Array.isArray(c.host.os) ? c.host.os : [c.host.os])

/** What the reader's `decides` names, from the decision and how its removal ended. */
function decidesOf(decision: Step1Decision, end: Step1End | null): string {
  if (decision.kind === 'held' && decision.why === 'live-lock') return 'left-to-its-script'
  if (decision.kind !== 'remove') return 'none'
  return end?.kind === 'stayed' ? 'left-to-its-script' : decision.plan.decides
}

/** What a case's `given` adds in words, as entries (the 64-entry limit of A3 (1)). */
const GIVEN: Record<string, Record<string, Json>> = {
  's1-not-stuck-65-entries': Object.fromEntries(Array.from({ length: 59 }, (_x, i) => [`updates/applying/._m${String(i + 1).padStart(2, '0')}`, { empty: true }])),
  's1-stuck-64-entries': Object.fromEntries(Array.from({ length: 58 }, (_x, i) => [`updates/applying/._m${String(i + 1).padStart(2, '0')}`, { empty: true }]))
}

async function runCase(c: Case, os: Os): Promise<void> {
  const drive = makeDrive(os)
  const entries = entriesOf(c.drive.base)
  for (const [path, value] of Object.entries({ ...(c.drive.set ?? {}), ...(GIVEN[c.id] ?? {}) })) setPath(entries, fill(path, os), value as Json | null)
  buildDrive(drive, entries)
  const continued = c.event?.action === 'continue'
  const before = flat(drive.root, '', new Map())
  const outsideBefore = snapshot(drive.outside)
  const run: Run = { drive, events: [], delays: [], during: c.event?.during ?? [], held: new Set(c.event?.held ?? []), written: new Map() }
  const pids = { ...(c.pids ?? {}), ...(c.event?.pids ?? {}) }
  const live = new Set([PIDS.own, PIDS.parent, PIDS.live, ...Object.entries(pids).filter(([, v]) => v !== 'ESRCH').map(([k]) => Number(fill(k, os)))])
  const { sync, io } = wrap(run, c)
  const step1 = createStep1({
    platform: os,
    computer: () => ({ os, boot: BOOT }),
    pids: { own: PIDS.own, parent: PIDS.parent },
    driveApp: () => c.host?.driveApp !== false,
    signal: (pid) => (live.has(pid) ? 'live' : 'dead'),
    delay: async (ms) => {
      run.delays.push(ms)
      applyDuring(run, 'first-look')
    },
    sync,
    io
  })
  const facts = { root: drive.root, updatesDir: drive.at('updates'), mode: continued ? ('continue' as const) : ('start' as const) }
  const decision = continued ? await step1.decideNow(facts) : step1.decide(facts)
  if (decision.kind === 'remove') applyDuring(run, 'decision')
  const end = decision.kind === 'remove' ? await step1.remove(decision.plan) : null
  const e = c.expect
  const gone = snapshot(drive.at('updates/applying')) === 'absent'
  if (e.decides !== undefined) expect(decidesOf(decision, end), 'decides').toBe(e.decides)
  if (e.removed !== undefined) expect(gone, 'removed').toBe(e.removed)
  // The line the service writes names the plan's version and reason (the service's own test holds the line itself).
  const removedLine = (e.log ?? []).map((l) => (typeof l === 'string' ? l : l.line)).find((l) => l.includes(' applying-removed '))
  if (removedLine !== undefined) {
    expect(decision.kind).toBe('remove')
    if (decision.kind === 'remove') expect(`version=${decision.plan.version ?? 'unknown'} reason=${decision.plan.reason}`).toBe(removedLine.split(' applying-removed ')[1])
  }
  if (e.cutShort === true) expect(end?.kind, 'cut short').toBe('cut-short')
  if (e.appLog === 'live-lock') expect(end).toEqual({ kind: 'cut-short', cause: 'live-lock' })
  if (e.appLog === 'code-and-syscall') {
    const cause = end?.kind === 'cut-short' ? end.cause : decision.kind === 'held' && decision.why === 'read-failed' ? decision.cause : null
    expect(cause, 'a cause with a code and a system call').toMatchObject({ code: expect.any(String), syscall: expect.any(String) })
  }
  if (e.secondLookAfterAtLeastSeconds !== undefined) expect(Math.min(...run.delays)).toBeGreaterThanOrEqual(e.secondLookAfterAtLeastSeconds * 1000)
  if (e.secondLookAfterAtLeastSeconds !== undefined) expect(SECOND_LOOK_MS).toBeGreaterThanOrEqual(e.secondLookAfterAtLeastSeconds * 1000)
  for (const [earlier, later] of e.order ?? []) {
    const a = run.events.indexOf(fill(earlier, os))
    const b = run.events.indexOf(fill(later, os))
    expect(a, `${earlier} happens`).toBeGreaterThanOrEqual(0)
    expect(b, `${later} happens after ${earlier}`).toBeGreaterThan(a)
  }
  for (const words of e.never ?? []) {
    if (words.startsWith('an unlink of ')) expect(run.events).not.toContain(words.slice('an unlink of '.length))
    else expect(snapshot(drive.outside), words).toEqual(outsideBefore)
  }
  // Step (1)'s own paths: updates/applying and what lies in it (the sweep's removals and the lines are the service's).
  const own = (path: string): boolean => path === 'updates/applying' || path.startsWith('updates/applying/')
  const after = flat(drive.root, '', new Map())
  const changedMeanwhile = run.during.flatMap((d) => [...Object.keys(d.set ?? {}), ...(d.touch === undefined ? [] : [d.touch])]).map((p) => fill(p, os))
  const named = [...Object.keys(e.after?.paths ?? {}).map((p) => fill(p, os)), ...changedMeanwhile, 'updates/update.log', 'updates/last-result.txt']
  for (const [rawPath, want] of Object.entries(e.after?.paths ?? {})) {
    const path = fill(rawPath, os)
    if (!own(path)) continue
    const now = snapshot(drive.at(path))
    if (want.absent === true) expect(now, path).toBe('absent')
    else if (want.unchanged === true) expect(after.get(path), path).toBe(run.written.get(path) ?? before.get(path))
    else if (want.empty === true) expect(now, path).toEqual({ file: createHash('sha256').update('').digest('hex') })
    else if (Array.isArray(want.lines)) {
      const eol = want.eol === 'crlf' ? '\r\n' : '\n'
      expect(readFileSync(drive.at(path), 'latin1'), path).toBe((want.lines as string[]).map((l) => fill(l, os) + eol).join(''))
    }
  }
  for (const [folder, names] of Object.entries(e.after?.only ?? {})) expect(readdirSync(drive.at(folder)).sort(), `${folder} holds only these`).toEqual([...names].sort())
  if (e.after?.rest === 'unchanged') {
    const inNamed = (p: string): boolean => named.some((n) => p === n || p.startsWith(`${n}/`))
    for (const [path, value] of before) if (own(path) && !inNamed(path)) expect(after.get(path), `${path} stays`).toBe(value)
  }
}

// ---- the rows

/** The case the older-than-drive check owns (T7.9: the start step's (0) runs before step (1)). */
const LATER_OWNERS: Record<string, string> = { 's1-older-than-drive-start-removes-nothing': 'T7.9' }

describe('step (1)\u{2019}s decision on each system (decision.json)', () => {
  const rows = DECISION.cases.filter((c) => LATER_OWNERS[c.id] === undefined).flatMap((c) => hostsOf(c).map((os) => [`${c.id} (${os})`, c, os] as const))
  it.each(rows)('%s', async (_label, c, os) => runCase(c, os))

  it('the one case it leaves is a later owner\u{2019}s, by its id', () => {
    expect(DECISION.cases.filter((c) => LATER_OWNERS[c.id] !== undefined).map((c) => c.id)).toEqual(Object.keys(LATER_OWNERS))
  })
})

describe('step (1)\u{2019}s staged removal on each system (removal.json)', () => {
  const rows = REMOVAL.cases.flatMap((c) => hostsOf(c).map((os) => [`${c.id} (${os})`, c, os] as const))
  it.each(rows)('%s', async (_label, c, os) => runCase(c, os))
})
