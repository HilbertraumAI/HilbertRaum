// The start files' frozen text against the design record (app-update wave P7, F-7; record docs/app-updates.md 5.6,
// table B.6; T7.4b Fable review 2, R2-m5 (b); T7.0e round 4). It reads 5.6 itself and holds, against the three files
// under launchers/:
// - every fenced block of 5.6 stands in the start files its own label names (the record's words between the block
//   before and this one), as consecutive whole lines, exactly once in each, and in no other start file; `<os>` is
//   `linux` in start-hilbertraum.sh and `darwin` in the .command, as "The bash texts" says;
// - the .command's rule 1 as the record states it: the start-hilbertraum.sh block with the six lines from
//   `trap '' HUP` to `fi` replaced by the two-line block;
// - step (5)'s frame in the list of "Every path ends in one parsed block" (its block, not the file's text: the counter's
//   messages go inside it) opens and closes step (5)'s frozen block;
// - the lines the record states inline: the guard line right after `set -euo pipefail` and the line after it, and the
//   root line (`DIR="$(…)"`, its frame the record's _Was:_ form), in both bash files.
// So the words no behaviour row reaches stay as the record froze them: rule 1's `trap '' HUP`, `setsid` and `nohup`, the
// resume's three redirections, the shell pick, the root line's `command dirname` and `command pwd` (Fable's second
// review measured each of those mutants green on every golden row), and every other word of the frozen blocks. The
// behaviour rows (launcher-recovery.*.test.ts) hold what the text does; this file holds what it says.
//
// It stands while 5.6 describes the files in the tree: until release 1 ships, a change to a frozen block or to a start
// file fails it until the other side says the same (F-7). A new fenced block in 5.6 fails the count until its row in
// LABELS ties it to its files. The text is compared byte for byte (the .cmd with its CR LF line ends read as LF; the
// bash files as they are: script-drift.test.ts holds the line ends).

import { describe, expect, it } from 'vitest'
import { repoText } from '../helpers/repo-files'

type Twin = 'cmd' | 'sh' | 'command'
const TWINS: readonly Twin[] = ['cmd', 'sh', 'command']
const FILES: Record<Twin, string> = {
  cmd: repoText('launchers', 'Start HilbertRaum.cmd').replace(/\r\n/g, '\n'),
  sh: repoText('launchers', 'start-hilbertraum.sh'),
  command: repoText('launchers', 'Start HilbertRaum.command')
}
const OS: Record<Twin, string> = { cmd: 'win32', sh: 'linux', command: 'darwin' }

const RECORD = repoText('docs', 'app-updates.md').split(/\r?\n/)
const FROM = RECORD.findIndex((l) => l.startsWith('### 5.6 '))
const TO = RECORD.findIndex((l, i) => i > FROM && l.startsWith('### 5.7 '))

/** A fenced block of 5.6: the record's line numbers (0-based) of its two fences, and its lines less their indent. */
interface Block {
  open: number
  close: number
  lines: string[]
}
const BLOCKS: Block[] = []
for (let i = FROM, open = -1; FROM >= 0 && i < TO; i++) {
  if (!RECORD[i].trim().startsWith('```')) continue
  if (open < 0) open = i
  else {
    const indent = RECORD[open].length - RECORD[open].trimStart().length
    BLOCKS.push({ open, close: i, lines: RECORD.slice(open + 1, i).map((l) => l.slice(indent)) })
    open = -1
  }
}

/** Record text with every run of white space made one space (a label may wrap). */
const flat = (lines: string[]): string => lines.join(' ').replace(/\s+/g, ' ')
/** The record's words between block i - 1 (or the head of 5.6) and block i. */
const before = (i: number): string => flat(RECORD.slice(i === 0 ? FROM : BLOCKS[i - 1].close + 1, BLOCKS[i].open))

/**
 * Each fenced block of 5.6 in the record's order: `label`, words of the record that stand before it (after the block
 * before) and name its file; `under`, a heading that stands before it and after the .command's rule 1 block, for the
 * three blocks "The bash texts" introduces; `in`, the start files that hold it; `frameOf`, the block whose first and
 * last lines it is (step (5)'s frame).
 */
const LABELS: { label: string; under?: string; in: readonly Twin[]; frameOf?: number }[] = [
  { label: '**Rule 1, `Start HilbertRaum.cmd`** (frozen text', in: ['cmd'] },
  { label: '**The fall-through**, right after that block, when `"%~dp0updates\\applying\\"` exists: one `update.log` line `r1-launcher win32 launcher-fallthrough', in: ['cmd'] },
  { label: "cmd does not test G0's byte rule or its 1,024-byte limit on the rest of the line", in: ['cmd'] },
  { label: '`start-hilbertraum.sh`:', in: ['sh'] },
  { label: "`Start HilbertRaum.command` (**provisional until P11a's spike 3**): the same block, with these two lines in place of the six from `trap '' HUP` to `fi`:", in: ['command'] },
  { label: 'A log function, defined before rule 1', under: '**The bash texts** (T7.0 V-6; `<os>` is `linux` in `start-hilbertraum.sh` and `darwin` in the `.command`).', in: ['sh', 'command'] },
  { label: 'The fall-through, right after rule 1:', under: '**The bash texts** (T7.0 V-6; `<os>` is `linux` in `start-hilbertraum.sh` and `darwin` in the `.command`).', in: ['sh', 'command'] },
  { label: "The `unconfirmed.txt` read (the same rule as the `.cmd`'s:", under: '**The bash texts** (T7.0 V-6; `<os>` is `linux` in `start-hilbertraum.sh` and `darwin` in the `.command`).', in: ['sh', 'command'] },
  { label: '**The counter, `Start HilbertRaum.cmd`** (frozen text', in: ['cmd'] },
  { label: '**The counter, `start-hilbertraum.sh`** (frozen text', in: ['sh'] },
  { label: '**The counter, `Start HilbertRaum.command`** (frozen text', in: ['command'] },
  { label: '**Step (5), `Start HilbertRaum.cmd`** (frozen text', in: ['cmd'] },
  { label: '`Start HilbertRaum.cmd`, after the second count:', in: ['cmd'] },
  { label: '`start-hilbertraum.sh`, after its second count', in: ['sh'] },
  { label: '**Rule 2, `Start HilbertRaum.command`** (frozen text', in: ['command'] },
  { label: "In the `.cmd`'s #235 block, after today's `echo.`", in: ['cmd'] },
  { label: "In the `.cmd`'s `/check` report, after its `App :` line", in: ['cmd'] },
  { label: 'and in the bash files, after their `App :` line', in: ['sh', 'command'] },
  { label: 'the start of the root\'s app, step (5): today\'s two lines `start "" "%APP%"` and `endlocal` (the last two of the file) become', in: [], frameOf: 11 }
]

/** How many times `lines` stand in `file` as consecutive whole lines. */
function wholeLines(file: string, lines: readonly string[]): number {
  const t = `${lines.join('\n')}\n`
  let n = 0
  for (let p = file.indexOf(t); p >= 0; p = file.indexOf(t, p + 1)) if (p === 0 || file[p - 1] === '\n') n++
  return n
}
const forTwin = (lines: readonly string[], twin: Twin): string[] => lines.map((l) => l.replace(/<os>/g, OS[twin]))
const blockBy = (label: string): Block => BLOCKS[LABELS.findIndex((x) => x.label === label)]

describe("the start files' frozen text, as record 5.6 states it (F-7)", () => {
  it('reads the fenced blocks of 5.6, each tied to its start files by the record\'s own words before it', () => {
    expect(FROM, 'record 5.6').toBeGreaterThan(0)
    expect(TO, 'record 5.7').toBeGreaterThan(FROM)
    expect(BLOCKS.length, 'the fenced blocks of 5.6: a new one needs its row in LABELS').toBe(LABELS.length)
    const bashTexts = LABELS.findIndex((x) => x.under !== undefined)
    const problems: string[] = []
    LABELS.forEach((x, i) => {
      if (!before(i).includes(flat([x.label]))) problems.push(`block ${i + 1} (record line ${BLOCKS[i].open + 1}): the words before it do not hold ${JSON.stringify(x.label)}`)
      if (x.under !== undefined && !flat(RECORD.slice(BLOCKS[bashTexts - 1].close + 1, BLOCKS[i].open)).includes(flat([x.under]))) problems.push(`block ${i + 1}: not under ${JSON.stringify(x.under)}`)
    })
    expect(problems).toEqual([])
  })

  it('holds every block in the start files its label names, as consecutive whole lines, exactly once, and in no other start file', () => {
    const problems: string[] = []
    LABELS.forEach((x, i) => {
      if (x.frameOf !== undefined) return
      for (const twin of TWINS) {
        const n = wholeLines(FILES[twin], forTwin(BLOCKS[i].lines, twin))
        const want = x.in.includes(twin) ? 1 : 0
        if (n !== want) problems.push(`block ${i + 1} (record line ${BLOCKS[i].open + 1}, ${JSON.stringify(BLOCKS[i].lines[0])}): ${n} times in the ${twin} start file, ${want} expected`)
      }
    })
    expect(problems).toEqual([])
  })

  it("holds the .command's rule 1: start-hilbertraum.sh's block with the six lines from trap '' HUP to fi replaced by the two-line block", () => {
    const sh = blockBy('`start-hilbertraum.sh`:').lines
    const two = blockBy(LABELS[4].label).lines
    const from = sh.indexOf("  trap '' HUP")
    const to = sh.indexOf('  fi', from)
    expect(to - from + 1, "the six lines from trap '' HUP to fi").toBe(6)
    const rule1 = [...sh.slice(0, from), ...two, ...sh.slice(to + 1)]
    expect(wholeLines(FILES.command, rule1), "the .command's rule 1").toBe(1)
  })

  it("holds step (5)'s frame (Every path ends in one parsed block) as the first and last lines of step (5)'s frozen block", () => {
    const i = LABELS.findIndex((x) => x.frameOf !== undefined)
    const frame = BLOCKS[i].lines
    const step5 = BLOCKS[LABELS[i].frameOf ?? -1].lines
    expect(step5[0]).toBe(frame[0])
    expect(step5.slice(-(frame.length - 1))).toEqual(frame.slice(1))
  })

  it('holds the guard lines and the root line the record states inline, in both bash files', () => {
    const text = flat(RECORD.slice(FROM, TO))
    const guard = /the line right after `set -euo pipefail` is `([^`]+)`/.exec(text)?.[1]
    const posix = /and the line after it is `([^`]+)`/.exec(text)?.[1]
    const rootLine = /bash `HILBERTRAUM_DRIVE_ROOT` = the start file's folder as `([^`]+)` prints it/.exec(text)?.[1]
    const was = /_Was:_ `(DIR="\$\()(.+?)(\)")`\)/.exec(text)
    expect([guard, posix, rootLine, was?.[1], was?.[3]].map((v) => v !== undefined)).toEqual([true, true, true, true, true])
    const problems: string[] = []
    for (const twin of ['sh', 'command'] as const) {
      const g = wholeLines(FILES[twin], ['set -euo pipefail', guard ?? '', posix ?? ''])
      if (g !== 1) problems.push(`${twin}: the guard lines ${g} times, 1 expected`)
      const r = wholeLines(FILES[twin], [`${was?.[1]}${rootLine}${was?.[3]}`])
      if (r !== 1) problems.push(`${twin}: the root line ${r} times, 1 expected`)
    }
    expect(problems).toEqual([])
  })
})
