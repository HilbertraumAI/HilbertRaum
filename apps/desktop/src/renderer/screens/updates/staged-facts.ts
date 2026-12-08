import type { ImportUpdateFacts, ImportWarning, UpdatesStatus } from '@shared/updates/import-types'

// What this window knows of the prepared update beyond its version (app-update T6.4b; blast-radius rulings Q4): the
// `issued` text, the summary and the two warnings exist only in this window's own `updates:importFile` answer and in the
// `copying` and `committing` status of its run; `status.drive.staged` carries the version alone. Settings → Updates
// and the unlock screen's sheet read the facts here, keyed by that version. Memory only, no storage of any kind: a
// reload or a new start loses them, which is the copy deck's "prepared in an earlier session" (the card then shows the
// version alone).

/** The facts of one prepared update, as its import answered them. */
export interface StagedFacts {
  readonly version: string
  readonly issued: string | null
  readonly summary: string | null
  readonly notices: readonly ImportWarning[]
}

let facts: StagedFacts | null = null

/** Keeps the facts of an import's answer or of its run (`copying`, `committing`). */
export function rememberStagedFacts(update: ImportUpdateFacts, notices: readonly ImportWarning[]): void {
  facts = { version: update.version, issued: update.issued, summary: update.summary, notices: [...notices] }
}

/** The facts kept for `version`, or null (none kept, or kept for another version). */
export function stagedFactsFor(version: string): StagedFacts | null {
  return facts !== null && facts.version === version ? facts : null
}

/**
 * Follows every `updates:status` answer: a run that copies or commits brings its facts; with no run, a drive that holds
 * no prepared update, or one of another version, ends what was kept (rulings Q4).
 */
export function followStatus(status: UpdatesStatus): void {
  const run = status.import
  if (run.state === 'copying' || run.state === 'committing') {
    rememberStagedFacts(run.update, run.notices)
    return
  }
  if (run.state !== 'idle' || facts === null) return
  const staged = status.drive.kind === 'prepared' ? status.drive.staged : null
  if (staged === null || staged.version !== facts.version) facts = null
}
