import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { host } from '../helpers/apply-harness'
import { tempRoot } from '../helpers/db-fixtures'
import { hangBudgetMs } from '../helpers/hang-budget'
import type { Root } from '../helpers/update-walk'
import {
  envValue,
  linuxMainTies,
  LINUX_WAYS,
  macBinary,
  parkStub,
  parseMountinfo,
  parseWindowList,
  walkMains,
  type EnvironRead,
  type MountEntry,
  type PsEntry
} from '../helpers/update-walk-bash'

// App-update P11a T11.1b (design.md "Kill point"; T11.0 lists/park-bash.md, point B-2): the bash walk parks the apply in
// its in-move with a `mv` stub the apply finds first on the PATH the app hands on (apply.sh calls `command mv -f "$1"
// "$2"`; the hand-off drops BASH_ENV, so no DEBUG trap). The stub's protocol is the walk's K1 on macOS and Linux: armed by
// `<park>/point`, it parks only the move of the staged app member, says so in `<park>/parked` (the walk's ready line),
// moves it once `<park>/release` exists and ends without moving when the apply that called it dies (the walk's kill);
// every other call is /bin/mv's. A stub that parks nothing, parks the wrong move or never lets go fails K1 only on a
// runner, after the builds. Run by the host's bash (Git Bash on Windows, never WSL's launcher).
// T11.1b review S3-7: of CLEAN's three rules for what it may quit or delete, only `walkMains` on macOS is a pure function
// (the process list is its argument); it has the one row below. The unpack-folder rule (`removeCaches`) and the apply's
// argv rule (`applyPid`) sit inside their file and process reads: no row, no seam. `walkMains` on Linux reads /proc; its
// rule, `linuxMainTies`, takes the process list, the mounts and an environment reader, and has the rows further down
// (T11.1b fix round 4).
// T11.1b fix round 2 (run 5: W1's Linux open dialog stayed, and nothing recorded what it showed): at each stage of a
// native open dialog the walk logs the windows on its display, from one xdotool call that asks each window's name and
// then its geometry (`getwindowname <id> getwindowgeometry --shell <id>`, window after window). `parseWindowList` pairs
// each name with its window; a pairing that slips by one window names the dialog with the app's geometry, or the app
// with the dialog's name, and the evidence then misleads. The calls themselves need an X display: no row.
// T11.1b fix round 3 (walk run 6): the pictures showed the typed path in GTK's location entry and Return doing nothing,
// while alt+O (the Open button's mnemonic) closed both dialogs; the Linux pick now opens with ctrl+L, the path and
// alt+O, and sends Return only in its last ways. A way order with Return first costs each pick a minute a way before a
// way that works, and one without alt+O fails W1 again: a row. And a Linux main is the walk's by its APPIMAGE (CLEAN quits
// it, `mainOf` waits for it), read from its /proc environ; every walk start carries APPIMAGE_EXTRACT_AND_RUN=1 when the
// FUSE check failed, which a read by the name alone would take for APPIMAGE, and then no main is ever found: a row.
// The failure evidence itself (`keepFailureEvidence`) reads a live system's processes and files: no row.
// T11.1b fix round 4 (walk run 7): the update worked and vB's main ran for 20 minutes, but its environment read as
// nothing, so W1 waited 1,200 s for a main it never took. A Linux main is now the root's by its APPIMAGE when its
// environment holds one, else by its program's AppImage FUSE mount (/proc/self/mountinfo), whose source the type-2
// runtime names by the AppImage's file name alone, tied to the root by the AppImage's runtime process. A parser that
// misreads a mountinfo line (the optional fields, the escapes) finds no mount, and the walk misses the main again; a tie
// rule that takes a mount by its name alone quits or waits for another root's app: rows.

const bash = host().bash
const slash = (p: string): string => p.split('\\').join('/')

function setUp(): { park: string; root: string; stub: string } {
  const dir = slash(tempRoot('walk-park-stub'))
  const park = `${dir}/park`
  mkdirSync(`${park}/bin`, { recursive: true })
  const stub = `${park}/bin/mv`
  writeFileSync(stub, parkStub(park), { mode: 0o755 })
  const root = `${dir}/root`
  mkdirSync(`${root}/updates/staging/0.1.67-e2e/files`, { recursive: true })
  mkdirSync(`${root}/updates/previous`, { recursive: true })
  return { park, root, stub }
}
/** `script` run by bash with STUB, P, SRC and DST set; its output. */
function sh(script: string, env: Record<string, string>): string {
  const res = spawnSync(bash!, ['-c', script], { encoding: 'utf8', env: { ...process.env, ...env }, timeout: hangBudgetMs(60_000), windowsHide: true })
  return `${String(res.stdout ?? '')}${String(res.stderr ?? '')}`
}
const parkedThen = (after: string): string =>
  `i=0; until [ -e "$P/parked" ]; do i=$((i+1)); if [ $i -gt 300 ]; then echo "never parked"; exit 3; fi; sleep 0.1; done
[ -e "$SRC" ] && echo "held: the source is still there"
[ -e "$DST" ] || echo "held: the target is not there"
cat "$P/parked"
${after}`

describe.skipIf(bash === null)('the bash walk’s park stub for mv (P11a T11.1b, B-2)', () => {
  it('passes every call through to /bin/mv while it is not armed, and while armed every move but the staged app’s', () => {
    const { park, root, stub } = setUp()
    writeFileSync(`${root}/HilbertRaum-0.1.66-e2e.AppImage`, 'vA')
    writeFileSync(`${root}/updates/staging/0.1.67-e2e/files/HilbertRaum-0.1.67-e2e.AppImage`, 'vB')
    // Not armed: the staged member's move goes through.
    let out = sh('/bin/sh "$STUB" -f "$SRC" "$DST"; echo "exit $?"', { STUB: stub, P: park, SRC: `${root}/updates/staging/0.1.67-e2e/files/HilbertRaum-0.1.67-e2e.AppImage`, DST: `${root}/in.AppImage` })
    expect(out.trim()).toBe('exit 0')
    expect(existsSync(`${root}/in.AppImage`)).toBe(true)
    // Armed for Linux: the out-move of the root's vA and the journal's rename go through, nothing parks.
    writeFileSync(`${park}/point`, 'in-linux')
    out = sh('/bin/sh "$STUB" -f "$SRC" "$DST"; echo "exit $?"', { STUB: stub, P: park, SRC: `${root}/HilbertRaum-0.1.66-e2e.AppImage`, DST: `${root}/updates/previous/HilbertRaum-0.1.66-e2e.AppImage` })
    expect(out.trim()).toBe('exit 0')
    expect(existsSync(`${root}/updates/previous/HilbertRaum-0.1.66-e2e.AppImage`)).toBe(true)
    expect(existsSync(`${park}/parked`)).toBe(false)
  })

  it('parks the in-move of the staged AppImage while armed, says where in its ready line, and moves it once released', () => {
    const { park, root, stub } = setUp()
    const src = `${root}/updates/staging/0.1.67-e2e/files/HilbertRaum-0.1.67-e2e.AppImage`
    writeFileSync(src, 'vB')
    writeFileSync(`${park}/point`, 'in-linux')
    const out = sh(`/bin/sh "$STUB" -f "$SRC" "$DST" & s=$!\n${parkedThen(': > "$P/release"\nwait $s; echo "exit $?"\n[ -e "$DST" ] && echo "moved after the release"\n[ -e "$P/point" ] || echo "point removed"\n[ -e "$P/release" ] || echo "release removed"')}`, {
      STUB: stub,
      P: park,
      SRC: src,
      DST: `${root}/HilbertRaum-0.1.67-e2e.AppImage`
    })
    expect(out).toContain('held: the source is still there')
    expect(out).toContain('held: the target is not there')
    expect(out).toMatch(new RegExp(`^\\d\\d:\\d\\d:\\d\\d parked at in-linux: ${src.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm'))
    for (const said of ['exit 0', 'moved after the release', 'point removed', 'release removed']) expect(out).toContain(said)
  })

  it('ends without moving the staged macOS zip when the apply that called it dies (the walk’s kill at B-2)', () => {
    const { park, root, stub } = setUp()
    const src = `${root}/updates/staging/0.1.67-e2e/files/HilbertRaum-0.1.67-e2e-mac-arm64.app.zip`
    writeFileSync(src, 'vB')
    writeFileSync(`${park}/point`, 'in-mac')
    const out = sh(
      `bash -c '/bin/sh "$STUB" -f "$SRC" "$DST" & echo $! > "$P/stub.pid"; wait' & m=$!\n${parkedThen('kill -9 $m\ns=$(cat "$P/stub.pid"); i=0\nwhile kill -0 $s 2>/dev/null; do i=$((i+1)); if [ $i -gt 150 ]; then echo "the stub still runs"; kill -9 $s; break; fi; sleep 0.1; done\n[ -e "$SRC" ] && echo "not moved"\n[ -e "$DST" ] || echo "no target"')}`,
      { STUB: stub, P: park, SRC: src, DST: `${root}/HilbertRaum-0.1.67-e2e-mac-arm64.app.zip` }
    )
    expect(out).toContain('parked at in-mac:')
    expect(out).not.toContain('the stub still runs')
    expect(out).toContain('not moved')
    expect(out).toContain('no target')
  })
})

describe('the bash walk’s main processes on macOS, the ones CLEAN quits (P11a T11.1b; review S3-7)', () => {
  // The start file's cached binary of the version, bare or with switches; never a helper (`--type=`), another version's
  // binary, a neighbour whose path only starts with it, or a process that names it in a later argument.
  const root: Root = { row: 'W1', leg: 'A', dir: '/run/W1', letter: null, path: '/run/W1', runDir: '/run' }
  const bin = macBinary('0.1.66-e2e')
  it.each([
    ['the binary bare', bin, true],
    ['the binary with its switches', `${bin} --user-data-dir=/p --remote-debugging-port=9222`, true],
    ['a helper of it (--type=)', `${bin} --type=renderer --user-data-dir=/p`, false],
    ['the other version’s binary', macBinary('0.1.67-e2e'), false],
    ['a neighbour whose path starts with it', `${bin}2 --user-data-dir=/p`, false],
    ['a process that names it in a later argument', `/bin/bash ${bin}`, false]
  ] as const)('%s', (_label, args, main) => {
    const all: PsEntry[] = [{ pid: 4242, ppid: 1, args }]
    expect(walkMains('darwin', root, '0.1.66-e2e', all)).toEqual(main ? [4242] : [])
  })
})

describe('the bash walk’s list of the windows on its Linux display (P11a T11.1b fix round 2)', () => {
  // xdotool's answer, window after window: the name line (`getwindowname`), then `getwindowgeometry --shell`'s six lines.
  const block = (id: number, x: number, y: number, w: number, h: number): string => `WINDOW=${id}\nX=${x}\nY=${y}\nWIDTH=${w}\nHEIGHT=${h}\nSCREEN=0\n`
  const app = { id: '2097153', name: 'HilbertRaum', geometry: '1280x1024+0+0' }
  const dialog = { id: '4194310', name: 'Import files', geometry: '800x600+240+212' }
  it.each([
    ['the app and its open dialog', `HilbertRaum\n${block(2097153, 0, 0, 1280, 1024)}Import files\n${block(4194310, 240, 212, 800, 600)}`, [app, dialog]],
    ['a window with no name between them', `HilbertRaum\n${block(2097153, 0, 0, 1280, 1024)}\n${block(6291457, 0, 0, 10, 10)}Import files\n${block(4194310, 240, 212, 800, 600)}`, [app, { id: '6291457', name: '', geometry: '10x10+0+0' }, dialog]],
    ['a name that reads like a geometry line is still a name', `X=1 (a title)\n${block(4194310, 240, 212, 800, 600)}`, [{ ...dialog, name: 'X=1 (a title)' }]],
    ['a window whose name was not answered (its block follows the last one)', `HilbertRaum\n${block(2097153, 0, 0, 1280, 1024)}${block(4194310, 240, 212, 800, 600)}`, [app, { ...dialog, name: '?' }]],
    ['an answer cut short inside the second block (xdotool ended on a window that went)', `HilbertRaum\n${block(2097153, 0, 0, 1280, 1024)}Import files\nWINDOW=4194310\nX=240\n`, [app, { ...dialog, geometry: '?x?+240+?' }]],
    ['an answer cut short after a name', `HilbertRaum\n${block(2097153, 0, 0, 1280, 1024)}Import files\n`, [app]],
    ['no answer', '', []]
  ] as const)('%s', (_label, out, windows) => {
    expect(parseWindowList(out)).toEqual(windows)
  })
})

describe('the bash walk’s ways through the Linux open dialog (P11a T11.1b fix round 3, walk run 6)', () => {
  it('opens with ctrl+L, the typed path and alt+O, and sends Return only after every way that ends on alt+O', () => {
    const path = '/run/walk-docs/walk-doc.txt'
    // Each xdotool call by what it sends: a key's name, or the text it types.
    const sent = LINUX_WAYS.map((way) => way.keys.map((k) => k.args(path)).map((args) => (args[0] === 'type' ? `type ${args.at(-1)}` : args.at(-1))))
    expect(sent[0]).toEqual(['ctrl+l', `type ${path}`, 'alt+o'])
    const ends = sent.map((keys) => keys.at(-1))
    expect(ends.indexOf('Return'), `the ways end on ${ends.join(', ')}`).toBeGreaterThan(ends.lastIndexOf('alt+o'))
  })
})

describe('a Linux process’s variable read from its /proc environ (P11a T11.1b fix round 3)', () => {
  // The order /proc keeps: the variables the process was started with, then what its AppImage runtime set.
  const env = ['APPIMAGE_EXTRACT_AND_RUN=1', 'DISPLAY=:0', 'ARGS=--a=b', 'APPIMAGE=/run/W1/HilbertRaum-0.1.67-e2e.AppImage']
  it.each([
    ['APPIMAGE, after APPIMAGE_EXTRACT_AND_RUN', 'APPIMAGE', '/run/W1/HilbertRaum-0.1.67-e2e.AppImage'],
    ['DISPLAY', 'DISPLAY', ':0'],
    ['a value that holds a =', 'ARGS', '--a=b'],
    ['a variable the process lacks', 'APPDIR', null]
  ] as const)('%s', (_label, name, value) => {
    expect(envValue(env, name)).toBe(value)
  })
})

describe('the mounts read from a Linux mountinfo (P11a T11.1b fix round 4, walk run 7)', () => {
  // The kernel's line: mount id, parent id, major:minor, root, mount point, mount options, none or more optional fields,
  // `-`, type, source, super options; a space, tab, newline or backslash inside a field written \040, \011, \012, \134.
  // The first line is the shape of an AppImage's mount by the type-2 runtime: run 7's mount point, and the type, source
  // and mount options spike T1.6 read on the same runtime (r2-item2: fuse.HilbertRaum-0.0.2.AppImage from
  // HilbertRaum-0.0.2.AppImage, ro,nosuid,nodev,relatime), the source the AppImage's file name alone.
  const appimage = '1418 25 0:71 / /tmp/.mount_HilberDLkpFg ro,nosuid,nodev,relatime shared:772 - fuse.HilbertRaum-0.1.67-e2e.AppImage HilbertRaum-0.1.67-e2e.AppImage ro,user_id=1001,group_id=1001'
  const run7: MountEntry = { point: '/tmp/.mount_HilberDLkpFg', type: 'fuse.HilbertRaum-0.1.67-e2e.AppImage', source: 'HilbertRaum-0.1.67-e2e.AppImage' }
  const root = '22 1 8:1 / / rw,relatime - ext4 /dev/sda1 rw,discard'
  it.each<[string, string, MountEntry[]]>([
    ['an AppImage’s FUSE mount by the type-2 runtime', appimage, [run7]],
    ['a mount with no optional field', root, [{ point: '/', type: 'ext4', source: '/dev/sda1' }]],
    ['a mount with two optional fields', '30 22 0:26 / /run/user/1001 rw,nosuid,nodev shared:9 master:3 - tmpfs tmpfs rw,size=1600k', [{ point: '/run/user/1001', type: 'tmpfs', source: 'tmpfs' }]],
    [
      'the escapes decoded in the mount point, the type and the source',
      '1419 25 0:72 / /tmp/a\\040b\\134c\\011d/.mount_HilberAbCdEf ro,nosuid shared:773 - fuse.My\\040App.AppImage My\\040App.AppImage ro,user_id=1001,group_id=1001',
      [{ point: '/tmp/a b\\c\td/.mount_HilberAbCdEf', type: 'fuse.My App.AppImage', source: 'My App.AppImage' }]
    ],
    ['a line without the separator, one cut after the type, and an empty one left out', '1418 25 0:71 / /tmp/x ro,nosuid shared:1 fuse x ro\n1418 25 0:71 / /tmp/x ro - fuse\n\n', []],
    ['each line of a whole mountinfo', `${root}\n${appimage}\n`, [{ point: '/', type: 'ext4', source: '/dev/sda1' }, run7]]
  ])('%s', (_label, text, mounts) => {
    expect(parseMountinfo(text)).toEqual(mounts)
  })
})

describe('a Linux main of a root’s AppImage, the one `mainOf` waits for and CLEAN quits (P11a T11.1b fix round 4, walk run 7)', () => {
  // Walk run 7's W1 after the apply started vB (W1-failure-ps.txt, its temp folder written /tmp): the vB main 3939 runs
  // from its runtime's FUSE mount, whose source is the AppImage's file name alone; 4065 is that runtime (the mount's
  // daemon, with the AppImage's own arguments); 3939's environment read as nothing. Each row changes one thing.
  const image = '/tmp/hr-walk-1ef560ae7b20/W1/HilbertRaum-0.1.67-e2e.AppImage'
  const name = 'HilbertRaum-0.1.67-e2e.AppImage'
  const point = '/tmp/.mount_HilberDLkpFg'
  const fuse = (at: string, source: string): MountEntry => ({ point: at, type: `fuse.${source.split('/').pop()!}`, source })
  const run7: PsEntry[] = [
    { pid: 3589, ppid: 3588, args: 'node ../../node_modules/vitest/vitest.mjs run tests/manual/update-walk.test.ts --maxWorkers=1 --no-file-parallelism -t (W1|K1):' },
    { pid: 3939, ppid: 1, args: `${point}/HilbertRaum --no-sandbox` },
    { pid: 4065, ppid: 1, args: image },
    { pid: 4069, ppid: 3939, args: `${point}/HilbertRaum --type=zygote --no-zygote-sandbox --no-sandbox` },
    { pid: 4127, ppid: 4070, args: `${point}/HilbertRaum --type=renderer --app-path=${point}/resources/app.asar --no-sandbox` }
  ]
  const mounts: MountEntry[] = [{ point: '/', type: 'ext4', source: '/dev/sda1' }, fuse(point, name)]
  const other = '/tmp/hr-walk-1ef560ae7b20/K1/HilbertRaum-0.1.67-e2e.AppImage'
  const main = (args: string): PsEntry[] => run7.map((p) => (p.pid === 3939 ? { ...p, args } : p))
  const runtime = (args: string): PsEntry[] => run7.map((p) => (p.pid === 4065 ? { ...p, args } : p))
  interface Row {
    ps?: PsEntry[]
    mounts?: MountEntry[]
    env?: EnvironRead
  }
  it.each<[string, Row, Array<[number, string, number[]]>]>([
    ['run 7: the environment not read (EACCES), the mount from the AppImage’s name, its one runtime the root’s', {}, [[3939, 'runtime', [4065]]]],
    ['run 7 with the environment read as NUL bytes only', { env: { entries: [], bytes: 4096 } }, [[3939, 'runtime', [4065]]]],
    ['an environment with entries but no APPIMAGE', { env: { entries: ['DISPLAY=:0'], bytes: 11 } }, [[3939, 'runtime', [4065]]]],
    ['an environment whose APPIMAGE is the root’s', { env: { entries: ['DISPLAY=:0', `APPIMAGE=${image}`], bytes: 80 } }, [[3939, 'APPIMAGE', []]]],
    ['an environment whose APPIMAGE is another root’s: the mount is not asked', { env: { entries: [`APPIMAGE=${other}`], bytes: 80 } }, []],
    ['a mount whose source is the AppImage’s whole path, no runtime alive', { mounts: [fuse(point, image)], ps: run7.filter((p) => p.pid !== 4065) }, [[3939, 'mount source', []]]],
    ['the runtime with the switches of a bare start', { ps: runtime(`${image} --user-data-dir=/p --remote-debugging-port=9222`) }, [[3939, 'runtime', [4065]]]],
    ['a second runtime of that name alive, another root’s, with its mount', { ps: [...run7, { pid: 5001, ppid: 1, args: other }], mounts: [...mounts, fuse('/tmp/.mount_HilberXyZaBc', name)] }, []],
    [
      'a shell naming the AppImage as it execs it (the apply’s last step)',
      { ps: [...run7, { pid: 5002, ppid: 1, args: `/bin/bash -c command rm -rf "\${1:?}"; exec "\${2:?}" apply-final /tmp/hr-walk-1ef560ae7b20/W1/updates/applying ${image}` }] },
      []
    ],
    ['no runtime alive (a mount whose daemon is gone)', { ps: run7.filter((p) => p.pid !== 4065) }, []],
    ['two mounts of that name and one runtime', { mounts: [...mounts, fuse('/tmp/.mount_HilberXyZaBc', name)] }, []],
    ['the main in the other version’s mount, that version’s runtime alive', { ps: runtime('/tmp/hr-walk-1ef560ae7b20/W1/HilbertRaum-0.1.66-e2e.AppImage'), mounts: [mounts[0]!, fuse(point, 'HilbertRaum-0.1.66-e2e.AppImage')] }, []],
    ['a program in a folder whose name only starts with the mount point', { ps: main(`${point}X/HilbertRaum --no-sandbox`) }, []],
    ['another program of the mount with no --type= (the crash handler)', { ps: main(`${point}/chrome_crashpad_handler --monitor-self --database=/p/Crashpad`) }, []],
    ['a mount at that point that is not FUSE', { mounts: [mounts[0]!, { point, type: 'tmpfs', source: name }] }, []],
    ['the main in an extract-and-run folder (no mount)', { ps: main('/tmp/appimage_extracted_0123456789abcdef0123456789abcdef/HilbertRaum --no-sandbox') }, []]
  ])('%s', (_label, row, want) => {
    const env = (pid: number): EnvironRead => (pid === 3939 ? (row.env ?? { error: 'EACCES' }) : { entries: ['DISPLAY=:0'], bytes: 11 })
    const ties = linuxMainTies(image, row.ps ?? run7, row.mounts ?? mounts, env)
    expect(ties.map((t) => [t.pid, t.way, t.runtimes])).toEqual(want)
  })
})
