# The step-(1) removal's golden cases (app-update wave, T7.0g; F-6's removal of a finished or dead `applying/`, A3)

Written on 2026-12-11 by the wave's golden writer (Fable 5.2, task T7.0g), from the design record alone,
`docs/app-updates.md` at commit `2fc75dba` and then, in four more passes on the same day, at `112b892d`, at
`a0a9e6e1` and, after a review of the cases, at `a865d9a1` and `bc5bdf6c` (below), **before any of PR-7b's code existed**. Every expected value is stated from a row of the record, which the case's
`why` names; none comes from code, a script, a probe or a test. What the writer read, and what it did not, is
`../handoff/PROVENANCE.md`'s list. Locked by `../../golden-fixtures.sha256`.

## The files

| File | What it holds | Cases |
|---|---|---|
| `schema.md` | what is new here beside `../handoff/schema.md`: `decides`, `removed`, `cutShort`, `during` and the step names | - |
| `removal-bases.json` | two drive states: `finished` and `stuck` | - |
| `decision.json` | what step (1) decides at a quiet start: A3 (a) not a folder (6), finished and its lock tests (18), dead by its script (7), dead by its version, and not (9), stuck with all four conditions (8), and each condition failing (14); from the fourth pass: a CR LF journal (1), a read that fails (3), the first `version` line (3), a folder that holds only `apply.cmd` (2) | 71 |
| `removal.json` | the staged removal: its order (2), while it goes and after it (2), a stop at (0), (i), (ii), (iii), (iv) and inside (v) (29), the same removal inside "Continue the update" (8) | 41 |

The rows: record 5.4 "A finished or dead `applying/`" (the finished and dead tests, `<v>` as OF-2 set it, a folder
with no usable version dead whatever scripts stand, a folder left to its script for a live lock, RM4); 5.4 "PR-7b's
hand-off values", "Step (1)'s place in the start step" (the order of step (1), the synchronous decision, (0), (i) to
(v), "How `started` is told", "A lock taken in the middle of (v)", the `lstat` that decides step (2) again, a removal
cut short); "A3: an `applying/` no script can be working on" ((a), (b) with (1), (2), (4), (3), "The removal", "What
the user sees"); the events row (`applying-removed`: `version`, `reason`; data-fed from `handoff.txt`); 5.2 (`done`,
`apply.lock`, `apply.lock.d/` and its `owner`); 5.5 "Lock, bash" (the takeover's names; R1's app never removes a live
owner's `apply.lock.d`); 4.5 "The start step"; 5.7 `offer`.

## The second pass, at `112b892d`

No case of this folder was an open point. The record's fix round 5 changed one rule these cases rest on (5.4 "A
finished or dead `applying/`"): a folder "whose `<v>` is none (no usable version from `handoff.txt` or from the
journal), whatever scripts stand in it" is dead, logged `applying-removed version=unknown reason=no-version` "for a
folder dead only because its `<v>` is none". From that:

- `s1-stuck-no-usable-version` became `s1-dead-no-usable-version-scripts-stand`: the same drive now goes as dead
  (`reason=no-version`), since the finished-or-dead check comes before A3 (b). Its old end (`reason=stuck`) is gone.
- New in `decision.json`: `s1-dead-no-handoff-scripts-stand` (the folder a removal cut short after (i) leaves, at the
  next start), `s1-dead-no-handoff-one-try-used` (it was offered "Continue the update" before),
  `s1-dead-journal-version-not-usable`, `s1-not-dead-no-usable-version-journal-names-it`,
  `s1-dead-no-version-but-live-bash-lock`.
- New in `removal.json`: `rm-continue-no-version` (a `continue` on such a folder answers `none` and removes it).
- A3 (a)'s words for a link (`unlink` for a link of any kind; on Windows a junction by `rmdir`) are the record's now;
  the cases assert the outcome as before.

## The third pass, at `a0a9e6e1`

The second pass reported one new point: the reason word for a folder with no usable version in which only the other
system's script stands (5.4 "A finished or dead `applying/`" gave `no-version` to "a folder dead only because its
`<v>` is none"; the events row said "while a script stands"). The record rules it in the events row, `applying-removed`:
"`no-version` for a folder dead because its `<v>` is none while this system's apply script stands; a folder that holds
no apply script for this system logs `no-script`, whatever its `<v>`". Four cases were added from those words:
`s1-dead-no-version-only-the-other-systems-script`, `s1-dead-no-usable-version-only-the-other-systems-script` and
`s1-dead-journal-version-not-usable-only-the-other-systems-script` in `decision.json`, and
`rm-continue-no-version-only-the-other-systems-script` in `removal.json`; each logs
`applying-removed version=unknown reason=no-script`. No other case changed; the cases that hold `no-version` have this
system's script standing.

## The fourth pass, at `a865d9a1` (after the review)

A reviewer read the cases against the record (`T7.0g/review.md`); the orchestrator ruled its findings
(`T7.0g/review-rulings.md`), and the record took five rulings in T7.0f's fix round 6 (`a865d9a1`). What changed here:

- **Two expected values corrected** (the review's S1): `rm-continue-no-version` and
  `rm-continue-no-version-only-the-other-systems-script` expected "Restart and update" back in the same run. The folder
  stood at the start, so by 4.5 "The start step" (2) no sweep ran and `staged` is null for the whole process, and by
  5.7 `offer` nothing is offered: `status` is now `{offer: null, staged: null}`. The offer comes back at the next
  start, whose sweep runs.
- **`atStart`** (`schema.md`, and `../handoff/schema.md`): a call case's `applying/` came after the start step: the
  start saw no folder, or saw it and left it present for a stated reason. The `continue` cases of `removal.json` whose
  folder the start step would have removed now say what the start met (`rm-continue-finished`, `rm-continue-dead`,
  `rm-continue-no-version`, `rm-continue-no-version-only-the-other-systems-script`, `rm-continue-cut-short`,
  `rm-continue-never-stuck`). No expected value changed for it.
- **A lock at the (0) look and at the (iv) look** (5.4 "Step (1)'s place": (0) "then the looks of (ii): a `started`
  not seen at the synchronous decision, a live lock"; (iv) "Look a last time, as at (ii)"): `rm-0-cmd-lock-taken`,
  `rm-0-bash-lock-taken`, `rm-iv-cmd-lock-taken`, `rm-iv-bash-lock-taken`, each on a finished folder.
- **A CR LF journal read by the app** ("Step (1)'s place": read "under G0 (one CR before an LF removed, so a `cmd`
  twin's CR LF journal reads as bash's LF one)"): `s1-not-dead-journal-crlf`.
- **A read that fails** ("Step (1)'s place": "A read of `handoff.txt` or `journal.txt` that fails other than with
  `ENOENT` decides nothing: the folder counts as present for this start (no removal decided, no sweep, no confirmation,
  `offer` null), and `app.log` gets the failure by its code and system call ... so a read error removes nothing"):
  `s1-read-fails-handoff-no-journal`, `s1-read-fails-journal-handoff-gone`, `s1-read-fails-handoff-finished`.
- **The first `version` line** (5.4 "A finished or dead `applying/`": "of each file its first `version` line when
  that line is usable ..., as 5.5 'The apply's own version' reads it"; 5.5 "Reading `handoff.txt`": "The first line
  of a key decides: when its value ... fails its test, that key is unusable, and a later line of the same key is never
  read", "`journal.txt`'s keys are read by the same rule"): `s1-not-dead-journal-first-version-line`,
  `s1-dead-journal-first-version-line-not-usable`, `s1-dead-handoff-first-version-line-not-usable`.
- **A folder that holds only `apply.cmd`** (5.4 "A finished or dead `applying/`": "its `<v>` is none and this row
  removes it as dead (`reason=no-version`) by the staged removal, unless a live lock stands"; 5.5 "Nothing to
  resume"): `s1-dead-only-apply-cmd` and `s1-only-apply-cmd-but-lock-held`, both on Windows, where the folder arises
  and `apply.cmd` is this system's script. On macOS and Linux the same folder holds no script for this system and
  logs `no-script` by the events row (`s1-dead-no-version-only-the-other-systems-script` is that kind).

## The fifth pass, at `bc5bdf6c`

The fourth pass reported that the record did not say what a `continue` call answers when its own read fails. The
record rules it in 5.4 "Step (1)'s place": such a read decides nothing, and "a `continue` call whose own read fails so
answers `none`". `removal.json` gained `rm-continue-read-fails` (a folder that holds `done`: nothing is removed, the
answer is `none`, and `app.log` gets the failure by its code and system call); the cases of the call's place in the
order are `../handoff/order.json`'s and `../handoff/cap.json`'s. The same ruling confirmed the fourth pass's readings
as written: the first `version` line only, so a later one is never read; a failed read beside `done` decides nothing;
a folder that holds only `apply.cmd` logs `no-script` on macOS and Linux.

## Readings that stand (the writer's, each from the record's words; a reviewer may ask for a ruling)

- **The line's `version` when no `handoff.txt` stands is `unknown`**, also for a dead folder whose journal names a
  version (`s1-dead-journal-version-not-staged`): the events row names `handoff.txt` as the one source of
  `applying-removed`'s `version`, and A3 says "`handoff.txt`'s usable version as the decision read it, or `unknown`".
  The journal's version decides only whether the folder is dead (OF-2).
- **A journal whose `version` is not usable gives no version** (`s1-dead-journal-version-not-usable`): the record says
  "no usable version from `handoff.txt` or from the journal"; the folder goes with its journal.
- **A removal that stops at (0) counts as "decided to remove and could not"** (`offer` null, an import answers
  `UPD-IN-PROGRESS`): 5.7 `offer` names "a folder step (1) decided to remove and could not", and A3's "What the user
  sees" says so for a stop at (ii), at (iv) and by a lock at (v). For a stop at (0) the cases state the files and the
  log, and the offer by the `offer` row.
- **A plain file or a link at `apply.lock.d` is no lock at the decision either**: (iii) says such an entry "is no
  lock", and the scripts' own step (3) reads it so (5.5 "Lock, bash").
- **A3 (a) acts also in a run whose app is not the drive's app**: only (b) names that precondition.
- **`removal.json`'s `order` constraints** take (iii)'s words in their order (the two scripts, then the lock forms)
  and (v)'s (`journal.txt` first, `done` last). Between `apply.cmd` and `apply.sh`, and among "every other listed
  name", the record states no order, and no case asserts one.

## Not pinned here

- A folder that holds both `done` and no script: the record lists "finished" first; no case asks for its `reason`.
- What `app.log` gets for a stop at (0), (ii) or (iv) (the record says nothing is logged in `update.log`).
- The `offer` after `s1-test-proves-nothing` (a failed stat counts as existing; the row does not word that corner).
- The measured facts the record marks as measured on NTFS only (how `started`'s times move on exFAT and APFS).
- A first `version` line that holds a byte outside 0x20 to 0x7E, before a usable one: G0 ignores a damaged line, and
  5.5's reader makes the key unusable. The cases use printable lines only.
- A read of `journal.txt` that fails while `handoff.txt` names a usable version. The record's words cover it (a
  failed read decides nothing), but whether the journal is read then rests on "a fixed set of reads"; no case.
- `continueAnswers` in the three start cases whose read fails: a `continue` call makes its own reads, and the cases'
  fault stands for the start only (a call whose own read fails answers `none`: `rm-continue-read-fails`).

## No open point

No case of this folder had to be left out for a gap in the record.
