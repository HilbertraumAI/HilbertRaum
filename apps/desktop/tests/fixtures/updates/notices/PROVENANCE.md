# The notices' golden cases (app-update wave, T7.0g; F-20, F-14's notice channel)

Written on 2026-12-11 by the wave's golden writer (Fable 5.2, task T7.0g), from the design record alone,
`docs/app-updates.md` at commit `2fc75dba`, and after a review of the cases at `a865d9a1` and `bc5bdf6c` (below),
**before any of PR-7b's code existed**. Every expected value is stated
from a row of the record, which the case's `why` names; none comes from code, a script, a probe or a test. What the
writer read, and what it did not, is `../handoff/PROVENANCE.md`'s list. The catalog keys are the approved ones of copy
deck part 2 (`T7.14/keys-en-de.json`, its keys and codes only); no text stands in these files but the two audit
messages, which the record words itself (8.6: fixed English, never translated). F-20 freezes here. Locked by
`../../golden-fixtures.sha256`.

## The files

| File | What it holds | Cases |
|---|---|---|
| `schema.md` | what is new here beside `../handoff/schema.md` | - |
| `codes.json` | table B.9's `last-result.txt` codes with the notice, key prefix, own buttons, rank, copy button and "offer again?" of each; the ranks; the notice channel's 21 codes; the codes that join the copy button's list; `UPD-UPDATED`; "Last update attempt"'s keys | a table |
| `outcome.json` | `status`'s `outcome` and `lastAttempt` for 37 readings of `last-result.txt` and `last-result.seen` | 37 |
| `channel.json` | `updates:notice`: the arguments that answer `ignored` (10), `shown` and its one line per code and process (15), `closed` and the bytes of `last-result.seen` (13), the audit event `update_rolled_back` (9) | 47 |
| `places.json` | one notice at a time: what each place may show, and 14 sets of standing notices with what each place shows | 14 |

The rows: record 5.8 table B.9 ("`last-result.txt` codes", "Reference codes"); 5.3 "`last-result.txt`",
"`last-result.seen`"; 5.1 G0; 5.7 "One notice at a time" and, under "PR-7b's offer and notice values",
"`updates:status`'s PR-7b fields" (`outcome`), "The outcome notices' buttons", "The unlock card", "The notice channel",
"When a shown notice is logged", "'Last update attempt'", "`UPD-UPDATED`", "The notices that carry 'Copy details for
support'"; 3.4, 3.5; 8.6 `update_rolled_back`.

## The pass at `a865d9a1` (after the review)

The review of the cases (`T7.0g/review.md`) and the orchestrator's rulings on it (`T7.0g/review-rulings.md`) led to one
ruling in the record (T7.0f fix round 6) that this folder holds: 5.7 "`updates:status`'s PR-7b fields": "a
`helper-blocked` line with no `os` or no `boot` field names no computer, so it gives no notice here". Three vectors of
`outcome.json` hold it (`out-helper-blocked-line-without-os-and-boot`, `-without-boot`, `-without-os`); "Last update
attempt" still shows such a line, by its own row. A fourth vector fills a gap the review named
(`out-helper-blocked-at-the-finish-cap-no-retry`: 5.7 "The outcome notices' buttons", `params.retry` is true only
when the offer is not null, and 5.7 `offer` is null at the cap). `schema.md`: an outcome vector's `drive` may be an
object. No other file of this folder changed.

## The pass at `bc5bdf6c`

The pass before reported that the record did not say whether `update_rolled_back` is written when the write of
`last-result.seen` fails. The record rules it in 8.6: "only a `closed` whose write of `last-result.seen` succeeds
counts, so a write that fails writes no event and a later close tries again". `channel.json` `audit` gained three
cases: `nt-audit-seen-write-fails-none`, `nt-audit-seen-write-fails-on-the-unlock-screen-none` (nothing is kept in
memory for a `closed` that does not count) and `nt-audit-later-close-tries-again` (the `closed` of a later start,
whose write succeeds, writes the event once).

## Readings that stand (the writer's, each from the record's words; a reviewer may ask for a ruling)

- **`UPD-FALLBACK-AGAIN` stands in for `UPD-FALLBACK` only**: a last line `blocked` shows `UPD-BLOCKED` whatever stands
  before it (table B.9 gives the "again" notice in the `fallback` row).
- **The "two or more" count is of the lines in the window, seen or not** (`out-fallback-again-first-line-seen`): the
  record counts "the `fallback` and `blocked` lines naming that version ... in the window G0 reads".
- **`closed` of an offer, a reminder or `UPD-UPDATED` that was reported `shown` answers `noted`** and writes nothing:
  the record gives `ignored` to "anything else" than a code reported `shown` (and, for an outcome, its line).
- **A second `shown` of one code names no answer here**: the record says it adds no line; the cases assert that.
- **A link at `updates/last-result.seen` is never written through** (`nt-closed-seen-is-a-link`): the file "is opened
  as `update.log` is", and a write that fails is ignored.
- **`UPD-SYNCED-FOLDER`'s notice uses the prefix `updates.drive.syncedFolder`** (table B.9's reference row), though its
  rank is an outcome's.

## Not pinned here

- Which outcome notices the unlock screen's sheet shows in its own slot (see `places.json` `notPinned`).
- Two `fallback` lines of one version with a `cleared` line between them.
- A second `closed` of the same outcome in the same process after a write that failed (whether it counts and tries
  the write again). The cases' later close is the next start's, where the notice shows again.
- The answer of `updates:notice` in a run that answers older than the drive (it writes nothing: `../offers/`).
- The `summary` texts (`../confirm/cases.json` holds the rule; the window picks the language).

## No open point

No case of this folder had to be left out for a gap in the record.
