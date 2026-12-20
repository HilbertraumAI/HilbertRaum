# The import's golden inputs (app-update wave, T6.0b; F-5, F-11's import events, F-12, F-14, F-16, F-18)

Written on 2026-11-27 by the wave's golden-input writer (Fable 5.2, task T6.0b), against the record at commit
`f7dae3ba` and then at `6a520533` ("T6.0 fix 4"), `b0265b94` ("T6.0 fix 5") and `d12e1c6f` ("T6.0 fix 6"), the three
commits that rule the points this task raised (branch `feat/updates-import-core`; `docs/app-updates.md`; the table as
it stands agrees with `d12e1c6f`), **before any of P6's code existed** (tests first; the import is written afterwards by another model against these
files). Every expected value is stated from a row of the record, which the entry's `why` names by section and row; none
comes from the code under test, and none from P3's or P4's update modules, which the writer did not open. Release 1
gives these answers for ever. A new case is a new row; a changed row after release 1 is an owner call (record §1.5).
Locked by `../../golden-fixtures.sha256`.

## What the writer read

`docs/app-updates.md` §1.6, §2.3, §2.4, §2.10, §3.5–§3.7, §4 (all), §5.3, §5.8, §5.10, §8.2, §8.4, §10; the T6.0 value
summary and the task's two briefs (working papers); `tests/helpers/archives.ts`; `readers/f11-update-log/PROVENANCE.md`
and the head and tail of `vectors-unlock.json`, `updates/vectors/positive/PROVENANCE.md` (its first 40 lines) and
`golden-fixtures.sha256`, for the form only; the golden-manifest, private-key and M-1 rows of `repo-hygiene.test.ts`.
Not read: anything under `src/main/services/updates/` or `src/shared/updates/`, `tests/unit/updates-*.test.ts`,
`tests/helpers/update-vectors.ts`, P4's vector generators, and the record's §2.7, §5.1 and §8.1 (outside the task's
list). §2.5 (the version rule) and §5.4's "Pre-check" row were read only in the later rounds, for the cases the review
and the rulings asked for (below); the first writing had shaped its cases to need neither.

## The files

| File | What it holds | Read by |
|---|---|---|
| `cases.json` | the hostile-case table: 372 cases (288 of one import call, 22 of several calls, 54 of the start step and its sweep, 8 of the discard); none is open. Each has `id`, `why`, how the file is built (declaratively: the payload's exact text, the members, header fields, cuts, a zero-filled tail, the prefix), the drive before, the host inputs, and `expect` (the answer, the code and its parameters, the `update.log` line or none, the drive afterwards). Its `schema` says how to read it | the import's tests (T6.1–T6.3) through `tests/helpers/update-bundles.ts`; `tests/unit/archives-writer.test.ts` (each file builds as stated) |
| `ustar-writer.json` | table A.2's writer bytes, field by field, for one header | `tests/unit/archives-writer.test.ts` |
| `f5-staged.json` | the exact `staged.txt` and `staged.json` of the two committed golden update files (`../golden.hrupdate`, `../golden-win32-only.hrupdate`), member 0's size and sha256, each member's offset, size and sha256 | T6.2's tests |
| `f12-support-dates.json` | 97 golden dates of `supportNotice` | T6.4a's tests |
| `f14-locked-channels.json` | the channels `registerUpdatesIpc` registers: PR-6a's (`pr6a`) and the one PR-6b adds (`pr6b`) | T6.3's tests; T6.10a's |
| `support-block-form.json` | the form of the text "Copy details for support" copies (record §5.9, table B.10 and "The channel's values", the block's form): its first line, the fifteen labels in table B.10's order, the two fields of lines, and the value of every drive field on a root that is no prepared drive. Written by T6.10a (Opus 5.5, 2026-12-08) from the record alone, by hand, before the builder existed | `tests/unit/updates-support-details.test.ts` (T6.10a) |
| `last-result.json` | 31 readings of `updates/last-result.txt` for the commit's `cleared` line (one whose last line ends CR LF), and the appended line's form | T6.2's tests |
| `case-owners.json` | which test file runs each of `cases.json`'s 372 cases: `bundle` (213), `staging` (126) or `service` (33); written by T6.2 part 2 (below) | `tests/unit/updates-bundle.test.ts`, `tests/unit/updates-staging.test.ts`, `tests/integration/updates-service.test.ts` (a guard row in each) |
| `../../readers/f11-update-log/vectors-import.json` | 106 lines of the five import events (`import-refused`, `import-staged`, `import-cancelled`, `staging-swept`, `staging-discarded`), valid and refused-field cases, in the form of `vectors-unlock.json` beside it; `vectors.json` and `vectors-unlock.json` were not touched | T6.2's tests (`update-log.test.ts`) |

## How the values were stated

- **Answers, codes, parameters, lines, the drive afterwards**: by hand, in the task's authoring scripts (kept with the
  wave's working papers), each from the record row its `why` names. The scripts hold the values as literals and only
  lay them out as JSON (one case per line), so a `\r` or a non-ASCII byte is written as a JSON escape or as hex, never
  as a raw control byte.
- **A log line** is the frame of record §5.3 ("The app's lines") over the event's keys in the order record §4.5 gives
  ("`update.log` events of the import"). The reading of the key order and of the caps was checked against the record's
  own number: `import-refused` with every key at its cap and an 8-byte OS token comes to exactly 226 bytes (vector
  `i54`), as the record says.
- **Each built file's `size`, `head` and `maskedSha256`** (`cases.json`, `file`): by the authoring tool's own builder,
  a second writing of table A.2 that shares no code with `tests/helpers/archives.ts` and `update-bundles.ts`; row (c)
  of `archives-writer.test.ts` compares the two for every case. The masked sha256 is taken over the file with member
  0's data bytes set to zero, so it does not depend on the key the test makes.
- **The member hashes inside the payloads** are inputs (the sha256 of the stated member bytes), not expectations.
- **F-5's bytes** (`f5-staged.json`): from the committed golden files, read back by a reader written for the purpose
  (which also verified the signature and every member), and laid out by record §4.6: `<size> <name>` and LF per member
  present, in `files[]` order; `{"format":1,"version":…,"files":[…]}` with the keys `name`, `size`, `sha256`, then
  `group`, no whitespace and no line end.
- **F-12's dates**: each expected notice and `ageMonths` was worked out by hand from the rows "Dates", "The build day",
  "The age", "The support end", "The answer" and "Parameters" of record §8.4; the month arithmetic is written into each
  `why`.
- **The 4 MiB and 4,096-entry cases** are built at test time (a `padTo` envelope, a `seq` payload), so no large file is
  committed.

## What the record did not decide, and how it was ruled ("T6.0 fix 4")

The first writing (against `f7dae3ba`) stopped at twelve points and stated no expected value for them: seven built
cases without an expectation and five formatter questions. The record's author then ruled each in the record (tag
"T6.0 fix 4", 2026-11-27, committed as `6a520533`; the writer read it as that change to `docs/app-updates.md`:
§4.3 "Member 0", "Members after member 0", "The header walk", "Then the data pass"; §4.5 the order, "Free space", "The
start step", "The start-up sweep" and the events' new paragraph "What the formatter writes"; §4.7; §5.4 "Pre-check"),
and the second writing, the same day, states them from those rows:

| Point | Ruling | Case or vector |
|---|---|---|
| one zero block, then the end of the file | `UPD-DOWNLOAD-INCOMPLETE`, whatever members were seen | `end-one-zero-block-then-end`, `end-one-zero-block-then-end-member-missing` |
| a short file with the right name and a wrong magic | tested on every byte it holds, field by field: `UPD-NOT-AN-UPDATE` | `first-short-right-name-wrong-magic` and six `first-short-…` cases for the other fields |
| a zero-filled tail inside member 0 | member 0's own check decides: `UPD-FILE-DAMAGED` | `m0-zero-tail-inside-envelope` |
| member 0's name in another letter case | byte for byte: `UPD-NOT-AN-UPDATE` | `m0-name-other-case` |
| a listed member present only in another letter case | unlisted: `UPD-FILE-DAMAGED`, found by the walk | `walk-listed-member-other-case-only` |
| free bytes of exactly 64 MiB before the dialog | passes | `pre-margin-exactly-64-mib` |
| `statfs` with a block size of 0 | `c` is 1 MiB and free bytes are `bavail × c`, for the margin too | `space-bsize-zero-at-the-formula`, `space-bsize-zero-one-under`, `pre-margin-bsize-zero-below` |
| the five formatter points | each key alone; a version that fails V dropped (the caller passes `unknown` for 25 to 64 bytes); pairings written as given; a system call that fails C dropped; a count kept only as decimal text that passes I | `vectors-import.json` `i87` to `i106`; its vectors now hold what the formatter is handed (a count as text, `unknown` with `run.version`) |

The same rulings checked the writer's own readings. Confirmed: `files=` and the free-space sum count the `files[]`
members present, not member 0; a plain file at `updates/applying` is present; a `<w>/` whose `staged.json` cannot be
read is never the staged update; the key id is the lower-case hex sha256 of the SPKI DER. **Corrected: member 0's
padding** is checked by the header walk, so `m0-padding-not-zero` is refused before the data pass and removes nothing
(the first writing had it in the data pass); the padding of every member after member 0 stays in the data pass
(`data-padding-not-zero`, both staging folders removed).

Readings that stand, each named in its case's `why`: in member 0's header every field that fails, its checksum apart,
answers `UPD-NOT-AN-UPDATE` (record §4.3 "Header check order": only a checksum failure is `UPD-FILE-DAMAGED`), a link
name or a prefix that is not zero included, and wrong version bytes (263–264) fail the magic check, since "Magic and
version" is one row.

**Spike 9's same-length rows** (T1.11 S9-6; the orchestrator's mapping of the spike's refusal rows 7, 8, 10, 26 and
27, which the record does not list): a pax `x` header before a member, a GNU `L` long-name header, a hard-link member,
a member whose `prefix` field is used and a member with a base-256 size, each placed so that the file is exactly as
long as the well-formed standard file (9,728 bytes; the authoring tool refuses to write the row otherwise) with a right
magic and checksum, so no length check can refuse it: `s9-row-7-…` to `s9-row-27-…`, each `UPD-FILE-DAMAGED` by the
header walk.

## Fix round 1 (the review of all cases; "T6.0 fix 5", `b0265b94`)

An independent review (Opus 5.5, 2026-11-27) read every case against the record at `6a520533`, built the files a third
time from the schema text alone (no mismatch) and found no wrong value; it asked for more cases and clearer wording,
and the record's "T6.0 fix 5" (`b0265b94`) ruled three readings. Applied the same day:

- **Cases whose host inputs decide** (review M-1, from record §2.5 and §2.4, which the writer read for this round): the
  drive's `app_version` ahead and counting, stale (`stale_drive_version=yes`), kept when the root cannot be listed, and
  equal to the update (`ver-drive-…`); the Linux glibc below, at and without a floor, an absent glibc, a `linux` floor
  that breaks the grammar on Windows, a macOS floor (`floor-…`); the `summary` in the UI language and its `en`
  fallback (`summary-ui-language-…`).
- **The path check** (fix 5): "listed" means the members present. The two first-writing cases that counted a name of an
  absent group were replaced by `path-absent-member-name-not-counted` and the pair `path-present-99-byte-name-at-259`
  / `-at-260`.
- **When `updates/staging/` is made** (fix 5): by the data pass, never earlier. `unchanged` now says that a path absent
  before is still absent; `walk-refusal-makes-nothing-under-updates` and `confirm-stop-makes-nothing-under-updates`
  state it outright.
- **The complete end** (fix 5, §4.7): cited by the three cases that rest on it.
- **Wording**: the `mkdir` injections hit every `mkdir` of `updates/`, the log appender's own included; the cancel of
  `data-cancel-before-payload` comes before member 0 is read; table A.6's rows 14 to 17 are cited by their numbers at
  `6a520533`; `vectors-import.json`'s `files` rule uses the record's wording.
- **A link's target survives** a sweep's and a discard's removal (two `unchanged` targets, `discard-link-inside`).
- **Behaviours that had no case**: the 10 s wait, another version's staging not counted as free, a file that grows
  after the open, a redeem on a file no longer old and on a file of another version, arguments without an own
  `confirmToken`, a discard during a run, the repeated-refusal rule in two more settings, a failed listing, a failed
  `lstat` of `updates/applying` at the start, a cancel before the dialog, and five more F-12 dates (a `dismissed` that
  is no object).

One value was not in the record then and was not chosen: whether a line is written when the import's own listing of
the drive root fails while `updates/` is a real folder. The record's "T6.0 fix 6" (`d12e1c6f`) ruled it and two
readings the round had named: the refusal is written, `import-refused code=UPD-CANT-WRITE-DRIVE err=EIO
syscall=scandir link=updates` (`pre-updates-listing-fails`, vector `i107`), and "no file receives `link=updates`"
holds only while `updates/` is not a real folder (`pre-updates-is-a-file`, `pre-updates-is-a-link`, vector `i43`); a
failed listing is a thrown error, so `pre-staging-listing-fails` carries `err=EIO syscall=scandir link=staging`
(vector `i108`); and a `dismissed` that is not a plain object counts as no dismissal at all, an entry under another key
being ignored (the five F-12 dates `dismissed-null` to `dismissed-unknown-key-only`).

## `case-owners.json` (T6.2 part 2, 2026-11-27)

Written by the T6.2 part 2 implementer (Opus 5.5) after the reader (T6.1, `ea9c8aeb`, `d6407c36`) and staging (T6.2
part 1, `cfcc2b42`, `6807e392`) were committed, so that every case is run in exactly one test file (T6.1 review m-2). It
holds no expected value: it says only which file runs a case. Its source is the split as those two commits pinned it, read
from git HEAD by a script kept with the wave's working papers (`impl/p6/T6.2/case-owners-2.mjs`): T6.1's rule in
`updates-bundle.test.ts` (every id outside the service's prefixes and named ids is the reader's: 213), and part 1's two
lists in `updates-staging.test.ts` (`RUN_HERE`: staging, 126; `LEFT_TO_SERVICE`: the update service, 33). The script
refuses to write unless the three sets partition the table's ids exactly as the two files pinned them; the entries stand
in `cases.json`'s order. The two files then read their lists from it (their counts stay pinned), and the service's file
runs the 33. A case moves between files only with an edit here and the guard rows; no case's `expect` was changed.

## `f14-locked-channels.json`'s `pr7b` key (T7.0g, 2026-12-11): a recorded golden change

F-14's final list is seven channels: `pr6a`, `pr6b` and the two PR-7b adds, the hand-off channel `updates:handoff` and
the notice channel `updates:notice` (record 3.5 "The list (PR-6a)": "the golden gains both under a new `pr7b` key,
written from this record by T7.0g, test-first, a recorded golden change"; owner 2026-12-10, Q4). The key was added by
the wave's golden writer (Fable 5.2, task T7.0g) from the record alone at commit `2fc75dba`
(branch `feat/updates-apply`), before either channel existed. `pr7b` is a list of two entries, in the list's order;
each holds its `channel`, its IPC key, preload name and service method (record 5.4 "The hand-off channel", 5.7 "The
notice channel"), its closed lists (the hand-off's actions, answers and refusal codes; the notice channel's events,
answers and 21 codes) and what it does to the drive (5.4 "Order before the lock", "`applying/` write order", "After a
failed spawn", "Start acknowledgement"; 5.7 "The notice channel", "When a shown notice is logged"). The channels
`registerUpdatesIpc` registers are then exactly `pr6a`, `pr6b` and the `channel` of each `pr7b` entry, in that order.
No other key of the file was changed: `contract` and `later` still read as T6.0b and T6.10a wrote them, and `each`
holds for the two new channels too (record 3.5: none calls `requireUnlocked()`, each goes through `guardedHandle`, and
none reads or writes `workspace/`). The record keeps this shape in words (3.5 "The list (PR-6a)", at `112b892d`:
"`pr7b` is a list of two objects, one per channel with its values, where the earlier keys list bare channel names, and
that shape is kept"). The one line of `pr7b` the first writing marked as resting on an open point (the cap's
`helper-blocked` line) is settled by the same commit (5.4 "`finish-<n>` cap" (b): it appends that line unless the last
valid line already is this version's): the key's bytes did not change. The cases behind the two entries are
`../handoff/` and `../notices/channel.json`; the file's sha256 line in `../../golden-fixtures.sha256` changed with the
key, and so did this file's.

## `f14-locked-channels.json`'s `contract` and `later` (T7.9 sheet Q1, 2026-12-13): a recorded golden change

The orchestrator of P7 retired `later` (it named the hand-off channel as P7's, and `pr7b` now holds it) and rewrote
the `contract` sentence to name the seven channels: `pr6a`, then `pr6b`, then the `channel` of each `pr7b` entry, in
that order (the sentence keeps its old words as `_Was:_`). T7.1 rulings Q1 gave the change to T7.9; T7.5a rulings
Q13 (CF-85) make a golden edit the orchestrator's, so it was made before T7.9 part A, whose readers need it. No
reader read either key (grep at `190a1966`). No other key changed. The file's sha256 line in
`../../golden-fixtures.sha256` changed with it, and so did this file's.

## `f14-locked-channels.json`'s `pr8a` key (T8.0g, 2026-12-18): a recorded golden change

P8 adds no channel: F-14's list stays seven (record 1.6 F-14, "P8 adds"; 6.10 "The channel": "F-14's list stays seven
channels; its golden `f14-locked-channels.json` gains a key `pr8a` ... (a recorded golden change)"). The key was added
by the wave's golden writer (Opus 5.5, task T8.0g, Delta-140) from the record alone, begun at `14f6a7eb`, first
finished at `c57dbdcc` and settled at `b41b1f61` (c57dbdcc and the orchestrator's 21 edits tagged "T8.0g STOP Sn" /
"T8.0g Q1/Q3/Q4"; branch `feat/updates-drive-content`), before any of PR-8a's code existed. `pr8a` is a list of three
entries in `pr7b`'s form, each naming a channel already in the list: `updates:handoff` (the action `back`, no argument,
its answers and the two that finish it, its writes while locked in `pr7b`'s parts: before the lock, after a `confirm`
with a live token, and the answers that write nothing), `updates:status` (the fields `drive.appDamaged`, `offer.mode`
with `offer.to`, `lastAttempt.mode` with `lastAttempt.to`) and `updates:notice` (the five new codes, appended in 5.7's
order; 26). The write lists are the record's words in 6.10 "The channel" at `b41b1f61`:
- before the lock, `update.log`'s own lines `handoff-refused`, `handoff-aborted` and, for a refusal by the
  failed-hand-off count (5.4 (d)), `handoff-failed class=finish-cap` (tagged "T8.0g STOP S1");
- after a `confirm` with a live token, first "the hand-off's own writes as `pr7b` lists them for `restart`'s `confirm`"
  (tagged "T8.0g Q3"; `pr7b`'s item on deleting `updates/applying/started` is `continue`'s, and a "Continue going back"
  is the `continue` action `pr7b` covers), then P8's own writes;
- `writesNothingFor` as `restart`'s: 5.4's events row binds every hand-off call ("Not written: `UPD-OLDER-THAN-DRIVE`,
  `UPD-NOT-A-DRIVE`, `busy`, `none`, `expired`"), and a late `none` or an `expired` comes after the probe, whose own
  name the probe removes (Q3).

No other key changed: `contract` still names the seven channels and `each` holds unchanged. The cases behind the
entries are `../go-back/`, `../after-update/`, `../notices/codes-p8.json`, `../notices/outcome-p8.json` and
`../offers/offers-p8.json`; the file's sha256 line in `../../golden-fixtures.sha256` changed with the key, and so did
this file's.

## No key

`update-bundles.ts` makes its key pairs in memory at test time; no file here holds a key, a signature or a seed. The
golden update file's public key is `../golden-keys.json` (see `../PROVENANCE.md`).

**Correction, 2026-12-19 (T7.5b's STOP 1; the orchestrator):** `f14-locked-channels.json` `pr8a`'s
`updates:status` entry names `drive.goBack` beside the five fields. The record named no field for the "Go back" offer,
while `../go-back/offered.json` and `../hook/order.json` `or09` read it from `updates:status`; record 1.6 F-14 (P8
adds), 5.7 `drive` and 6.10 "The channel" now name `drive.goBack` (`{ version }` or null).

**Signed, 2026-12-20 (owner answer C24; T8.8a fix round 1, K15):** `drive.goBack` in `f14-locked-channels.json`
`pr8a`'s `updates:status` `addsFields`, added by `c69e28a7` (T7.5b's STOP 1, the correction above), is signed by the
owner: it carries the offer of "Go back" (O-4) to the window. No value changes.
