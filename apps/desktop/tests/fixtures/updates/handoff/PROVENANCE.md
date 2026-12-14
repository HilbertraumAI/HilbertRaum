# The hand-off's golden cases (app-update wave, T7.0g; F-6, F-14's hand-off channel, F-11's PR-7b events)

Written on 2026-12-11 by the wave's golden writer (Fable 5.2, task T7.0g), from the design record alone,
`docs/app-updates.md` at commit `2fc75dba` (branch `feat/updates-apply`) and then, in a second pass on the same day,
at `112b892d`, the commit that rules in the record the points the first writing had left open (below), then at
`a0a9e6e1` and, after a review of the cases, at `a865d9a1` and `bc5bdf6c` ("The fourth pass" and "The fifth pass",
below), **before any
of PR-7b's code existed**: the hand-off, the start step's removal, the confirmation, the offers and the notices are
written afterwards, by another model, against these files. Every expected value is stated from a row of the record,
which the case's `why` names by section and row; none comes from code, a script, a probe or a test. (T7.8's eight
cases came later, after the code existed: "T7.8's cases" below.) Release 1 gives
these answers for ever (F-6 and F-14 freeze here). A new case is a new row; a changed row after release 1 is an owner
call (record 1.5). Locked by `../../golden-fixtures.sha256`.

This file is also the provenance of `../../readers/f11-update-log/vectors-handoff.json` (below). The four folders
beside this one (`../step1-removal/`, `../offers/`, `../notices/`, `../confirm/`) and the addendum
`../journal-states/duties.json` were written in the same task from the same commits; each has its own provenance file.

## What the writer read

The record at `2fc75dba`: 1.6, 2.10, 3.4 to 3.7, 4.5, 4.6, 5.1 to 5.5, 5.7, 5.8, 5.10 to 5.12, 8.1, 8.2, 8.6, 10.3, 10.4,
the PR-7b bullets of 11.3, and of 5.6 and 5.9 only the lines a search for the app's confirmation and for the rows
`Update in progress`, `Unconfirmed` and `Last update results` gave. For the second pass: the record's changed places at
`112b892d` inside 3.5, 5.3, 5.4, 5.5, 5.7 and 11.3 (its difference from `2fc75dba`, read from the two commits' texts;
its changes in 2.7 and 10.4 belong to another task and were not read), the orchestrator's rulings sheet
(`T7.0g/stops-rulings.md`) and T7.0f's "Fix round 5" notes, which say which record text settles which point and are
no source of a value. The task's briefs (`brief.md`, `brief-common.md`, two sections of `brief-notes.md`), the
decisions behind the record (`recheck-decisions-7b.md`, `T7.0f/disposition.md`, `T7.0f/disposition-fix3.md`) and
T7.0f's value summary with its "Fix round 4" list (working papers: they say what was decided and what is needed, and
are no source of a value). The approved texts' keys and codes (`T7.14/keys-en-de.json`, its keys and codes only: no
text was copied). For the form only: `../journal-states/` (`schema.md`, `drive.json`, the head of `PROVENANCE.md`,
the case ids of its files and a handful of whole cases, among them the ones `duties.json` points to),
`../import/PROVENANCE.md` and `f14-locked-channels.json`, `../../readers/f11-update-log/PROVENANCE.md` and the head of
`vectors-import.json`, `../../golden-fixtures.sha256`, and the golden-manifest row of
`tests/integration/repo-hygiene.test.ts` (with the first lines of the row after it, which says that no fixture may
hold a private key). For the fourth pass: the review of these cases (`T7.0g/review.md`) and the orchestrator's rulings
on it (`T7.0g/review-rulings.md`), neither a source of a value; the record's changed places at `a865d9a1` (in 5.4 and
5.7), and at that commit also the rows the new cases cite: 4.5 "Order of an import" and "`update.log` events of the
import", 5.3 "The app's lines" ("Where"), 5.5 "The apply's own version" and "Reading `handoff.txt`", 5.10
"`drive-release.json`, the reader's types"; and, for the form only, `vectors-import.json`'s entry for `import-refused`.
For the fifth pass: the record's changed places at `bc5bdf6c` in 5.4 and 8.6 (its changes in 2.7 and 10.4 since
`a865d9a1` are another task's, on the walk builds, and no value here comes from them).

Not read: anything under `launchers/`, `apps/desktop/src/`, `scripts/` or `tests/helpers/`, any other test file, the
T7.0f lens reviews, re-checks, fix briefs and probes, the protocol model's papers, and the record's sections outside
the list above (2.3 to 2.5 among them: so the envelope's and the payload's verdicts stand in these files as verdicts,
by their codes, and not as bytes that give them).

## The files

| File | What it holds | Cases |
|---|---|---|
| `schema.md` | how to read a case: the words the five app-side folders share | - |
| `bases.json` | the member names and four named drive states (`kit`, `staged`, `applying`, `applying-started`) | - |
| `handoff-file.json` | `handoff.txt`'s bytes at "Restart and update" (record 5.3 "`handoff.txt`": the five lines, LF, `budget 30`), the `boot` value, the rewrite of "Continue the update" with its whole bytes | 18 |
| `spawn.json` | the spawn's program, arguments and options per system (5.4 "Windows spawn", "macOS and Linux spawn"), `SystemRoot`, the shell lookup, the working folder (5.4 "`cwd`"), the precondition's compare (5.4 "Precondition"), the environment and its deny list (5.4 "Environment"), the failed-spawn classes (5.4 "Failed spawn, classes") | 47 |
| `order.json` | the checks before the lock in their order, each refusal with its code and line (5.4 "Order before the lock", "Its answers", the events row), the argument forms that answer `none` (5.4 "The hand-off channel"), one line for a repeated refusal (the events row, "One rule for every hand-off line") | 65 |
| `cap.json` | the `finish-<n>` markers (5.4 "`finish-<n>` cap" (a) to (c)) with the line (b) appends, the failed-hand-off count as lines and a number ((d)), and what a `restart` and a `continue` answer at each count | 54 |
| `recheck.json` | the staged update verified again (5.4 "Order": "The verification", "When it fails", "A read that fails proves nothing"; 4.5 "The re-hash refusal"): kind 1, kind 2 with each verdict's parameters (2.10), the flags it does not ask again, a failing read, the re-hash | 44 |
| `token.json` | the token, `busy` and `expired` (5.4 "`busy` and the token"), the progress field and cancel (5.4 "Progress and cancel"), the restart dialog (5.4 "The restart dialog") | 36 |
| `after-lock.json` | the lock's typed result (5.4 "Who hands off", "The typed lock result with no workspace to lock"), the write order (5.4 "`applying/` write order", "Continue the update"), the acknowledgement (5.4 "Start acknowledgement"), a failed spawn with its lines (5.4 "After a failed spawn"), the box (5.4 "The `helper-blocked` notice after the teardown") | 32 |
| `synced-folder.json` | the app's synced-folder check as inputs and answers (5.4 "The app's synced-folder check", which names this file), and the import's refusal by it in its place in the import's order (4.5 "Order of an import") | 43 |
| `../../readers/f11-update-log/vectors-handoff.json` | the ten PR-7b app events with their key order, rules and closed lists, and 97 lines (5.4 "The hand-off's `update.log` events"; 5.7 "The notice channel"; 5.3 "The app's lines"), in the form of `vectors-import.json` beside it; and the one code PR-7b adds to `import-refused`'s list, `UPD-SYNCED-FOLDER`, with 2 lines; `vectors.json`, `vectors-unlock.json` and `vectors-import.json` were not touched | 99 |

## How the values were stated

- By hand, each from the row its `why` names. Scratch scripts, kept with the wave's working papers, only checked the
  hand-written files: that each parses, is LF-only ASCII and holds unique ids; and, for the F-11 lines, that each
  line agrees with its own `fields`, the event's key order and the frame of record 5.3, and what its length is. The
  record says a line with every key of `handoff-refused` at its cap is 214 bytes and the longest line whose keys can
  stand together 201: the vectors `h28` and `h27` are those lines, and they count 214 and 201.
- `handoff.txt`'s `boot` examples were computed by hand from the record's formula and checked with Node's `Math.round`.
- A verdict of `verifyEnvelope` or `checkPayload` is named by its code (`changeWords`: "the kept envelope is one for
  which verifyEnvelope answers ..."). How a harness makes such an envelope is its own (P4's vectors and the import's
  helper make them); the hand-off's contract is what each verdict does.
- A refusal's `params` stand only where the record states them (2.10 for kind 2's verdicts, 3.5 "The types" for
  `UPD-DRIVE-FULL`).

## The points the first writing left open, as the record rules them at `112b892d`

The first writing (at `2fc75dba`) held five open points in this folder and wrote no expected value for them. The record
rules each (T7.0f fix round 5); the cases were filled from the record's new words, and no `open` list is left.

| Point (file) | The record's ruling (row) | What changed here |
|---|---|---|
| the order of release 1's own lines in a rewritten `handoff.txt` (`handoff-file.json`) | 5.3 "`handoff.txt`", "Continue the update": "the rewritten file keeps the table's order: `pid`, `version`, `budget`, `os`, `boot` (R1's four new lines, with the kept `version` line byte for byte in its place), then every other kept line byte for byte in its order" | every `continue` case holds the whole file's bytes (`after`); one case more (the `version` line kept byte for byte) |
| `cwd-too-long` on macOS and Linux (`spawn.json`) | 5.4 "Failed spawn, classes": "on Windows only ...; on macOS and Linux there is no `cwd-too-long` class" | two vectors more: a long working folder on Linux and on macOS is spawned |
| the line a refusal by (b) appends (`cap.json`) | 5.4 "`finish-<n>` cap" (b): it "appends `helper-blocked <v> <token> os=<os> boot=<boot>` to `last-result.txt` unless the last valid line already is this version's `helper-blocked`"; (d): "a refusal by (b) appends one as (b) says, and a refusal by (d) appends none" | four cases more (no result file, another code, another version's line, the same call twice) |
| the count and `continue` (`cap.json`) | 5.4 (d): "a hand-off reached anyway, 'Restart and update' and 'Continue the update' alike, is refused as at (b)"; "Order before the lock": the cap and the count "for `restart` and `continue` alike" | three `continue` cases more (at a count of 3, at 2, three lines of another boot) |
| when `handoff-spawned` is logged (`after-lock.json`) | 5.4 the events row: "logged after a spawn that succeeded (`child.pid` defined and no `error` event), so a failed spawn logs `handoff-failed` only" | the failed-spawn cases hold their whole `log` |

The same commit made a folder with no usable version dead (5.4 "A finished or dead `applying/`": "or whose `<v>` is
none (no usable version from `handoff.txt` or from the journal), whatever scripts stand in it"). So a `continue` on
such a folder answers `none` and removes it (`order.json` `ord-continue-dead-no-usable-version`), and the cases that
rewrite a missing or version-less `handoff.txt` now stand with a journal that names the version
(`ord-continue-no-usable-version-nothing-staged`, `ack-continue-no-usable-version`, `cap-a-handoff-missing`,
`cap-a-handoff-empty`, three `continue` cases of `handoff-file.json`). The F-11 file gained the reason `no-version` of
`applying-removed` and three lines (`r7` to `r9`); `r5`'s `why` changed, its line did not. In a third pass, at
`a0a9e6e1` (the events row: `no-version` only while this system's apply script stands; a folder that holds no apply
script for this system logs `no-script`, whatever its `<v>`), the reason's rule text and the `why` of `r7` and `r9`
took those words; no line changed and none was added there (the cases are `../step1-removal/`'s).

## The fourth pass, at `a865d9a1` (after the review)

A reviewer read the 723 cases of the first three passes against the record (`T7.0g/review.md`); the orchestrator ruled
its findings (`T7.0g/review-rulings.md`), and the record took five rulings in T7.0f's fix round 6 (`a865d9a1`). What
changed in this folder, each from the record's words:

| What | The record's words (row) | Where |
|---|---|---|
| a call case's `applying/` came after the start step | 5.4 "A finished or dead `applying/`", "A3" (the start step removes a finished, dead or stuck folder); 4.5 "The start step" (2) (a folder at the start: no sweep, `staged` null for the whole process) | `schema.md` (`atStart`); `order.json` (2 cases, and `ord-restart-in-progress`), `cap.json` (6 cases). No expected value changed |
| a field that is no string | 5.4 "The hand-off channel": `restart` "with a string `version`", `confirm` and `abort` "with a string `confirmToken`"; "anything else ... answers `none`" | `order.json` `arguments`: 3 vectors |
| a CR LF journal read by the app | 5.4 "Step (1)'s place": the reads are made "under G0 (one CR before an LF removed, so a `cmd` twin's CR LF journal reads as bash's LF one)" | `order.json` `ord-continue-journal-crlf-not-dead` |
| the answer's `version` when `handoff.txt` is missing or empty | 5.3 "Continue the update" (rewritten with "the one staged version"); 5.4 "Its answers" (`version` null only with nothing staged) | `cap.json` `cap-a-handoff-missing`, `cap-a-handoff-empty`: `version` 1.1.0 |
| a failed read at the cap's (a) | 5.4 (a): "a read of `handoff.txt` that fails other than with `ENOENT` is neither 'missing' nor 'damaged': the markers stay (no reset)" | `cap.json` `cap-a-read-fails-markers-stay` (the markers only: see "Not pinned here") |
| (b)'s line of this computer and boot | 5.4 (b): "unless the last valid line already is this version's `helper-blocked` of this computer and boot (O-4's test ...); a line of this version from another computer or an earlier boot does not stop it" | `cap.json`: 4 cases (another computer's line, an earlier boot's, a line 300 s away, a line with no `os` and `boot`) |
| a `helper-blocked` line with no `os` or no `boot` | 5.4 (d): it "names no computer: it does not count here, and it stops the count as another computer's line does" | `cap.json` `count`: 3 vectors, one note reworded |
| the deletion of markers stands when the pre-check refuses | 5.4 "Order before the lock": a refusal before the lock writes nothing under `updates/` but ... "the cap's deletion of markers" | `cap.json` `cap-a-deletion-stands-when-the-pre-check-refuses` |
| `confirm` and `abort` after a later older-than-drive "yes" | 5.4 "`busy` and the token": both answer `expired`, "nothing is done and no line is written, and the answer is not `UPD-OLDER-THAN-DRIVE`" | `token.json`: 3 sequences (the cases of the start mode and of the check: `../offers/older-than-drive.json`) |
| the restart dialog's Mac sentence with a root `*.app` | 5.4 "The restart dialog" ("a root artifact of `darwin`"); 5.7 "Which systems 'have a root artifact'" (`darwin`: "a `*.app` folder or `HilbertRaum-*-mac-arm64.app.zip`") | `token.json` `dlg-mac-drive-carries-a-root-app-folder` |
| the `OneDrive` variables as drive-letter paths only | 5.4 "The app's synced-folder check": "the `OneDrive`, `OneDriveConsumer` and `OneDriveCommercial` values as well as `%APPDATA%` and `%LOCALAPPDATA%`, so a `OneDrive` value that is a network path names no folder" | `synced-folder.json` `win32`: 4 vectors |
| the import's synced-folder refusal | 5.4 "The app's synced-folder check", "Where"; 4.5 "Order of an import" (the policy, then the check, then `updates/`, then `updates/applying/`), "`update.log` events of the import" | `synced-folder.json` `import`: 8 cases; `vectors-handoff.json`: the event entry `import-refused` and the lines `q1`, `q2` |
| which file holds the drive's version | 5.10 "`drive-release.json`, the reader's types" (`app_version`); 2.10 (`driveVersion`: "the `app_version` that counted") | `recheck.json` `rc2-same-or-older`: its words only |

Not this writer's to change: `../import/f14-locked-channels.json`'s key `later` still names the hand-off channel as
P7's, now that `pr7b` holds it (the review's S3-6). The task that next touches that file retires `later` as a recorded
golden change.

## The fifth pass, at `bc5bdf6c`

The fourth pass reported three points the record left open. The record rules each at `bc5bdf6c`; two are this
folder's (the third is `../notices/`'s):

| Point | The record's ruling (row) | What changed here |
|---|---|---|
| what a `continue` call answers when its own read of `handoff.txt` or `journal.txt` fails | 5.4 "Step (1)'s place": such a read decides nothing, and "a `continue` call whose own read fails so answers `none`" | `cap.json` `cap-a-read-fails-markers-stay` now holds the answer (`none`, no line, nothing changed), and `cap-a-read-fails-at-three-markers` is new; `order.json` `ord-continue-read-of-handoff-fails` and `ord-continue-read-of-journal-fails` are new (`../step1-removal/removal.json` holds one more) |
| an import refused for a synced folder on a drive with no `updates/` | 5.4 "The app's synced-folder check", "Where": the refusal writes its line "only on a drive that already holds `updates/`: nothing is made in a synced folder, so a drive with no `updates/` gets the refusal and no line" | `synced-folder.json` `imp-synced-folder-no-updates-folder` now holds the drive afterwards (no `updates/`, no line), and `imp-synced-folder-no-updates-folder-twice` is new |

The same ruling confirmed four readings of the fourth pass as written (the first `version` line only; a failed read
beside `done`; a `confirm` whose own check gives the first "yes"; only `apply.cmd` on macOS and Linux).

## A prose correction (PR-7b, T7.D; CF-86), applied by the orchestrator 2026-12-13

`after-lock.json`'s `box.why` brought to the record's 5.4 row "The `helper-blocked` notice after the teardown" at
`817deffc` (owner 2026-12-12, T7.1 A2 review, major 2): on macOS the box is attached to a small blank window of main's
own; `box.parentWindow` stays `null` and pins Windows and Linux. The code (`ea7efad3`) and `update-service-deps.test.ts`
already follow the record. No case or expected value changed.

## T7.8's cases (2026-12-14, after the code existed)

PR-7b's three reviews (T7.8) found rules that no case held. The fix round (an Opus agent) added eight cases on
2026-12-14, each from a record row of that day, which its `why` (or `note`) names. Unlike the cases above, these were
written **after the code existed**, and the writer had read the code. So each case was also shown to hold its rule:
the rule's code was changed on a copy outside the tree (served to the test by a load hook in a vitest config of the
writer's own; no file of the tree changed), and the case went red for the stated reason, while the unchanged code
stays green. No case or expected value above changed.

| Case | The record's row | The change on the copy | Red |
|---|---|---|---|
| `after-lock.json` `wo-continue-over-left-over-temp-files` | 5.4 "`applying/` write order": a left-over `<name>.tmp` is removed by its name before the `wx` open | `handoff-spawn.ts`: the removal left out (review 1 F1's mutant A) | no spawn, 3 of 3 systems |
| `after-lock.json` `fs-restart-started-stands-folder-kept` | 5.4 "After a failed spawn": `applying/` is removed only when this hand-off created it and `started` is absent | `handoff-spawn.ts`: the `started` test left out (mutant B) | the folder removed, 3 of 3 |
| `cap.json` `cap-a-reset-takes-every-marker-name` | 5.4 "`finish-<n>` cap" (a): every name `finish-<digits>` and `launch-<digits>` (owner 2026-12-14, O-2) | `handoff.ts`: the marker names `[1-3]` only | `finish-4` stays |
| `cap.json` `cap-a-keeps-every-marker-name-on-this-computer` | the same row: where (a) does not apply, (a) deletes none of them | `handoff.ts`: (a) deletes on this computer and boot too | `finish-1` gone (28 older rows red too) |
| `cap.json` `cap-a-boot-13-digits-names-no-computer` | the same row (a): `os` and `boot` read as the apply reads them (5.5 "Reading `handoff.txt`") | `handoff.ts`: `boot` up to 13 digits | refused, not `confirm` |
| `cap.json` `cap-b-boot-12-digits-is-this-boot` | the same row (a) and (b) | `handoff.ts`: `boot` up to 11 digits | `confirm`, not refused |
| `cap.json` `count` `cnt-boot-12-digits-counts` | 5.3 "`helper-blocked` lines": `boot` 1 to 12 digits, read as a number | `last-result.ts`: `boot` up to 11 digits | count 0, not 1 |
| `cap.json` `count` `cnt-boot-13-digits-stops` | the same row: a longer `boot` names no computer | `last-result.ts`: `boot` up to 13 digits | count 2, not 0 |

`{boot:12}` and `{boot:13}` are new placeholders (`schema.md`). The readers took one key each:
`updates-after-lock.test.ts` now reads a `continue` case's `justBeforeTheSpawn.only`, and its failed-spawn cases may
let `started` stand from the spawn on (the knob `startedAtSpawn`).

`after-lock.json`'s `writeOrder.why` still quotes the record's "Order" as it stood at the first writing ("lock,
teardown, write applying/ ..."). The record now gives the order as the code runs it: the teardown, the lock, the
child processes ended, then the writes (T7.8 review 1 N7). The `why` is words, and no value rests on that order here.

## Readings that stand (the writer's, each from the record's words; a reviewer may ask for a ruling)

- **A second `handoff-aborted` in a row is not written** (`order.json` `ord-abort-twice-one-line`): the record now says
  so outright ("and that is meant").
- **`handoff-aborted` is logged for every abort choice** ("Let it finish first", "Cancel the update", "Not now", a cancel
  during the checks, a quit cancelled before the lock): the events row calls it "the user's abort choice", and "Order
  before the lock" lets an abort write its `update.log` line. The record words the line outright for the cancel and for
  the cancelled quit.
- **`restart` on a drive whose `updates/applying/` exists answers `none` unless `status` names a staged version**: the
  sweep never runs while the folder exists, so `staged` is null (4.5 "The start step" (2)); `UPD-IN-PROGRESS` needs a
  folder that came after the start (`ord-restart-in-progress`).
- **A `staged.json` entry whose name the verified payload does not list is kind 1** (`rc1-staged-json-name-not-in-payload`):
  "every `staged.json` entry equals the verified payload's `files[]` entry of that name" has no entry to equal.
- **A refusal by (b) appends its line when the last valid line is another version's `helper-blocked`**
  (`cap-b-appends-a-line-after-another-versions-line`): the record's exception is "this version's".
- **A refusal by (b) appends its line when the last valid line carries no `os` and no `boot`**
  (`cap-b-appends-a-line-after-a-line-without-os-and-boot`): (b) asks for a line "of this computer and boot" by O-4's
  test, and (d) says such a line "names no computer".
- **`handoff-started ack=stale` is logged after `handoff-spawned`** (`after-lock.json`
  `ack-continue-started-cannot-be-deleted`): the record says R1 "skips the wait and logs `handoff-started ack=stale`";
  the wait it skips comes after the spawn, so the line stands where the wait's line would. It could also be read as
  logged at the failed delete, before the spawn (the review's S3-5).
- **A field of the wrong type is none of the four argument forms** (`order.json` `arg-*-not-a-string`): the answer is
  `none`, also for a `confirm` whose `confirmToken` is a number, which is not `expired`.
- **A missing or version-less `handoff.txt` is rewritten only where a journal names the version**: without one the
  folder is dead and goes first, so the rewrite rows of 5.3 are reached with a journal standing.
- **The restart dialog's confirm takes its label from the pressed button's own key** (`token.json` `dialog`): the
  approved keys hold no confirm label of the dialog's own, and the record says the confirm "repeats the label of the
  button pressed".

## Not pinned here

- A symbolic link at `/bin/bash`, `/usr/bin/bash` or `/bin/sh` (the record says "a regular file with execute
  permission" and measured a system where `/bin` is a link; whether the last name may be a link is not said).
- A `SystemRoot` that is rooted without a drive letter, or ends in a backslash.
- The `err` and `syscall` values of a refusal whose failing call the record does not name (`then: ["err","syscall"]`).
- A `{pct}` that is no whole number of percent.
- Whether "Continue the update" keeps an empty line, a line that ends CR LF, or a second `version` line of a
  `handoff.txt` it rewrites; and what it does with the other lines of a file it rewrites "with all five keys".
- A `continue` call in which the first reads of `handoff.txt` succeed and a later read of it, at the cap's (a), fails
  (the record keeps the markers then; the cases' fault makes every read of the file fail, so the call ends `none`).
- The app's bound for `os` (1 to 16 of `[a-z0-9]`) in `handoff.txt` and in a `helper-blocked` line: no case can show
  it there, since no value outside the bound equals a system token (a copy of `handoff.ts` that takes 17 characters
  left every case of `updates-handoff.test.ts` green; T7.8). The bound shows only where another system's `os` decides,
  in `apply.lock.d/owner` (A3 (3), `../step1-removal/`).

## No key

No file here holds a key, a signature or a seed. A `stagedUpdate` with `signer: "embedded"` is built by the harness
with a key pair it makes at test time (the wave's rule C8: no private key is ever committed, test keys included).
