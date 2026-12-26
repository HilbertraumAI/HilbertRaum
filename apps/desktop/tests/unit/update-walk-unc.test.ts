import { describe, expect, it } from 'vitest'
import { GuardRefusal, uncLocal, uncOf, uncReadBack } from '../helpers/update-walk'

// App-update P11a T11.8, the walk's part 4 UNC row (design.md §1.2 "UNC", the orchestrator's ruling Q8;
// tests/manual/update-walk.test.ts): the row's root is the run folder's folder `U` through its loopback spelling
// `\\localhost\<letter>$\…`, and the walk's place guard (B5: a root is made, written and deleted only inside a marked
// run folder) judges a UNC path only through the local folder `uncLocal` maps it to. A map that let another host,
// another share, a device path or a `.`/`..` segment through would hand the guard a local folder the UNC path does not
// name, so the guard would pass one place while the app and the row's removal reach another. The walk runs only on
// the owner's box in a heavy slot, so these rows are the map's only proof in `npm test`.

const RUN_U = 'C:\\Users\\walker\\AppData\\Local\\Temp\\hr-walk-0123456789ab\\U'

describe('uncOf and uncLocal: the UNC row\u{2019}s loopback spelling, and the local folder the guard judges (Q8)', () => {
  it('spells a run folder\u{2019}s folder through its drive\u{2019}s own share, and maps that spelling back to it', () => {
    expect(uncOf(RUN_U)).toBe('\\\\localhost\\C$\\Users\\walker\\AppData\\Local\\Temp\\hr-walk-0123456789ab\\U')
    expect(uncLocal(uncOf(RUN_U))).toBe(RUN_U)
  })

  it.each<[string, string, string]>([
    ['the root as the app sees it (one trailing backslash)', '\\\\localhost\\C$\\T\\hr-walk-0123456789ab\\U\\', 'C:\\T\\hr-walk-0123456789ab\\U'],
    ['the host, the share and the letter in another case', '\\\\LOCALHOST\\e$\\HR-P11a\\T11.8', 'E:\\HR-P11a\\T11.8']
  ])('maps %s', (_, unc, local) => {
    expect(uncLocal(unc)).toBe(local)
  })

  it.each<[string, string]>([
    ['another host', '\\\\server\\C$\\T\\hr-walk-0123456789ab\\U'],
    ['the loopback address (not the spelling the row uses)', '\\\\127.0.0.1\\C$\\T\\hr-walk-0123456789ab\\U'],
    ['another share on the loopback host', '\\\\localhost\\walk\\T\\hr-walk-0123456789ab\\U'],
    // T11.R S3-10: a share named by the letter alone is a share someone made, not the drive's own `C$`.
    ['a share named by the letter alone', '\\\\localhost\\C\\T\\hr-walk-0123456789ab\\U'],
    ['a drive\u{2019}s share with no folder', '\\\\localhost\\C$\\'],
    ['a device path', '\\\\?\\C:\\T\\hr-walk-0123456789ab\\U'],
    ['the local device namespace', '\\\\.\\C:\\T\\hr-walk-0123456789ab\\U'],
    ['a .. segment that leaves the run folder', '\\\\localhost\\C$\\T\\hr-walk-0123456789ab\\..\\..\\Windows'],
    ['a . segment', '\\\\localhost\\C$\\T\\.\\hr-walk-0123456789ab\\U'],
    ['an empty segment', '\\\\localhost\\C$\\T\\\\hr-walk-0123456789ab\\U'],
    ['a stream name', '\\\\localhost\\C$\\T\\hr-walk-0123456789ab\\U:stream'],
    ['a wildcard', '\\\\localhost\\C$\\T\\hr-walk-*\\U'],
    ['forward slashes', '//localhost/C$/T/hr-walk-0123456789ab/U'],
    ['a drive path', RUN_U]
  ])('refuses %s', (_, unc) => {
    expect(() => uncLocal(unc)).toThrow(GuardRefusal)
  })

  it('spells only a folder below a drive root', () => {
    expect(() => uncOf('C:\\')).toThrow(GuardRefusal)
    expect(() => uncOf('\\\\localhost\\C$\\T')).toThrow(GuardRefusal)
  })
})

// T11.R M1.5 (the exit code review): the row's first step writes a marker through the loopback spelling and reads it back
// from the local folder the guard judged. A marker that is not there, or reads otherwise, means the map's premise failed
// (the loopback path names another folder than the one the guard passed): a guard's refusal, which stops the part, never
// a row's stop (StopAfter), after which the part would go on and the marker stay where it landed.
describe('uncReadBack: the marker written through the loopback spelling reads back from the local folder (Q8, T11.R M1.5)', () => {
  const TEXT = '0123456789ab 2026-12-17T09:00:00.000Z'
  const U = uncOf(RUN_U)

  it('lets the same text through', () => {
    expect(() => uncReadBack(TEXT, TEXT, U, RUN_U)).not.toThrow()
  })

  it.each<[string, string | null]>([
    ['a marker absent from the local folder', null],
    ['a marker that reads otherwise there', `${TEXT} (another run)`],
    ['an empty marker', '']
  ])('refuses %s as a guard (the part stops)', (_, back) => {
    expect(() => uncReadBack(TEXT, back, U, RUN_U)).toThrow(GuardRefusal)
  })
})
