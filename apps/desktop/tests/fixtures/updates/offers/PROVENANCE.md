# The offers' golden cases (app-update wave, T7.0g; F-19)

Written on 2026-12-11 by the wave's golden writer (Fable 5.2, task T7.0g), from the design record alone,
`docs/app-updates.md` at commit `2fc75dba` and then, in a second pass on the same day, at `112b892d`, and after a
review of the cases at `a865d9a1` (both below), **before any of PR-7b's code existed**. Every expected value is stated from a row of the record, which the case's
`why` names; none comes from code, a script, a probe or a test. What the writer read, and what it did not, is
`../handoff/PROVENANCE.md`'s list. F-19 freezes here: release 1 offers this for ever. Locked by
`../../golden-fixtures.sha256`.

## The files

| File | What it holds | Cases |
|---|---|---|
| `schema.md` | what is new here beside `../handoff/schema.md` | - |
| `offers.json` | the two offers' codes, keys, buttons and calls (`offers`); where each place shows them (`places`); `status`'s `offer` for 42 states of the drive (`matrix`); an import while an update is in progress | 43 |
| `older-than-drive.json` | the check as inputs and answers (18), the start that answers it with every channel's answer (3), the same answer later in a run (13), the notice's values | 34 |

The rows: record 5.7 "'Restart and update' offered" (the mark of the last valid line and its exceptions in words:
`helper-blocked` of another computer or boot, a failed-hand-off count of 1 or 2, `synced-folder`), "A re-import clears
the mark", "An import while `applying/` exists", "Older than the drive", "Which systems 'have a root artifact'"; under
"PR-7b's offer and notice values": "`updates:status`'s PR-7b fields", "`offer`", "Where the offers show", "Older than
the drive (owner 2026-12-10, Q6; CF-81)", "The older-than-drive notice"; 5.3 "`last-result.txt`"; 5.4 (a), (b), (d)
and "A finished or dead `applying/`"; 5.8 the column "Offer again?"; 4.5 "The start step" (0), (2); 3.5
"`updates:status`", "`updates:discardStaged`".

## The second pass, at `112b892d`

No case of this folder was an open point. The record's fix round 5 made a folder with no usable version dead (5.4 "A
finished or dead `applying/`"), so `of-continue-no-usable-version` now stands with a journal that names the version
(the offer is `continue` with `version` null, as before), and `of-ready-folder-with-no-usable-version-removed` is new:
the same folder without the journal is removed at the start, and "Restart and update" comes back. The same commit
rules that the failed-hand-off count stops a `continue` call too (`../handoff/cap.json`); the offer at a count of 3 was
null already (`of-null-in-progress-count-three`).

## The fourth pass, at `a865d9a1` (after the review)

The review of the cases (`T7.0g/review.md`) and the orchestrator's rulings on it (`T7.0g/review-rulings.md`) led to
two rulings in the record (T7.0f fix round 6) that this folder holds:

- **A `helper-blocked` line with no `os` or no `boot` field names no computer** (5.7 "'Restart and update' offered":
  "nor does a `helper-blocked` line with no `os` or no `boot` field, which names no computer"; 5.4 (d): it does not
  count toward the failed-hand-off count here). Four matrix cases: `of-ready-helper-blocked-line-without-os-and-boot`,
  `of-ready-helper-blocked-line-without-boot`, `of-ready-helper-blocked-line-without-os`,
  `of-ready-three-lines-without-os-and-boot`.
- **`confirm` and `abort` and the older-than-drive answer** (5.7 "Older than the drive": after a later "yes" "a
  `confirm` or an `abort` answers `expired` (the 'yes' spent its token), with nothing done and no line"; "in the third
  start mode, by contrast, every `updates:handoff` call, `confirm` and `abort` included, answers
  `UPD-OLDER-THAN-DRIVE`, since no token was ever live there"). `otd-start` gained the two calls; `laterInARun` gained
  `otd-later-confirm-answers-expired`, `otd-later-abort-answers-expired` and `otd-later-confirm-is-the-first-call`,
  and its `notPinned` note is gone.

## Readings that stand (the writer's, each from the record's words; a reviewer may ask for a ruling)

- **A `confirm` whose own check gives the first "yes" answers `expired`** (`otd-later-confirm-is-the-first-call`): the
  service makes the check "at the start of every ... `updates:handoff` call", a first "yes" "spends a live hand-off
  token", and "from it on" a `confirm` answers `expired`. The record's other words speak of a `confirm` "after a
  later 'yes'"; this case is the one where the "yes" comes inside the call itself.

- **The matrix reads the mark by the offer row's words, never by the import's `cleared` rule**: a `synced-folder` line
  and a `helper-blocked` line of another computer or boot do not hold the offer back (record 5.7: "by these words, not
  by `marksVersion`").
- **A `timeout` line with `updates/applying/` gone holds `ready` back** (`of-null-last-line-timeout`): `timeout` is a
  code outside `applied` and `cleared`, and no exception names it.
- **F-4's order is taken as the plain order of release versions** (1.10.0 above 1.9.0; 1.1.0 not above itself). No case
  rests on how a pre-release or build metadata orders: record 2.5 was outside the writer's list.

## `older-than-drive.json`'s `notice.params` (T7.9 sheet Q14, 2026-12-13): a recorded golden change

The orchestrator of P7 renamed the notice's parameters to the approved deck's `{version}` (the drive's version) and
`{runningVersion}` (the running app's), in `params` and in the `why` that quotes the record, which changed the same
day (_Was:_ `{n}`, the drive's version alone). As T7.5a rulings Q10: approved text is not changed to fit a golden.
No case changed. The two points below on a run that answers older than the drive are ruled in the record (T7.9
sheet Q9 (d), (f)), still with no case here. The file's sha256 line and this file's changed with it.

## `offers.json`'s `places` (S-9, 2026-12-13): a recorded golden change

The update walk's K2 found that under a drive policy with `allow_user_install: false` and `updates/applying/` there,
main offers `continue` but no import place showed "Continue the update": the policy's line stands in the import
button's place before `UPD-IN-PROGRESS` (record 3.7, the row "A refusal's notice"), and the button stood beside
`UPD-IN-PROGRESS` only. The owner ruled on 2026-12-13 ("Show Continue there"): the button stands beside whatever line
stands in the import button's place, the policy's line included, which still shows. The record's 5.7 row "Where the
offers show" changed the same day, in line with 8.1 ("Continue the update" is not gated) and 5.4 "Order before the
lock" (`continue` reads no key and no policy). Changed here: `places.why`, which quotes that row, and the `continue`
of the rows Settings > Updates, the unlock screen's sheet and the start-failure card (_Was:_ "beside the line
UPD-IN-PROGRESS stands in"). No case changed, and no row reads these words. The file's sha256 line and this file's
changed with it.

## Not pinned here

- A staged version with a pre-release or build part beside the running version.
- Whether the prepared update's card shows for a staged version that is not above the running one.
- What a junk argument of `updates:handoff` answers in a run that answers older than the drive (`none`, or the code:
  "Order before the lock" names the order for `restart` and `continue` only).
- The answer (`noted` or `ignored`) of `updates:notice` in a run that answers older than the drive: the record says it
  writes nothing.

## No open point

No case of this folder had to be left out for a gap in the record.
