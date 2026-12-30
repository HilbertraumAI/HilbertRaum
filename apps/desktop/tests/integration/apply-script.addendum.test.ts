// The update apply scripts' second shared test file (app-update wave P7, T7.10b, split from apply-script.test.ts by
// the orchestrator's Q2 so that each stays under about 60 s on CI). This file holds the harness's own means and the
// golden addendums' fields: the T7.0c and T7.0d fields as the harness reads them, the proofs that read one field in
// isolation (a link object, the CE-1 lift, the read-only attribute, `before.through`, `before.home`), the S-b park, and
// the rows that show the events really happen (the Windows holder, a passing row's drive removed, the Windows process
// watch, the bash stubs). apply-script.test.ts keeps the coverage rows, the last-result.txt row and the proofs of the
// record's own cases (C11), and its header the park list, the CI budget and what the cmd stand-in does not judge. The
// rows were moved here verbatim (T7.10b): no assertion changed, only the file each row lives in. The stand-ins
// CMD_J6_DONE and SH_J6_DONE are the same text as apply-script.test.ts's (two proofs here start from them).

import { afterAll, afterEach, describe, expect, it } from 'vitest'
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { chmodSync, existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import {
  endProcessWatch,
  fileIdOrNull,
  fillText,
  gitBashCreateMeans,
  Harness,
  holdMs,
  host,
  interleaves,
  lintCase,
  loadSuite,
  NO_CLOUD_FILES,
  NO_WRITE_REFUSAL,
  removeDrive,
  rootRowsFor,
  rowsFor,
  scan,
  substFree,
  substRemove,
  VOLUME_VARIABLE,
  wideLstart,
  SHARE_OF_FAULT,
  SHARE_OF_HELD,
  skipVerdict,
  stepsOf,
  treeKill,
  twinSkip,
  upperCaseHome,
  verdictOf,
  writeBashStub,
  type Case,
  type CaseEvent,
  type CaseTwin,
  type HomeSpec,
  type Host,
  type Proc,
  type Row,
  type RunResult,
  type TextValues
} from '../helpers/apply-harness'
import { rowsOf } from '../helpers/apply-harness-rows'
import { hangBudgetMs, testBudgetMs, until, untilValue, within } from '../helpers/hang-budget'

const SUITE = 'journal-states'
const suite = loadSuite(SUITE)

// ---------------------------------------------------------------------------------------------------------------------
// T7.10b: the golden addendum's fields (T7.0c, 5c582a14; journal-states/schema.md), each read as the schema says.

describe('the addendum fields, as the harness reads them (T7.10b)', () => {
  const values: TextValues = { pid: '4321', deadPid: '9', hostOs: 'linux', otherOs: 'win32', boot: 1, liveLstart: 'Mon Dec  1 06:20:00 2026', outside: '/tmp/x/outside' }

  it('fills {pid.pad10}, {live.lstart.wide} and {outside} as the schema defines them', () => {
    expect(fillText('pid {pid.pad10}', values)).toBe('pid 0000004321')
    // Every run of blanks twice as long, one blank added in front and at the end.
    expect(fillText('lstart {live.lstart.wide}', values)).toBe('lstart  Mon  Dec    1  06:20:00  2026 ')
    expect(wideLstart('a b')).toBe(' a  b ')
    expect(fillText('{outside}/bin:x', values)).toBe('/tmp/x/outside/bin:x')
  })

  it('times a hold by until: end none, delay the harness 1.5 s, <n>s that many seconds', () => {
    expect(holdMs('end')).toBeNull()
    expect(holdMs('delay')).toBe(1_500)
    expect(holdMs('20s')).toBe(20_000)
    expect(() => holdMs('soon' as '1s')).toThrow(/not end, delay or <n>s/)
  })

  it('skips a row whose need this host lacks, with the reason; write-refusal and volume are pending, their titles say why', () => {
    const base: Host = { ...host(), os: 'win32', bash: null, uname: null, binBash: false, usrBinBash: false, sh: false, shIsNotBash: false, isRoot: false, foldsCase: true }
    const row = (h: Host, id: string): Row | undefined => rowsFor(SUITE, 'cmd', [suite.fileOf.get(id) ?? ''], h).find((r) => r.caseId === id)
    expect(row({ ...base, dirLinks: false }, 'link-previous-is-a-folder-link')?.skip).toMatch(/needs dir-link/)
    expect(row({ ...base, dirLinks: true }, 'link-previous-is-a-folder-link')?.skip ?? null).toBeNull()
    expect(row({ ...base, symlinks: false }, 'link-root-artifact-moves-as-the-link')?.skip).toMatch(/needs file-symlink/)
    expect(row({ ...base, symlinks: true }, 'link-root-artifact-moves-as-the-link')?.skip ?? null).toBeNull()
    const refused = row(base, 'fwd-record-dsse-copy-empty-cmd')
    expect(refused?.skip).toBe(NO_WRITE_REFUSAL)
    expect(refused?.title).toContain(`(pending: ${NO_WRITE_REFUSAL})`)
    expect(refused?.box).toMatch(/needs write-refusal/)
    const volume = rootRowsFor(SUITE, 'cmd', base).filter((r) => r.root?.id === 'volume-root')
    expect(volume.length).toBeGreaterThan(0)
    const saved = process.env[VOLUME_VARIABLE]
    delete process.env[VOLUME_VARIABLE]
    try {
      for (const r of rootRowsFor(SUITE, 'cmd', base).filter((x) => x.root?.id === 'volume-root')) {
        expect(r.skip).toMatch(/no volume given/)
        expect(r.title).toMatch(/\(pending: no volume given/)
        expect(r.box).toMatch(/a box root/)
      }
    } finally {
      if (saved !== undefined) process.env[VOLUME_VARIABLE] = saved
    }
    const subst = rootRowsFor(SUITE, 'cmd', base).filter((r) => r.root?.id === 'subst-drive-root')
    expect(subst.filter((r) => r.box === null).length, 'a subst root stands once in CI').toBe(1)
  })

  it('gives every hostile-root row of a script to exactly one part of its roots files, a share of the CI rows to each (T7.2 review S3)', () => {
    for (const script of ['cmd', 'sh'] as const) {
      const all = rowsOf({ suite: SUITE, script, files: 'roots' })
      const key = (r: Row): string => `${r.caseId} [${r.twin}] ${r.root?.id}`
      for (const n of [2, 3]) {
        const parts = Array.from({ length: n }, (_, i) => rowsOf({ suite: SUITE, script, files: 'roots', part: [i + 1, n] }))
        const keys = parts.flat().map(key)
        expect(new Set(keys).size, `${script} in ${n} parts: no row twice`).toBe(keys.length)
        expect(keys.sort(), `${script} in ${n} parts: every row`).toEqual(all.map(key).sort())
        for (const p of parts) expect(p.some((r) => r.box === null), `${script} in ${n} parts: each part runs CI rows`).toBe(true)
      }
    }
  })

  it('judges the log of two instances as an interleaving of the one and exactly one sequence of the other (log.instances)', () => {
    const re = (ls: string[]): RegExp[] => ls.map((l) => new RegExp(`^${l}$`))
    const one = re(['started', 'journal', 'applied'])
    const other = re(['started', 'lock-busy'])
    expect(interleaves(['started', 'started', 'journal', 'lock-busy', 'applied'], one, other)).toBe(true)
    expect(interleaves(['started', 'journal', 'applied', 'started', 'lock-busy'], one, other)).toBe(true)
    // The other's own order kept, nothing left over, no line twice, no line beside the two.
    expect(interleaves(['lock-busy', 'started', 'started', 'journal', 'applied'], one, other)).toBe(false)
    expect(interleaves(['started', 'started', 'journal', 'lock-busy'], one, other)).toBe(false)
    expect(interleaves(['started', 'started', 'journal', 'lock-busy', 'applied', 'applied'], one, other)).toBe(false)
    expect(interleaves(['started', 'started', 'journal', 'stray', 'applied'], one, re(['started']))).toBe(false)
  })

  it('records a spelled folder under the case\'s own spelling, and leaves a volume root\'s own entries aside (before.spell, volume-root)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'hilbertraum-apply-scan-'))
    mkdirSync(join(dir, 'Updates', 'Applying'), { recursive: true })
    writeFileSync(join(dir, 'Updates', 'Applying', 'launch-1'), '')
    mkdirSync(join(dir, 'System Volume Information'))
    const spelled = scan(dir, false, { spell: { updates: 'Updates', 'updates/applying': 'Applying' }, skipAtRoot: new Set(['System Volume Information']) })
    expect([...spelled.nodes.keys()].sort()).toEqual(['updates', 'updates/applying', 'updates/applying/launch-1'])
    expect([...scan(dir).nodes.keys()].sort()).toEqual(['System Volume Information', 'Updates', 'Updates/Applying', 'Updates/Applying/launch-1'])
  })

  it.skipIf(!host().dirLinks)('walks a folder link, so the paths reached through it are judged as the drive\'s, and records the link itself (link objects)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'hilbertraum-apply-scan-'))
    mkdirSync(join(dir, 'drive', 'updates'), { recursive: true })
    mkdirSync(join(dir, 'outside', 'applying'), { recursive: true })
    writeFileSync(join(dir, 'outside', 'applying', 'launch-1'), '')
    symlinkSync(join(dir, 'outside', 'applying'), join(dir, 'drive', 'updates', 'applying'), 'junction')
    const s = scan(join(dir, 'drive'))
    expect(s.nodes.get('updates/applying')?.kind).toBe('link')
    expect(s.nodes.get('updates/applying/launch-1')?.kind).toBe('file')
  })
})

// T7.10b: T7.0d's synced-folder fields (130bf7a3; journal-states/schema.md "The drive before"), read as the schema says.
describe("T7.0d's synced-folder fields, as the harness reads them (T7.10b)", () => {
  it('names a cloud, home or through placement it cannot make, and a missing need that gates one (before.cloud, before.home, before.through)', () => {
    const own = suite.cases.get('synced-root-app') as Case
    const through = suite.cases.get('root-reached-through-a-folder-link') as Case
    for (const c of [own, through]) for (const twin of c.twins) expect(lintCase(suite, c, twin), `${c.id} [${twin}]`).toEqual([])
    const red = (c: Case, edit: (x: Case) => void, want: RegExp): void => {
      const copy = structuredClone(c)
      edit(copy)
      const got = lintCase(suite, copy, copy.twins[0])
      expect(got.some((p) => want.test(p)), got.join('\n')).toBe(true)
    }
    red(own, (x) => void (x.before.cloud = { 'updates/nowhere': 'folder' }), /a cloud folder at "updates\/nowhere", which the drive before does not hold as one/)
    red(own, (x) => void (x.before.cloud = { 'updates/applying': 'file' }), /a cloud file at "updates\/applying", which the drive before does not hold as one/)
    red(own, (x) => void (x.before.cloud = { '': 'placeholder' as 'folder' }), /a cloud kind the schema does not name/)
    red(own, (x) => void (x.needs = []), /before\.cloud without needs cloud-files/)
    red(own, (x) => void (x.before.home = { at: '../HilbertRaum' }), /a home the harness cannot make/)
    red(own, (x) => void (x.before.home = { at: 'Library/x', given: 'symlink' as 'link' }), /a home the harness cannot make/)
    red(own, (x) => void (x.before.home = { at: 'a/b', through: 'a' }), /a home link at or around its own root/)
    red(through, (x) => void (x.needs = []), /before\.through without needs dir-link/)
    red(through, (x) => void (x.before.through = { kind: 'file' as 'dir' }), /a through the harness cannot make/)
  })

  it('skips the cmd row of a cloud case, box only, pending with the reason in its title; the sh and command rows run in CI (needs cloud-files)', () => {
    const win: Host = { ...host(), os: 'win32', bash: null, uname: null, binBash: false, usrBinBash: false, sh: false, shIsNotBash: false, isRoot: false, foldsCase: true, dirLinks: true }
    const cmd = rowsFor(SUITE, 'cmd', ['ends.json'], win).find((r) => r.caseId === 'synced-root-app')
    expect(cmd?.skip).toBe(NO_CLOUD_FILES)
    expect(NO_CLOUD_FILES.startsWith('no cloud-files means on this host')).toBe(true)
    expect(cmd?.title).toContain(`(pending: ${NO_CLOUD_FILES})`)
    expect(cmd?.box).toMatch(/needs cloud-files/)
    for (const [twin, os] of [['sh', 'linux'], ['command', 'darwin']] as const) {
      const h: Host = { ...host(), os, bash: '/bin/bash', uname: os === 'linux' ? 'Linux' : 'Darwin', binBash: true, usrBinBash: false, sh: true, isRoot: false, foldsCase: os === 'darwin', symlinks: true, dirLinks: true }
      const r = rowsFor(SUITE, 'sh', ['ends.json'], h).find((x) => x.caseId === 'synced-root-app' && x.twin === twin)
      expect(r?.skip ?? null, `${twin}`).toBeNull()
      expect(r?.box ?? null, `${twin}`).toBeNull()
    }
  })

  // T7.10b round 2: given upper-case's three guards (T7.0d addendum 2, STOP-1), each a skip with its reason. Which
  // branch a host takes follows its temp folder: case-insensitive (Windows, macOS) names the same folder in upper case,
  // case-sensitive (Linux) names none.
  it('upper-cases HOME (ASCII a-z only) and skips where a guard holds: the same path; on sh a name that exists; on command a case-sensitive volume', () => {
    expect(upperCaseHome('/x-Y.z\u{e4}', 'sh').value).toBe('/X-Y.Z\u{e4}')
    expect(upperCaseHome('/', 'sh').skip).toMatch(/equals the home's physical path/)
    expect(upperCaseHome('/', 'command').skip).toMatch(/equals the home's physical path/)
    const d = realpathSync(mkdtempSync(join(tmpdir(), 'hilbertraum-apply-upper-')))
    try {
      const sh = upperCaseHome(d, 'sh')
      const command = upperCaseHome(d, 'command')
      if (existsSync(sh.value)) {
        expect(sh.skip, 'case-insensitive: the upper-cased name exists').toMatch(/something exists at the upper-cased HOME/)
        expect(command.skip, 'case-insensitive: the same folder').toBeNull()
        expect(command.fail).toBeNull()
      } else {
        expect(sh.skip, 'case-sensitive: nothing at the upper-cased name').toBeNull()
        expect(command, 'case-sensitive: no such folder').toMatchObject(process.platform === 'darwin' ? { skip: null, fail: expect.stringMatching(/macOS leg cannot run/) } : { skip: expect.stringMatching(/case-sensitive volume/), fail: null })
      }
    } finally {
      rmSync(d, { recursive: true, force: true })
    }
  })

  // T7.10b round 3 (N-3, the orchestrator's ruling), pinned per platform: where the upper-cased HOME names no folder,
  // the command entry is a counted skip on a host that stands in for macOS, and a harness failure on a darwin host
  // (there it is the macOS fold's only golden and must run). A path that does not exist names no folder on any host.
  it('makes the command guard a harness failure on a darwin host and a counted skip on every other (given upper-case)', () => {
    const none = join(tmpdir(), 'hilbertraum-apply-upper-none', 'home')
    expect(existsSync(none)).toBe(false)
    expect(upperCaseHome(none, 'command', 'darwin')).toMatchObject({ skip: null, fail: expect.stringMatching(/^the macOS leg cannot run given upper-case here: .*case-sensitive runner, or TMPDIR on a case-sensitive volume/) })
    for (const os of ['linux', 'win32'] as const) expect(upperCaseHome(none, 'command', os), os).toMatchObject({ skip: expect.stringMatching(/case-sensitive volume/), fail: null })
    // The sh twin's guards and the equal-path guard are the same on every host.
    expect(upperCaseHome(none, 'sh', 'darwin')).toMatchObject({ skip: null, fail: null })
    expect(upperCaseHome('/', 'command', 'darwin')).toMatchObject({ skip: expect.stringMatching(/equals the home's physical path/), fail: null })
  })
})

// ---------------------------------------------------------------------------------------------------------------------
// The harness can fail (C11), for the fields above and the S-b park: as in apply-script.test.ts, a stand-in that does
// what a case says passes, and each mutation of it fails for the reason the mutation names.

interface Mutation {
  name: string
  /** Each replacement must change the stand-in. */
  edits: [string, string][]
  /** A problem the harness must report. */
  red: RegExp
  /** Why this host cannot make the mutation differ (the row is skipped, counted), else null. */
  skip?: string | null
}

interface Proof {
  twin: CaseTwin
  caseId: string
  script: 'apply.cmd' | 'apply.sh'
  text: string
  mutations: Mutation[]
  /** A case of the proof's own (a field of the schema read in isolation), held in the loaded suite for the run only. */
  synthetic?: Case
  /** Why this host cannot run the proof (skipped, counted), beside the twin's own system; else null. */
  skip?: string | null
}

/**
 * T7.10b: a link object, the outside folder and `{"link": true}` read in isolation. The drive before holds
 * `updates/previous` as a folder link to `{outside}/elsewhere` (a junction on cmd); a run refused at its arguments leaves
 * everything as it stands: the link to the same target, the outside folder as planted, the rest unchanged.
 */
const LINK_CASE: Case = {
  id: 't710b-link-kept',
  why: 'T7.10b: the harness reads a link object, before.outside, {"link": true} and after.outside',
  twins: ['cmd', 'sh', 'command'],
  needs: ['dir-link'],
  before: { base: 'j0', set: { 'updates/previous': { link: { kind: 'dir', to: '{outside}/elsewhere' } } }, outside: { 'elsewhere/notes.txt': { text: 'kept\n' } } },
  event: { start: 'args', argv: ['word'] },
  expect: { state: 'refused-to-run', exit: 0, log: [], lastResult: [], started: null, after: { paths: { 'updates/previous': { link: true } }, outside: 'unchanged', rest: 'unchanged' } }
}

/**
 * j6-done-resume with a file held in `updates/applying/` for the whole run and `unstated: updates/applying` (T7.0c: the
 * lift of the CE-1 order check, as `ioerr-journal-stale-tmp-cannot-be-deleted-cmd` uses it), read in isolation: the
 * record's final line cannot remove the folder, and starts the app beside it.
 */
const LIFT_CASE = (): Case => {
  const base = structuredClone(suite.cases.get('j6-done-resume') as Case)
  const x = structuredClone(stepsOf(suite, base)[0].expect)
  const paths = { ...x.after?.paths }
  delete paths['updates/applying']
  x.after = { ...x.after, paths, unstated: [...(x.after?.unstated ?? []), 'updates/applying'] }
  const before = { ...base.before, set: { ...base.before.set, 'updates/applying/keep.tmp': { text: 'held\n' } } }
  const event = { ...base.event, cmd: { held: [{ path: 'updates/applying/keep.tmp', share: 'read' as const, until: 'end' as const }] } }
  return { ...base, id: 't710b-ce1-lifted', twins: ['cmd'], sameAs: undefined, before, event, expect: x }
}

/**
 * T7.0d `before.through` and the `{root}` rule (schema.md "The drive before"), read in isolation: j6-done-resume with the
 * root reached through a folder link beside it and started as `start` says (the hand-off logs `by=app`). cmd names the
 * link's path either way; sh and command the root's physical path on the hand-off (no PWD names the folder) and the
 * link's path on rule 1 (the start file's PWD).
 */
const THROUGH_CASE = (start: 'handoff' | 'rule1'): Case => {
  const base = structuredClone(suite.cases.get('j6-done-resume') as Case)
  const x = structuredClone(stepsOf(suite, base)[0].expect)
  if (start === 'handoff' && Array.isArray(x.log)) x.log = x.log.map((l) => (typeof l === 'string' ? l.replace('by=start-file', 'by=app') : l))
  return { ...base, id: `t710b-through-${start}`, twins: ['cmd', 'sh', 'command'], needs: ['dir-link'], sameAs: undefined, before: { ...base.before, through: { kind: 'dir' } }, event: { start }, expect: x }
}

/**
 * T7.0d `before.home`, read in isolation (sh, command): a probe refused at its arguments writes what it found into
 * `updates/seen.txt`: how HOME names the home (unset, empty, plain or slash by its physical path, link) and where the root
 * lies in it (at `at`, at the `through` link, elsewhere).
 */
const HOME_AT = 'Library/CloudStorage/Probe/HilbertRaum'
const HOME_CASE = (id: string, home: HomeSpec, seen: string, event: CaseEvent = { start: 'args', argv: ['word'] }): Case => ({
  id: `t710b-home-${id}`,
  why: 'T7.10b: the harness reads before.home (T7.0d): the root as a folder of a scratch home, HOME as given, an env or unsetEnv for HOME winning',
  twins: ['sh', 'command'],
  before: { base: 'j0', home },
  event,
  expect: { state: 'refused-to-run', exit: 0, log: [], lastResult: [], started: null, after: { paths: { 'updates/seen.txt': { lines: [seen], eol: 'lf' } }, rest: 'unchanged' } }
})
const HOME_PROBE_LINES = [
  '#!/bin/sh',
  'R=$(cd "$(dirname "$0")/../.." && pwd)',
  'w=plain r=-',
  'if [ "${HOME+set}" != set ]; then w=unset',
  'elif [ -z "$HOME" ]; then w=empty',
  'else',
  '  case "$HOME" in */) w=slash ;; esac',
  '  [ -L "$HOME" ] && w=link',
  '  hp=$(cd "$HOME" && pwd -P)',
  '  case "$w" in plain|slash) [ "${HOME%/}" = "$hp" ] || w="$w-not-physical" ;; esac',
  '  r=elsewhere',
  `  case "$R" in "$hp/${HOME_AT}") r=at ;; "$hp/Desktop/HilbertRaum") r=through ;; esac`,
  'fi',
  'printf \'%s %s\\n\' "$w" "$r" > "$R/updates/seen.txt"',
  'exit 0'
]
const HOME_PROBES: [string, HomeSpec, string, CaseEvent?][] = [
  ['plain', { at: HOME_AT }, 'plain at'],
  ['given-link', { at: HOME_AT, given: 'link' }, 'link at'],
  ['trailing-slash', { at: HOME_AT, given: 'trailing-slash' }, 'slash at'],
  ['unset-wins', { at: HOME_AT }, 'unset -', { start: 'args', argv: ['word'], unsetEnv: ['HOME'] }],
  ['empty-wins', { at: HOME_AT }, 'empty -', { start: 'args', argv: ['word'], env: { HOME: '' } }],
  // Through the link: the hand-off's shell names the root by its physical path; rule 1's PWD names the link.
  ['through-handoff', { at: HOME_AT, through: 'Desktop/HilbertRaum' }, 'plain at'],
  ['through-rule1', { at: HOME_AT, through: 'Desktop/HilbertRaum' }, 'plain through', { start: 'rule1' }]
]

/**
 * T7.10b round 2, `before.home.given: "upper-case"` (sh, command; T7.0d addendum 2's STOP-1, ruled): a probe refused at
 * its arguments writes whether HOME is its home's physical path with ASCII a-z upper-cased (`upper`), the physical path
 * itself (`physical`) or else (`other`). The home is the root's physical path less `/<at>`.
 */
const UPPER_CASE: Case = {
  id: 't710b-home-upper-case',
  why: 'T7.10b: the harness reads before.home.given upper-case: HOME is the physical home upper-cased (ASCII), nothing made there',
  twins: ['sh', 'command'],
  before: { base: 'j0', home: { at: HOME_AT, given: 'upper-case' } },
  event: { start: 'args', argv: ['word'] },
  expect: { state: 'refused-to-run', exit: 0, log: [], lastResult: [], started: null, after: { paths: { 'updates/seen.txt': { lines: ['upper'], eol: 'lf' } }, rest: 'unchanged' } }
}
const UPPER_PROBE_LINES = [
  '#!/bin/sh',
  'R=$(cd "$(dirname "$0")/../.." && pwd -P)',
  `h=\${R%/${HOME_AT}}`,
  "up=$(printf '%s' \"$h\" | tr 'abcdefghijklmnopqrstuvwxyz' 'ABCDEFGHIJKLMNOPQRSTUVWXYZ')",
  'if [ "${HOME-}" = "$up" ]; then w=upper; elif [ "${HOME-}" = "$h" ]; then w=physical; else w=other; fi',
  'printf \'%s\\n\' "$w" > "$R/updates/seen.txt"',
  'exit 0'
]

/**
 * T7.0c `attributes` on cmd, read in isolation: the root artifact (a hard link to its tag's master) is read-only when
 * the script starts. A probe refused at its arguments writes what `%~a` shows into `updates/seen.txt`. (T7.10b: making
 * the master writable while the attribute was set cleared it again; the cmd sweep's
 * readonly-artifact-running-app-never-released found it.)
 */
const READONLY_CASE: Case = {
  id: 't710b-readonly-kept',
  why: 'T7.10b: the read-only attribute an event sets on a Windows stand-in is there when the script starts',
  twins: ['cmd'],
  before: { base: 'j0' },
  event: { start: 'args', argv: ['word'], attributes: [{ path: 'HilbertRaum-1.0.0-portable.exe', readOnly: true }] },
  expect: { state: 'refused-to-run', exit: 0, log: [], lastResult: [], started: null, after: { paths: { 'updates/seen.txt': { lines: ['read-only'], eol: 'crlf' } }, rest: 'unchanged' } }
}

/**
 * T7.10b review M-2, the wiring of `held.when: created` for `journal.tmp` (cmd): the access rule on `updates/applying/`
 * is set before the spawn, so a rename of `journal.tmp` tried once fails. A probe refused at its arguments writes
 * journal.tmp, tries the rename once and writes whether it went through into `updates/seen.txt`.
 */
const JOURNAL_RULE_CASE: Case = {
  id: 't710b-journal-rule-met',
  why: 'T7.10b: the journal.tmp hold (when: created) is an access rule set before the spawn: one rename try fails',
  twins: ['cmd'],
  before: { base: 'j0' },
  event: { start: 'args', argv: ['word'], held: [{ path: 'updates/applying/journal.tmp', share: 'read+write', until: 'delay', when: 'created' }] },
  expect: { state: 'refused-to-run', exit: 0, log: [], lastResult: [], started: null, after: { paths: { 'updates/seen.txt': { lines: ['refused'], eol: 'crlf' } }, rest: 'unchanged' } }
}

/**
 * T7.10b review M-2, then PR-7a exit review L-2: a `when: created` hold never taken because the script never wrote the
 * held name (cmd). A stand-in that does everything else this case says (it is refused at its arguments) never writes
 * the name: the row fails with that one problem (was: skipped, and every other problem thrown away with it).
 */
const MISSED_HOLD_CASE: Case = {
  id: 't710b-missed-hold-fails',
  why: 'T7.10b, PR-7a exit review L-2: a when-created hold whose name the script never wrote fails the row, never skipped or passed',
  twins: ['cmd'],
  before: { base: 'j0' },
  event: { start: 'args', argv: ['word'], held: [{ path: 'updates/unconfirmed.tmp', share: 'read+write', until: 'delay', when: 'created' }] },
  expect: { state: 'refused-to-run', exit: 0, log: [], lastResult: [], started: null, after: { rest: 'unchanged' } }
}

/**
 * T7.10b review M-2, the wiring of `event.instances: 2` with `sync`, and of `log.instances` (sh, command): two instances
 * of a probe each log one line, the second after a second; each makes the lock folder and then writes whether its peer
 * had asked too (`met`: the mkdir stub held the first until both had asked; `alone`: it did not).
 */
const TWO_CASE: Case = {
  id: 't710b-two-instances',
  why: 'T7.10b: two instances meet at their first mkdir of the lock folder, and their log is judged as two instances',
  twins: ['sh', 'command'],
  before: { base: 'j0' },
  event: { start: 'args', argv: ['word'], instances: 2, sync: { op: 'create', path: 'updates/applying/apply.lock.d' } },
  expect: {
    state: 'refused-to-run',
    log: { instances: { one: ['apply-1.1.0 {os} started by=app'], other: { anyOf: [['apply-1.1.0 {os} started by=app']] } } },
    lastResult: [],
    started: null,
    after: { paths: { 'updates/seen.1.txt': { lines: ['met'], eol: 'lf' }, 'updates/seen.2.txt': { lines: ['met'], eol: 'lf' } }, rest: 'unchanged' }
  }
}
const TWO_PROBE_LINES = [
  '#!/bin/sh',
  'R=$(cd "$(dirname "$0")/../.." && pwd)',
  'case "$(uname -s)" in Darwin) OS=darwin ;; *) OS=linux ;; esac',
  'i=${HRH_INSTANCE:-1}',
  '[ "$i" = 2 ] && sleep 1',
  ': > "$R/updates/asked.$i"',
  'printf \'\\n%s t=%s\\n\' "apply-1.1.0 $OS started by=app" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >> "$R/updates/update.log"',
  'mkdir "$R/updates/applying/apply.lock.d" 2>/dev/null',
  'if [ -e "$R/updates/asked.1" ] && [ -e "$R/updates/asked.2" ]; then w=met; else w=alone; fi',
  'printf \'%s\\n\' "$w" > "$R/updates/seen.$i.txt"',
  'exit 0'
]

/**
 * T7.10b review M-2, `attributes.readOnly` on sh and command (`chmod a-w`, the folder still writable) and `x: false` (a
 * root artifact planted without its execute bit): a probe refused at its arguments writes what it finds.
 */
const MODES_CASE: Case = {
  id: 't710b-modes',
  why: 'T7.10b: the read-only attribute (chmod a-w) and x: false as the sh and command twins plant them',
  twins: ['sh', 'command'],
  before: {
    base: 'j0',
    set: {
      'updates/applied/1.1.0.json.tmp': { text: 'stale\n' },
      'HilbertRaum-1.0.0.AppImage': { stand: 'app-linux-1.0.0', x: false },
      'HilbertRaum-1.0.0-mac-arm64.app.zip': { stand: 'app-darwin-1.0.0', x: false }
    }
  },
  event: { start: 'args', argv: ['word'], attributes: [{ path: 'updates/applied/1.1.0.json.tmp', readOnly: true }] },
  expect: { state: 'refused-to-run', exit: 0, log: [], lastResult: [], started: null, after: { paths: { 'updates/seen.txt': { lines: ['read-only folder-writable', 'no-bit no-bit'], eol: 'lf' } }, rest: 'unchanged' } }
}
const MODES_PROBE_LINES = [
  '#!/bin/sh',
  'R=$(cd "$(dirname "$0")/../.." && pwd)',
  'f="$R/updates/applied/1.1.0.json.tmp"',
  'if [ -w "$f" ]; then a=writable; else a=read-only; fi',
  'if [ -w "$R/updates/applied" ]; then d=folder-writable; else d=folder-read-only; fi',
  'if [ -x "$R/HilbertRaum-1.0.0.AppImage" ]; then x1=bit; else x1=no-bit; fi',
  'if [ -x "$R/HilbertRaum-1.0.0-mac-arm64.app.zip" ]; then x2=bit; else x2=no-bit; fi',
  'printf \'%s %s\\n%s %s\\n\' "$a" "$d" "$x1" "$x2" > "$R/updates/seen.txt"',
  'exit 0'
]

const crlf = (lines: string[]): string => lines.map((l) => `${l}\r\n`).join('')
const lf = (lines: string[]): string => lines.map((l) => `${l}\n`).join('')

/** j6-done-resume for cmd: the two lines, staging removed, the record's final line (record 5.5 "The new app's start"). */
const CMD_J6_DONE = crlf([
  '@echo off',
  'setlocal enableextensions disabledelayedexpansion',
  'for %%r in ("%~dp0..\\..") do set "R=%%~fr"',
  '2>nul (>>"%R%\\updates\\update.log" echo(',
  ')',
  '2>nul (>>"%R%\\updates\\update.log" echo apply-1.1.0 win32 started by=start-file d="%date:"=% %time:"=%")',
  'rmdir /s /q "%R%\\updates\\staging\\1.1.0" 2>nul',
  '2>nul (>>"%R%\\updates\\update.log" echo(',
  ')',
  '2>nul (>>"%R%\\updates\\update.log" echo apply-1.1.0 win32 start os=win32 version=1.1.0 d="%date:"=% %time:"=%")',
  '(goto) 2>nul & cd /d "%R%" & rmdir /s /q "%R%\\updates\\applying" & set "HILBERTRAUM_DRIVE_ROOT=%R%\\" & set "HILBERTRAUM_MANIFESTS_DIR=%R%\\model-manifests" & start "" "%R%\\HilbertRaum-1.1.0-portable.exe"'
])

/**
 * j2-journal-as-written-forward for cmd: what record 5.5 has apply.cmd do up to its first out-move (the probe free, the
 * journal, unconfirmed.txt), then that move retried by existence with a `for /l` delay, as the parked case needs.
 */
const CMD_PARK_FORWARD = crlf([
  '@echo off',
  'setlocal enableextensions disabledelayedexpansion',
  'for %%r in ("%~dp0..\\..") do set "R=%%~fr"',
  '>"%~dp0started" type nul',
  '2>nul (>>"%R%\\updates\\update.log" echo(',
  ')',
  '2>nul (>>"%R%\\updates\\update.log" echo apply-1.1.0 win32 started by=app d="%date:"=% %time:"=%")',
  '2>nul del /q "%~dp0launch-1"',
  '2>nul del /q "%~dp0finish-1"',
  '2>nul (>>"%R%\\updates\\update.log" echo(',
  ')',
  '2>nul (>>"%R%\\updates\\update.log" echo apply-1.1.0 win32 waited attempts=0 d="%date:"=% %time:"=%")',
  '>"%~dp0journal.tmp" (',
  '  echo journal 1',
  '  echo version 1.1.0',
  '  echo mode forward',
  '  echo to 1.1.0',
  '  echo from-win32 1.0.0',
  '  echo from-darwin 1.0.0',
  '  echo from-linux 1.0.0',
  ')',
  '>nul move /y "%~dp0journal.tmp" "%~dp0journal.txt"',
  '2>nul (>>"%R%\\updates\\update.log" echo(',
  ')',
  '2>nul (>>"%R%\\updates\\update.log" echo apply-1.1.0 win32 journal mode=forward to=1.1.0 d="%date:"=% %time:"=%")',
  '>"%R%\\updates\\unconfirmed.tmp" echo 1.1.0 %RANDOM%%RANDOM%%RANDOM%',
  '>nul move /y "%R%\\updates\\unconfirmed.tmp" "%R%\\updates\\unconfirmed.txt"',
  'if not exist "%R%\\updates\\previous\\" mkdir "%R%\\updates\\previous"',
  'for /l %%n in (1,1,3000) do if exist "%R%\\HilbertRaum-1.0.0-portable.exe" (',
  '  >nul 2>nul move /y "%R%\\HilbertRaum-1.0.0-portable.exe" "%R%\\updates\\previous\\HilbertRaum-1.0.0-portable.exe"',
  '  for /l %%i in (1,1,20000) do rem',
  ')',
  'exit /b 0'
])

/** j6-done-resume for sh and command: the same, with the record's bash final step (exec on Linux, open on macOS). */
const SH_J6_DONE = lf([
  '#!/bin/sh',
  'R=$(cd "$(dirname "$0")/../.." && pwd)',
  'case "$(uname -s)" in Darwin) OS=darwin ;; *) OS=linux ;; esac',
  'log() { printf \'\\n%s t=%s\\n\' "$1" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >> "$R/updates/update.log"; }',
  'log "apply-1.1.0 $OS started by=start-file"',
  'rm -rf "$R/updates/staging/1.1.0"',
  'log "apply-1.1.0 $OS start os=$OS version=1.1.0"',
  'cd "$R" || exit 1',
  'export HILBERTRAUM_DRIVE_ROOT="$R"',
  'export HILBERTRAUM_MANIFESTS_DIR="$R/model-manifests"',
  'if [ "$OS" = darwin ]; then exec /bin/bash -c \'rm -rf "$1"; open "$2"\' apply-final "$R/updates/applying" "$R/Start HilbertRaum.command"; fi',
  'exec /bin/bash -c \'rm -rf "$1"; exec "$2"\' apply-final "$R/updates/applying" "$R/HilbertRaum-1.1.0.AppImage"'
])

const PROOFS: Proof[] = [
  {
    // The S-b park (record 5.5 "Wait, Windows": the first out-move's bounded retry), up to the first out-move as record 5.5
    // has apply.cmd do it (T7.10 review M-3; the reviewer's park-forward.cmd).
    twin: 'cmd',
    caseId: 'j2-journal-as-written-forward',
    script: 'apply.cmd',
    text: CMD_PARK_FORWARD,
    // The review's park-forward-no-retry.cmd, kept running a while after it gave the move up, so the drive matches the
    // case while it still runs (the review's passing order; one that ends first fails as "the parked script ended").
    // #1111: its one try stands before the write that completes the case's drive (unconfirmed.txt), not after it. The
    // harness releases the hold as soon as the drive is the case's; with the try after that write, a stand-in that
    // stalled between the two made its try after the release, the move went through, and the mutation went unpunished
    // (run 50634446868, attempt 2: no problem at all). In this order no match, and so no release, comes before the try.
    mutations: [
      {
        name: 'the first out-move tried once, no retry, then idle until it ends',
        edits: [
          ['>nul move /y "%R%\\updates\\unconfirmed.tmp" "%R%\\updates\\unconfirmed.txt"\r\n', ''],
          ['for /l %%n in (1,1,3000) do', 'for /l %%n in (1,1,1) do'],
          ['exit /b 0', '>nul move /y "%R%\\updates\\unconfirmed.tmp" "%R%\\updates\\unconfirmed.txt"\r\nfor /l %%i in (1,1,1000000) do rem\r\nexit /b 0']
        ],
        red: /^park: the hold was released, and HilbertRaum-1\.0\.0-portable\.exe never reached updates\/previous\//
      }
    ]
  },
  // T7.10b: a link object, the outside folder and {"link": true} (cmd: a junction; sh and command: a symbolic link).
  {
    twin: 'cmd',
    caseId: LINK_CASE.id,
    script: 'apply.cmd',
    synthetic: LINK_CASE,
    text: crlf(['@echo off', 'exit /b 0']),
    mutations: [
      { name: 'the link replaced by a folder', edits: [['exit /b 0', 'rmdir "%~dp0..\\previous"\r\nmkdir "%~dp0..\\previous"\r\nexit /b 0']], red: /^after updates\/previous: expected a link, found a dir/ },
      { name: 'a file written through the link', edits: [['exit /b 0', '>"%~dp0..\\previous\\new.txt" echo x\r\nexit /b 0']], red: /^outside: elsewhere\/new\.txt is new/ },
      { name: 'the link pointed elsewhere', edits: [['exit /b 0', 'rmdir "%~dp0..\\previous"\r\nfor %%r in ("%~dp0..\\staging") do mklink /J "%~dp0..\\previous" "%%~fr" >nul\r\nexit /b 0']], red: /^after updates\/previous: a link to / }
    ]
  },
  ...(['sh', 'command'] as const).map(
    (twin): Proof => ({
      twin,
      caseId: LINK_CASE.id,
      script: 'apply.sh',
      synthetic: LINK_CASE,
      text: lf(['#!/bin/sh', 'R=$(cd "$(dirname "$0")/../.." && pwd)', 'exit 0']),
      mutations: [
        { name: 'the link replaced by a folder', edits: [['exit 0', 'rm "$R/updates/previous" && mkdir "$R/updates/previous"\nexit 0']], red: /^after updates\/previous: expected a link, found a dir/ },
        { name: 'a file written through the link', edits: [['exit 0', 'echo x > "$R/updates/previous/new.txt"\nexit 0']], red: /^outside: elsewhere\/new\.txt is new/ },
        { name: 'the link pointed elsewhere', edits: [['exit 0', 'rm "$R/updates/previous" && ln -s "$R/updates/staging" "$R/updates/previous"\nexit 0']], red: /^after updates\/previous: a link to / }
      ]
    })
  ),
  // T7.10b: `unstated: updates/applying` lifts the CE-1 order check (a held file keeps the folder; the record's final line
  // then starts the app beside it). The lift switched off turns this row red (the mutation table).
  { twin: 'cmd', caseId: 't710b-ce1-lifted', script: 'apply.cmd', synthetic: LIFT_CASE(), text: CMD_J6_DONE, mutations: [] },
  // T7.10b: the read-only attribute stays set until the script has run (`%~a` holds r); the harness's own mutation (the
  // master made writable after the attribute) turns it red (the mutation table).
  {
    twin: 'cmd',
    caseId: 't710b-readonly-kept',
    script: 'apply.cmd',
    synthetic: READONLY_CASE,
    text: crlf([
      '@echo off',
      'for %%f in ("%~dp0..\\..\\HilbertRaum-1.0.0-portable.exe") do for /f "tokens=1,2 delims=r" %%y in ("#%%~af#") do if not "%%z"=="" (>"%~dp0..\\seen.txt" echo read-only) else (>"%~dp0..\\seen.txt" echo writable)',
      'exit /b 0'
    ]),
    mutations: [{ name: 'the attribute read as absent', edits: [['if not "%%z"==""', 'if "%%z"==""']], red: /^after updates\/seen\.txt: expected lines "read-only"/ }]
  },
  // T7.10b: T7.0d's `before.through` and the `{root}` rule. cmd: %~dp0 is the link's path, so a root named by its physical
  // path is another root (release 1 compares after path.resolve alone).
  {
    twin: 'cmd',
    caseId: 't710b-through-handoff',
    script: 'apply.cmd',
    synthetic: THROUGH_CASE('handoff'),
    text: CMD_J6_DONE.replace('by=start-file', 'by=app'),
    mutations: [
      {
        name: 'the root named by its physical path',
        edits: [['set "HILBERTRAUM_DRIVE_ROOT=%R%\\"', 'for %%p in ("%R%\\..\\drive") do set "HILBERTRAUM_DRIVE_ROOT=%%~fp\\"']],
        red: /HILBERTRAUM_DRIVE_ROOT ".*" is not the root with one trailing backslash/
      }
    ]
  },
  ...(['sh', 'command'] as const).flatMap((twin): Proof[] => [
    {
      // The hand-off passes no PWD naming the folder: the shell takes the physical path, and so does {root}.
      twin,
      caseId: 't710b-through-handoff',
      script: 'apply.sh',
      synthetic: THROUGH_CASE('handoff'),
      text: SH_J6_DONE.replace('by=start-file', 'by=app'),
      mutations: [{ name: 'the root named by the link it was started through', edits: [['cd "$R" || exit 1', 'R=$(dirname "$R")/drive-link\ncd "$R" || exit 1']], red: /HILBERTRAUM_DRIVE_ROOT "/ }]
    },
    {
      // Rule 1's start file leaves a PWD naming the folder as it spelled it: {root} is the link's path.
      twin,
      caseId: 't710b-through-rule1',
      script: 'apply.sh',
      synthetic: THROUGH_CASE('rule1'),
      text: SH_J6_DONE,
      mutations: [{ name: 'the root by its physical path (pwd -P)', edits: [['R=$(cd "$(dirname "$0")/../.." && pwd)', 'R=$(cd "$(dirname "$0")/../.." && pwd -P)']], red: /HILBERTRAUM_DRIVE_ROOT "/ }]
    },
    // T7.0d `before.home`: each probe's line is what the schema has the harness give (the harness's own mutations turn
    // them red: the mutation table).
    ...HOME_PROBES.map(([id, home, seen, event]): Proof => ({ twin, caseId: `t710b-home-${id}`, script: 'apply.sh', synthetic: HOME_CASE(id, home, seen, event), text: lf(HOME_PROBE_LINES), mutations: [] })),
    // T7.10b review M-2: two instances meet at their first mkdir (event.sync) and are judged as two (log.instances). The
    // harness's own mutations (the sync never wired; the instances' judge skipped) turn these red (the mutation table).
    {
      twin,
      caseId: TWO_CASE.id,
      script: 'apply.sh',
      synthetic: TWO_CASE,
      text: lf(TWO_PROBE_LINES),
      mutations: [
        {
          name: 'the second instance logs a line no sequence of the other has',
          edits: [['[ "$i" = 2 ] && sleep 1', '[ "$i" = 2 ] && sleep 1 && printf \'\\n%s t=%s\\n\' "apply-1.1.0 $OS stray" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" >> "$R/updates/update.log"']],
          red: /^log: the appended lines are no interleaving/
        }
      ]
    },
    // T7.10b review M-2: the read-only attribute (chmod a-w) and x: false as planted for the bash twins. root ignores
    // file modes, so the proof does not run as root.
    {
      twin,
      caseId: MODES_CASE.id,
      script: 'apply.sh',
      synthetic: MODES_CASE,
      text: lf(MODES_PROBE_LINES),
      mutations: [],
      skip: host().isRoot ? 'root ignores the file modes the proof reads' : null
    },
    // T7.10b round 2: `before.home.given: "upper-case"` (T7.0d addendum 2, STOP-1): HOME is the home's physical path
    // upper-cased. The harness's own mutation (the field ignored: HOME the physical path) turns it red. On a host where
    // a guard holds (the command twin on a case-sensitive volume) the run is skipped, counted.
    { twin, caseId: UPPER_CASE.id, script: 'apply.sh', synthetic: UPPER_CASE, text: lf(UPPER_PROBE_LINES), mutations: [] }
  ]),
  // T7.10b review M-2: the journal.tmp hold's access rule, wired: one rename try fails while it stands. The harness's own
  // mutation (the delete-child part dropped) lets the rename through (the mutation table).
  {
    twin: 'cmd',
    caseId: JOURNAL_RULE_CASE.id,
    script: 'apply.cmd',
    synthetic: JOURNAL_RULE_CASE,
    text: crlf([
      '@echo off',
      '>"%~dp0journal.tmp" echo journal 1',
      '>nul 2>nul move /y "%~dp0journal.tmp" "%~dp0journal.txt"',
      'if exist "%~dp0journal.txt" (>"%~dp0..\\seen.txt" echo moved) else (>"%~dp0..\\seen.txt" echo refused)',
      'exit /b 0'
    ]),
    mutations: []
  }
]

let proofHarness: Harness | null = null
afterEach(async () => {
  await proofHarness?.cleanup()
})
afterAll(async () => {
  await proofHarness?.cleanup()
  proofHarness?.dispose()
  // One process watch serves every proof of this file (T7.10 re-check N-4); it ends here.
  await endProcessWatch()
})

async function runStandIn(p: Proof, text: string): Promise<RunResult> {
  const dir = mkdtempSync(join(tmpdir(), 'hilbertraum-apply-proof-'))
  const path = join(dir, p.script)
  writeFileSync(path, text, { mode: 0o755 })
  // One harness for every proof of this file, as a row file has one (T7.10 re-check N-4): its node copies, calibration
  // and process watch are made once; each run names its own script under test.
  // The row files' wait (15 s): under Norton a started stand-in (a node copy) took over 5 s to write its record in 3 of
  // about 60 proof runs (T7.10b), and the proofs then read "0 starts".
  proofHarness ??= new Harness({ childMs: testBudgetMs(45_000) - hangBudgetMs(15_000), waitMs: hangBudgetMs(15_000) })
  // A proof of the harness's own reading of a field may run a case of its own, held in the loaded suite for the run only.
  if (p.synthetic) {
    suite.cases.set(p.synthetic.id, p.synthetic)
    suite.fileOf.set(p.synthetic.id, 'synthetic')
  }
  try {
    const row: Row = { suite: SUITE, caseId: p.caseId, file: suite.fileOf.get(p.caseId) ?? '', twin: p.twin, root: null, title: p.caseId, skip: null, box: null }
    return await proofHarness.run(row, { [p.script]: path })
  } finally {
    if (p.synthetic) {
      suite.cases.delete(p.synthetic.id)
      suite.fileOf.delete(p.synthetic.id)
    }
  }
}

for (const p of PROOFS) {
  describe.skipIf(twinSkip(SUITE, p.twin) !== null || (p.skip ?? null) !== null)(`the harness fails a script that does not do what ${p.caseId} says [${p.twin}]${p.skip ? ` (skipped: ${p.skip})` : ''}`, () => {
    it(
      `${p.caseId} [${p.twin}]: a stand-in that does what the case says passes`,
      async (ctx) => {
        const r = await runStandIn(p, p.text)
        // A run that proves nothing on this host (a guard of `given: upper-case`, say) is skipped and counted, as a
        // row file skips it, never read as a pass (T7.10b round 2).
        if (r.skipped) ctx.skip(r.skipped)
        expect(r.problems, r.log.join('\n')).toEqual([])
      },
      testBudgetMs(45_000)
    )
    for (const m of p.mutations) if (m.skip) it.skip(`${p.caseId} [${p.twin}]: mutated (${m.name}), the stand-in fails (skipped: ${m.skip})`, () => undefined)
    it.each(p.mutations.filter((m) => !m.skip).map((m) => [m.name, m] as const))(
      `${p.caseId} [${p.twin}]: mutated (%s), the stand-in fails`,
      async (_, m) => {
        let text = p.text
        for (const [from, to] of m.edits) {
          // Every edit finds its text (#1111: one that silently found none would leave another mutant than the one named).
          expect(text.includes(from), `the edit of ${JSON.stringify(from)} finds its text`).toBe(true)
          text = text.split(from).join(to)
        }
        expect(text, 'the mutation changes the stand-in').not.toBe(p.text)
        const r = await runStandIn(p, text)
        // The run's log too (#1111): a mutation that went unpunished says in it what the harness saw.
        expect(r.problems.some((x) => m.red.test(x)), `expected a problem matching ${m.red}, got:\n${r.problems.join('\n')}\nthe run's log:\n${r.log.join('\n')}`).toBe(true)
      },
      testBudgetMs(45_000)
    )
  })
}

// ---------------------------------------------------------------------------------------------------------------------
// T7.10b review M-1, M-2, m-8: a run that met no hold proves nothing (M-3's row, a stand-in that starts slowly, is in
// apply-script.test.ts beside the j6-done-resume proofs it starts from).

describe('a run that proves nothing is skipped, never passed, on the command line too (T7.10b review M-1)', () => {
  it('reads a run skipped as skipped (exit 3) in run and sweep alike, a harness error as HARNESS, and only a clean run as pass', () => {
    expect(verdictOf({ problems: [], skipped: 'the hold … was never taken' })).toEqual({ word: 'skipped', code: 3 })
    expect(verdictOf({ problems: [] })).toEqual({ word: 'pass', code: 0 })
    expect(verdictOf({ problems: ['log: 1 lines expected'] })).toEqual({ word: 'fail', code: 1 })
    expect(verdictOf({ problems: ['harness: Error: x'], skipped: 'y' })).toEqual({ word: 'HARNESS', code: 1 })
  })

  // PR-7a exit review L-2 (was: skipped with the reason, exit 3): a held name the script never wrote is the script's
  // fault, never a lost race, so the row fails, and what else the run found stays the row's failure too.
  it.skipIf(process.platform !== 'win32')(
    'retry-unconfirmed-rename-released [cmd] against a do-nothing apply.cmd: fails (the held name never written), never skipped or passed',
    async () => {
      const p: Proof = { twin: 'cmd', caseId: 'retry-unconfirmed-rename-released', script: 'apply.cmd', text: crlf(['@exit /b 0']), mutations: [] }
      const r = await runStandIn(p, p.text)
      expect(r.skipped, r.log.join('\n')).toBeUndefined()
      expect(r.problems.filter((x) => /^held: the hold on updates\/unconfirmed\.tmp was never taken: the script never wrote that name/.test(x)), r.problems.join('\n')).toHaveLength(1)
      // The do-nothing script's other faults (no line of j0-app's log, nothing moved) are kept, not thrown away.
      expect(r.problems.some((x) => x.startsWith('log')), r.problems.join('\n')).toBe(true)
      expect(verdictOf(r)).toEqual({ word: 'fail', code: 1 })
    },
    testBudgetMs(45_000)
  )

  // Review M-2, then exit review L-2: a script that does everything else the case says but never writes the held name
  // fails with exactly that problem (was: skipped, no problem).
  it.skipIf(process.platform !== 'win32')(
    `${MISSED_HOLD_CASE.id} [cmd]: a stand-in that does what the case says but never writes the held name fails with that one problem`,
    async () => {
      const p: Proof = { twin: 'cmd', caseId: MISSED_HOLD_CASE.id, script: 'apply.cmd', synthetic: MISSED_HOLD_CASE, text: crlf(['@echo off', 'exit /b 0']), mutations: [] }
      const r = await runStandIn(p, p.text)
      expect(r.skipped, r.log.join('\n')).toBeUndefined()
      expect(r.problems, r.log.join('\n')).toHaveLength(1)
      expect(r.problems[0]).toMatch(/^held: the hold on updates\/unconfirmed\.tmp was never taken: the script never wrote that name \(when: created; neither it nor updates\/unconfirmed\.txt was written by the run\)/)
      expect(verdictOf(r).word).toBe('fail')
    },
    testBudgetMs(45_000)
  )

  // PR-7a exit review L-2: a hold taken too late (the name seen, renamed first) still makes the run skipped, and excuses
  // only the problems that name the held file, by its path or its name; any other problem fails the row. The run itself
  // cannot be made to lose the race on purpose (the opener spins), so the rule is read here as Harness.run applies it.
  it('a hold taken too late excuses only the problems that name the held file; any other one fails the row (exit review L-2)', () => {
    const late = ['updates/unconfirmed.tmp']
    const reason = 'the hold on updates/unconfirmed.tmp was not taken before the script renamed it (when: created; the name was seen): the run met no hold'
    const own = ['after updates/unconfirmed.tmp: expected absent, found a file', 'after only updates: extra ["unconfirmed.tmp"]']
    const other = 'log line 4: expected "apply-1.1.0 {os} moved os=win32 dir=out version=1.0.0", appended "apply-1.1.0 win32 result code=io-error"'
    expect(skipVerdict([], null, [])).toEqual({ problems: [], excused: [], skipped: null })
    expect(skipVerdict([other], null, late)).toEqual({ problems: [other], excused: [], skipped: null })
    // T7.0c's rule stands for a run skipped for any other reason (two instances that never met: no late hold).
    expect(skipVerdict([other], 'no meeting', [])).toEqual({ problems: [], excused: [other], skipped: 'no meeting' })
    expect(skipVerdict(own, reason, late)).toEqual({ problems: [], excused: own, skipped: reason })
    const both = skipVerdict([...own, other], reason, late)
    expect(both).toEqual({ problems: [other], excused: own, skipped: null })
    expect(verdictOf({ problems: both.problems })).toEqual({ word: 'fail', code: 1 })
  })

  // Review m-8: the timed hold's note reads a file's id once per poll; a path gone between two reads answers null.
  it("reads a file's id in one read, and answers null for a path that is gone, never throwing (the timed-hold note)", () => {
    const dir = mkdtempSync(join(tmpdir(), 'hilbertraum-apply-fileid-'))
    const f = join(dir, 'held.tmp')
    writeFileSync(f, 'x')
    expect(typeof fileIdOrNull(f)).toBe('bigint')
    rmSync(f)
    expect(fileIdOrNull(f)).toBeNull()
    rmSync(dir, { recursive: true, force: true })
  })
})

// ---------------------------------------------------------------------------------------------------------------------
// The events really happen: a held file is held, a stub really fails its named move and only that one.

describe.skipIf(process.platform !== 'win32')('the Windows holder holds a file as the events say (Harness.hold)', () => {
  let hn: Harness | null = null
  afterEach(async () => {
    await hn?.cleanup()
  })

  it("read+write sharing lets the write-open probe through and fails a move; read sharing fails the probe; released, the move succeeds", async () => {
    hn = new Harness({ childMs: testBudgetMs(30_000), waitMs: hangBudgetMs(10_000) })
    const dir = mkdtempSync(join(tmpdir(), 'hilbertraum-apply-hold-'))
    const exe = join(dir, 'HilbertRaum-1.0.0-portable.exe')
    mkdirSync(join(dir, 'previous'))
    // record 5.5 "Wait, Windows": the write-open probe; then a move judged by existence, as the scripts judge one.
    writeFileSync(
      join(dir, 'try.cmd'),
      crlf([
        '@echo off',
        'set "HELD=free"',
        '2>nul (>>"%~dp0HilbertRaum-1.0.0-portable.exe" (call )) || set "HELD=held"',
        '>nul 2>nul move /y "%~dp0HilbertRaum-1.0.0-portable.exe" "%~dp0previous\\HilbertRaum-1.0.0-portable.exe"',
        'set "MOVED=not-moved"',
        'if exist "%~dp0previous\\HilbertRaum-1.0.0-portable.exe" set "MOVED=moved"',
        '>"%~dp0out.txt" echo %HELD% %MOVED%'
      ])
    )
    const run = (): string => {
      const r = spawnSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe'), ['/d', '/c', '.\\try.cmd'], { cwd: dir, stdio: 'ignore', windowsHide: true, timeout: testBudgetMs(30_000) })
      expect(r.status).toBe(0)
      return readFileSync(join(dir, 'out.txt'), 'latin1').trim()
    }
    writeFileSync(exe, 'a stand-in')
    const moveHold = await hn.hold([{ path: exe, mode: 'Open', access: 'Read', share: SHARE_OF_FAULT.move }])
    expect(run(), 'a move fault and the first out-move park (read and write shared, delete not)').toBe('free not-moved')
    await moveHold.release()
    const appHold = await hn.hold([{ path: exe, mode: 'Open', access: 'Read', share: SHARE_OF_HELD.read }])
    expect(run(), 'held: share read (the running app)').toBe('held not-moved')
    await appHold.release()
    expect(run(), 'released').toBe('free moved')
  }, testBudgetMs(60_000))

  // T7.0c `held.when: created`: the hold is taken the moment the file the run writes appears; its rename then fails until
  // the release. Taken under the temp name is the proof; a file renamed before the hold leaves the run unheld (skipped).
  it('a hold when created takes a file the moment it appears, so its rename fails until the release; a file gone first is never taken (T7.10b)', async () => {
    hn = new Harness({ childMs: testBudgetMs(30_000), waitMs: hangBudgetMs(10_000) })
    const dir = mkdtempSync(join(tmpdir(), 'hilbertraum-apply-created-'))
    const tmp = join(dir, 'unconfirmed.tmp')
    const mv = (): number | null => spawnSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe'), ['/d', '/c', 'move /y unconfirmed.tmp unconfirmed.txt'], { cwd: dir, stdio: 'ignore', windowsHide: true }).status
    // Armed before the file exists; the file then appears and stays: the holder must take it.
    const w = await hn.watchHold(tmp, SHARE_OF_HELD['read+write'], 10_000)
    const made = Date.now()
    writeFileSync(tmp, '1.1.0 123\n')
    const took = await within(w.took, 'the holder took the file', 10_000)
    expect(took, 'taken once it appeared').not.toBeNull()
    expect(took ?? 0).toBeGreaterThanOrEqual(made - 50)
    expect(mv(), 'held (read and write shared, delete not): the rename fails').not.toBe(0)
    expect(existsSync(tmp)).toBe(true)
    await w.release()
    expect(mv(), 'released: the rename goes through').toBe(0)
    // A file that never appears under the name (renamed before the holder looked) is never taken: null once stopped.
    const late = await hn.watchHold(join(dir, 'never.tmp'), SHARE_OF_HELD['read+write'], 10_000)
    await late.stop()
    expect(await late.took).toBeNull()
    // And it says the name never appeared (T7.10b review m-9: "never written" is told from "renamed first").
    expect(await late.seen).toBe(false)
  }, testBudgetMs(60_000))

  // T7.0c's means for journal.tmp that does not race: an access rule on the folder, denying delete to new files by
  // inheritance and delete-child on the folder itself; without the delete-child part the folder's right lets it through.
  it('an access rule on the folder holds the rename of a file made after it, and its removal lets the rename through (T7.10b)', () => {
    hn = new Harness({ childMs: testBudgetMs(30_000), waitMs: hangBudgetMs(10_000) })
    const dir = mkdtempSync(join(tmpdir(), 'hilbertraum-apply-acl-'))
    const applying = join(dir, 'applying')
    mkdirSync(applying)
    writeFileSync(join(applying, 'launch-1'), '')
    const inherited = hn._deny(applying, 'DE', '(OI)(CI)(IO)')
    const own = hn._deny(applying, 'DC')
    try {
      writeFileSync(join(applying, 'journal.tmp'), 'journal 1\n')
      const mv = (): number | null => spawnSync(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe'), ['/d', '/c', 'move /y journal.tmp journal.txt'], { cwd: applying, stdio: 'ignore', windowsHide: true }).status
      expect(mv(), 'the rename fails while the rule stands').not.toBe(0)
      expect(existsSync(join(applying, 'journal.tmp'))).toBe(true)
      inherited.remove()
      own.remove()
      expect(mv(), 'and goes through once it is removed').toBe(0)
      expect(existsSync(join(applying, 'journal.txt'))).toBe(true)
      rmSync(join(applying, 'launch-1'))
    } finally {
      inherited.remove()
      own.remove()
    }
  }, testBudgetMs(60_000))

  // T7.10b (found by the sweep): a stand-in is a hard link to its tag's master, and a read-only attribute belongs to the
  // file, not the name. A row whose script moved its read-only artifact away left the master read-only, so every later
  // stand-in of that tag was planted read-only (and cmd's probe skips a read-only artifact). The master is made writable
  // whenever it is used, and the attribute is cleared through the master after such a row.
  it('plants every stand-in writable, whatever read-only attribute an earlier row left on a link of its master (T7.10b)', () => {
    hn = new Harness({ childMs: testBudgetMs(30_000), waitMs: hangBudgetMs(10_000) })
    const m = hn._master('app-win32-1.0.0')
    const dir = mkdtempSync(join(tmpdir(), 'hilbertraum-apply-attr-'))
    const link = join(dir, 'HilbertRaum-1.0.0-portable.exe')
    linkSync(m.path, link)
    chmodSync(link, 0o444)
    expect(statSync(m.path).mode & 0o200, 'the attribute is the file\'s: the master is read-only too').toBe(0)
    hn._master('app-win32-1.0.0')
    expect(statSync(link).mode & 0o200, 'writable again before the next stand-in is planted').not.toBe(0)
  })

  // T7.0c `kind: subst`: the root of a free drive letter mapped onto a scratch folder, removed after the run.
  it('maps a free drive letter onto a scratch folder, and removes it (subst roots)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'hilbertraum-apply-subst-'))
    const letter = substFree(dir)
    try {
      writeFileSync(`${letter}:\\through.txt`, 'x')
      expect(readFileSync(join(dir, 'through.txt'), 'utf8')).toBe('x')
    } finally {
      substRemove(letter)
    }
    expect(existsSync(`${letter}:\\`), `${letter}: is removed`).toBe(false)
  })
})

// T7.10 re-check N-2: a passing row's drive outside the temp folder (the box's stick) is removed best effort: a file still
// held there is retried within the bound, and a drive that stays is named, never a failed row. A held file: Windows a
// hold that shares nothing, POSIX a folder without write permission (root ignores modes).
describe.skipIf(host().isRoot)('removing a passing row\'s drive retries a held file and never throws (T7.10 re-check N-2)', () => {
  let hn: Harness | null = null
  afterEach(async () => {
    await hn?.cleanup()
    hn?.dispose()
    hn = null
  })
  /** A drive with one file the harness holds against deletion; answers how to let go. */
  const heldDrive = async (): Promise<{ dir: string; letGo: () => Promise<void> }> => {
    hn = new Harness({ childMs: testBudgetMs(30_000), waitMs: hangBudgetMs(10_000) })
    const dir = mkdtempSync(join(tmpdir(), 'hilbertraum-apply-drive-'))
    const sub = join(dir, 'updates')
    mkdirSync(sub)
    writeFileSync(join(sub, 'HilbertRaum-1.1.0-portable.exe'), 'a stand-in')
    if (process.platform === 'win32') {
      const h = await hn.hold([{ path: join(sub, 'HilbertRaum-1.1.0-portable.exe'), mode: 'Open', access: 'Read', share: 'None' }])
      return { dir, letGo: () => h.release() }
    }
    chmodSync(sub, 0o555)
    return { dir, letGo: async () => chmodSync(sub, 0o755) }
  }

  it('removes the drive once the file is let go within the bound', async () => {
    const { dir, letGo } = await heldDrive()
    const released = new Promise<void>((res) => setTimeout(() => void letGo().then(res), 400))
    expect(await removeDrive(dir, hangBudgetMs(5_000))).toBeNull()
    await released
    expect(existsSync(dir)).toBe(false)
  }, testBudgetMs(30_000))

  it('answers why and leaves the drive when the file stays held past the bound, without throwing', async () => {
    const { dir, letGo } = await heldDrive()
    try {
      const why = await removeDrive(dir, 300)
      expect(why).toMatch(/EPERM|EBUSY|EACCES|ENOTEMPTY/)
      expect(existsSync(dir)).toBe(true)
    } finally {
      await letGo()
      rmSync(dir, { recursive: true, force: true })
    }
  }, testBudgetMs(30_000))
})

// T7.10 re-check N-1: Windows gives an ended process's number to new processes (116 of 600 numbers again on the box, 94
// within 15 s), so the watch knows the run by its processes: a child of the script made before the script ended (and,
// below it, a child made after its live parent), never a process that merely has the script's number now. A real reuse
// cannot be forced: it is modelled by asking the watch about an unrelated live process as if it had the ended script's
// number, with the script's times.
describe.skipIf(process.platform !== 'win32')('the Windows process watch knows a run by its processes, never by a number alone (T7.10 re-check N-1)', () => {
  const mine: ChildProcess[] = []
  // The row's own children, ended only while Node still holds them as running (their numbers are theirs then).
  afterAll(() => {
    for (const c of mine.splice(0)) if (c.exitCode === null && c.signalCode === null && c.pid) treeKill(c.pid)
  })
  const running = (pid: number | undefined): boolean => {
    try {
      return pid !== undefined && process.kill(pid, 0)
    } catch {
      return false
    }
  }
  const pids = (xs: readonly (number | { pid: number })[]): number[] => xs.map((x) => (typeof x === 'number' ? x : x.pid))
  /**
   * The script's end as just read from Node's clock, moved past `leftover`'s creation time where Node read it before that
   * (#1111: the two clocks can disagree, and a child stamped after the end is none of the run's). The rows that take their
   * end here are not about the clocks; the leftover lives, so its number is its own.
   */
  const endPast = async (hn: Harness, pid: number, startMs: number, leftover: number, readMs: number): Promise<number> => {
    const made = (await hn._descendants(pid, startMs, null)).find((p) => p.pid === leftover)?.created
    return made === undefined ? readMs : Math.max(readMs, Number(made / 10_000n) - 11_644_473_600_000 + 1)
  }

  it('waits for a real leftover of the script, and neither counts nor kills a later process that has its number', async () => {
    const hn = new Harness({ childMs: testBudgetMs(30_000), waitMs: hangBudgetMs(10_000) })
    try {
      const startMs = Date.now()
      // The script: starts a leftover that lives 5 s (it must outlast a second spawn and four answers of the watch below,
      // and ends by itself inside the settle's bound), prints its number, and ends.
      const script = spawn(process.execPath, ['-e', "const c = require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 5000)'], { detached: true, stdio: 'ignore', windowsHide: true }); process.stdout.write(String(c.pid)); c.unref()"], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
      mine.push(script)
      let out = ''
      script.stdout?.setEncoding('utf8').on('data', (d: string) => (out += d))
      await within(new Promise((res) => script.on('exit', res)), 'the script ended', 10_000)
      const readMs = Date.now()
      const leftover = Number(out)
      const endMs = await endPast(hn, script.pid ?? -1, startMs, leftover, readMs)
      // An unrelated process made after the script's end, with a child of its own: what the script's number may belong to now.
      const other = spawn(process.execPath, ['-e', "const c = require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore', windowsHide: true }); process.stdout.write(String(c.pid)); setTimeout(() => {}, 60000)"], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
      mine.push(other)
      let otherOut = ''
      other.stdout?.setEncoding('utf8').on('data', (d: string) => (otherOut += d))
      await until(() => otherOut.length > 0, 'the unrelated process started its child', 10_000)
      const otherChild = Number(otherOut)
      // Asked as the run whose script had the unrelated process's number: none of its processes is the run's.
      expect(pids(await hn._descendants(other.pid ?? -1, startMs, endMs)), 'a later process under the number').toEqual([])
      // Asked by the script's own number: its leftover is.
      expect(pids(await hn._descendants(script.pid ?? -1, startMs, endMs)), "the script's leftover").toContain(leftover)
      // Settling the modelled run returns at once and kills nothing; the real one waits until its leftover has ended.
      const modelled = await hn._settleRun({ pid: other.pid ?? -1, startMs, endMs: () => endMs }, hangBudgetMs(5_000))
      expect(modelled.killed).toEqual([])
      expect(running(other.pid) && running(otherChild), 'the unrelated process and its child live').toBe(true)
      expect(running(leftover), 'the leftover still runs when the real run is settled').toBe(true)
      const real = await hn._settleRun({ pid: script.pid ?? -1, startMs, endMs: () => endMs }, hangBudgetMs(10_000))
      expect(real.left).toEqual([])
      expect(real.killed).toEqual([])
      expect(running(leftover), 'the leftover ended on its own').toBe(false)
      // A kill happens only on a match of number and creation time: the unrelated process under another time stays.
      expect(await hn._killVerified([{ pid: other.pid ?? -1, created: 1n }])).toEqual([])
      expect(running(other.pid)).toBe(true)
    } finally {
      await hn.cleanup()
      hn.dispose()
    }
  }, testBudgetMs(60_000))

  it('ends a leftover of the script that outlives the bound, and names it', async () => {
    const hn = new Harness({ childMs: testBudgetMs(30_000), waitMs: hangBudgetMs(10_000) })
    try {
      const startMs = Date.now()
      const script = spawn(process.execPath, ['-e', "const c = require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { detached: true, stdio: 'ignore', windowsHide: true }); process.stdout.write(String(c.pid)); c.unref()"], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
      mine.push(script)
      let out = ''
      script.stdout?.setEncoding('utf8').on('data', (d: string) => (out += d))
      await within(new Promise((res) => script.on('exit', res)), 'the script ended', 10_000)
      const readMs = Date.now()
      const leftover = Number(out)
      const endMs = await endPast(hn, script.pid ?? -1, startMs, leftover, readMs)
      const r = await hn._settleRun({ pid: script.pid ?? -1, startMs, endMs: () => endMs }, 1_000)
      expect(r.killed).toEqual([leftover])
      expect(r.left).toEqual([])
      expect(r.notes.join('\n')).toMatch(new RegExp(`ended \\(number and creation time checked\\): ${leftover}`))
      await until(() => !running(leftover), 'the leftover ended', 10_000)
    } finally {
      await hn.cleanup()
      hn.dispose()
    }
  }, testBudgetMs(60_000))

  /** A script that starts a leftover living `lifeMs`, prints its number and ends: both numbers, its start, its end (`endPast`). */
  const endedScript = async (hn: Harness, lifeMs: number): Promise<{ pid: number; leftover: number; startMs: number; endMs: number }> => {
    const startMs = Date.now()
    const script = spawn(process.execPath, ['-e', `const c = require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, ${lifeMs})'], { detached: true, stdio: 'ignore', windowsHide: true }); process.stdout.write(String(c.pid)); c.unref()`], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
    mine.push(script)
    let out = ''
    script.stdout?.setEncoding('utf8').on('data', (d: string) => (out += d))
    await within(new Promise((res) => script.on('exit', res)), 'the script ended', 10_000)
    const readMs = Date.now()
    const [pid, leftover] = [script.pid ?? -1, Number(out)]
    return { pid, leftover, startMs, endMs: await endPast(hn, pid, startMs, leftover, readMs) }
  }

  // #1111 (run 50634446868, attempt 1): the row above failed on `left`: the look right after the kill still listed the
  // leftover it had just ended. A kill returns before Windows has taken the process off its list, so the settle looks
  // again, within the harness's wait, until nothing it ended is listed. No real process can be made to stay listed, so
  // the watch's list is held back here: it goes on naming `pid` for `forMs` after the look that first found it gone.
  const keepListed = (hn: Harness, pid: number, forMs: number): void => {
    const tree = hn._tree.bind(hn)
    let last: Proc | undefined
    let goneAt: number | null = null
    hn._tree = async (...query) => {
      const got = await tree(...query)
      const listed = got.tree.find((p) => p.pid === pid)
      if (listed) last = listed
      else if (last) {
        goneAt ??= Date.now()
        if (Date.now() - goneAt < forMs) return { ...got, tree: [...got.tree, last] }
      }
      return got
    }
  }

  it('names no process as left that it has just ended and the watch still lists for a moment (#1111)', async () => {
    const hn = new Harness({ childMs: testBudgetMs(30_000), waitMs: hangBudgetMs(10_000) })
    try {
      const run = await endedScript(hn, 60_000)
      keepListed(hn, run.leftover, 300)
      const r = await hn._settleRun({ pid: run.pid, startMs: run.startMs, endMs: () => run.endMs }, 1_000)
      expect(r.killed).toEqual([run.leftover])
      expect(r.left).toEqual([])
      await until(() => !running(run.leftover), 'the leftover ended', 10_000)
    } finally {
      await hn.cleanup()
      hn.dispose()
    }
  }, testBudgetMs(60_000))

  it('still names a process it ended that stays listed past the wait, and says so (#1111)', async () => {
    // The wait for an ended process to leave the list is the harness's own wait: short here, so the row reaches it.
    const hn = new Harness({ childMs: testBudgetMs(30_000), waitMs: hangBudgetMs(3_000), answerMs: hangBudgetMs(10_000) })
    try {
      const run = await endedScript(hn, 60_000)
      keepListed(hn, run.leftover, Number.POSITIVE_INFINITY)
      const r = await hn._settleRun({ pid: run.pid, startMs: run.startMs, endMs: () => run.endMs }, 1_000)
      expect(r.killed).toEqual([run.leftover])
      expect(pids(r.left)).toEqual([run.leftover])
      expect(r.notes.join('\n')).toMatch(new RegExp(`ended and still listed \\d+ ms later: ${run.leftover}`))
    } finally {
      await hn.cleanup()
      hn.dispose()
    }
  }, testBudgetMs(60_000))

  // #1111 (runs 50634446868 and 50650662895, three joint rows): the start file ended and the row was judged at once, as
  // if the apply it had started milliseconds earlier were no process of the run. The script's end is read from Node's
  // clock and a process's creation time from the system's; where Node's reads behind, such a child is stamped after
  // the end as read. A run that only its tree keeps waiting (`lateStarts`), and every case row's run (`lateChildren`; run
  // 51942616523, a row whose apply is a stand-in), therefore counts such a child at its first look after the script's
  // end. Modelled by an end read at the script's start: every child is stamped after it. The
  // leftover lives far longer than the row and the row ends it itself, so no lifetime here races the box's load.
  it.each(['lateStarts', 'lateChildren'] as const)('with %s counts a child stamped after the end as read, waits for it and never kills it, and still neither counts nor kills a later process that has the number (#1111)', async (late) => {
    const hn = new Harness({ childMs: testBudgetMs(30_000), waitMs: hangBudgetMs(10_000) })
    try {
      const run = await endedScript(hn, 60_000)
      const endAsRead = run.startMs
      // By the end as read alone the leftover is none of the run's: the rule a run without either flag keeps (N-1).
      expect(pids(await hn._descendants(run.pid, run.startMs, endAsRead)), 'by the end as read alone').not.toContain(run.leftover)
      // An unrelated live process with a child, asked about as if it had the ended script's number (the row above).
      const other = spawn(process.execPath, ['-e', "const c = require('child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'ignore', windowsHide: true }); process.stdout.write(String(c.pid)); setTimeout(() => {}, 60000)"], { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
      mine.push(other)
      let otherOut = ''
      other.stdout?.setEncoding('utf8').on('data', (d: string) => (otherOut += d))
      await until(() => otherOut.length > 0, 'the unrelated process started its child', 10_000)
      const modelled = await hn._settleRun({ pid: other.pid ?? -1, startMs: run.startMs, endMs: () => endAsRead, [late]: true }, hangBudgetMs(5_000))
      expect({ left: modelled.left, killed: modelled.killed }, 'a later process under the number: its child is none of the run').toEqual({ left: [], killed: [] })
      expect(running(other.pid) && running(Number(otherOut)), 'the unrelated process and its child live').toBe(true)
      // The real run, to a short bound: the leftover is counted, and at the bound named as left and not ended (the kill
      // keeps to the end as read: a process stamped after it is never ended on the strength of a number, N-1).
      const real = { pid: run.pid, startMs: run.startMs, endMs: () => endAsRead, [late]: true }
      const short = await hn._settleRun(real, 300)
      expect(short.waitedMs).toBeGreaterThanOrEqual(300)
      expect({ left: pids(short.left), killed: short.killed }, 'at the bound: named as left, never killed').toEqual({ left: [run.leftover], killed: [] })
      expect(short.notes.join('\n')).toMatch(new RegExp(`counted 1 process stamped after that end as read: ${run.leftover} \\(`))
      expect(running(run.leftover), 'the leftover runs on after the bound').toBe(true)
      // And to a long one: the settle is still waiting after three looks (one that did not count the leftover returns
      // after its first); the row then ends the leftover, by number and creation time, and the settle returns clean.
      const tree = hn._tree.bind(hn)
      let looks = 0
      hn._tree = (...query) => {
        looks++
        return tree(...query)
      }
      let settled = false
      const settling = hn._settleRun(real, hangBudgetMs(10_000)).finally(() => (settled = true))
      try {
        await until(() => looks >= 3 || settled, 'the settle looked three times', 5_000)
        expect(settled, `the settle waits while the process it counted lives (${looks} look(s) so far)`).toBe(false)
        expect(await hn._killVerified(short.left), 'the row ends the leftover itself').toEqual([run.leftover])
      } finally {
        await settling.catch(() => undefined)
      }
      const long = await settling
      expect({ left: long.left, killed: long.killed }).toEqual({ left: [], killed: [] })
      await until(() => !running(run.leftover), 'the leftover ended', 10_000)
    } finally {
      await hn.cleanup()
      hn.dispose()
    }
  }, testBudgetMs(60_000))

  // #1111: a run is not judged before the state it is judged by. While it owes that state (`pending`) the settle goes on
  // within its bound although the watch lists no process, reads no stand-in image (a start may still come), and says
  // in its notes what the watch did not show. A state nothing alive can bring about any more is not waited for to the
  // bound: the harness's own wait after the last look that showed the script or a process of the run ends it.
  it('waits for a state the run still owes although no process is listed, reads no image meanwhile, names what stayed owed at the bound, and gives the state up once nothing of the run has been alive for the harness wait (#1111)', async () => {
    const hn = new Harness({ childMs: testBudgetMs(30_000), waitMs: hangBudgetMs(10_000) })
    try {
      const startMs = Date.now()
      const script = spawn(process.execPath, ['-e', ''], { stdio: 'ignore', windowsHide: true })
      mine.push(script)
      await within(new Promise((res) => script.on('exit', res)), 'the script ended', 10_000)
      const endMs = Date.now()
      // Owed at the first three looks, as a joint row's folder stands until its apply's last line.
      let looks = 0
      let owes = true
      const readWhileOwed: number[] = []
      const r = await hn._settleRun(
        {
          pid: script.pid ?? -1,
          startMs,
          endMs: () => endMs,
          lateStarts: true,
          pending: () => {
            owes = ++looks <= 3
            return owes ? 'the folder still stands' : null
          },
          images: () => {
            if (owes) readWhileOwed.push(looks)
            return []
          }
        },
        hangBudgetMs(10_000)
      )
      expect(looks, 'looked again while the state was owed').toBeGreaterThanOrEqual(4)
      expect(readWhileOwed, 'no stand-in image read while the state was owed').toEqual([])
      expect({ left: r.left, killed: r.killed }).toEqual({ left: [], killed: [] })
      expect(r.notes.join('\n')).toMatch(/listed no process of the run while it still owed its end \(the folder still stands\)/)
      // Never owed away: the bound ends the wait, and the notes say what was still owed.
      const stuck = await hn._settleRun({ pid: script.pid ?? -1, startMs, endMs: () => endMs, lateStarts: true, pending: () => 'the folder still stands' }, 300)
      expect(stuck.waitedMs).toBeGreaterThanOrEqual(300)
      expect(stuck.notes.join('\n')).toMatch(/at the bound the run still owed its end: the folder still stands/)
      // A resume that has died: the state stays owed and nothing of the run is alive any more. Before, the settle went
      // on to its whole bound (a joint row's is its child budget: 195 s a row on CI, so a fault that breaks every joint
      // row could end as a cancelled job with no message). The owed state now keeps the wait only for the harness's own
      // wait, short here, counted from the last look that showed a process of the run; the row ends that process itself.
      const waitMs = hangBudgetMs(1_500)
      const dead = new Harness({ childMs: testBudgetMs(30_000), waitMs, answerMs: hangBudgetMs(10_000) })
      try {
        const run = await endedScript(dead, 60_000)
        const tree = dead._tree.bind(dead)
        const seen = { looks: 0, at: 0, last: undefined as Proc | undefined }
        dead._tree = async (...query) => {
          const got = await tree(...query)
          const listed = got.tree.find((p) => p.pid === run.leftover)
          if (listed) Object.assign(seen, { looks: seen.looks + 1, at: Date.now(), last: listed })
          return got
        }
        const settling = dead._settleRun({ pid: run.pid, startMs: run.startMs, endMs: () => run.endMs, pending: () => 'the folder still stands' }, hangBudgetMs(8_000))
        try {
          const leftover = await untilValue(() => (seen.looks >= 3 ? seen.last : undefined), 'the settle listed the leftover three times', 5_000)
          expect(await dead._killVerified([leftover]), 'the row ends the leftover: the resume has died').toEqual([run.leftover])
        } finally {
          await settling.catch(() => undefined)
        }
        const gaveUp = await settling
        expect(Date.now() - seen.at, 'the harness wait, counted from the last look that showed the leftover').toBeGreaterThanOrEqual(waitMs)
        expect({ left: gaveUp.left, killed: gaveUp.killed }).toEqual({ left: [], killed: [] })
        expect(gaveUp.notes.join('\n')).toMatch(/gave the owed state up \d+ ms after the last look that showed the script or a process of the run: the folder still stands/)
        expect(gaveUp.notes.join('\n')).not.toMatch(/at the bound the run still owed its end/)
      } finally {
        await dead.cleanup()
        dead.dispose()
      }
    } finally {
      await hn.cleanup()
      hn.dispose()
    }
  }, testBudgetMs(60_000))
})

describe.skipIf(!host().bash || (process.platform === 'win32' && !process.env.HILBERTRAUM_SCRIPT_SH_LEG))('the bash stubs fail the named operation only (writeBashStub)', () => {
  const bash = (): string => host().bash as string
  interface StubDrive {
    dir: string
    stubs: string
    root: string
  }
  const drive = (): StubDrive => {
    const dir = mkdtempSync(join(tmpdir(), 'hilbertraum-apply-stub-'))
    const stubs = join(dir, 'stubs')
    const root = join(dir, 'drive')
    for (const d of [stubs, join(root, 'updates', 'previous'), join(root, 'updates', 'applying'), join(root, 'updates', 'staging', '1.1.0', 'files')]) mkdirSync(d, { recursive: true })
    return { dir, stubs, root }
  }
  /** Runs `cmd` in a folder of the drive with the stubs first on PATH (paths through the environment, as the harness does). */
  const run = (d: StubDrive, cwd: string, cmd: string, withStub = true): number | null =>
    spawnSync(bash(), ['-c', `${withStub ? 'PATH="$(cd "$HRH_STUBS" && pwd):$PATH"; ' : ''}cd "$HRH_CWD" && ${cmd}`], {
      stdio: 'ignore',
      windowsHide: true,
      env: { ...process.env, HRH_STUBS: d.stubs, HRH_CWD: join(d.root, ...cwd.split('/').filter(Boolean)), HRH_ROOT: d.root, HRH_FAULTS: d.dir }
    }).status
  /** Starts `cmd` like run(), in the background, with `env` added; answers its exit. */
  const start = (d: StubDrive, cmd: string, env: Record<string, string>): { child: ChildProcess; exited: Promise<number | null> } => {
    const child = spawn(bash(), ['-c', `PATH="$(cd "$HRH_STUBS" && pwd):$PATH"; cd "$HRH_CWD" && ${cmd}`], {
      stdio: 'ignore',
      windowsHide: true,
      env: { ...process.env, HRH_STUBS: d.stubs, HRH_CWD: d.root, HRH_ROOT: d.root, HRH_FAULTS: d.dir, ...env }
    })
    return { child, exited: new Promise<number | null>((res) => child.on('exit', (c) => res(c))) }
  }

  // T7.0c `faults[].times`: the first n calls that name the source fail, every later one is handed on (R-3's 3 tries).
  it('a fault with times n fails the first n calls for its source only, then hands them on (T7.10b)', () => {
    const d = drive()
    writeBashStub(bash(), d.stubs, 'mv', { fail: [{ from: 'updates/applying/journal.tmp', to: 'updates/applying/journal.txt', times: 2 }] })
    writeFileSync(join(d.root, 'updates', 'applying', 'journal.tmp'), 'j')
    writeFileSync(join(d.root, 'updates', 'applying', 'other.tmp'), 'o')
    expect(run(d, 'updates/applying', 'command mv -f journal.tmp journal.txt')).not.toBe(0)
    // another call in between is no try of the fault's operation
    expect(run(d, 'updates/applying', 'command mv -f other.tmp other.txt')).toBe(0)
    expect(run(d, 'updates/applying', 'command mv -f journal.tmp journal.txt')).not.toBe(0)
    expect(existsSync(join(d.root, 'updates', 'applying', 'journal.tmp'))).toBe(true)
    expect(run(d, 'updates/applying', 'command mv -f journal.tmp journal.txt')).toBe(0)
    expect(readFileSync(join(d.root, 'updates', 'applying', 'journal.txt'), 'utf8')).toBe('j')
  })

  // T7.0c `faults[].stores` on cp: the name is made and the data refused, nothing else fails.
  it('a copy fault with stores makes the target with no byte or the first half of its bytes, and fails (T7.10b)', () => {
    const d = drive()
    const src = join(d.root, 'updates', 'staging', '1.1.0', 'files', 'env.json')
    writeFileSync(src, '0123456789')
    writeBashStub(bash(), d.stubs, 'cp', { fail: [{ from: 'updates/staging/1.1.0/files/env.json', to: 'updates/applying/half.tmp', stores: 'half' }, { from: 'updates/staging/1.1.0/files/env.json', to: 'updates/applying/none.tmp', stores: 'nothing' }] })
    expect(run(d, '', 'command cp updates/staging/1.1.0/files/env.json updates/applying/half.tmp')).not.toBe(0)
    expect(readFileSync(join(d.root, 'updates', 'applying', 'half.tmp'), 'utf8')).toBe('01234')
    expect(run(d, '', 'command cp updates/staging/1.1.0/files/env.json updates/applying/none.tmp')).not.toBe(0)
    expect(statSync(join(d.root, 'updates', 'applying', 'none.tmp')).size).toBe(0)
    expect(run(d, '', 'command cp updates/staging/1.1.0/files/env.json updates/applying/whole.tmp')).toBe(0)
    expect(readFileSync(join(d.root, 'updates', 'applying', 'whole.tmp'), 'utf8')).toBe('0123456789')
  })

  // T7.0c's delete-stub precision: the named file fails whenever a call names it, the call's other names are removed.
  it('a delete fault fails the named file and removes the call\'s other names; rmdir likewise (T7.10b)', () => {
    const d = drive()
    for (const n of ['rm', 'rmdir'] as const) writeBashStub(bash(), d.stubs, n, { fail: [{ from: 'updates/applying/apply.lock.d' }] })
    mkdirSync(join(d.root, 'updates', 'applying', 'apply.lock.d'))
    writeFileSync(join(d.root, 'updates', 'applying', 'launch-1'), '')
    mkdirSync(join(d.root, 'updates', 'applying', 'empty.d'))
    expect(run(d, 'updates/applying', 'command rm -rf launch-1 apply.lock.d')).not.toBe(0)
    expect(existsSync(join(d.root, 'updates', 'applying', 'apply.lock.d'))).toBe(true)
    expect(existsSync(join(d.root, 'updates', 'applying', 'launch-1'))).toBe(false)
    expect(run(d, 'updates/applying', 'command rmdir apply.lock.d empty.d')).not.toBe(0)
    expect(existsSync(join(d.root, 'updates', 'applying', 'apply.lock.d'))).toBe(true)
    expect(existsSync(join(d.root, 'updates', 'applying', 'empty.d'))).toBe(false)
  })

  // T7.0c `park.at: "after-move"`: the named move is done, then the stub holds and does not return.
  it('a park after a move holds the script right after that move is done, and only after that one (T7.10b)', async () => {
    const d = drive()
    writeBashStub(bash(), d.stubs, 'mv', { fail: [], park: { at: 'after-move', from: 'updates/staging/1.1.0/files/HilbertRaum-1.1.0.AppImage', to: '' } })
    writeFileSync(join(d.root, 'updates', 'staging', '1.1.0', 'files', 'HilbertRaum-1.1.0.AppImage'), 'x')
    writeFileSync(join(d.root, 'HilbertRaum-1.0.0.AppImage'), 'y')
    const gate = join(d.dir, 'gate')
    // another move passes straight through
    expect(run(d, '', 'command mv -f HilbertRaum-1.0.0.AppImage updates/previous/')).toBe(0)
    const p = start(d, 'command mv -f "$PWD/updates/staging/1.1.0/files/HilbertRaum-1.1.0.AppImage" "$PWD/"', { HRH_GATE: gate })
    try {
      await until(() => existsSync(`${gate}.started`), 'the named move reached the gate', 10_000)
      expect(existsSync(join(d.root, 'HilbertRaum-1.1.0.AppImage')), 'the move is done before the hold').toBe(true)
      expect(p.child.exitCode, 'and the mv has not returned').toBeNull()
      writeFileSync(`${gate}.go`, '')
      expect(await within(p.exited, 'the parked mv ended', 10_000)).toBe(0)
    } finally {
      p.child.kill()
    }
  })

  // T7.0c `event.sync`: each instance's first mkdir of the lock folder waits until both have asked; alone, 5 s at most.
  it('a mkdir sync holds each instance\'s first mkdir of the folder until both have asked, and lets a lone one go after 5 s (T7.10b)', async () => {
    const d = drive()
    const sync = join(d.dir, 'sync')
    writeBashStub(bash(), d.stubs, 'mkdir', { fail: [], sync: 'updates/applying/apply.lock.d' })
    const mk = 'command mkdir "$PWD/updates/applying/apply.lock.d" 2>/dev/null; true'
    const one = start(d, mk, { HRH_SYNC: sync, HRH_INSTANCE: '1' })
    try {
      await until(() => existsSync(`${sync}.1.asked`), 'instance 1 asked', 10_000)
      // Alone, it waits for its peer: no folder yet, the mkdir has not returned.
      expect(existsSync(join(d.root, 'updates', 'applying', 'apply.lock.d'))).toBe(false)
      expect(one.child.exitCode).toBeNull()
      const two = start(d, mk, { HRH_SYNC: sync, HRH_INSTANCE: '2' })
      expect(await within(one.exited, 'instance 1 went on once both asked', 10_000)).toBe(0)
      expect(await within(two.exited, 'instance 2 went on', 10_000)).toBe(0)
      expect(existsSync(join(d.root, 'updates', 'applying', 'apply.lock.d'))).toBe(true)
      expect(existsSync(`${sync}.nomeet`)).toBe(false)
    } finally {
      one.child.kill()
    }
    // A lone instance: let go after the bound, and the meeting is marked as never held.
    rmSync(join(d.root, 'updates', 'applying', 'apply.lock.d'), { recursive: true, force: true })
    for (const f of ['1.asked', '2.asked']) rmSync(`${sync}.${f}`, { force: true })
    const lone = start(d, mk, { HRH_SYNC: sync, HRH_INSTANCE: '1' })
    expect(await within(lone.exited, 'the lone instance was let go', 15_000)).toBe(0)
    expect(existsSync(`${sync}.nomeet`)).toBe(true)
  }, testBudgetMs(60_000))

  it('a copy fault fails the named file to the named place only: a same-named file elsewhere copies (T7.10 review B-1)', () => {
    const d = drive()
    writeBashStub(bash(), d.stubs, 'cp', { fail: [{ from: 'start-hilbertraum.sh', to: 'updates/previous/start-hilbertraum.sh' }] })
    writeFileSync(join(d.root, 'start-hilbertraum.sh'), 'old')
    writeFileSync(join(d.root, 'updates', 'staging', '1.1.0', 'files', 'start-hilbertraum.sh'), 'new')
    expect(run(d, '', 'command cp -f start-hilbertraum.sh updates/previous/start-hilbertraum.sh')).not.toBe(0)
    expect(existsSync(join(d.root, 'updates', 'previous', 'start-hilbertraum.sh'))).toBe(false)
    // record 5.5 "Start files" (3): the staged member of the same name, copied to <root>/<name>.new
    expect(run(d, '', 'command cp -f updates/staging/1.1.0/files/start-hilbertraum.sh start-hilbertraum.sh.new')).toBe(0)
    expect(readFileSync(join(d.root, 'start-hilbertraum.sh.new'), 'utf8')).toBe('new')
    // the named file to another place is another operation
    expect(run(d, '', 'command cp -f start-hilbertraum.sh updates/applying/elsewhere')).toBe(0)
  })

  it('a move fault fails the named file by its place, as a relative operand too; a same-named file elsewhere moves (B-1)', () => {
    const d = drive()
    writeBashStub(bash(), d.stubs, 'mv', { fail: [{ from: 'updates/previous/HilbertRaum-1.0.0.AppImage', to: '' }, { from: 'HilbertRaum-1.0.0-portable.exe', to: 'updates/previous/' }] })
    writeFileSync(join(d.root, 'updates', 'previous', 'HilbertRaum-1.0.0.AppImage'), 'previous')
    writeFileSync(join(d.root, 'HilbertRaum-1.0.0-portable.exe'), 'root')
    writeFileSync(join(d.root, 'updates', 'staging', '1.1.0', 'files', 'HilbertRaum-1.0.0-portable.exe'), 'staged')
    // from updates/applying (the apply's working folder), the faulted file named relatively
    expect(run(d, 'updates/applying', 'command mv -f ../previous/HilbertRaum-1.0.0.AppImage ../..')).not.toBe(0)
    expect(existsSync(join(d.root, 'HilbertRaum-1.0.0.AppImage'))).toBe(false)
    // a file of the faulted name in another folder moves
    expect(run(d, '', 'command mv -f updates/staging/1.1.0/files/HilbertRaum-1.0.0-portable.exe updates/previous/')).toBe(0)
    expect(readFileSync(join(d.root, 'updates', 'previous', 'HilbertRaum-1.0.0-portable.exe'), 'utf8')).toBe('staged')
    // the faulted root file fails, into the folder or by its full target name
    expect(run(d, '', 'command mv -f "$PWD/HilbertRaum-1.0.0-portable.exe" "$PWD/updates/previous/"')).not.toBe(0)
    expect(run(d, '', 'command mv -f HilbertRaum-1.0.0-portable.exe updates/previous/HilbertRaum-1.0.0-portable.exe')).not.toBe(0)
    expect(readFileSync(join(d.root, 'HilbertRaum-1.0.0-portable.exe'), 'utf8')).toBe('root')
    // the faulted file to another place moves; without the stub the named move succeeds
    expect(run(d, '', 'command mv -f updates/previous/HilbertRaum-1.0.0.AppImage updates/applying/')).toBe(0)
    expect(run(d, '', 'command mv -f HilbertRaum-1.0.0-portable.exe updates/previous/', false)).toBe(0)
  })

  it('a park holds the first move of a root artifact into updates/previous at its gate until the gate opens (CF-20)', async () => {
    const d = drive()
    writeBashStub(bash(), d.stubs, 'mv', { fail: [], park: true })
    writeFileSync(join(d.root, 'HilbertRaum-1.1.0.AppImage'), 'x')
    const gate = join(d.dir, 'gate')
    const child = spawn(bash(), ['-c', 'PATH="$(cd "$HRH_STUBS" && pwd):$PATH"; cd "$HRH_CWD" && command mv -f "$PWD/HilbertRaum-1.1.0.AppImage" "$PWD/updates/previous/"'], {
      stdio: 'ignore',
      windowsHide: true,
      env: { ...process.env, HRH_STUBS: d.stubs, HRH_CWD: d.root, HRH_ROOT: d.root, HRH_GATE: gate }
    })
    const exited = new Promise<number | null>((res) => child.on('exit', (c) => res(c)))
    try {
      await until(() => existsSync(`${gate}.started`), 'the move reached the gate', 10_000)
      // Held there: nothing has moved and the mv still runs, until the gate opens.
      expect(existsSync(join(d.root, 'HilbertRaum-1.1.0.AppImage'))).toBe(true)
      expect(child.exitCode).toBeNull()
      writeFileSync(`${gate}.go`, '')
      expect(await within(exited, 'the parked move ended', 10_000)).toBe(0)
      expect(existsSync(join(d.root, 'updates', 'previous', 'HilbertRaum-1.1.0.AppImage'))).toBe(true)
    } finally {
      child.kill()
    }
  })
})

// T7.10b round 7 (T7.4b STOP-3): the bash twins under Git Bash (the local sh leg, HILBERTRAUM_SCRIPT_SH_LEG=1, which
// no CI leg sets). A recorder there writes MSYS paths (/tmp/…, /c/…), which the harness reads by Git Bash's own
// `cygpath -w`; and a folder's mode denies nothing on NTFS, so a bash twin's `create` fault is the access rule cmd's
// twin uses. These two harness rows need only Git Bash, not that variable, so they run on CI's windows legs too
// (PR-7a CI round 1, W1: there the runner's elevated account gives Git Bash the backup and restore privileges, which
// pass the access rule; gitBashCreateMeans measures that, and the create row skips, counted, with its reason).
describe.skipIf(process.platform !== 'win32' || !host().bash)('the bash twins under Git Bash: its paths and its create fault (T7.10b round 7)', () => {
  const forward = (p: string): string => p.split('\\').join('/')
  it("reads Git Bash's own spellings of a folder (pwd, and /tmp/… for the temp folder) as the folder itself", () => {
    const hn = new Harness({ childMs: testBudgetMs(30_000), waitMs: hangBudgetMs(10_000) })
    const dir = mkdtempSync(join(tmpdir(), 'hilbertraum-apply-msys-'))
    try {
      const bash = hn.h.bash as string
      const r = spawnSync(bash, ['-c', 'cd "$HRH_A1" && pwd && cd "/tmp/$HRH_A2" && pwd'], { encoding: 'utf8', windowsHide: true, env: { ...process.env, HRH_A1: forward(dir), HRH_A2: basename(dir) } })
      const [own, viaTmp] = (r.stdout ?? '').split(/\r?\n/)
      expect(own, `Git Bash printed ${JSON.stringify(r.stdout)} ${JSON.stringify(r.stderr)}`).toMatch(/^\//)
      const real = realpathSync.native(dir).toLowerCase()
      expect(realpathSync.native(hn._fromMsys(own)).toLowerCase()).toBe(real)
      // Git Bash's /tmp is the Windows temp folder, where every row's drive is: the spelling T7.4b's rows met.
      expect(viaTmp, `Git Bash printed ${JSON.stringify(r.stdout)} ${JSON.stringify(r.stderr)}`).toMatch(/^\/tmp\//)
      expect(realpathSync.native(hn._fromMsys(viaTmp)).toLowerCase()).toBe(real)
      // A Windows path, or one cygpath cannot read, stays as it is.
      expect(hn._fromMsys(dir)).toBe(dir)
    } finally {
      hn.dispose()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it("makes a bash twin's create fault deny adding a file or a folder in its folder, as it does on POSIX", async (ctx) => {
    // PR-7a CI round 1 (W1): where the rule denies this Git Bash nothing (measured by gitBashCreateMeans; CI's elevated
    // account), skipped and counted with the reason, as a bash row with that fault is (meansSkip).
    const cannot = gitBashCreateMeans()
    if (cannot) ctx.skip(cannot)
    const hn = new Harness({ childMs: testBudgetMs(30_000), waitMs: hangBudgetMs(10_000) })
    const dir = mkdtempSync(join(tmpdir(), 'hilbertraum-apply-create-'))
    try {
      hn._denyCreate(dir)
      const r = spawnSync(hn.h.bash as string, ['-c', 'if : > "$HRH_A1/file" 2>/dev/null; then echo file made; else echo file refused; fi; if mkdir "$HRH_A1/folder" 2>/dev/null; then echo folder made; else echo folder refused; fi'], { encoding: 'utf8', windowsHide: true, env: { ...process.env, HRH_A1: forward(dir) } })
      expect((r.stdout ?? '').split(/\r?\n/).filter(Boolean)).toEqual(['file refused', 'folder refused'])
      await hn.cleanup()
      // The rule is gone at cleanup: the folder takes a file again.
      writeFileSync(join(dir, 'after'), 'x')
    } finally {
      await hn.cleanup()
      hn.dispose()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
