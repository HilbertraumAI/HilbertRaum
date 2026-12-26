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
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { linkSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readlinkSync, symlinkSync, utimesSync, writeFileSync, writeSync, closeSync, rmSync } from 'node:fs'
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
import { rootApps } from '../../src/main/services/updates/drive-release'
import { olderThanDrive } from '../../src/main/services/updates/older-than-drive'
import { tempRoot } from '../helpers/db-fixtures'
import { DESKTOP_ROOT } from '../helpers/repo-files'
import { envelopeBytes, makeBundleSigners } from '../helpers/update-bundles'
import { semver } from '../helpers/update-inputs'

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
    /** This file's own rows: the decision's kind (`held:<why>` for a held one) and how the removal ended. */
    decision?: string
    end?: Step1End['kind']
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
  if (typeof spec.hardLink === 'string' || typeof spec.fileLink === 'string') {
    // This file's own rows (T-2): a second name of a file outside the drive, or a link to it; the file holds `text`.
    const target = join(drive.outside, (spec.hardLink ?? spec.fileLink) as string)
    writeFileSync(target, Buffer.from(fill(String(spec.text ?? ''), drive.os), 'latin1'))
    if (typeof spec.hardLink === 'string') linkSync(target, path)
    else symlinkSync(target, path, 'file')
  } else if (spec.dir === true) mkdirSync(path, { recursive: true })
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
  else if (spec.pipe === true) execFileSync('mkfifo', [path])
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
  if (!info.isFile()) return { other: String(info.ino) } // a pipe (T-2's rows): never opened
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
    readdir: (path, max) => NODE_APPLYING_SYNC_IO.readdir(path, max),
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
    readdir: async (path, max) => {
      beforeListing(path)
      const names = await NODE_APPLYING_IO.readdir(path, max)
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
      const owner = run.drive.rel(from) === 'updates/applying/apply.lock.d/owner'
      if (owner) applyDuring(run, 'iii-judged')
      run.events.push(`rename ${run.drive.rel(from)} to ${to.split(/[\\/]/).at(-1)}`)
      const e = fault('rename', from)
      if (e) throw e
      await NODE_APPLYING_IO.rename(from, to)
      // This file's own point (no golden case names it): right after the app's rename took the owner.
      if (owner) applyDuring(run, 'iii-taken')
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
  if (e.decision !== undefined) expect(decision.kind === 'held' ? `held:${decision.why}` : decision.kind, 'the decision').toBe(e.decision)
  if (e.end !== undefined) expect(end?.kind ?? null, 'how the removal ended').toBe(e.end)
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
  if (e.secondLookAfterAtLeastSeconds !== undefined) expect(run.delays.length, 'a second look waited').toBeGreaterThan(0)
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

/** The case the start step's (0) decides before step (1) is asked (T7.9 part B; record §4.5 "The start step" (0)): run
 *  by the describe after this one. _Was:_ `LATER_OWNERS`, which left it to T7.9. */
const STEP_ZERO = 's1-older-than-drive-start-removes-nothing'

describe('step (1)\u{2019}s decision on each system (decision.json)', () => {
  const rows = DECISION.cases.filter((c) => c.id !== STEP_ZERO).flatMap((c) => hostsOf(c).map((os) => [`${c.id} (${os})`, c, os] as const))
  it.each(rows)('%s', async (_label, c, os) => runCase(c, os))

  it('the one case it leaves is step (0)\u{2019}s, by its id', () => {
    expect(DECISION.cases.filter((c) => c.id === STEP_ZERO).map((c) => c.id)).toEqual([STEP_ZERO])
  })
})

// T7.9 part B: the case's drive on each system, read by the check step (0) asks (`olderThanDrive` over `rootApps`, as the
// deps module reads it): a root artifact of this system's app at 1.2.0 above the running 1.0.0 answers the golden's
// version. That step (1) is then never asked (it would remove the stray `updates/applying` file: `s1-not-a-folder-…`) and
// that nothing on the drive changes are the service's, run by the integration file on this host's system
// (tests/integration/updates-step1-removal.test.ts): this row calls only the check, which writes nothing.
describe('step (0) before step (1): a start older than the drive (T7.9 part B)', () => {
  const c = DECISION.cases.find((x) => x.id === STEP_ZERO)!
  it.each(OSES)(`${STEP_ZERO} (%s): the check answers the golden\u{2019}s version on each system`, (os) => {
    const drive = makeDrive(os)
    const entries = entriesOf(c.drive.base)
    for (const [path, value] of Object.entries(c.drive.set ?? {})) setPath(entries, fill(path, os), value as Json | null)
    buildDrive(drive, entries)
    const status = (c.expect as { status?: { olderThanDrive?: unknown } }).status
    // The golden's words this row reads as its premise (step (1) decides nothing, nothing removed): a guard against a
    // golden edit that would leave the row's oracle stale, not a check of the code.
    expect([c.expect.decides, c.expect.removed]).toEqual(['none', false])
    expect(olderThanDrive({ platform: os, runningVersion: semver('1.0.0'), rootApps: rootApps(drive.root) })).toEqual(status?.olderThanDrive)
  })
})

describe('step (1)\u{2019}s staged removal on each system (removal.json)', () => {
  const rows = REMOVAL.cases.flatMap((c) => hostsOf(c).map((os) => [`${c.id} (${os})`, c, os] as const))
  it.each(rows)('%s', async (_label, c, os) => runCase(c, os))
})

// ---- this file's own rows (T7.1 part A1, fix round 1: the class-A review's A-1, A-2, A-6, A-7, A-9 and T-2; no golden
// case holds these inputs, so each row names the record's words it holds)

const POSIX: Os[] = ['darwin', 'linux']
const LOCK = 'updates/applying/apply.lock.d'
const OWNER_OF = (pid: string): Json => ({ lines: [`pid ${pid}`, 'os {os}', 'boot {boot}'], eol: 'lf' })
const KEPT = (...names: string[]): Record<string, Json> => Object.fromEntries(names.map((name) => [`updates/applying/${name}`, { unchanged: true }]))
const GONE = (...names: string[]): Record<string, Json> => Object.fromEntries(names.map((name) => [`updates/applying/${name}`, { absent: true }]))
/** "dead" (§5.4 "A finished or dead `applying/`"): no script for this system and none to re-copy (nothing staged), a
 *  journal that names the version. */
const DEAD_SET: Json = { 'updates/applying/apply.cmd': null, 'updates/applying/apply.sh': null, 'updates/staging': null, 'updates/applying/journal.txt': { lines: ['journal 1', 'version 1.1.0'], eol: 'lf' }, 'updates/applying/step-saved': { empty: true } }
const STAYED = { decides: 'left-to-its-script', end: 'stayed' as const, removed: false, log: [] }

/** A-1 (record §5.4 "Step (1)'s place in the start step" (ii), (iv); A3 (3)): a lock folder with no readable `owner` counts
 *  as live at a look, and only (0) makes a second look; so one that appears after (i) ends the step at (ii), one that
 *  appears after (iii) ends it at (iv), and one (0) judged dead that changes after (i) is live again at (ii). The review's
 *  probe 1, as rows. */
const A1_ROWS: Case[] = [
  { id: 'a1-finished-owner-less-lock-after-i', host: { os: POSIX }, drive: { base: 'finished' }, event: { start: true, during: [{ after: 'i', set: { [LOCK]: { dir: true } } }] }, expect: { ...STAYED, after: { paths: { ...GONE('handoff.txt'), ...KEPT('apply.cmd', 'apply.sh', 'journal.txt', 'done') }, rest: 'unchanged' } } },
  { id: 'a1-finished-owner-less-lock-after-iii', host: { os: POSIX }, drive: { base: 'finished' }, event: { start: true, during: [{ after: 'iii', set: { [LOCK]: { dir: true } } }] }, expect: { ...STAYED, after: { paths: { ...GONE('handoff.txt', 'apply.cmd', 'apply.sh'), ...KEPT('journal.txt', 'done', 'started') }, rest: 'unchanged' } } },
  { id: 'a1-dead-owner-less-lock-after-i', host: { os: POSIX }, drive: { base: 'applying', set: DEAD_SET }, event: { start: true, during: [{ after: 'i', set: { [LOCK]: { dir: true } } }] }, expect: { ...STAYED, after: { paths: { ...GONE('handoff.txt'), ...KEPT('journal.txt', 'step-saved', 'finish-1') }, rest: 'unchanged' } } },
  { id: 'a1-stuck-owner-less-lock-after-i', host: { os: POSIX }, drive: { base: 'stuck' }, event: { start: true, during: [{ after: 'i', set: { [LOCK]: { dir: true } } }] }, expect: { ...STAYED, after: { paths: { ...GONE('handoff.txt'), ...KEPT('apply.cmd', 'apply.sh', 'finish-1', 'finish-2', 'finish-3') }, rest: 'unchanged' } } },
  { id: 'a1-stuck-owner-less-lock-after-iii', host: { os: POSIX }, drive: { base: 'stuck' }, event: { start: true, during: [{ after: 'iii', set: { [LOCK]: { dir: true } } }] }, expect: { ...STAYED, after: { paths: { ...GONE('handoff.txt', 'apply.cmd', 'apply.sh'), ...KEPT('finish-1', 'finish-2', 'finish-3') }, rest: 'unchanged' } } },
  {
    id: 'a1-finished-lock-judged-dead-at-0-gains-seen-after-i',
    host: { os: POSIX },
    drive: { base: 'finished', set: { [LOCK]: { dir: true } } },
    event: { start: true, during: [{ after: 'i', set: { [`${LOCK}/seen.31337`]: { empty: true } } }] },
    expect: { ...STAYED, secondLookAfterAtLeastSeconds: 2, after: { paths: { ...GONE('handoff.txt'), ...KEPT('apply.cmd', 'apply.sh', 'journal.txt', 'done') }, rest: 'unchanged' } }
  }
]

/** A-2 (A3 (3), RM3: "dead whatever their `owner` says or lacks" on Windows; on macOS and Linux an `owner` that is no
 *  readable key file is the same when its `lstat` gives the same type, identity, size and times): an `owner` that is a
 *  folder is taken, and `owner.<pid>` goes by its own name, a folder by one `rmdir`. The review's probe 3, as rows. */
const A2_ROWS: Case[] = OSES.map((os) => ({
  id: `a2-finished-owner-is-a-folder-${os}`,
  host: { os },
  drive: { base: 'finished', set: { [`${LOCK}/owner`]: { dir: true } } },
  event: { start: true },
  expect: {
    decides: 'finished',
    end: 'removed',
    removed: true,
    log: ['r1-app {os} applying-removed version=1.1.0 reason=done'],
    order: [['rename updates/applying/apply.lock.d/owner to owner.41001', 'rmdir updates/applying/apply.lock.d/owner.41001']],
    ...(os === 'win32' ? {} : { secondLookAfterAtLeastSeconds: 2 }),
    after: { paths: { 'updates/applying': { absent: true } } }
  }
}))

/** A-2's other half (macOS and Linux): an `owner` folder swapped for another right after the take's rename is not "the
 *  same" (its identity differs), so the take puts the name back and the step ends; nothing in the lock folder goes. */
const A2_SWAP_ROWS: Case[] = [
  {
    id: 'a2-finished-owner-folder-swapped-after-the-rename',
    host: { os: POSIX },
    drive: { base: 'finished', set: { [`${LOCK}/owner`]: { dir: true } } },
    event: { start: true, during: [{ after: 'iii-taken', set: { [`${LOCK}/owner.41001`]: null } }, { after: 'iii-taken', set: { [`${LOCK}/owner.41001`]: { dir: true } } }] },
    expect: { ...STAYED, secondLookAfterAtLeastSeconds: 2, after: { paths: { [`${LOCK}/owner.41001`]: { absent: true }, ...KEPT('journal.txt', 'done') }, only: { [LOCK]: ['owner'] } } }
  }
]

/** A-9 ("Lock, bash" step (4); the staged removal's (iii)): a dead lock folder goes by the names the look that judged it
 *  listed and `owner.<pid>`; a name that came after that look stays, so the `rmdir` is refused and the step ends ("a
 *  holder wrote into it meanwhile"); an `owner` that came after the rename makes the folder live before any name goes. */
const A9_ROWS: Case[] = OSES.flatMap((os): Case[] => [
  {
    id: `a9-a-name-after-the-judging-look-stays-${os}`,
    host: { os },
    drive: { base: 'finished', set: { [`${LOCK}/owner`]: OWNER_OF('{pid.dead}') } },
    event: { start: true, during: [{ after: 'iii-judged', set: { [`${LOCK}/seen.4242`]: { empty: true } } }] },
    expect: { cutShort: true, removed: false, log: [], after: { paths: { [`${LOCK}/seen.4242`]: { unchanged: true }, [`${LOCK}/owner.41001`]: { absent: true }, [`${LOCK}/owner`]: { absent: true } } } }
  },
  {
    id: `a9-an-owner-after-the-rename-makes-it-live-${os}`,
    host: { os },
    drive: { base: 'finished', set: { [`${LOCK}/owner`]: OWNER_OF('{pid.dead}') } },
    event: { start: true, during: [{ after: 'iii-taken', set: { [`${LOCK}/owner`]: OWNER_OF('{pid.live}') } }] },
    expect: { ...STAYED, after: { paths: { [`${LOCK}/owner`]: { unchanged: true }, ...KEPT('journal.txt', 'done') } } }
  }
])

/** A-6 (the row "Step (1)'s place in the start step": "its listing (at most 64 entries; a folder that holds more decides
 *  nothing, as a failed read of `handoff.txt` does"): a finished folder of more than 64 entries is left. */
const A6_ROWS: Case[] = OSES.map((os) => ({
  id: `a6-finished-more-than-64-entries-${os}`,
  host: { os },
  drive: { base: 'finished', set: Object.fromEntries(Array.from({ length: 64 }, (_x, i) => [`updates/applying/x-${String(i + 1).padStart(2, '0')}`, { empty: true }])) },
  event: { start: true },
  expect: { decides: 'none', decision: 'held:too-many', removed: false, log: [], after: { rest: 'unchanged' } }
}))

/** Whether this host makes a symbolic link to a file (Windows: only with the right, or in Developer Mode). */
const FILE_LINKS = ((): boolean => {
  if (process.platform !== 'win32') return true
  const dir = tempRoot('updates-step1-link-probe')
  try {
    writeFileSync(join(dir, 'f'), '')
    symlinkSync(join(dir, 'f'), join(dir, 'l'), 'file')
    return true
  } catch {
    return false
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})()
const PIPES = process.platform !== 'win32'

/** T-2 (the decision's reads: each key file "opened as `update.log` is (a regular file with one name, never through a
 *  link ...)", "so a pipe or a link at any of these names holds nothing"): a second name of a file elsewhere, a link to
 *  it, a pipe, at `handoff.txt`, `journal.txt` and `owner`; the file elsewhere would decide otherwise if it were read. */
type KeyForm = 'hardLink' | 'fileLink' | 'pipe'
function keyFileRows(form: KeyForm): Case[] {
  const at = (name: string, text: string): Json => (form === 'pipe' ? { pipe: true } : { [form]: `${name}-elsewhere`, text })
  return OSES.flatMap((os): Case[] => [
    {
      // handoff.txt names 1.1.0 if read: the line would name it; held, the version is unknown.
      id: `t2-${form}-at-handoff-txt-${os}`,
      host: { os },
      drive: { base: 'finished', set: { 'updates/applying/handoff.txt': at('handoff', 'pid {pid.dead}\nversion 1.1.0\nbudget 30\nos {os}\nboot {boot}\n') } },
      event: { start: true },
      expect: { decides: 'finished', removed: true, log: ['r1-app {os} applying-removed version=unknown reason=done'], never: ['the file elsewhere changes'] }
    },
    {
      // journal.txt names 1.1.0 if read: the script could be re-copied and the folder would be in progress.
      id: `t2-${form}-at-journal-txt-${os}`,
      host: { os },
      drive: { base: 'applying-started', set: { 'updates/applying/handoff.txt': { lines: ['pid {pid.dead}', 'budget 30', 'os {os}', 'boot {boot}'], eol: 'lf' }, 'updates/applying/apply.cmd': null, 'updates/applying/apply.sh': null, 'updates/applying/journal.txt': at('journal', 'journal 1\nversion 1.1.0\n') } },
      event: { start: true },
      expect: { decides: 'dead', removed: true, log: ['r1-app {os} applying-removed version=unknown reason=no-script'], never: ['the file elsewhere changes'] }
    },
    {
      // owner names a live pid if read: the folder would be left to its script.
      id: `t2-${form}-at-owner-${os}`,
      host: { os },
      drive: { base: 'finished', set: { [`${LOCK}/owner`]: at('owner', 'pid {pid.live}\nos {os}\nboot {boot}\n') } },
      event: { start: true },
      expect: { decides: 'finished', removed: true, log: ['r1-app {os} applying-removed version=1.1.0 reason=done'], ...(os === 'win32' ? {} : { secondLookAfterAtLeastSeconds: 2 }), never: ['the file elsewhere changes'] }
    }
  ])
}

describe('this file\u{2019}s own rows: a lock that appears at (ii) or (iv), an owner that is no file, the names a take removes (A-1, A-2, A-9)', () => {
  const rows = [...A1_ROWS, ...A2_ROWS, ...A2_SWAP_ROWS, ...A9_ROWS].flatMap((c) => hostsOf(c).map((os) => [`${c.id} (${os})`, c, os] as const))
  it.each(rows)('%s', async (_label, c, os) => runCase(c, os))
})

describe('this file\u{2019}s own rows: a key file that is a second name, a link or a pipe (T-2)', () => {
  const rows = (['hardLink', 'fileLink', 'pipe'] as const).flatMap((form) => keyFileRows(form).flatMap((c) => hostsOf(c).map((os) => [`${c.id} (${os})`, c, os, form] as const)))
  const runs = (form: KeyForm): boolean => (form === 'fileLink' ? FILE_LINKS : form === 'pipe' ? PIPES : true)
  it.each(rows.filter(([, , , form]) => runs(form)))('%s', async (_label, c, os) => runCase(c, os))
  // A symbolic link to a file needs the right on Windows (Developer Mode); a pipe is made by mkfifo on macOS and Linux.
  for (const [label, , , form] of rows.filter(([, , , f]) => !runs(f))) it.skip(`${label}: ${form === 'pipe' ? 'a pipe is made on the macOS and Linux legs' : 'this host makes no symbolic link to a file'}`, () => undefined)
  it('the rows this host skips are counted by their one reason each', () => {
    const skipped = rows.filter(([, , , form]) => !runs(form)).map(([, , , form]) => form)
    expect(skipped.length).toBe((PIPES ? 0 : 9) + (FILE_LINKS ? 0 : 9))
  })
})

// ---- A-6 and A-7: the decision's reads, bounded, and (0)'s one lock test

/** A scratch drive of one base, and step (1) over node:fs with the calls a row wraps. */
function scratch(os: Os, base: string, set: Json = {}): Drive {
  const drive = makeDrive(os)
  const entries = entriesOf(base)
  for (const [path, value] of Object.entries(set)) setPath(entries, fill(path, os), value as Json | null)
  buildDrive(drive, entries)
  return drive
}
function step1Over(drive: Drive, over: { sync?: Partial<ApplyingSyncIo>; io?: Partial<ApplyingIo>; signal?: (pid: number) => 'dead' | 'live' } = {}): ReturnType<typeof createStep1> {
  return createStep1({
    platform: drive.os,
    computer: () => ({ os: drive.os, boot: BOOT }),
    pids: { own: PIDS.own, parent: PIDS.parent },
    driveApp: () => true,
    signal: over.signal ?? ((pid) => (pid === PIDS.live ? 'live' : 'dead')),
    delay: async () => undefined,
    sync: { ...NODE_APPLYING_SYNC_IO, ...over.sync },
    io: { ...NODE_APPLYING_IO, ...over.io }
  })
}
const factsOf = (drive: Drive): { root: string; updatesDir: string; mode: 'start' } => ({ root: drive.root, updatesDir: drive.at('updates'), mode: 'start' })

describe('the decision\u{2019}s reads: a bounded listing, no lock folder listed, nothing read inside one on Windows (A-6)', () => {
  it.each(A6_ROWS.map((c) => [c.id, c, c.host!.os as Os] as const))('%s', async (_label, c, os) => runCase(c, os))

  it('node:fs\u{2019}s listings stop at the names asked for (65 of 200), and list all without a bound', async () => {
    const dir = tempRoot('updates-step1-listing')
    for (let i = 0; i < 200; i++) writeFileSync(join(dir, `n${i}`), '')
    expect(NODE_APPLYING_SYNC_IO.readdir(dir, 65)).toHaveLength(65)
    expect(await NODE_APPLYING_IO.readdir(dir, 65)).toHaveLength(65)
    expect(NODE_APPLYING_SYNC_IO.readdir(dir)).toHaveLength(200)
    expect(await NODE_APPLYING_IO.readdir(dir)).toHaveLength(200)
    rmSync(dir, { recursive: true, force: true })
  })

  it.each(OSES)('the synchronous decision lists updates/applying/ once, at most 65 names, and no lock folder (%s)', (os) => {
    const drive = scratch(os, 'finished', { [LOCK]: { dir: true }, 'updates/applying/apply.lock.d.4242': { dir: true } })
    const listed: string[] = []
    const step1 = step1Over(drive, { sync: { readdir: (path, max) => (listed.push(`${drive.rel(path)} ${max}`), NODE_APPLYING_SYNC_IO.readdir(path, max)) } })
    const decision = step1.decide(factsOf(drive))
    expect(decision.kind).toBe('remove') // the owner-less folder waits for (0)'s second look; pid 4242 answers ESRCH here
    expect(listed).toEqual(['updates/applying 65'])
  })

  it('on Windows the decision reads nothing inside a lock folder (dead whatever its owner says)', () => {
    const drive = scratch('win32', 'finished', { [`${LOCK}/owner`]: OWNER_OF('{pid.live}'), 'updates/applying/apply.lock.d.4242/owner': OWNER_OF('{pid.live}') })
    const touched: string[] = []
    const note = (call: string, path: string): void => void touched.push(`${call} ${drive.rel(path)}`)
    const step1 = step1Over(drive, {
      sync: {
        lstat: (path) => (note('lstat', path), NODE_APPLYING_SYNC_IO.lstat(path)),
        readdir: (path, max) => (note('readdir', path), NODE_APPLYING_SYNC_IO.readdir(path, max)),
        readText: (path) => (note('read', path), NODE_APPLYING_SYNC_IO.readText(path))
      },
      signal: () => expect.unreachable('a pid is tested on Windows')
    })
    expect(step1.decide(factsOf(drive))).toMatchObject({ kind: 'remove', plan: { decides: 'finished' } })
    expect(touched.filter((t) => /apply\.lock\.d[^ ]*\//.test(t))).toEqual([])
  })

  it('on Windows the staged removal reads nothing inside a lock folder either: it lists it and takes it (A-2, RM3)', async () => {
    const drive = scratch('win32', 'finished', { [`${LOCK}/owner`]: OWNER_OF('{pid.live}') })
    const reads: string[] = []
    const step1 = step1Over(drive, {
      sync: { readText: (path) => (reads.push(drive.rel(path)), NODE_APPLYING_SYNC_IO.readText(path)) },
      io: { readText: async (path) => (reads.push(drive.rel(path)), NODE_APPLYING_IO.readText(path)) },
      signal: () => expect.unreachable('a pid is tested on Windows')
    })
    const decision = step1.decide(factsOf(drive))
    expect(decision.kind).toBe('remove')
    if (decision.kind === 'remove') expect(await step1.remove(decision.plan)).toEqual({ kind: 'removed' })
    expect(reads.filter((path) => /apply\.lock\.d[^/]*\//.test(path))).toEqual([])
  })
})

describe('(0): the kind\u{2019}s decision again without the lock test, then the looks of (ii) (A-7)', () => {
  it('Windows: one open of apply.lock from the removal\u{2019}s start to (i)', async () => {
    const drive = scratch('win32', 'finished', { 'updates/applying/apply.lock': { empty: true } })
    let opens = 0
    let atI = -1
    const step1 = step1Over(drive, {
      io: {
        openForAppend: async (path) => (opens++, NODE_APPLYING_IO.openForAppend(path)),
        unlink: async (path) => {
          if (drive.rel(path) === 'updates/applying/handoff.txt') atI = opens
          return NODE_APPLYING_IO.unlink(path)
        }
      }
    })
    const decision = step1.decide(factsOf(drive))
    expect(decision.kind).toBe('remove')
    if (decision.kind === 'remove') expect(await step1.remove(decision.plan)).toEqual({ kind: 'removed' })
    expect(atI, 'the opens before (i)').toBe(1)
  })

  it.each(POSIX)('%s: one test of the owner\u{2019}s pid from the removal\u{2019}s start to (i)', async (os) => {
    const drive = scratch(os, 'finished', { [`${LOCK}/owner`]: OWNER_OF('{pid.dead}') })
    let signals = 0
    let atI = -1
    const step1 = step1Over(drive, {
      signal: (pid) => (signals++, pid === PIDS.live ? 'live' : 'dead'),
      io: {
        unlink: async (path) => {
          if (drive.rel(path) === 'updates/applying/handoff.txt') atI = signals
          return NODE_APPLYING_IO.unlink(path)
        }
      }
    })
    const decision = step1.decide(factsOf(drive))
    expect(decision.kind).toBe('remove')
    const before = signals
    if (decision.kind === 'remove') expect(await step1.remove(decision.plan)).toEqual({ kind: 'removed' })
    expect(atI - before, 'the pid tests before (i)').toBe(1)
  })
})
