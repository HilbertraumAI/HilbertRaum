import type { AuditRecorder } from '../audit'
import type { UpdateAuditEvent, UpdateAuditHook } from './service'

// App-update W-18 (docs/app-updates.md §8.6; T6.10b, rulings Q1 as amended in round 1, Δ-105): the update service's
// audit sink, as the normal start sets it (index.ts, as initBackend's last statement; the failure state never sets one,
// CF-59). Kept out of index.ts, which cannot be loaded under vitest, so its rows run the real hook over the real recorder
// (tests/unit/updates-audit-hook.test.ts).
//
// The entry is content-free: one fixed English message and the version as the only metadata, never a path, the update
// file's name or anything the user typed. Writing it is a write to the workspace, so it is admitted the way every other
// workspace write in main is (AUD-02): `admitsWork` is the start's `workspaceAdmitsWork(workspace)`, read when the event
// fires, never when the hook is built. While it answers false (the workspace locked, or a lock tearing down with the
// database still open) the hook drops the event, with no call and no queue, so the recorder's buffer for locked events
// (which keeps every other event for the next unlock) never holds it. The import is still on record for support: the
// service hands its `import-staged` line to the drive's update.log before it tells this hook, whatever the hook does.
// The hook answers whether it wrote (`written`) or dropped (`dropped`) the event (T7.5a part A2; record §5.7 "The
// confirmation module"): the service keeps a dropped `update_applied` or `update_rolled_back` (T7.9 part A: a counted
// close of a rolled-back outcome) for the next unlock or create (record §8.6), and `update_staged` stays dropped
// whatever the answer (Δ-105).

/** The activity entry's message per event: fixed text; the version rides in the metadata only. */
const MESSAGES: Readonly<Record<UpdateAuditEvent['event'], string>> = {
  update_staged: 'An update was prepared on the drive',
  update_applied: 'An update was installed on the drive',
  update_rolled_back: 'An update did not start, and the previous version was used again'
}

/** The hook that writes the service's events through `record` while `admitsWork()` answers true when they fire. */
export function updateAuditHook(record: AuditRecorder, admitsWork: () => boolean): UpdateAuditHook {
  return (event) => {
    if (!admitsWork()) return 'dropped'
    record(event.event, MESSAGES[event.event], { version: event.version })
    return 'written'
  }
}
