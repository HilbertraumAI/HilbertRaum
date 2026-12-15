import { describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { host } from '../helpers/apply-harness'
import { tempRoot } from '../helpers/db-fixtures'
import { hangBudgetMs } from '../helpers/hang-budget'
import type { Root } from '../helpers/update-walk'
import { macBinary, parkStub, walkMains, type PsEntry } from '../helpers/update-walk-bash'

// App-update P11a T11.1b (design.md "Kill point"; T11.0 lists/park-bash.md, point B-2): the bash walk parks the apply in
// its in-move with a `mv` stub the apply finds first on the PATH the app hands on (apply.sh calls `command mv -f "$1"
// "$2"`; the hand-off drops BASH_ENV, so no DEBUG trap). The stub's protocol is the walk's K1 on macOS and Linux: armed by
// `<park>/point`, it parks only the move of the staged app member, says so in `<park>/parked` (the walk's ready line),
// moves it once `<park>/release` exists and ends without moving when the apply that called it dies (the walk's kill);
// every other call is /bin/mv's. A stub that parks nothing, parks the wrong move or never lets go fails K1 only on a
// runner, after the builds. Run by the host's bash (Git Bash on Windows, never WSL's launcher).
// T11.1b review S3-7: of CLEAN's three rules for what it may quit or delete, only `walkMains` on macOS is a pure function
// (the process list is its argument); it has the one row below. The unpack-folder rule (`removeCaches`) and the apply's
// argv rule (`applyPid`) sit inside their file and process reads, and `walkMains` on Linux reads /proc: no row, no seam.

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
