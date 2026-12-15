import { describe, expect, it } from 'vitest'
import { GuardRefusal, pullParent } from '../helpers/update-walk'

// App-update P11a T11.8, the walk's part 7 (the orchestrator's brief for C4, 2026-12-15, change 1; replaces rulings Q9's
// backup of a folder on F:): the owner pulls the stick that HILBERTRAUM_UPDATE_WALK_PULL names while the app writes to
// it, and a pull can damage an exFAT volume. The walk's guard lets that folder be a walk parent only when a pull can
// damage nothing else: the folder is `<letter>:\HR-P11a\T11.8`, not on C: (no stick), D: (a real Kit) or E: (the USB 3
// stick, never pulled); its drive is removable; and the drive's top level holds nothing but the folder's parent
// `HR-P11a` and `System Volume Information`. A guard that let a fixed disk, E:, or a stick with the owner's other
// folders through would put real data under the pull. The walk runs only on the owner's box with the owner present,
// so these rows are the guard's only proof in `npm test`.

const PULL = 'G:\\HR-P11a\\T11.8'
const REMOVABLE = 'Removable'

describe('pullParent: the pull stick\u{2019}s walk folder, refused unless a pull can damage nothing else (part 7)', () => {
  it.each<[string, string, readonly string[]]>([
    ['a stick holding only the walk folder\u{2019}s parent and System Volume Information', PULL, ['HR-P11a', 'System Volume Information']],
    ['a fresh stick (no walk folder yet)', PULL, ['System Volume Information']],
    ['an empty stick', PULL, []],
    ['the names in another case', 'g:\\HR-P11a\\T11.8', ['hr-p11a', 'SYSTEM VOLUME INFORMATION']],
    ['a stick that got F:', 'F:\\HR-P11a\\T11.8', ['HR-P11a']]
  ])('lets through %s', (_, folder, top) => {
    expect(pullParent(folder, { type: REMOVABLE, top })).toBe(folder)
  })

  it('checks only the folder\u{2019}s shape and letter when no drive facts are given (the allowed parents\u{2019} cheap read)', () => {
    expect(pullParent(PULL)).toBe(PULL)
  })

  it.each<[string, string]>([
    ['C: (no stick)', 'C:\\HR-P11a\\T11.8'],
    ['D: (a real Kit)', 'D:\\HR-P11a\\T11.8'],
    ['E: (the USB 3 stick, never pulled)', 'E:\\HR-P11a\\T11.8'],
    ['e: in lower case', 'e:\\HR-P11a\\T11.8'],
    ['another walk folder', 'G:\\HR-P7\\T11.8'],
    ['a folder below the walk folder', 'G:\\HR-P11a\\T11.8\\x'],
    ['a trailing backslash', 'G:\\HR-P11a\\T11.8\\'],
    ['a relative path', 'HR-P11a\\T11.8'],
    ['a loopback path', '\\\\localhost\\G$\\HR-P11a\\T11.8'],
    ['forward slashes', 'G:/HR-P11a/T11.8'],
    ['an empty value', '']
  ])('refuses %s, with or without drive facts', (_, folder) => {
    expect(() => pullParent(folder)).toThrow(GuardRefusal)
    expect(() => pullParent(folder, { type: REMOVABLE, top: ['HR-P11a'] })).toThrow(GuardRefusal)
  })

  it.each<[string, string]>([
    ['a fixed disk', 'Fixed'],
    ['a network drive', 'Network'],
    ['no drive at that letter', 'NoRootDirectory'],
    ['an unknown drive type', 'Unknown'],
    ['a type that is not read', '']
  ])('refuses %s', (_, type) => {
    expect(() => pullParent(PULL, { type, top: ['HR-P11a'] })).toThrow(GuardRefusal)
  })

  it.each<[string, readonly string[]]>([
    ['the owner\u{2019}s other folder', ['HR-P11a', 'Photos']],
    ['another walk folder', ['HR-P11a', 'HR-P7']],
    ['a name that only begins with the parent\u{2019}s', ['HR-P11a-old']],
    ['a file at the top level', ['HR-P11a', 'notes.txt']],
    ['a recycle bin', ['HR-P11a', '$RECYCLE.BIN', 'System Volume Information']]
  ])('refuses a top level holding %s', (_, top) => {
    expect(() => pullParent(PULL, { type: REMOVABLE, top })).toThrow(GuardRefusal)
  })
})
