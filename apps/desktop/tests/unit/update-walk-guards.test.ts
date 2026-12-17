import { describe, expect, it } from 'vitest'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tempRoot } from '../helpers/db-fixtures'
import { GuardRefusal, scriptChecked, stoppedRows, UNTIL_VARIABLE, type RowResult } from '../helpers/update-walk'

// App-update P11a T11.R part 3 (the exit code review and the blast-radius sheet; tests/manual/update-walk.test.ts), two
// guards of the walk that runs only on the owner's box in a heavy slot, so these rows are their only proof in `npm test`.
// - stoppedRows (review M1): a row cut short by a StopAfter is recorded `stopped`, never a pass (F7), and vitest counts it
//   green. Since P11a more than the operator's own cut (HILBERTRAUM_UPDATE_WALK_UNTIL) ends a row so: an owner step not
//   done within its bound, a pull beep missed in every try, a declined admin prompt, a limit. No row check reads parts 4
//   to 7 on CI, so a part's end must fail on a stopped row unless the debugging cut is set.
// - scriptChecked (blast-radius Q7): the walk writes two kinds of script and starts them, the owner's window (with
//   `-ExecutionPolicy Bypass`) and R7-W's DiskPart scripts (elevated). Each is read back right before its start and must
//   be the walk's own text; a changed or missing file is refused and never started.

const rows = (entries: Array<[string, RowResult['result']]>): ReadonlyMap<string, RowResult['result']> => new Map(entries)

describe('stoppedRows: a part ends red on a stopped row unless the debugging cut is set (T11.R M1)', () => {
  it('names every stopped row of the part, in the order they ran, when UNTIL is unset', () => {
    const ran = rows([
      ['G0', 'passed'],
      ['KD', 'stopped'],
      ['KF', 'passed'],
      ['UNC', 'stopped']
    ])
    expect(stoppedRows('4', ran, undefined)).toBe(`part 4: 2 rows ended stopped, which is never a pass, with ${UNTIL_VARIABLE} unset: KD, UNC`)
  })

  it('reads an empty UNTIL as unset (a stop then came from a bound, never from the cut)', () => {
    expect(stoppedRows('7', rows([['Q14', 'stopped']]), '')).toBe(`part 7: 1 row ended stopped, which is never a pass, with ${UNTIL_VARIABLE} unset: Q14`)
  })

  it.each<[string, ReadonlyMap<string, RowResult['result']>, string | undefined]>([
    ['every row passed', rows([['G0', 'passed'], ['RM-1e', 'passed']]), undefined],
    ['a failed row (vitest is red on it already) and no stop', rows([['G0', 'passed'], ['R2', 'failed']]), undefined],
    ['no row ran (a filter that selected none)', rows([]), undefined],
    ['a stopped row with the debugging cut set', rows([['G0', 'passed'], ['KA', 'stopped']]), 'KA:2']
  ])('lets the part end green on %s', (_, ran, until) => {
    expect(stoppedRows('4', ran, until)).toBeNull()
  })
})

describe('scriptChecked: a walk script runs only as the walk wrote it (T11.R blast-radius Q7)', () => {
  const TEXT = 'select vdisk file="C:\\run\\r7w\\r7w.vhdx"\r\ndetach vdisk\r\n'

  function script(text: string | null): string {
    const path = join(tempRoot('walk-guards'), 'diskpart-4.txt')
    if (text !== null) writeFileSync(path, text)
    return path
  }

  it('answers the path of a file that holds the walk\u{2019}s own text', () => {
    const path = script(TEXT)
    expect(scriptChecked(path, TEXT)).toBe(path)
    expect(readFileSync(path, 'utf8'), 'read only').toBe(TEXT)
  })

  it.each<[string, string | null]>([
    ['one character changed', TEXT.replace('detach', 'delete')],
    ['a line added', `${TEXT}clean\r\n`],
    ['the line ends rewritten (CRLF to LF)', TEXT.replace(/\r\n/g, '\n')],
    ['an empty file', ''],
    ['a file that is gone', null]
  ])('refuses %s, so it is never started', (_, text) => {
    const path = script(text)
    expect(() => scriptChecked(path, TEXT)).toThrow(GuardRefusal)
  })
})
