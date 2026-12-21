import { describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readlinkSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { tempRoot } from '../helpers/db-fixtures'
import { hangBudgetMs } from '../helpers/hang-budget'
import {
  diskSnapshot,
  engineFolders,
  GuardRefusal,
  LAST_VARIABLE,
  lastPart,
  MULTI_IN,
  nap,
  OTHER_APP_NAME,
  pinFolderProblems,
  realInside,
  removeAtSize,
  rmRefusal,
  Run,
  StartStall,
  stallRetried,
  statedMinutes,
  usbVerdict,
  VAP,
  VB,
  waitMultiInputs,
  watchEngineFolders,
  type OtherApp
} from '../helpers/update-walk'
import { momentHit, momentTrigger, type EnginePicture, type KillPoint } from '../helpers/update-walk-bash'

// App-update P11a T11.8, the restart's timing leg (G-39, W-6; tests/manual/update-walk.test.ts part 5): three reads the
// walk's part 5 rests on, which run only on the owner's box in a heavy slot, so these rows are their only proof in
// `npm test`.
// - statedMinutes: the restart dialog's "This can take N minutes" from the worst "press to the new window" of every run,
//   by the orchestrator's ruling Q2: ceil(max(1.25 x worst, worst + 30 s) / 60 s). A wrong rounding states a time the
//   restart can outrun (the dialog's help then sends a buyer to the start file while the update still runs, S-13).
// - usbVerdict: Q11's check before every F: root and every F: run, on usb-port-speed.ps1's output: the port's own line must
//   read bcdUSB 0210 and operatingAtSuperSpeed=False, or the walk refuses (a USB 3 link would time the wrong medium).
// - rmRefusal: the Restart Manager guard: no Restart Manager query on a path under updates\applying\ (T11.8 design HF).
// The lines are usb-port-speed.ps1's own format ("port {0}: {1}", its Query's string); the first is the design's probe
// of F: on this box (design.md §0, 2026-12-15).
// App-update P11b T11.6 (design.md §2 to §4 as ruled), the walk's timed means, run only on the box, so again these rows
// are their only proof in `npm test`:
// - stallRetried (#1107): a stalled BX or SF start is retried once and a second stall fails as before; an AP stall is
//   labelled and never retried; a start whose row set its budget is never retried. Run.recordRow keeps each retry in
//   the row's record (`retried`).
// - watchEngineFolders (EP, EI): an install's work names (`.download`, `.new`, the pin folder) with their sightings.
// - waitMultiInputs (MS-C, T6-O4): the bounded wait for the other systems' builds; the bound out or a build that does
//   not trust part 0's key is MS NOT WALKED, never a part 0 failure.
// T11.6 round 3 (part 8, the engine rows):
// - lastPart: HILBERTRAUM_UPDATE_WALK_LAST takes part 8, so part 8's run can end in the final teardown.
// - pinFolderProblems (rulings 3 fact 1, checks 1 to 3 of every engine row, on the box and the runners): the pin folder
//   complete under its own marker (its cpu net too), no work folder left, every other engine folder byte-identical (a
//   link in it, Linux's `.so` names, read as its target: round 4).
// T11.6 round 4b-1 (draft §4: part 6's PF rows, part 8's TC-E and TB-E):
// - realInside (r1-4): a pin folder's real path read as the app's containment reads it: a plain folder inside (in another
//   case too, on Windows), a link or junction outside. A wrong read passes a pin folder the app would refuse, or fails one
//   it takes.
// - removeAtSize (PF-AV, r6-3's stand-in for a scanner between the file way's flush and its hash): `incoming-<n>` removed
//   only once whole, and only one. A removal of a part-written copy ends the job `copy`, never the `fileMissing` it walks.
// - diskSnapshot (TC-E, TB-E): spike 6's `Save-DiskSnapshot` line (spike-6-steps.md:28-41), its updates\ bytes at every
//   depth (staging\ and previous\ are below it), 0 for a root with none.
// T11.6 round 4b-3 (cut B, XF-RM on the runners' exFAT images):
// - momentTrigger, momentHit: the four kill points' watchers and the pictures T11.3l 6.10 and T11.3m RM-e call a hit. A
//   wrong trigger kills at another moment; a wrong hit counts a miss as walked (or a hit as "not reached").

describe('statedMinutes: the restart dialog\u{2019}s minutes from the worst run (Q2)', () => {
  it.each<[string, number, number]>([
    ['the record\u{2019}s C: run (14.6 s): the 30 s floor decides (44.6 s)', 14_600, 1],
    ['30 s: exactly one minute, no more', 30_000, 1],
    ['30.001 s: the floor crosses the minute', 30_001, 2],
    ['95 s: worst + 30 s (125 s) decides; 1.25 x alone (118.75 s) would say 2', 95_000, 3],
    ['200 s: 1.25 x (250 s) decides; worst + 30 s alone (230 s) would say 4', 200_000, 5],
    ['240 s: 1.25 x is exactly 300 s, so 5 and not 6', 240_000, 5],
    ['241 s: 1.25 x (301.25 s) crosses 5 minutes', 241_000, 6]
  ])('%s', (_, worstMs, minutes) => {
    expect(statedMinutes(worstMs)).toBe(minutes)
  })

  it('refuses a worst case that is no time (no run recorded: Math.max of nothing, or NaN)', () => {
    expect(() => statedMinutes(Math.max())).toThrow(RangeError)
    expect(() => statedMinutes(Number.NaN)).toThrow(RangeError)
  })
})

const USB2 = 'port 7: status 1, VID 0781 PID 5581, bcdUSB 0210, legacy speed 2, operatingAtSuperSpeed=False superSpeedCapable=True'

describe('usbVerdict: F:\u{2019}s port on USB 2, or the walk refuses the F: run (Q11)', () => {
  it.each<[string, string, boolean, string | null]>([
    ['the design probe\u{2019}s line (CRLF): USB 2', `${USB2}\r\n`, true, USB2],
    [
      'a USB 3 link',
      'port 7: status 1, VID 0781 PID 5581, bcdUSB 0320, legacy speed 3, operatingAtSuperSpeed=True superSpeedCapable=True',
      false,
      'port 7: status 1, VID 0781 PID 5581, bcdUSB 0320, legacy speed 3, operatingAtSuperSpeed=True superSpeedCapable=True'
    ],
    [
      'bcdUSB 0210 on a SuperSpeed link',
      'port 7: status 1, VID 0781 PID 5581, bcdUSB 0210, legacy speed 2, operatingAtSuperSpeed=True superSpeedCapable=True',
      false,
      'port 7: status 1, VID 0781 PID 5581, bcdUSB 0210, legacy speed 2, operatingAtSuperSpeed=True superSpeedCapable=True'
    ],
    [
      'a USB 3 device not at SuperSpeed (bcdUSB 0300)',
      'port 7: status 1, VID 0781 PID 5581, bcdUSB 0300, legacy speed 2, operatingAtSuperSpeed=False superSpeedCapable=True',
      false,
      'port 7: status 1, VID 0781 PID 5581, bcdUSB 0300, legacy speed 2, operatingAtSuperSpeed=False superSpeedCapable=True'
    ],
    ['only another port\u{2019}s USB 2 line (port 17)', USB2.replace('port 7:', 'port 17:'), false, null],
    ['the hub not opened', 'port 7: open failed, error 2', false, 'port 7: open failed, error 2'],
    [
      'the SuperSpeed query failed',
      'port 7: status 1, VID 0781 PID 5581, bcdUSB 0210, legacy speed 2, V2 failed, error 1',
      false,
      'port 7: status 1, VID 0781 PID 5581, bcdUSB 0210, legacy speed 2, V2 failed, error 1'
    ],
    ['no output', '', false, null]
  ])('%s', (_, output, usb2, line) => {
    const v = usbVerdict(output, 7)
    expect(v.usb2, v.why).toBe(usb2)
    expect(v.line).toBe(line)
    if (!usb2) expect(v.why, 'a refusal names its reason').not.toBe('')
  })
})

describe('rmRefusal: no Restart Manager query on a path under updates\\applying\\ (T11.8 HF)', () => {
  it.each<[string, string[], number | null]>([
    ['the apply script', ['X:\\updates\\applying\\apply.cmd'], 0],
    ['the folder itself', ['X:\\updates\\applying'], 0],
    ['forward slashes, another case', ['X:/Updates/APPLYING/started'], 0],
    ['a dot segment that leads into it', ['X:\\updates\\staging\\..\\applying\\handoff.txt'], 0],
    ['a trailing dot Windows drops (applying. is applying)', ['X:\\updates\\applying.\\apply.cmd'], 0],
    ['the second of two paths', ['X:\\workspace\\hilbertraum.sqlite', 'C:\\Temp\\hr-walk-0123456789ab\\TM-F\\updates\\applying\\finish-1'], 1],
    ['staging and previous', ['X:\\updates\\staging\\0.1.67-e2e\\files\\HilbertRaum-0.1.67-e2e-portable.exe', 'X:\\updates\\previous\\HilbertRaum-0.1.66-e2e-portable.exe'], null],
    ['names like it that are other folders', ['X:\\updates\\applying-old\\x', 'X:\\applying\\x', 'X:\\updates2\\applying\\x', 'X:\\my updates\\applying\\x'], null],
    ['the root\u{2019}s app and the working copy', ['X:\\HilbertRaum-0.1.67-e2e-portable.exe', 'X:\\workspace\\hilbertraum.sqlite'], null]
  ])('%s', (_, paths, refused) => {
    expect(rmRefusal(paths)).toBe(refused === null ? null : paths[refused])
  })
})

describe('stallRetried: a stalled start retried once (#1107)', () => {
  const stalled = (kind: StartStall['kind']): StartStall =>
    new StartStall(`W2-NA: the ${kind} start of HilbertRaum-0.1.67-e2e-portable.exe reached no window within 180000 ms`, kind, 'X:\\HilbertRaum-0.1.67-e2e-portable.exe', 4242, 180_004)

  it.each<StartStall['kind']>(['BX', 'SF'])('retries a %s stall once, handing the retry the stall (its stub\u{2019}s pid to end)', async (kind) => {
    const stall = stalled(kind)
    const again = vi.fn(async (s: StartStall) => `the retry after stub ${s.stubPid}`)
    await expect(stallRetried(kind, false, () => Promise.reject(stall), again)).resolves.toEqual({ app: 'the retry after stub 4242', retried: stall })
    expect(again).toHaveBeenCalledTimes(1)
  })

  it('throws a second stall as it is: one retry, no more', async () => {
    const second = stalled('BX')
    const again = vi.fn(() => Promise.reject(second))
    await expect(stallRetried('BX', false, () => Promise.reject(stalled('BX')), again)).rejects.toBe(second)
    expect(again).toHaveBeenCalledTimes(1)
  })

  it.each<StartStall['kind']>(['AP', 'RS'])('labels a %s stall for a re-run of its row alone and never retries it', async (kind) => {
    const again = vi.fn(async () => 'never')
    await expect(stallRetried(kind, false, () => Promise.reject(stalled(kind)), again)).rejects.toThrow(`reached no window within 180000 ms (#1107: a stalled ${kind} start is not retried; re-run this row alone)`)
    expect(again).not.toHaveBeenCalled()
  })

  it.each<[string, boolean, () => Error]>([
    ['the stall of a start whose row set its budget (a timing row, a recovery\u{2019}s moment)', true, () => stalled('BX')],
    ['a start that ended before its window (no stall)', false, () => new Error('W2-NA: the BX start of x.exe ended before its window (812 ms)')],
    ['a guard\u{2019}s refusal', false, () => new Error('guard: a kill of 7 is outside the kill rules')]
  ])('passes %s unchanged', async (_, rowBudget, made) => {
    const err = made()
    const message = err.message
    const again = vi.fn(async () => 'never')
    await expect(stallRetried('BX', rowBudget, () => Promise.reject(err), again)).rejects.toBe(err)
    expect(err.message).toBe(message)
    expect(again).not.toHaveBeenCalled()
  })

  it('answers a start that reached its window with no retry', async () => {
    await expect(stallRetried('SF', false, async () => 'the app', async () => 'never')).resolves.toEqual({ app: 'the app', retried: null })
  })

  it('keeps each retry in its row\u{2019}s record, once, and in no other row\u{2019}s (Run.recordRow)', () => {
    const dir = join(tempRoot('walk-record'), 'hr-walk-0123456789ab')
    mkdirSync(dir)
    writeFileSync(join(dir, 'hr-walk-run.json'), `${JSON.stringify({ run: '0123456789ab', part: '2' })}\n`)
    const run = new Run('0123456789ab', dir)
    const line = 'stalled start retried once (#1107): SF HilbertRaum-0.1.67-e2e-portable.exe 180004'
    run.retried('W2-NA', line)
    run.recordRow('2', 'KF', 'passed')
    run.recordRow('2', 'W2-NA', 'passed')
    const first = run.rowResults()['2']!
    expect(first['W2-NA']).toEqual({ result: 'passed', at: expect.any(String), retried: [line] })
    expect(first.KF).toEqual({ result: 'passed', at: expect.any(String) })
    run.recordRow('2', 'W2-NA', 'failed')
    expect(run.rowResults()['2']!['W2-NA']).toEqual({ result: 'failed', at: expect.any(String) })
  })
})

describe('watchEngineFolders: an engine install\u{2019}s work names as they come and go (design §2: EP, EI)', () => {
  it('sees .download, then .new, then the pin folder, and a new name beside them, but no name that was there before', async () => {
    const dir = tempRoot('walk-watch')
    mkdirSync(join(dir, 'win'))
    const watch = watchEngineFolders(dir, 'win', 'b12110')
    const seen = async (name: string): Promise<void> => {
      const until = Date.now() + hangBudgetMs(10_000)
      while (!watch.seen(name)) {
        if (Date.now() > until) throw new Error(`the watch never saw ${name}`)
        await nap(5)
      }
    }
    mkdirSync(join(dir, 'win@b12110.download'))
    await seen('win@b12110.download')
    renameSync(join(dir, 'win@b12110.download'), join(dir, 'win@b12110.new'))
    await seen('win@b12110.new')
    renameSync(join(dir, 'win@b12110.new'), join(dir, 'win@b12110'))
    await seen('win@b12110')
    mkdirSync(join(dir, 'win@b12110.old'))
    await seen('win@b12110.old')
    const s = watch.stop()
    expect(s.download!.last).toBeLessThanOrEqual(s.newFolder!.first)
    expect(s.newFolder!.last).toBeLessThanOrEqual(s.pinFolder!.first)
    expect(s.pinFolder!.last).toBeGreaterThanOrEqual(s.pinFolder!.first)
    expect(s.others).toEqual(['win@b12110.old'])
    expect(s.passes).toBeGreaterThanOrEqual(4)
  })
})

describe('lastPart: the walk\u{2019}s last part, from 3 to 8 (Q12; T11.6: part 8 can be the last)', () => {
  const withLast = <T>(value: string | undefined, f: () => T): T => {
    const saved = process.env[LAST_VARIABLE]
    if (value === undefined) delete process.env[LAST_VARIABLE]
    else process.env[LAST_VARIABLE] = value
    try {
      return f()
    } finally {
      if (saved === undefined) delete process.env[LAST_VARIABLE]
      else process.env[LAST_VARIABLE] = saved
    }
  }
  it.each<[string | undefined, number]>([
    [undefined, 3],
    ['8', 8]
  ])('%s names part %i', (value, part) => {
    expect(withLast(value, lastPart)).toBe(part)
  })
  it.each(['2', '9'])('refuses %s', (value) => {
    expect(() => withLast(value, lastPart)).toThrow(GuardRefusal)
  })
})

describe('pinFolderProblems: an engine row\u{2019}s checks 1 to 3 after an install of b12110 (rulings 3 fact 1; record \u{a7}6.6)', () => {
  const sha = (text: string): string => createHash('sha256').update(text).digest('hex')
  const MARKER = '.hilbertraum-runtime.json'
  /** A marked copy: its files and a marker naming `version` and each file's sha256. */
  const copy = (dir: string, version: string, files: Record<string, string>): void => {
    mkdirSync(dir, { recursive: true })
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text)
    writeFileSync(join(dir, MARKER), JSON.stringify({ version, binaries: Object.fromEntries(Object.entries(files).map(([n, t]) => [n, sha(t)])) }))
  }
  /** `runtime\llama.cpp` with b9849 in `win\` and a sibling, read before the install; then the install's pin folder
   *  (main and cpu net) written as the app writes it; `change` is the fault a row puts in after. */
  const installed = (change: (dir: string) => void = () => undefined): string[] => {
    const dir = tempRoot('walk-pin-folder')
    copy(join(dir, 'win'), 'b9849', { 'llama-server.exe': 'b9849 server', 'ggml.dll': 'b9849 lib' })
    copy(join(dir, 'win@b99999'), 'b99999', { 'llama-server.exe': 'a sibling' })
    const before = engineFolders(dir)
    copy(join(dir, 'win@b12110'), 'b12110', { 'llama-server.exe': 'b12110 server', 'ggml.dll': 'b12110 lib' })
    copy(join(dir, 'win@b12110', 'cpu'), 'b12110', { 'llama-server.exe': 'b12110 cpu server' })
    change(dir)
    return pinFolderProblems(dir, 'win', 'b12110', before)
  }

  it('finds nothing wrong with a complete pin folder beside an untouched win\\ and sibling', () => {
    expect(installed()).toEqual([])
  })

  it.each<[string, (dir: string) => void, RegExp]>([
    ['no pin folder', (d) => rmSync(join(d, 'win@b12110'), { recursive: true }), /^win@b12110 is missing$/],
    ['a marker of another version', (d) => copy(join(d, 'win@b12110'), 'b9849', { 'llama-server.exe': 'b12110 server' }), /^win@b12110: its marker names b9849, not b12110$/],
    ['a recorded file missing', (d) => rmSync(join(d, 'win@b12110', 'ggml.dll')), /^win@b12110: ggml\.dll is missing$/],
    ['a recorded file with other bytes', (d) => writeFileSync(join(d, 'win@b12110', 'ggml.dll'), 'short'), /^win@b12110: ggml\.dll differs from its marker$/],
    ['the cpu net short', (d) => rmSync(join(d, 'win@b12110', 'cpu', 'llama-server.exe')), /^win@b12110\\cpu: llama-server\.exe is missing$/],
    ['a .new left', (d) => mkdirSync(join(d, 'win@b12110.new')), /^win@b12110\.new is left$/],
    ['a .download left', (d) => mkdirSync(join(d, 'win@b12110.download')), /^win@b12110\.download is left$/],
    ['win\\ written', (d) => writeFileSync(join(d, 'win', 'ggml.dll'), 'b12110 lib'), /^win changed: ggml\.dll$/],
    ['a file added to win\\', (d) => writeFileSync(join(d, 'win', 'extra.dll'), 'x'), /^win changed: extra\.dll$/],
    ['win\\ gone', (d) => rmSync(join(d, 'win'), { recursive: true }), /^win is gone$/],
    ['a sibling changed', (d) => writeFileSync(join(d, 'win@b99999', 'llama-server.exe'), 'pruned'), /^win@b99999 changed: llama-server\.exe$/],
    ['another new folder', (d) => mkdirSync(join(d, 'win@b12111')), /^a new entry win@b12111$/]
  ])('names %s', (_label, change, problem) => {
    const problems = installed(change)
    expect(problems.filter((p) => problem.test(p)), JSON.stringify(problems)).toHaveLength(1)
  })

  // T11.6 round 4 (ED-l, EF-l, RN on ubuntu-24-04): Linux's engine folders hold links (the `.so` names, T11.3l 6.13's
  // "links kept"), which W3's `treeHashes` refuses. engineFolders reads a link as its target, never through it.
  it('reads a link in an engine folder as its target, and names one pointed elsewhere', () => {
    const dir = tempRoot('walk-pin-links')
    copy(join(dir, 'linux'), 'b9849', { 'libggml.so.0': 'b9849 lib' })
    mkdirSync(join(dir, 'linux', 'one'))
    mkdirSync(join(dir, 'linux', 'two'))
    // A junction on Windows (no privilege needed), a plain link elsewhere (the type is ignored there).
    symlinkSync(join(dir, 'linux', 'one'), join(dir, 'linux', 'libs'), 'junction')
    const before = engineFolders(dir)
    expect(before.get('linux')?.get('libs'), 'the link as its target').toBe(`link ${readlinkSync(join(dir, 'linux', 'libs'))}`)
    copy(join(dir, 'linux@b12110'), 'b12110', { 'libggml.so.0': 'b12110 lib' })
    expect(pinFolderProblems(dir, 'linux', 'b12110', before)).toEqual([])
    unlinkSync(join(dir, 'linux', 'libs'))
    symlinkSync(join(dir, 'linux', 'two'), join(dir, 'linux', 'libs'), 'junction')
    expect(pinFolderProblems(dir, 'linux', 'b12110', before)).toEqual(['linux changed: libs'])
  })
})

describe('realInside: r1-4\u{2019}s read of a pin folder\u{2019}s real path (T8.8 r1 :152-153, as the app\u{2019}s containment reads it)', () => {
  it('reads a plain pin folder inside, its real path the folder itself', () => {
    const dir = tempRoot('walk-real')
    mkdirSync(join(dir, 'win@b12110'))
    const read = realInside(dir, 'win@b12110')
    expect(read.verdict).toBe('inside')
    expect(basename(read.real ?? '')).toBe('win@b12110')
  })

  it('reads a junction at the pin folder\u{2019}s name outside, even one to a folder beside it, and no entry as missing', () => {
    const dir = tempRoot('walk-real')
    mkdirSync(join(dir, 'win'))
    // A junction on Windows (no privilege needed), a plain link elsewhere (the type is ignored there).
    symlinkSync(join(dir, 'win'), join(dir, 'win@b12110'), 'junction')
    expect(realInside(dir, 'win@b12110').verdict).toBe('outside')
    expect(realInside(dir, 'win@b99999')).toEqual({ verdict: 'missing', real: null })
  })

  it.runIf(process.platform === 'win32')('reads a name stored in another case inside on Windows, the disk\u{2019}s own case in its real path (r3-P5)', () => {
    const dir = tempRoot('walk-real')
    mkdirSync(join(dir, 'Win@b12110'))
    const read = realInside(dir, 'win@b12110')
    expect(read.verdict).toBe('inside')
    expect(basename(read.real ?? '')).toBe('Win@b12110')
  })
})

describe('removeAtSize: r6-3\u{2019}s stand-in for a scanner between the file way\u{2019}s flush and its hash (PF-AV)', () => {
  const until = async (what: string, ok: () => boolean): Promise<void> => {
    const end = Date.now() + hangBudgetMs(10_000)
    while (!ok()) {
      if (Date.now() > end) throw new Error(`never: ${what}`)
      await nap(5)
    }
  }

  it('waits for the work folder, leaves a part-written incoming-<n>, and removes it once whole; another name of that size stays', async () => {
    const download = join(tempRoot('walk-incoming'), 'win@b12110.download')
    const watch = removeAtSize(download, [10])
    await until('two passes before the folder exists', () => watch.passes() >= 2)
    mkdirSync(download)
    writeFileSync(join(download, 'llama-b12110-bin-win-vulkan-x64.zip'), 'y'.repeat(10))
    writeFileSync(join(download, 'incoming-1'), 'x'.repeat(4))
    const passes = watch.passes()
    await until('three passes over the part-written copy', () => watch.passes() >= passes + 3)
    expect(existsSync(join(download, 'incoming-1')), 'a part-written copy is left').toBe(true)
    appendFileSync(join(download, 'incoming-1'), 'x'.repeat(6))
    await until('the whole copy removed', () => !existsSync(join(download, 'incoming-1')))
    const got = await watch.stop()
    expect(got?.name).toBe('incoming-1')
    expect(got!.removedAt).toBeGreaterThanOrEqual(got!.wholeAt)
    expect(existsSync(join(download, 'llama-b12110-bin-win-vulkan-x64.zip')), 'no other name is removed').toBe(true)
  })

  it('answers null when no copy came whole before the stop', async () => {
    const download = tempRoot('walk-incoming')
    const watch = removeAtSize(download, [10])
    writeFileSync(join(download, 'incoming-1'), 'x'.repeat(9))
    await until('two passes', () => watch.passes() >= 2)
    expect(await watch.stop()).toBeNull()
    expect(existsSync(join(download, 'incoming-1'))).toBe(true)
  })
})

describe('diskSnapshot: spike 6\u{2019}s Save-DiskSnapshot line, read by the walk (spike-6-steps.md:28-41; TC-E, TB-E)', () => {
  it('counts every file below updates\\ at every depth, nothing beside it, and writes the spike\u{2019}s line', () => {
    const root = tempRoot('walk-disk')
    mkdirSync(join(root, 'updates', 'staging', '0.1.67-e2e', 'files'), { recursive: true })
    mkdirSync(join(root, 'updates', 'previous'))
    writeFileSync(join(root, 'updates', 'update.log'), 'a'.repeat(3))
    writeFileSync(join(root, 'updates', 'staging', '0.1.67-e2e', 'files', 'app.exe'), 'b'.repeat(40))
    writeFileSync(join(root, 'updates', 'previous', 'old.exe'), 'c'.repeat(7))
    writeFileSync(join(root, 'beside-updates.bin'), 'd'.repeat(100))
    const s = diskSnapshot('A after import', root, root, new Date('2026-12-21T10:00:00.250Z'))
    expect(s.updatesBytes).toBe(50)
    expect(s.line).toMatch(/^2026-12-21T10:00:00Z A after import drive_free=[1-9]\d* updates_bytes=50 c_free=[1-9]\d*$/)
  })

  it('reads a root with no updates\\ as 0 bytes there', () => {
    expect(diskSnapshot('B engine moved away', tempRoot('walk-disk'), tempRoot('walk-disk-c')).updatesBytes).toBe(0)
  })
})

describe('waitMultiInputs: MS-C\u{2019}s bounded wait for the other systems\u{2019} builds (T6-O4)', () => {
  const KEY = 'MCowBQYDK2VwAyEA'.padEnd(60, 'A')
  /** A clock the wait's naps move on, and a hook after each nap. */
  const clock = (afterNap: (n: number) => void = () => undefined) => {
    let t = 0
    let naps = 0
    return { now: () => t, wait: async (ms: number) => ((t += ms), afterNap(++naps)) }
  }
  /** `<run>\multi-in\<system>\` as the orchestrator leaves it: builds.json, vB\ and vAp\, then `ready`. */
  function arrive(run: string, system: OtherApp['system'], o: { key?: string | null; vBBytes?: string; recorded?: string } = {}): void {
    const dir = join(run, MULTI_IN, system)
    const sha = (text: string): string => createHash('sha256').update(text).digest('hex')
    const facts: Record<string, unknown> = { os: system, multiKey: o.key === undefined ? KEY : o.key }
    for (const [label, version] of [['vB', VB], ['vAp', VAP]] as const) {
      const name = OTHER_APP_NAME[system](version)
      mkdirSync(join(dir, label), { recursive: true })
      const bytes = label === 'vB' ? (o.vBBytes ?? `${system} vB`) : `${system} vAp`
      writeFileSync(join(dir, label, name), bytes)
      facts[label] = { exe: `/home/runner/hr-walk/builds/${label}/${name}`, sha256: label === 'vB' && o.recorded !== undefined ? sha(o.recorded) : sha(bytes) }
    }
    writeFileSync(join(dir, 'builds.json'), JSON.stringify(facts))
    writeFileSync(join(dir, 'ready'), '')
  }

  it('reads the Linux and macOS builds once they are ready (the third poll), each file checked against its part 0\u{2019}s record', async () => {
    const run = tempRoot('walk-multi-in')
    const c = clock((n) => {
      if (n === 2) {
        arrive(run, 'linux')
        arrive(run, 'darwin')
      }
    })
    const lines: string[] = []
    const got = await waitMultiInputs(run, KEY, { log: (l) => lines.push(l), now: c.now, wait: c.wait })
    if (!('inputs' in got)) throw new Error(got.notWalked)
    expect(got.polls).toBe(3)
    expect(got.inputs.map((i) => [i.system, i.vB.file.endsWith(OTHER_APP_NAME[i.system](VB)), i.vAp.file.endsWith(OTHER_APP_NAME[i.system](VAP))])).toEqual([
      ['darwin', true, true],
      ['linux', true, true]
    ])
  })

  it('goes on without macOS when only Linux came, and leaves out a macOS build that does not check', async () => {
    for (const darwin of [null, { vBBytes: 'changed after its record', recorded: 'darwin vB' }]) {
      const run = tempRoot('walk-multi-in')
      arrive(run, 'linux')
      if (darwin !== null) arrive(run, 'darwin', darwin)
      const c = clock()
      const lines: string[] = []
      const got = await waitMultiInputs(run, KEY, { log: (l) => lines.push(l), now: c.now, wait: c.wait })
      if (!('inputs' in got)) throw new Error(got.notWalked)
      expect(got.inputs.map((i) => i.system)).toEqual(['linux'])
      expect(lines.some((l) => l.includes('U-F leaves darwin out'))).toBe(true)
    }
  })

  it('answers MS NOT WALKED when the bound runs out, after polling every 30 s for 60 min', async () => {
    const c = clock()
    const got = await waitMultiInputs(tempRoot('walk-multi-in'), KEY, { log: () => undefined, now: c.now, wait: c.wait })
    expect(got).toEqual({ notWalked: 'MS NOT WALKED: the Linux builds did not come within 60 min (MS-C\u{2019}s bound, T6-O4)', polls: 121 })
    expect(c.now()).toBe(60 * 60_000)
  })

  it.each<[string, Parameters<typeof arrive>[2], RegExp]>([
    ['Linux builds that embed another key', { key: 'another' }, /MS NOT WALKED: linux: its builds do not embed this part 0\u{2019}s key \(multiKey another key\)/u],
    // Round 4: the bash checkout carried no multi-key.pub (its builds.json says multiKey null), said so, not "another key".
    ['Linux builds of a checkout without the box\u{2019}s key', { key: null }, /MS NOT WALKED: linux: its builds do not embed this part 0\u{2019}s key \(multiKey null: that checkout had no box key\)/u],
    ['a Linux vB whose bytes are not its record\u{2019}s', { vBBytes: 'changed', recorded: 'linux vB' }, /MS NOT WALKED: linux: vB[\\/]HilbertRaum-0\.1\.67-e2e\.AppImage reads sha256 [0-9a-f]{64}, not its part 0/]
  ])('answers MS NOT WALKED for %s', async (_, o, said) => {
    const run = tempRoot('walk-multi-in')
    arrive(run, 'linux', o)
    const c = clock()
    const got = await waitMultiInputs(run, KEY, { log: () => undefined, now: c.now, wait: c.wait })
    expect('notWalked' in got ? got.notWalked : 'came').toMatch(said)
  })
})

describe('momentTrigger, momentHit: XF-RM\u{2019}s kill points and the pictures the lists call a hit (P11b T11.6 round 4b-3; T11.3m 7B, T11.3l 6.10)', () => {
  /** A picture of `<os>`, `<os>.new` and `<os>.old` from the names present, `*` marking a folder that holds the mark. */
  const pic = (...names: string[]): EnginePicture => {
    const has = (n: string): boolean => names.includes(n) || names.includes(`${n}*`)
    return { os: has('os'), osMarked: names.includes('os*'), next: has('new'), nextMarked: names.includes('new*'), old: has('old'), oldMarked: names.includes('old*') }
  }

  // The watchers' conditions (T11.3l W-a to W-d, T11.3m RM-1a to RM-1d): a `.new` folder; its mark; a `.old` folder; a
  // `.old` folder without its mark.
  it.each<[KillPoint, EnginePicture, boolean]>([
    ['1a', pic('os*'), false],
    ['1a', pic('os*', 'new'), true],
    ['1b', pic('os*', 'new'), false],
    ['1b', pic('os*', 'new*'), true],
    ['1c', pic('os*', 'new*'), false],
    ['1c', pic('new*', 'old*'), true],
    ['1d', pic('os*', 'old*'), false],
    ['1d', pic('os*', 'old'), true]
  ])('fires the watcher of %s on %o: %s', (point, picture, fires) => {
    expect(momentTrigger(point, picture)).toBe(fires)
  })

  // T11.3l 6.10 (5): "a: linux and linux.new, no mark in linux.new; b: linux and linux.new, the mark in both, no
  // linux.old; c: linux.new and linux.old, no linux; d: linux and linux.old, no mark in linux.old. Any other picture: …
  // missed". T11.3m RM-e reads the same.
  it.each<[KillPoint, EnginePicture, boolean]>([
    ['1a', pic('os*', 'new'), true],
    ['1a', pic('os*', 'new*'), false],
    ['1a', pic('os*', 'new', 'old*'), false],
    ['1b', pic('os*', 'new*'), true],
    ['1b', pic('os', 'new*'), false],
    ['1b', pic('os*', 'new*', 'old*'), false],
    ['1c', pic('new*', 'old*'), true],
    ['1c', pic('os*', 'old*'), false],
    ['1c', pic('os*', 'new*', 'old*'), false],
    ['1d', pic('os*', 'old'), true],
    ['1d', pic('os*', 'old*'), false],
    ['1d', pic('os*', 'new*', 'old'), false],
    ['1a', pic('os*'), false],
    ['1d', pic('os*'), false]
  ])('reads a kill at %s that left %o as a hit: %s', (point, picture, hit) => {
    expect(momentHit(point, picture)).toBe(hit)
  })
})
