# How to read the confirmation cases (F-22)

Data only. The shared words (a case, the host, the drive, the placeholders, the expected end) are
`../handoff/schema.md`'s. This file adds what is new here. Every expected value comes from the record row the case's
`why` names (record 5.7, table B.8: "When an app confirms" to "R1 and `drive-release.json`", and under "PR-7b's offer
and notice values" the rows "`UPD-UPDATED`" and "The confirmation module"; 5.3 `unconfirmed.txt` and
`launch-count.txt`; 5.9 `Unconfirmed`; 8.6 `update_applied`; and, for the cases of the third pass, also 5.1 G0, 5.4
"Precondition: the running app is the drive's app" and "Step (1)'s place in the start step", and 5.9 "Where it is
built (V7)").

## The file

`cases.json`: `bases` (the drive states of this folder) and `cases`. In every case the app that starts is version
`1.1.0` unless `host.running` says otherwise; `{os}` is the system it runs on. A case is one start of that app on the
drive: the start step, then the first window. The confirmation runs when the first window shows, after step (1)'s
removal has ended (record 5.7 "When an app confirms", "The confirmation module").

A `drive` with `from` takes its `base` from that file (`../handoff/bases.json`); without it, from this file's `bases`.
Placeholders added here: `{other.os}` and `{third.os}` are the two systems that are not this one;
`{other.artifact:<v>}` is another system's artifact name with that version.

## The expected end

- `confirms`: `true`: this start records a confirmation (the row "`unconfirmed.txt` names this app's version `V`");
  `false`: it records none.
- `newly`: `true`: this start made `updates/confirmed/<V>_<os>` newly.
- `log`, `after`, `status`: as in the shared schema. `status.updated` is the `updated` field of the next
  `updates:status` answer.
- `window`: the notice the start shows for the confirmation (`UPD-UPDATED`), or `null`.
- `audit`: the audit events the update service hands on, with their metadata, and when.
- `log`, in every case of this folder: the lines the update service appends to `updates/update.log` (its start step's
  and the confirmation's), in order, and no others of its own. The start runner's own lines (a start's `startup` line,
  record 5.3, and a failed start's `start-failed` line, as `../offers/older-than-drive.json` names it) are never
  stated: a harness leaves them out of `log`, and out of `rest`'s comparison of `update.log` (the shared "up to the
  appended lines"). No case states such a line. (Stated here since the addendum's review; it narrows the shared "and
  no others" for every case, as the cases have always been written.)

## What the third pass adds (the cases from `cf-not-the-drives-app` to `cf-removal-not-ended-after-10-s`, and the 5th and 6th of `audit`)

Written from the record at `73348064` (`PROVENANCE.md`, "The third pass"). These cases use the words above, the shared
words and the forms below. No earlier case uses a form of this section; one sentence of it, the one on a case that
names no `workspace`, says how every case of the folder is read.

### The host

- `driveApp: false` (the shared key): the running app fails the precondition of record 5.4, "the running app is the
  drive's app": another copy of the app, or a dev build, started on this drive. Which leg of the precondition fails is
  the harness's own.
- `workspace: "start-failed"` (the shared key): the back end of this start failed (`initBackend` threw), and the first
  window that shows is the card "HilbertRaum could not start". The harness makes it fail for a cause that leaves the
  drive writable (the card's cause `other`) and changes no entry of the drive for it.
- **A case that names no `workspace` holds in each of `unlocked`, `locked` and `create`.** It says nothing of a start
  whose back end failed: in this folder only the cases that name `start-failed` state such a start (record 5.7 "When
  an app confirms", the owner, 2026-12-12: such a start confirms nothing).
- An older-than-the-drive start has no key: the case's drive holds this system's artifact with a version newer than
  the running one at the root (`{artifact:1.2.0}` beside the running `1.1.0`), and its `given` says that the service's
  own check (record 5.7 "Older than the drive") answers that version for this start. A harness of a build in which
  that check is still a seam hands the seam that answer.

### The drive

- A `link` whose target the drive does not hold is a dangling link.
- `secondName` beside `text`: the file has a second name (a hard link) at that root-relative path: one file under two
  names, both on the drive. A harness runs such a case on a file system that holds second names (NTFS, APFS, ext4);
  exFAT and FAT32 hold none.
- In `after`, `unchanged` at a name that held a folder, a link or a junction before the event: the same kind of entry
  stands there: a link or a junction with the same target, a folder with the same names in it.

### The event

- `sweep: "never-ends"` beside `start`: the start step's sweep (the part of its asynchronous part that comes after
  step (1)'s removal) does not end while the event runs; the first window shows meanwhile. How a harness holds the
  sweep is its own.
- `faults`, three more forms. `op: "list"`: every listing of that folder fails so while the event runs; the `lstat` of
  the folder and of each name in it still answers. `path: "."` is the drive root itself; there the fault holds for
  the listings of the root's artifacts (the record's row "Which systems 'have a root artifact'"), while the start
  step's own listing, by which `updates/` is found, answers (orchestrator 2026-12-13, T7.5a part A2's reading R1).
  `op: "write"`: every call
  that would change an entry at or below that path fails with `code` (a create, a write, an append, a rename, a
  removal: each has its own system call, so `syscall` is left out); every read still answers. `op: "read"` with
  `short: <n>` in place of `code` and `syscall`: the read gives no error and answers the file's first `<n>` bytes
  alone, fewer than the file's size. Every read of the file together answers those `<n>` bytes: a read at offset
  `<n>` or later answers 0 bytes (end of file), while `fstat` and `lstat` still give the full size.
- `hangs`: a file-system call that does not answer while the event runs: `op` and `path` as in `faults`. The event
  ends when the confirmation has settled; the harness moves the clock of the 10 s itself.
- `during` (the shared word; an entry holds `after`, the step it comes after, and `set`, as `../step1-removal/` writes
  it). The one step named here is `lstat`: the first `lstat` of `updates/unconfirmed.txt` in the start has answered
  and its open has not begun. By record 5.7 "When an app confirms" (as worded at `3c24b811`) it is the only one: the
  start reads the file once, through the one reader, and that answer decides the confirmation and the stale and
  damaged rule. `set` then puts another file at that name as a rename does: the old file is not written over in place,
  so the file the open finds is not the one the `lstat` saw. A harness makes sure the two can be told apart: it moves
  the old file by a rename to a folder outside the drive root on the same file system (or holds it open) while the
  event runs, so that no file system gives the old file's number to the new one.
- `then` (in `expect`; the shared word): a list of later events on the same drive, in order. An entry holds `set`
  (what another process changes on the drive before the event, in `drive.set`'s words; left out: nothing), `event`
  and `expect`. Its `event` is one of three. `{"window": "reopen"}`: the first window was closed, and a second window
  shows in the same process (macOS: the app stays, and its `activate` opens a window).
  `{"window": "second-instance"}`: a `second-instance` event finds no window and opens one, in the same process.
  `{"start": true}`: that process has ended, and a new start of the same app meets the drive as it then stands. Its
  `expect` is that event's own end, in the words of a case's `expect`: `log` holds that event's lines alone, and
  `after` compares with the drive right before that event (its `set` applied). The case's `faults`, `hangs` and
  `during` hold for the case's own event and for no `then` entry.
- `log` in a case with `workspace: "start-failed"` states the lines of the update service, its start step's and the
  confirmation's at the first window, by the rule under "The expected end": the start runner's `start-failed` line for
  the start that failed is not among them. So `log: []` in such a case says that the update service appends no line
  (accepted so by the orchestrator, 2026-12-12).

### The expected end

- `wait`: what the confirmation waited for before it read `updates/applying`. `"removal"`: step (1)'s removal alone:
  it ran when that removal had ended (at once where the start decided none), though the sweep had not ended and the
  10 s (`START_WAIT_MS`) had not passed. `"10s"`: the removal had not ended when the 10 s had passed, and the
  confirmation went on then.

## What the fourth pass adds (the cases from `cf-not-the-drives-app-stale-file-stays` on)

Written from the record at `00729651`, then `6bfd8c19` and, after the addendum's review, `3c24b811` (`PROVENANCE.md`,
"The fourth pass"). These cases use the words above, the forms of the third pass and the ones below.

- `caseSensitive: true` in `host` (beside the shared `prepared` and `free`, which also say what the drive is): the
  drive lies on a file system that tells ASCII letter case apart in names, so names that differ only in letter case
  are separate entries, and the case's drive holds such names. Absent: the case holds on a file system of either kind.
  A harness can make such a drive on Linux (ext4 and its other usual file systems); on macOS only on a volume formatted
  case-sensitive (APFS or HFS+; the default volume is not); on Windows only in an NTFS folder whose per-folder case
  sensitivity is turned on (Windows 10 version 1803 and later): the harness sets it on the drive's root folder before
  any entry is made, so `updates/` and the folders below inherit it (setting it may need an elevated prompt); never on
  exFAT or FAT32. Where it cannot, it skips the case, counted and named. No other case of this folder holds two names
  that differ only in letter case.
- A case that needs a symbolic link (an entry `link`) runs on win32 where the harness may make symbolic links (the
  privilege, or Developer Mode), and is otherwise skipped there, counted and named in the run's output, never
  silently. Three cases give the win32 form with a junction where a junction can stand for the link
  (`cf-marker-is-a-junction-to-a-folder`, `cf-marker-is-a-dangling-junction`, `cf-unconfirmed-is-a-dangling-junction`);
  a junction names a folder, so a link to a file has no such twin.
- A `junction` whose target the drive does not hold is a dangling junction (Windows makes a junction to a path that
  does not exist), as a `link` with such a target is a dangling link.
- A `set` that removes a name (`null`) and adds one that differs from it only in letter case: the drive holds the
  added name alone, spelled as the case spells it. On a file system that does not tell letter case apart, the harness
  removes first and then adds.
- `faults` `op: "write"` at the path of one file: the third pass's form, at that one file. Only the calls that would
  change that file fail (for a count file or `updates/unconfirmed.txt` its removal, for `updates/update.log` the
  append); every call at another path answers. So a case lets the row's other writes land and fails this one.

## `notPinned`

`notPinned` names what the record does not word and no case asserts. The one point the first writing left open is
ruled in the record and filled, and the two notes the first writing held in this list are worded in the record at
`73348064` and pinned by cases of the third pass. Of the five points the third pass found unworded, the record words
four at `00729651` and cases of the fourth pass pin them; the list holds the fifth, with its owners. The one point the
fourth pass found the record words at `6bfd8c19`, and cases of that pass pin it. The record leaves one more point open
on purpose at `3c24b811` (the count files go "in no fixed order among themselves"), and the list names it
(`PROVENANCE.md`, "Not pinned here").
