# The start confirmation's golden cases (app-update wave, T7.0g and T7.5a; F-22)

Written on 2026-12-11 by the wave's golden writer (Fable 5.2, task T7.0g), from the design record alone,
`docs/app-updates.md` at commit `2fc75dba` and then, in a second pass on the same day, at `112b892d`, the commit that
rules the one point the first writing had left open (below), **before any of PR-7b's code existed**. A third pass, on
2026-12-12 at `73348064` (task T7.5a's golden addendum), added the cases for what the record words since then,
**before the confirmation's code existed** ("The third pass", below). A fourth pass, on the same day at `00729651` and
`6bfd8c19` (the addendum's second writing), added the cases for four points the third pass had found open and one the
fourth found, as the record then worded them, and its fix round at `3c24b811`, after the addendum's review, added the
cases for the points the review found, still **before the confirmation's code existed** ("The fourth pass", below).
Every expected value is stated from a row of the record, which the case's `why` names; none comes from code, a script,
a probe or a test. What the writer read, and what it did not, is `../handoff/PROVENANCE.md`'s list, and for the third
and fourth passes the lists in their sections below. F-22 freezes here, and the confirmation also ships in release 1.
Locked by `../../golden-fixtures.sha256`.

## The files

| File | What it holds | Cases |
|---|---|---|
| `schema.md` | what is new here beside `../handoff/schema.md` | - |
| `cases.json` | `bases` (two drive states); 88 starts. Of the first two passes (33): a confirmation and when `unconfirmed.txt` goes (11), `applying/` there or just removed (6), no trigger, stale and not stale (8), damaged and a failing read (5), a write that fails, before the window, a later start (3). Of the third pass (38): who confirms, a failed back end, older than the drive (7), once per process (3), no regular file at `unconfirmed.txt`, what the checked open refuses, a short read, a last line that ends in CR (12), every `launch-count-*.txt` (4), an entry of any kind at the marker's name, no folder at `updates/confirmed`, a drive that cannot be written (7), a root that cannot be listed (2), the wait (3). Of the fourth pass (17): an app that is not the drive's app, with a stale or a damaged file (2), an `updates/previous/` that cannot be listed (1), `launch-count.txt` in another letter case (3), a write that fails part of the way through the row (3), a damaged file that a root `*.app` or a listing that fails keeps (3), and from its fix round a write that fails part of the way through the stale deletion (2) and the win32 junction forms of three link cases (3). `UPD-UPDATED`'s `summary` (6); the audit event `update_applied` (8: the 5th and 6th of the third pass, the 7th and 8th of the fourth) | 102 |

The rows: record 5.7 table B.8 ("When an app confirms", "`applying/` exists", "`unconfirmed.txt` names this app's
version `V`", "`unconfirmed.txt` is stale", "Which systems 'have a root artifact'", "A write that fails", "R1 and
`drive-release.json`"); under "PR-7b's offer and notice values": "`UPD-UPDATED`", "The confirmation module"; 5.2
(`unconfirmed.txt`, `confirmed/<v>_<os>`, `launch-count.txt`, `launch-count-<anything>.txt`); 5.3 "`unconfirmed.txt`",
"`launch-count.txt`"; 5.9 `Unconfirmed` (the app's reading, which the confirmation's reader shares); the events row of
5.4 (`confirmed`, `unconfirmed-stale`); 5.4 "Step (1)'s place" (the confirmation waits for the removal); 8.6
`update_applied`. The third pass adds 5.1 G0, 5.4 "Precondition: the running app is the drive's app" and 5.9 "Where it
is built (V7)".

## The point the first writing left open, as the record rules it at `112b892d`

The first writing held one open point: whether `confirmed version=V` is logged by a start that finds
`confirmed/V_<os>` already there. The record now says (5.7 "`unconfirmed.txt` names this app's version `V`"): "when
this start created `confirmed/V_<os>` newly, show `UPD-UPDATED` once and log `confirmed version=V`; a start that finds
`confirmed/V_<os>` already there logs no `confirmed` line". So `cf-already-confirmed-here` holds an empty `log`, and so
does `cf-write-fails` (a start whose write failed made nothing newly). No `open` list is left.

## The third pass, at `73348064` (T7.5a's golden addendum, 2026-12-12)

Written on 2026-12-12 by the wave's golden writer (Fable 5.2, task T7.5a, the addendum before its part A2), from the
record alone at commit `73348064` (branch `feat/updates-apply`). Since the second pass the record words values the
first writing could not pin: the owner's two decisions of 2026-12-12 (only the drive's own app confirms; a start whose
back end failed confirms nothing), the orchestrator's rulings of that day on T7.5a's sheet, and its sentences from the
review of T7.5a's part A1. Part A1 (the shared `unconfirmed.txt` reader and the two registered log events, `212cb8a2`)
was built by then; the writer read neither it nor its tests or papers. The confirmation itself (part A2) did not
exist. No earlier case was changed: the 43 cases of the first two passes stand as they were, in their order; the 40
new ones stand after them (38 at the end of `cases`, 2 at the end of `audit.cases`). `contract`, `notPinned` and
`schema.md` were brought up to date.

### What the writer read for it

The record at `73348064`: 5.1 and 5.2 whole; of 5.3 its first line, the rule for `unconfirmed.txt` and
`launch-count.txt` and their two paragraphs; of 5.4 the rows "Precondition: the running app is the drive's app" and
"Step (1)'s place in the start step"; of 5.7 table B.8 from "When an app confirms" to "R1 and `drive-release.json`",
and under "PR-7b's offer and notice values" the rows "`UPD-UPDATED`" and "The confirmation module"; of 5.9 the two
`Unconfirmed` rows and "Where it is built (V7)"; of 8.6 its first paragraphs and the row `update_applied`; of 11.3 the
bullet on the card "HilbertRaum could not start". The record's difference from `112b892d` inside those places, word
by word. In finding the places, more passed under the writer's eyes: 5.3 from its `last-result.txt` paragraph to its
end, cut at 120 characters a line (which shows most of it, "The app's lines" among it); the first 100 characters of
5.4's and 5.7's other rows and of 5.9's first paragraph; and a few single lines that a search for the card's name
gave. No value here comes from them. One form does: that a start writes a `startup` line and a failed start a
`start-failed` line, which `../offers/older-than-drive.json` names too (`schema.md`, the `log` of a `start-failed`
case).

Working papers, which say which record text settles which point and are no source of a value: the task's brief
(`T7.5a/A2-golden/brief.md`), the orchestrator's rulings on T7.5a's sheet (`T7.5a/blast/rulings.md`) and the "Record
sentences" table of `T7.5a/A1/disposition-1.md`.

The golden as it stood: this folder's three files; `../handoff/schema.md`, `../handoff/bases.json`, the head and "What
the writer read" of `../handoff/PROVENANCE.md`; `../../golden-fixtures.sha256`. For a form only: `../offers/schema.md`
and `../offers/older-than-drive.json` (its sections' keys and the cases of `atAStart` and `laterInARun`, for how an
older-than-the-drive start is written), and the `during` entries of `../step1-removal/removal.json` and
`decision.json` with the two lines of `../step1-removal/schema.md` that name `during`.

Not read: anything under `apps/desktop/src/`, `launchers/`, `scripts/` or `tests/helpers/`, any test file, T7.5a's
blast-radius sheet, part A1's report, verify note, reviews, test file and its other papers, and the record's sections
outside the list above (5.6 among them: so "as the start files count it (5.6 counter (i))" stands in a `why` as the
record's words, and no case states what a start file does).

### The new cases and their rows

Lines are the record's at `73348064` (the brief and the rulings sheet cite the same rows two lines lower: their
numbers were taken before that commit added two lines to G0).

| Cases | The record's row | What they pin |
|---|---|---|
| `cf-not-the-drives-app`, `cf-not-the-drives-app-marker-already-there` | 5.7 "When an app confirms" (line 2693; owner 2026-12-12); 5.4 "Precondition: the running app is the drive's app" (line 1528) | an app that fails the precondition does nothing of the confirmation row: no marker, no count reset, no line, no notice |
| `cf-back-end-failed`, `cf-back-end-failed-stale-file-stays`, `cf-back-end-failed-damaged-file-stays` | 5.7 "When an app confirms" (owner 2026-12-12); 11.3, the bullet on the card (line 7023: the card's cause `other`) | a start that ends on the card "HilbertRaum could not start": no `confirmed/` file, no count reset, nothing deleted, no line |
| `cf-older-than-the-drive`, `cf-older-than-the-drive-stale-file-stays` | 5.7 "When an app confirms" | an older-than-the-drive start reads and writes nothing |
| `cf-second-window-reopen-does-nothing`, `cf-second-window-second-instance-does-nothing`, `cf-failed-run-not-tried-again-in-the-process`; `cf-audit-second-window-once` | 5.7 "When an app confirms" ("Once per process"); "A write that fails" (line 2698); 8.6 `update_applied` (line 5635) | a second window up in the same process does nothing; a run that failed is not tried again in that process, and the next start tries again |
| `cf-unconfirmed-is-a-folder`, `cf-unconfirmed-is-a-link-to-a-valid-file`, `cf-unconfirmed-is-a-link-to-a-stale-file`, `cf-unconfirmed-is-a-dangling-link`, `cf-unconfirmed-is-a-junction` | 5.7 "`unconfirmed.txt` is stale" (line 2696); "The confirmation module" (line 2724: `not-a-file`) | no regular file at the name: never read, never deleted, nothing confirms, the counts stay, no line |
| `cf-unconfirmed-has-a-second-name`, `cf-unconfirmed-has-a-second-name-stale-file-stays`, `cf-unconfirmed-replaced-before-the-open`, `cf-unconfirmed-replaced-before-the-open-stale-file-stays` | 5.7 "`unconfirmed.txt` is stale"; 5.9 "Where it is built (V7)" (line 2901) | what the reader's checked open refuses: the same end |
| `cf-short-read-looks-damaged`, `cf-short-read-looks-valid` | 5.7 "`unconfirmed.txt` is stale" | a read that returns fewer bytes than the file's size counts as a read that failed |
| `cf-unconfirmed-last-line-ends-in-cr` | 5.1 G0 (lines 1177 to 1180) | one CR at the end of a last line with no line end is removed |
| `cf-stale-every-launch-count-file-goes`, `cf-damaged-every-launch-count-file-goes`, `cf-launch-count-glob-folds-ascii-case`, `cf-all-confirmed-every-launch-count-file-goes` | 5.7 "`unconfirmed.txt` is stale"; "`unconfirmed.txt` names this app's version `V`" (line 2695) | every deletion of `unconfirmed.txt` takes every `launch-count-*.txt`; the glob folds ASCII case; a name it does not match stays |
| `cf-marker-is-a-folder`, `cf-marker-is-a-link`, `cf-marker-is-a-dangling-link`, `cf-other-systems-markers-of-any-kind` | 5.7 "`unconfirmed.txt` names this app's version `V`" | an entry of any kind at `confirmed/V_<os>` is that system's confirmation: none made, no line, no notice; the counts go; `unconfirmed.txt` goes when every system has an entry |
| `cf-confirmed-is-a-link-to-a-folder`, `cf-confirmed-is-a-junction-to-a-folder`, `cf-drive-cannot-be-written` | 5.7 "`unconfirmed.txt` names this app's version `V`"; "A write that fails" | anything but a folder at `updates/confirmed` is never written through; a write that fails changes nothing and leaves no line, no notice, no audit event |
| `cf-root-cannot-be-listed`, `cf-root-cannot-be-listed-stale-file-stays`; `cf-audit-root-not-listed` | 5.7 "`unconfirmed.txt` names this app's version `V`"; "`unconfirmed.txt` is stale"; 8.6 `update_applied` | a root that cannot be listed: the marker made, the counts reset, `unconfirmed.txt` kept; the next start decides |
| `cf-sweep-never-ends`, `cf-sweep-never-ends-after-a-removal`, `cf-removal-not-ended-after-10-s` | 5.7 "The confirmation module"; 5.4 "Step (1)'s place in the start step" (line 1562) | the confirmation waits for step (1)'s removal alone, at most 10 s, never for the sweep; a folder still there then counts as present |

### The notes this pass retires

The first writing listed three things as not pinned. The record words each at `73348064`, and cases now pin them:

- "A folder or a link at `updates/unconfirmed.txt`": 5.7 "`unconfirmed.txt` is stale" ("is never read or deleted and
  confirms nothing"); `cf-unconfirmed-is-a-folder` and the four cases after it.
- "Whether the stale rule's deletion also takes `updates/launch-count-*.txt`": the same row ("Every deletion of
  `unconfirmed.txt` by the app ... also deletes every `updates/launch-count-*.txt`");
  `cf-stale-every-launch-count-file-goes`, `cf-damaged-every-launch-count-file-goes`.
- "Which line a start that confirms on a drive that cannot be written leaves": 5.7 "A write that fails" ("no
  `update.log` line names a change that did not happen ..., and no event is added for the failure");
  `cf-drive-cannot-be-written`, beside `cf-write-fails`.

## The fourth pass, at `00729651`, `6bfd8c19` and `3c24b811` (T7.5a's golden addendum, its second writing, 2026-12-12)

Written on 2026-12-12 by the step's golden writer, Opus 5.5, from the record alone at commit `00729651` (branch
`feat/updates-apply`). The writer changed: the third pass's writer (Fable 5.2) stopped at its usage limit, and the
owner chose that day that Opus fills Fable's roles until it is back. The third pass asked seven questions; the
orchestrator ruled them the same day, four of them into the record at `00729651` (after `c6bd94ee`, which holds tests
only; neither commit touches this folder). The confirmation itself (part A2) did not exist. The four sentences:

- 5.7 "When an app confirms" (line 2693): an app that fails 5.4's precondition "reads and writes none of the
  confirmation's files either, the stale and damaged deletions included, as in an older-than-the-drive start: the
  drive's own app decides at its next start".
- 5.7 "`unconfirmed.txt` names this app's version `V`" (line 2695): "The row's writes run in this order:
  `confirmed/V_<os>`; then, when it was newly made, the `confirmed` line and `UPD-UPDATED`; then the count files; then
  `unconfirmed.txt` when every system has its marker. A write that fails ends the run there: what was done stands,
  nothing is undone, and the next start does the rest (it finds the marker, so no second line and no second notice);
  a failed `update.log` append loses only its line".
- 5.7 "`unconfirmed.txt` is stale" (line 2696): "that glob matches with an ASCII case fold, and so does the name
  `launch-count.txt` itself".
- The same row: "An `updates/previous/` that cannot be listed decides nothing, as a root that cannot be listed: the
  file is not stale by it, so it is kept and no line is written; the next start decides".

This pass asked two questions in turn; the orchestrator ruled both into the record the same day at `6bfd8c19` (two
lines replaced by two; every line number named here stands as at `00729651`):

- 5.7 "`unconfirmed.txt` is stale" (line 2696): a damaged file "is deleted the same way, after a read that succeeded
  (under the same conditions: a root `*.app`, or a root or `updates/previous/` that cannot be listed, keeps it; a
  listing that answers finds no artifact that carries a damaged file's version, since it names none". This pass's
  three last cases pin it.
- 5.7 "A write that fails" (line 2698): "in the confirmation's row the write that fails changes nothing, and what the
  row did before it stands: the row "`unconfirmed.txt` names this app's version `V`" gives the order". This replaces
  the reading this pass had first written of that row beside the order; the three cases of the order rest on it and on
  the order's own sentence, unchanged.

No earlier case was changed: the 83 cases of the first three passes stand as they were, in their order (the last of
`cases` and the last of `audit.cases` gained the comma before the next); the 14 new ones stand after them (12 at the
end of `cases`, the 3 of `6bfd8c19` last, and 2 at the end of `audit.cases`). `contract`, `notPinned` and `schema.md`
(the fourth pass's forms, the third pass's heading narrowed to its own cases, one sentence on `log: []` in a
`start-failed` case) were brought up to date. The fix round below added 5 more cases at the end of `cases`.

### What the writer read for it

- Its brief (`T7.5a/A2-golden/brief-2.md`) and the third pass's brief (`brief.md`), whose read and not-read lists bind
  it.
- The third pass's work: this folder's three files as it wrote them (`out/`), its `manifest-lines.txt`,
  `T7.5a/A2-golden/cases-added.md`, `quotes.txt` and `check.mjs`.
- The record: `git show 00729651` (its message, and its diff of `docs/app-updates.md`: the rows "When an app
  confirms", "`unconfirmed.txt` names this app's version `V`" and "`unconfirmed.txt` is stale", old and new, with
  "`applying/` exists", "Which systems 'have a root artifact'", "A write that fails" and "R1 and
  `drive-release.json`" as context, whole); at `00729651`, whole, the rows "`UPD-UPDATED`" (line 2720), "The
  confirmation module" (line 2724) and 8.6 `update_applied` (line 5635); the first 600 characters of 5.4
  "Precondition: the running app is the drive's app" (line 1528); and, in finding the lines, the first 90 characters
  of the rows a search for their names gave. Then `git show 6bfd8c19` (its message, and its diff of
  `docs/app-updates.md`: the rows "`unconfirmed.txt` is stale" and "A write that fails", old and new, with the rows
  around them as context, whole) and the orchestrator's message that pointed to it.
- The golden in the tree: the names in `tests/fixtures/updates/`, `confirm/` and `handoff/`; `../handoff/schema.md`
  whole; the three lines of `../../golden-fixtures.sha256` for this folder and its first five; the hashes of this
  folder's three files.
- For a form only: a search of `../offers/`, `../notices/` and `../handoff/` for a file system that tells letter case
  apart, which found no such form (it named two places whose long lines it did not show).
- Passed under the writer's eyes, and no source of anything here: the subjects of the branch's last commits (to
  `6bfd8c19`) and
  the message and file list of `c6bd94ee` (`git show --stat`), which name part A1's code and test files.

Not read: anything under `apps/desktop/src/`, `launchers/`, `scripts/` or `tests/helpers/`, any test file, T7.5a's
blast-radius sheet, part A1's papers; the working papers `T7.5a/blast/rulings.md` and `T7.5a/A1/disposition-1.md`
(the third pass's list allows them; no point here needed them); `T7.5a/A2-golden/review-brief.md`, `rec3-lft.txt` and
`rec3-rh.txt`; and the record's other sections, so the forms and values of 5.1 G0, 5.2, 5.3 and 5.9 that these cases
use are the earlier passes' words.

### The new cases and their rows

Lines are the record's at `00729651` and `6bfd8c19`, the same as at `73348064` (the two commits replaced three lines
with three, then two with two).

| Cases | The record's row | What they pin |
|---|---|---|
| `cf-not-the-drives-app-stale-file-stays`, `cf-not-the-drives-app-damaged-file-stays` | 5.7 "When an app confirms" (line 2693; orchestrator 2026-12-12) | an app that is not the drive's app deletes no stale or damaged file and no count file, the glob's among them, and writes no line |
| `cf-previous-cannot-be-listed-stale-file-stays` | 5.7 "`unconfirmed.txt` is stale" (line 2696) | a `previous/` that cannot be listed decides nothing: the file that would be stale is kept, with no line; the next start, whose listing answers, deletes it |
| `cf-stale-launch-count-txt-in-upper-case-goes`, `cf-confirms-launch-count-txt-in-upper-case-goes`, `cf-launch-count-txt-every-spelling-goes` | 5.7 "`unconfirmed.txt` is stale" (line 2696); "`unconfirmed.txt` names this app's version `V`" (line 2695) | the ASCII case fold of the name `launch-count.txt` itself: at a stale deletion, at a confirmation, and with three spellings at once where the file system tells them apart |
| `cf-count-file-not-deleted-run-ends-there`, `cf-unconfirmed-not-deleted-run-ends-there`, `cf-log-append-fails-only-the-line-is-lost`; `cf-audit-count-file-not-deleted`, `cf-audit-log-line-lost` | 5.7 "`unconfirmed.txt` names this app's version `V`" (line 2695); "A write that fails" (line 2698); 8.6 `update_applied` (line 5635) | the row's order: a failed count-file or `unconfirmed.txt` deletion ends the run there, what was done stands, and the next start does the rest with no second line and no second notice; a failed append loses its line alone |
| `cf-damaged-beside-a-root-app-stays`, `cf-damaged-root-cannot-be-listed-stays`, `cf-damaged-previous-cannot-be-listed-stays` | 5.7 "`unconfirmed.txt` is stale" (line 2696, as worded at `6bfd8c19`); "`unconfirmed.txt` names this app's version `V`" (line 2695: a root that cannot be listed) | a damaged file is deleted under the stale rule's conditions: a root `*.app`, or a root or `previous/` that cannot be listed, keeps it, with its count file and no line; the next start, whose listings answer, deletes it (no such next start for the `*.app`, which stays) |

### On which systems both spellings can stand

`cf-launch-count-txt-every-spelling-goes` holds `launch-count.txt`, `LAUNCH-COUNT.TXT` and `Launch-Count.Txt` at once
(`host.caseSensitive`, `schema.md`). A harness can make such a drive on Linux (ext4 and its other usual file
systems); on macOS only on a volume formatted case-sensitive (the default volume is not); on Windows only in an NTFS
folder whose per-folder case sensitivity is turned on (Windows 10 version 1803 and later); never on exFAT or FAT32.
Elsewhere it skips the case. The two cases with the upper-case name alone hold on either kind of file system: where
letter case is not told apart, that name is the entry `launch-count.txt` too.

### The notes this pass retires

The third pass listed five points as not pinned. The record words four of them at `00729651`, and cases now pin them:

- "An app that is not the drive's app, with a stale or damaged `unconfirmed.txt`": 5.7 "When an app confirms" (the
  third pass's reading (1)); `cf-not-the-drives-app-stale-file-stays`, `cf-not-the-drives-app-damaged-file-stays`.
- "An `updates/previous/` that cannot be listed": 5.7 "`unconfirmed.txt` is stale";
  `cf-previous-cannot-be-listed-stale-file-stays`.
- "An upper-case spelling of `updates/launch-count.txt` itself": the same row; the three cases of the fold.
- "A confirmation of which one write lands and a later one fails": 5.7 "`unconfirmed.txt` names this app's version
  `V`"; the three cases of the order and their two audit cases.

The fifth stays ("Not pinned here"), now with its owners. The point this pass itself found and first listed there, a
damaged file beside a condition of the stale rule other than `applying/`, the record words at `6bfd8c19`; the three
`cf-damaged-...-stays` cases pin it.

### The orchestrator's other rulings on the third pass's questions (2026-12-12)

- The narrowed `workspace` default in this folder's `schema.md` (a case that names no `workspace` holds in each of
  `unlocked`, `locked` and `create`): accepted as written.
- `log: []` in the `start-failed` cases means the update service's lines alone: accepted; `schema.md` says so.
- Four of the third pass's readings accepted; they are marked so below.
- No case for a folder about which step (1) decides nothing: `cf-applying-exists` covers "present" ("Worded in the
  record, and no case here").

### The fix round, at `3c24b811` (after the addendum's review, 2026-12-12)

An Opus 5.5 review of the addendum (`T7.5a/A2-golden/review/review.md`) read the files as they stood at `6bfd8c19`
(`cases.json` `11f48592...`, kept in `out/pass2/`). Its verdict: sound with limits; no expected value to change. The
limits: two readings not yet ruled (m-2, m-3), three open points `notPinned` did not name (m-4), places where
`schema.md` should say more for a harness (m-5, m-6, m-7, n-3, n-4), the Windows coverage of links (m-8), one quote out
of date (m-1) and nits (n-1 to n-7). The orchestrator's disposition (`review/disposition.md`) ruled five points into
the record at `3c24b811` (four lines replaced by four; every line number stands as at `6bfd8c19`):

- 5.7 "When an app confirms" (line 2693): "The run reads `unconfirmed.txt` once, through the one reader (the module
  row): that one answer decides both the confirmation and the stale and damaged rule, and a file replaced after it is
  the next start's" (m-4 (c), m-6).
- 5.7 "`unconfirmed.txt` names this app's version `V`" (line 2695): the count files deleted "(both names matched with
  the stale row's ASCII case fold" (m-2); in the order, "when it was newly made, the `confirmed` line, `UPD-UPDATED`
  and the `update_applied` kept for the audit hook (8.6); then the count files, in no fixed order among themselves";
  and "the line, the notice and the event of a newly made marker stand whatever later write fails" (m-3, m-4 (a)).
- 5.7 "`unconfirmed.txt` is stale" (line 2696): "These deletions run in this order: the count files (in no fixed order
  among themselves), then `unconfirmed.txt`, then the `unconfirmed-stale` line; a deletion that fails ends the run
  there (what was done stands; the next start decides again), and a failed append loses only its line" (m-4 (b)).
- 5.7 "A write that fails" (line 2698): "(an `update_applied` kept for a newly made marker stands, as that row says)"
  (m-3).

What changed, by finding. No expected value of any earlier case changed; the `why` of nine addendum cases, the
`given` of two audit cases and the `contract` did.

- m-1: `cf-drive-cannot-be-written` marks its quote of "A write that fails" as cut (`...`), and
  `cf-confirmed-is-a-link-to-a-folder` quotes that row as worded at `3c24b811`, cut where marked.
- m-2: `cf-launch-count-glob-folds-ascii-case` and `cf-confirms-launch-count-txt-in-upper-case-goes` quote the NV
  clause; the reading moved to "Readings the record has since worded".
- m-3: `cf-count-file-not-deleted-run-ends-there`, `cf-unconfirmed-not-deleted-run-ends-there` and
  `cf-log-append-fails-only-the-line-is-lost` quote or follow the NV order as worded at `3c24b811`; the `given` of
  `cf-audit-count-file-not-deleted` and `cf-audit-log-line-lost` quotes NV and WF; the reading moved likewise.
- m-4: (a) a `notPinned` entry, for the record leaves the count files' order open on purpose; (b) two new cases, for
  the stale order; (c) as m-6.
- m-5: `schema.md`, `short`: every read of the file together answers its first `<n>` bytes.
- m-6: `schema.md`, `during`: the first `lstat` in the start, the only one by WAC; the two
  `cf-unconfirmed-replaced-before-the-open` cases quote WAC.
- m-7: `schema.md`: the rule that `log` holds the update service's lines alone, never the start runner's, stands
  under "The expected end" for every case, with `rest`'s comparison of `update.log`.
- m-8: `schema.md`: a case that needs a symbolic link is skipped on a win32 box that may not make one, counted and
  named; a dangling junction; three win32 junction cases.
- n-1: the `contract` names each pass's cases and audit cases by place. n-2: the third pass's heading names its two
  audit cases. n-3: `caseSensitive` states its default and how Windows sets it. n-4: `during` says how the old file
  is kept. n-5: the 10 s item moved to the readings. n-6: the head rewrapped. n-7 (the copy into the tree) is the
  orchestrator's: only the three files, never `out/pass1/` or `out/pass2/`.

| Cases | The record's row | What they pin |
|---|---|---|
| `cf-stale-unconfirmed-not-deleted-run-ends-there`, `cf-stale-log-append-fails-only-the-line-is-lost` | 5.7 "`unconfirmed.txt` is stale" (line 2696, as worded at `3c24b811`) | the stale deletion's order: the count file goes, then a failed deletion of `unconfirmed.txt` ends the run with no line, and the next start decides again and deletes it with its line; a failed append loses the line alone, and the next start has no trigger. One count file per drive, so no order among count files is asserted |
| `cf-marker-is-a-junction-to-a-folder`, `cf-marker-is-a-dangling-junction` | 5.7 "`unconfirmed.txt` names this app's version `V`" (line 2695): "An entry of any kind at `confirmed/V_<os>`, a link included (dangling or not), counts as that system's confirmation" | the win32 forms of `cf-marker-is-a-link` and `cf-marker-is-a-dangling-link`, with a junction; the dangling one on a one-system drive stands on the reading accepted for `cf-marker-is-a-dangling-link` |
| `cf-unconfirmed-is-a-dangling-junction` | 5.7 "`unconfirmed.txt` is stale" (line 2696): "Anything at the name that is no regular file by `lstat` (a folder, a link) is never read or deleted and confirms nothing" | the win32 form of `cf-unconfirmed-is-a-dangling-link` |

No new case for the event standing after a later failed write: `cf-audit-count-file-not-deleted` and
`cf-audit-log-line-lost` already show it.

What the writer read for the fix round: the coordinator's message; `review/review.md` whole and
`review/disposition.md`; `git log --oneline -4`, the message of `3c24b811`, the word diff of `docs/app-updates.md` from
`6bfd8c19` to `3c24b811`, and at `3c24b811` the rows at lines 2693, 2695, 2696 and 2698 whole and lines 1450 to 1460
(5.3, the `startup` line, for m-7). The review describes record text in its own words; no value here comes from those
words. Not read: the reviewer's scripts, dumps and copies in `review/` (`*.mjs`, `new-cases-dump.txt`,
`record-6bfd8c19.md`, `row1562.txt`, `run-*.txt`).

## Readings that stand (the writer's, each from the record's words; a reviewer may ask for a ruling)

- **A damaged `unconfirmed.txt` goes with `launch-count.txt`**: the stale row deletes "it and `launch-count.txt`", a
  damaged file "is deleted the same way", and 5.3 says it "is removed by R1's app as stale".
- **The count files go at every start that runs the confirmation row**, also when `confirmed/V_<os>` already stood
  (`cf-already-confirmed-here`): the row's deletion names no "newly"; `UPD-UPDATED`, the `confirmed` line and 8.6's
  audit event do.
- **A system "has a root artifact" whatever version that artifact carries** (`cf-other-system-carries-another-version`):
  the row "Which systems 'have a root artifact'" is by the root globs alone.
- **A line with a byte outside 0x20-0x7E is skipped before "the first non-empty line"**
  (`cf-damaged-first-line-then-a-valid-one`): 5.9 `Unconfirmed` words the app's reading so, and "The confirmation
  module" gives the confirmation that one reader.
- **A removal cut short means no confirmation** (`cf-removal-cut-short-no-confirmation`): 5.4 "Step (1)'s place".

Of the third pass:

- **An app that is not the drive's app does nothing of the confirmation row, the count reset included**
  (`cf-not-the-drives-app-marker-already-there`): "Only the drive's own app confirms", and the row "`unconfirmed.txt`
  names this app's version `V`" is what a confirmation is, its deletion of the count files with it. Accepted
  (orchestrator 2026-12-12), and worded at `00729651`: such an app "reads and writes none of the confirmation's files".
- **No count reset and no line where nothing at `unconfirmed.txt` is read** (the cases of a folder, a link, a second
  name, a replaced file, a short read): the count files go with a confirmation or with a deletion of
  `unconfirmed.txt`, and `unconfirmed-stale` is logged with that deletion; neither happens.
- **An entry of any kind counts at every system's marker name** (`cf-other-systems-markers-of-any-kind`,
  `cf-marker-is-a-dangling-link`): the sentence says "that system's confirmation" of `confirmed/V_<os>` and names no
  system, so `unconfirmed.txt` goes when each system with a root artifact has an entry at its name. Accepted
  (orchestrator 2026-12-12).
- **A junction at `updates/confirmed` is "anything but a folder"** (`cf-confirmed-is-a-junction-to-a-folder`): the row
  names no kind; 5.4 "Step (1)'s place in the start step" lists what is no real folder as "a file, a link, a
  junction". Accepted (orchestrator 2026-12-12).
- **A root that cannot be listed keeps a file that looks stale** (`cf-root-cannot-be-listed-stale-file-stays`): the
  sentence stands in the confirmation row; it says the root "decides nothing about root artifacts", and the stale row
  deletes only when no root artifact carries the file's version. Accepted (orchestrator 2026-12-12); the stale row
  says the same of `updates/previous/` at `00729651`.
- **A drive that cannot be written gives no notice and no audit event** (`cf-drive-cannot-be-written`): both belong to
  "the start that newly made `confirmed/V_<os>`". Worded at `3c24b811`: the order puts the line, `UPD-UPDATED` and the
  kept `update_applied` after a newly made marker ("Readings the record has since worded").
- **The `log` of a start whose back end failed is the update service's** (`cf-back-end-failed` and the two after it):
  the row's "no line" is said of the confirmation; the start runner's own `start-failed` line is not stated
  (`schema.md`).
- **A second window is told by what it would undo**: the `then` entries change the drive between the two windows (the
  count files written again, the marker taken away, the obstacle removed) so that a confirmation that ran again would
  show; who makes such a change in the field is not said.
- **A removal that ends after the 10 s, later in the same process, brings no confirmation**
  (`cf-removal-not-ended-after-10-s`, which ends when the confirmation has settled): by "Once per process" the
  confirmation has run, and by "a folder still there then counts as present" it found the folder and recorded
  nothing; no case states the later end. (Listed under "Worded in the record, and no case here" until the addendum's
  review, n-5.)

The fourth pass leaves no reading of its own: the three it wrote are worded now (below).

## Readings the record has since worded (no longer the writer's)

- **The fold of both count-file names in the confirmation row** (`cf-launch-count-glob-folds-ascii-case`,
  `cf-confirms-launch-count-txt-in-upper-case-goes`): "`unconfirmed.txt` names this app's version `V`" at `3c24b811`
  deletes `launch-count.txt` and every `launch-count-*.txt` "(both names matched with the stale row's ASCII case fold"
  (review m-2). The writer had read the stale row's "as the confirmation row does" so.
- **"A write that fails" and the row's order** (the three cases of the order): the row "A write that fails" at
  `6bfd8c19`: "in the confirmation's row the write that fails changes nothing, and what the row did before it stands:
  the row "`unconfirmed.txt` names this app's version `V`" gives the order" (ruled on the fourth pass's question; it
  replaces the writer's reading of "nothing changes" beside "what was done stands"). A failed first write
  (`cf-write-fails`, `cf-drive-cannot-be-written`, `cf-confirmed-is-a-link-to-a-folder`,
  `cf-confirmed-is-a-junction-to-a-folder`) has nothing before it, so it changes nothing at all.
- **The audit event goes with the newly made marker, whatever later write fails** (`cf-audit-count-file-not-deleted`,
  `cf-audit-log-line-lost`; and `cf-drive-cannot-be-written`, where no marker is made): the order at `3c24b811` puts
  "the `confirmed` line, `UPD-UPDATED` and the `update_applied` kept for the audit hook (8.6)" after a newly made
  marker, and "the line, the notice and the event of a newly made marker stand whatever later write fails"; "A write
  that fails": "(an `update_applied` kept for a newly made marker stands, as that row says)" (review m-3).
- **One read of `unconfirmed.txt` per start** (`cf-unconfirmed-replaced-before-the-open`,
  `cf-unconfirmed-replaced-before-the-open-stale-file-stays`): "When an app confirms" at `3c24b811`: "The run reads
  `unconfirmed.txt` once, through the one reader (the module row): that one answer decides both the confirmation and
  the stale and damaged rule, and a file replaced after it is the next start's" (review m-4 (c), m-6). The review
  found that the `-stale-file-stays` case held only on such a read; no pass had listed it.

## Corrections to the first writing

- `cf-root-app-folder-counts-for-darwin` and `cf-other-letter-case-artifact` (orchestrator 2026-12-13, T7.5a part
  A2's STOP 2): both confirm on the `one-system` base, which holds `updates/launch-count.txt`, and their `after`
  did not name it, so `rest: "unchanged"` said the count file stays. The row "`unconfirmed.txt` names this app's
  version `V`" deletes `launch-count.txt` at every start that runs it, as every other confirming case of that base
  states. Each case's `after` now holds `"updates/launch-count.txt": {"absent": true}`; nothing else changed. The
  record was right; the two cases were not.

## Not pinned here

- Whether `UPD-UPDATED` shows again in a second window of the same process: its row says "once in that run" and keeps
  `status.drive.updated` "until the process ends or the window reports it `closed`". No `then` entry states
  `status.updated` after a second window that follows a confirmation. Its owners (orchestrator 2026-12-12): T7.5a
  part B (the window) with T7.9 part A (the notice channel's `closed`).
- The order among the count files (`launch-count.txt` and every `launch-count-*.txt`), in the confirmation row and in
  the stale and damaged deletions: both rows say they go "in no fixed order among themselves" (`3c24b811`, left open on
  purpose; review m-4 (a)). So what a failed count-file deletion leaves of the other count files is not pinned: the
  case of a failed count-file deletion (`cf-count-file-not-deleted-run-ends-there`) holds one count file, and no case
  fails a write on a drive that holds several.

## Worded in the record, and no case here

- **Two versions that differ only in letter case** (5.7 "`unconfirmed.txt` names this app's version `V`": "would
  share one marker on a case-blind drive, and no release ships such a pair (an accepted residual)"): no case.
- A line that the 65,536-byte window cuts ("is read as far as the window, and no writer makes such a file").
- A folder about which step (1) decides nothing (more than 64 entries, a failed read of `handoff.txt` or
  `journal.txt`; 5.4 "Step (1)'s place in the start step": "no removal decided, no sweep, no confirmation"): in this
  folder's words the folder is present, which the `cf-applying-exists` cases state; such a folder's own shape is
  `../step1-removal/`'s to state.
