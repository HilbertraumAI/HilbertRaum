import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createAuditRecorder, listAuditEvents } from '../../src/main/services/audit'
import { updateAuditHook } from '../../src/main/services/updates/audit-hook'
import type { AuditRecorder } from '../../src/main/services/audit'
import type { UpdateAuditHook } from '../../src/main/services/updates/service'
import { openFreshDb } from '../helpers/db-fixtures'
import { DESKTOP_ROOT } from '../helpers/repo-files'

// App-update W-18 (docs/app-updates.md §8.6; T6.10b, rulings Q1 as amended in round 1, Δ-105): the update service's
// audit sink as the normal start sets it (`updateAuditHook`, services/updates/audit-hook.ts; index.ts sets it as
// initBackend's last statement with `() => workspaceAdmitsWork(workspace)`, pinned in backend-start-wiring.test.ts).
// Over the real recorder (`createAuditRecorder`) and a workspace stand-in whose DB getter throws while locked, as
// audit.test.ts drives it. The stand-in has no lock teardown: one lock flag answers both the getter and `admitsWork`
// (admitted exactly while unlocked). The teardown half of the rule (the DB still open, nothing admitted) is the
// predicate's own (`workspaceAdmitsWork`), which the wiring row pins as the hook's argument.
//
// What it holds: an import that prepared an update while the workspace admits work leaves exactly one `update_staged`
// row, content-free (a fixed English message, the version as the only metadata); one while it does not (locked) leaves
// none, before or after the next unlock ("An event that happens before unlock goes to `update.log` only": no in-memory
// queue, plan W-18), while the recorder still keeps and flushes every other event it buffered; and the admission is
// read when the event fires, never when the hook is built (the start builds it while an encrypted workspace is locked).
// That the service tells the hook once per commit is updates-service.test.ts's row.

/** The recorder over a fresh workspace DB, behind a lock flag, and the hook built over both. */
function world(locked: boolean): {
  record: AuditRecorder
  lock: () => void
  unlock: () => void
  admitsWork: () => boolean
  rows: () => ReturnType<typeof listAuditEvents>
} {
  const db = openFreshDb('updates-audit-hook')
  const state = { locked }
  const record = createAuditRecorder(() => {
    if (state.locked) throw new Error('Workspace is locked')
    return db
  })
  return {
    record,
    lock: () => void (state.locked = true),
    unlock: () => void (state.locked = false),
    admitsWork: () => !state.locked,
    rows: () => listAuditEvents(db)
  }
}

describe('the update audit hook (W-18, T6.10b)', () => {
  it('admitted (unlocked): one event writes exactly one update_staged row, its metadata exactly { version }, its message fixed', () => {
    const w = world(false)
    const hook: UpdateAuditHook = updateAuditHook(w.record, w.admitsWork)
    hook({ event: 'update_staged', version: '1.2.0' })
    const [row, ...rest] = w.rows()
    expect(rest).toEqual([])
    expect(row).toMatchObject({ type: 'update_staged' })
    expect(row!.metadata).toStrictEqual({ version: '1.2.0' })
    // The message is one fixed text: the version rides in the metadata only, so a second import writes the same message.
    hook({ event: 'update_staged', version: '1.3.0-rc.1' })
    const [newer] = w.rows()
    expect(newer!.metadata).toStrictEqual({ version: '1.3.0-rc.1' })
    expect(newer!.message).toBe(row!.message)
    expect(row!.message).not.toContain('1.2.0')
    expect(row!.message).toMatch(/^[\x20-\x7e]+$/)
  })

  it('not admitted (locked): the event leaves no row, not after the next unlock either; the recorder still flushes what it buffered', () => {
    const w = world(true)
    const hook = updateAuditHook(w.record, w.admitsWork)
    // A failed unlock is buffered by the recorder (that is how it survives at all) ...
    w.record('workspace_unlock_failed', 'Workspace unlock failed (wrong password)')
    // ... an import at the unlock screen tells the hook ...
    hook({ event: 'update_staged', version: '1.2.0' })
    expect(w.rows()).toEqual([])
    // ... and the next unlock's own event flushes the buffer: the failed unlock lands, the import does not.
    w.unlock()
    w.record('workspace_unlocked', 'Workspace unlocked')
    expect(w.rows().map((r) => r.type)).toEqual(['workspace_unlocked', 'workspace_unlock_failed'])
  })

  it('reads the admission when the event fires, never when the hook is built', () => {
    // Built while locked (an encrypted workspace at the start), fired after the unlock: its one row.
    const atStart = world(true)
    const builtLocked = updateAuditHook(atStart.record, atStart.admitsWork)
    atStart.unlock()
    builtLocked({ event: 'update_staged', version: '1.2.0' })
    expect(atStart.rows().map((r) => [r.type, r.metadata])).toEqual([['update_staged', { version: '1.2.0' }]])

    // Built while unlocked, fired after a lock: none, and none after the next unlock.
    const open = world(false)
    const builtUnlocked = updateAuditHook(open.record, open.admitsWork)
    open.lock()
    builtUnlocked({ event: 'update_staged', version: '1.2.0' })
    open.unlock()
    open.record('workspace_unlocked', 'Workspace unlocked')
    expect(open.rows().map((r) => r.type)).toEqual(['workspace_unlocked'])
  })
})

// T7.5a part A2 (record §8.6 `update_applied`; the row "The confirmation module": `UpdateAuditHook` answers whether it
// wrote): the hook writes `update_applied` as it writes `update_staged` (one row, a fixed English message, the version
// its only metadata), and answers `written` when it wrote, `dropped` when the workspace admits no work. The hook keeps
// nothing: the service keeps a dropped `update_applied` (updates-service.test.ts's rows).
describe('the update audit hook: update_applied and its answer (T7.5a part A2)', () => {
  it('admitted: update_applied writes one row, its metadata exactly { version }, its message fixed; the hook answers written', () => {
    const w = world(false)
    const hook = updateAuditHook(w.record, w.admitsWork)
    expect(hook({ event: 'update_applied', version: '1.1.0' })).toBe('written')
    const [row, ...rest] = w.rows()
    expect(rest).toEqual([])
    expect(row).toMatchObject({ type: 'update_applied', message: 'An update was installed on the drive' })
    expect(row!.metadata).toStrictEqual({ version: '1.1.0' })
  })

  it('not admitted: update_applied and update_staged leave no row and the hook answers dropped; admitted again, it answers written', () => {
    const w = world(true)
    const hook = updateAuditHook(w.record, w.admitsWork)
    expect(hook({ event: 'update_applied', version: '1.1.0' })).toBe('dropped')
    expect(hook({ event: 'update_staged', version: '1.2.0' })).toBe('dropped')
    w.unlock()
    w.record('workspace_unlocked', 'Workspace unlocked')
    expect(w.rows().map((r) => r.type)).toEqual(['workspace_unlocked'])
    expect(hook({ event: 'update_staged', version: '1.2.0' })).toBe('written')
  })
})

// T7.9 part A (record §8.6 `update_rolled_back`; tests/fixtures/updates/notices/channel.json `audit`, whose `type` and
// `message` are the oracle here): the hook writes `update_rolled_back` as it writes `update_applied`, and answers the same
// way. When the service tells it (a closed fallback or blocked outcome whose last-result.seen write succeeded) and keeps
// a dropped one are tests/integration/updates-notice.test.ts's rows.
describe('the update audit hook: update_rolled_back (T7.9 part A)', () => {
  const AUDIT = (JSON.parse(readFileSync(join(DESKTOP_ROOT, 'tests', 'fixtures', 'updates', 'notices', 'channel.json'), 'utf8')) as { audit: { type: string; message: string } }).audit

  it('admitted: update_rolled_back writes one row, its metadata exactly { version }, the golden\u{2019}s message; the hook answers written', () => {
    const w = world(false)
    const hook = updateAuditHook(w.record, w.admitsWork)
    expect(hook({ event: 'update_rolled_back', version: '1.1.0' })).toBe('written')
    const [row, ...rest] = w.rows()
    expect(rest).toEqual([])
    expect(row).toMatchObject({ type: AUDIT.type, message: AUDIT.message })
    expect(row!.metadata).toStrictEqual({ version: '1.1.0' })
  })

  it('not admitted: update_rolled_back leaves no row and the hook answers dropped; admitted again, it answers written', () => {
    const w = world(true)
    const hook = updateAuditHook(w.record, w.admitsWork)
    expect(hook({ event: 'update_rolled_back', version: '1.1.0' })).toBe('dropped')
    w.unlock()
    w.record('workspace_unlocked', 'Workspace unlocked')
    expect(w.rows().map((r) => r.type)).toEqual(['workspace_unlocked'])
    expect(hook({ event: 'update_rolled_back', version: '1.1.0' })).toBe('written')
    expect(w.rows().map((r) => r.type).sort()).toEqual(['update_rolled_back', 'workspace_unlocked'])
  })
})
