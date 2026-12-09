import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DESKTOP_ROOT } from './repo-files'

// App-update T6.10a (record §5.9 "The channel's values", V8 row (a), `Last update results`' agreement row, `Update in
// progress`): PR-7a's script lines and `handoff.txt` cases, filled as a drive holds them, for the support block's rows.
// The goldens under tests/fixtures/updates/journal-states/ and start-file-cases/ hold templates (`{os}`, `{wait0}`,
// `{wait}`, `<n>`, `<token>`, `{pid}`, `{host.os}`, `{host.boot}`) that apply-harness.ts matches with regular
// expressions built inside a private method of its run class (`logLineRe`), which needs a live run: it cannot fill a
// line by itself. This helper fills them the same way (each placeholder as that method reads it) and reads only the
// goldens; it changes none and runs no script.

const UPDATES_FIXTURES = join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates')
const SCRIPT_FOLDERS = ['journal-states', 'start-file-cases']

/** A start file's or an apply's line family: cmd writes `d="…"` with the code page's date, bash `t=<UTC>` (or `t=`). */
export type Twin = 'cmd' | 'bash'

type LogEntry = string | { anyOrder: string[] } | { text: string; time: string } | { byTwin: Record<string, string>; nAtLeast?: number }

/** Every JSON golden of PR-7a's two script folders, parsed. */
function scriptGoldens(): unknown[] {
  return SCRIPT_FOLDERS.flatMap((folder) =>
    readdirSync(join(UPDATES_FIXTURES, folder))
      .filter((name) => name.endsWith('.json'))
      .sort()
      .map((name) => JSON.parse(readFileSync(join(UPDATES_FIXTURES, folder, name), 'utf8')) as unknown)
  )
}

function walk(value: unknown, visit: (key: string, value: unknown) => void): void {
  if (Array.isArray(value)) for (const item of value) walk(item, visit)
  else if (typeof value === 'object' && value !== null) {
    for (const [key, item] of Object.entries(value)) {
      visit(key, item)
      walk(item, visit)
    }
  }
}

/** One template filled as apply-harness.ts's `logLineRe` reads it, with a time field of the twin's form. */
export function fillLogLine(template: string, twin: Twin, emptyTime = false): string {
  const body = template
    .replace(/\{os\}/g, twin === 'cmd' ? 'win32' : 'linux')
    .replace(/\{wait0\}/g, twin === 'cmd' ? 'attempts=<n>' : 's=0')
    .replace(/\{wait\}/g, twin === 'cmd' ? 'attempts=<n>' : 's=<n>')
    .replace(/<n>/g, '2')
  const time = emptyTime ? ' t=' : twin === 'cmd' ? ' d="Tue 12/08/2026 10:00:00.00"' : ' t=2026-12-08T10:00:00Z'
  return `${body}${time}`
}

/** Every distinct `update.log` line PR-7a's goldens name, filled for each twin that writes it (sorted, distinct). */
export function scriptLogLines(): string[] {
  const lines = new Set<string>()
  const add = (entry: LogEntry): void => {
    if (typeof entry === 'string') {
      lines.add(fillLogLine(entry, 'cmd'))
      lines.add(fillLogLine(entry, 'bash'))
    } else if ('anyOrder' in entry) for (const line of entry.anyOrder) add(line)
    else if ('text' in entry) lines.add(fillLogLine(entry.text, 'bash', entry.time === 'empty'))
    else for (const [twin, line] of Object.entries(entry.byTwin)) lines.add(fillLogLine(line, twin === 'cmd' ? 'cmd' : 'bash'))
  }
  for (const golden of scriptGoldens()) {
    walk(golden, (key, value) => {
      if (key === 'log' && Array.isArray(value)) for (const entry of value as LogEntry[]) add(entry)
    })
  }
  return [...lines].sort()
}

/** Every distinct `last-result.txt` line PR-7a's goldens name, `<token>` filled with digits as the scripts write it, and
 *  whether a reader takes it as valid (the golden's `readerValid`, true when it says nothing). */
export function scriptLastResultLines(): Array<{ line: string; valid: boolean }> {
  const lines = new Map<string, boolean>()
  for (const golden of scriptGoldens()) {
    walk(golden, (key, value) => {
      if (key !== 'lastResult' || !Array.isArray(value)) return
      for (const item of value as Array<string | { line: string; readerValid?: boolean }>) {
        const [text, valid] = typeof item === 'string' ? [item, true] : [item.line, item.readerValid !== false]
        lines.set(text.replace(/<token>/g, '4711'), valid)
      }
    })
  }
  return [...lines].map(([line, valid]) => ({ line, valid })).sort((a, b) => (a.line < b.line ? -1 : a.line > b.line ? 1 : 0))
}

/** An append-only file's bytes as every writer leaves it: an empty line, then the line, each with the line end. */
export function appendedBytes(lines: readonly (string | Buffer)[], eol: '\n' | '\r\n' = '\n'): Buffer {
  return Buffer.concat(lines.flatMap((line) => [Buffer.from(eol, 'latin1'), typeof line === 'string' ? Buffer.from(line, 'latin1') : line, Buffer.from(eol, 'latin1')]))
}

interface HandoffCase {
  id: string
  before?: { set?: Record<string, { lines?: string[]; eol?: string; text?: string; hex?: string }> }
}

/** A `handoff.json` case's `handoff.txt` bytes, its placeholders filled (`{pid}`, `{host.os}`, `{host.boot}`). */
export function handoffBytes(id: string): Buffer {
  const { cases } = JSON.parse(readFileSync(join(UPDATES_FIXTURES, 'journal-states', 'handoff.json'), 'utf8')) as { cases: HandoffCase[] }
  const spec = cases.find((c) => c.id === id)?.before?.set?.['updates/applying/handoff.txt']
  if (spec === undefined) throw new Error(`handoff.json has no handoff.txt for ${id}`)
  const fill = (text: string): string => text.replace(/\{pid\}/g, '4242').replace(/\{host\.os\}/g, 'win32').replace(/\{host\.boot\}/g, '1')
  if (spec.hex !== undefined) return Buffer.from(spec.hex, 'hex')
  if (spec.text !== undefined) return Buffer.from(fill(spec.text), 'latin1')
  const eol = spec.eol === 'crlf' ? '\r\n' : '\n'
  return Buffer.from((spec.lines ?? []).map((line) => fill(line) + eol).join(''), 'latin1')
}
