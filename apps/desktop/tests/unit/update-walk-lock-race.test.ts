import { describe, expect, it } from 'vitest'
import { lockRace, type WinProc } from '../helpers/update-walk'

// App-update P11a T11.1, the CI timing round (docs/app-updates.md §10.4): the update walk's K3 starts vB four times at
// once, the resumed apply's own start (AP) and CE-D1's three held starts. Each unpacks into a per-start folder of its own,
// and the app's single-instance lock decides which one opens the window; the record (§5.6) does not say which, and the
// user sees one window either way. On windows-2025 (walk runs 2 and 3) a held start won while the AP's main ended at the
// lock, and the walk, which followed the AP's start only, failed. `lockRace` is the walk's read of that race from one
// process list (tests/helpers/update-walk.ts; Row.followAny follows the start it names). The walk itself runs only on a
// hosted runner, so these rows are the race read's only proof in `npm test`. Process ids and creation times (ms from the
// AP stub) are run 2's (K3's stall details).

const EXE = 'Q:\\HilbertRaum-0.1.67-e2e-portable.exe'
const app = (ns: string): string => `C:\\run\\t\\${ns}\\app\\HilbertRaum.exe`
const stub = (pid: number, created: number, exe = EXE): WinProc => ({ pid, parent: 9908, name: exe.split('\\').pop()!, path: exe, command: `"${exe}" `, created })
const main = (pid: number, parent: number, ns: string, created: number): WinProc => ({ pid, parent, name: 'HilbertRaum.exe', path: app(ns), command: `"${app(ns)}"`, created })
const child = (pid: number, parent: number, ns: string, type: string, created: number): WinProc => ({
  pid,
  parent,
  name: 'HilbertRaum.exe',
  path: app(ns),
  command: `"${app(ns)}" --type=${type} --user-data-dir=C:\\Users\\u\\AppData\\Roaming\\@hilbertraum\\desktop-walk`,
  created
})

/** The AP stub and the three held starts' stubs (run 2). */
const STUBS = [stub(6452, 0), stub(2836, 291), stub(3212, 423), stub(3396, 672)]
const CANDIDATES = STUBS.map((s) => s.pid)
/** Every start's main, none past the lock yet (run 2 at about +36,400 ms). */
const MAINS = [main(6664, 2836, 'nskA28B.tmp', 36137), main(2824, 3212, 'nsfA308.tmp', 36195), main(2652, 6452, 'nspA172.tmp', 36245), main(4860, 3396, 'nslA412.tmp', 36338)]
/** The children of the main that took the lock (6664, held start 1's, in run 2). */
const WON = (mainPid: number, ns: string): WinProc[] => [child(7944, mainPid, ns, 'utility', 36733), child(10164, mainPid, ns, 'gpu-process', 36734), child(2268, mainPid, ns, 'renderer', 36864)]

describe('lockRace: which of several starts holds the app’s single-instance lock (P11a, the walk’s K3)', () => {
  it.each<[string, WinProc[], number[], number[]]>([
    // Run 2 at +37,056 ms: held start 1's main has its renderer; the AP's main (2652) and the others have none (they end
    // at the lock). The AP is the first start, so a read by order or by "a main runs" names the AP.
    ['run 2: a held start’s main has the renderer, the AP’s has none', [...STUBS, ...MAINS, ...WON(6664, 'nskA28B.tmp')], [2836], CANDIDATES],
    // Run 1 and the box: the AP's own main won.
    ['the AP’s main has the renderer', [...STUBS, ...MAINS, ...WON(2652, 'nspA172.tmp')], [6452], CANDIDATES],
    // Every main is up and none has a renderer yet: the race is not decided.
    ['four mains, no renderer yet', [...STUBS, ...MAINS], [], CANDIDATES],
    // The AP's stub has ended (its whole tree gone); a start of another root (stub 5120, R:) has a main and a renderer:
    // it is no candidate, so it holds nothing for these starts.
    [
      'an ended start is not alive; another root’s renderer counts for none',
      [...STUBS.slice(1), ...MAINS.filter((m) => m.parent !== 6452), stub(5120, 500, 'R:\\HilbertRaum-0.1.67-e2e-portable.exe'), main(5124, 5120, 'nsr0001.tmp', 36000), ...WON(5124, 'nsr0001.tmp')],
      [],
      [2836, 3212, 3396]
    ],
    // Two starts with a renderer each: two instances, which the walk fails (both named, never one of them picked).
    ['two starts with a renderer each', [...STUBS, ...MAINS, ...WON(6664, 'nskA28B.tmp'), child(3300, 2652, 'nspA172.tmp', 'renderer', 36900)], [2836, 6452], CANDIDATES]
  ])('%s', (_, procs, holders, alive) => {
    const race = lockRace(CANDIDATES, procs)
    expect([...race.holders].sort(), 'the starts that hold a main and a renderer').toEqual([...holders].sort())
    expect([...race.alive].sort(), 'the starts with a process left').toEqual([...alive].sort())
  })
})
