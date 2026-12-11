# The start confirmation's golden cases (app-update wave, T7.0g; F-22)

Written on 2026-12-11 by the wave's golden writer (Fable 5.2, task T7.0g), from the design record alone,
`docs/app-updates.md` at commit `2fc75dba` and then, in a second pass on the same day, at `112b892d`, the commit that
rules the one point the first writing had left open (below), **before any of PR-7b's code existed**. Every expected
value is stated from a row of the record, which the case's `why` names; none comes from code, a script, a probe or a
test. What the writer read, and what it did not, is `../handoff/PROVENANCE.md`'s list. F-22 freezes here, and the
confirmation also ships in release 1. Locked by `../../golden-fixtures.sha256`.

## The files

| File | What it holds | Cases |
|---|---|---|
| `schema.md` | what is new here beside `../handoff/schema.md` | - |
| `cases.json` | `bases` (two drive states); 33 starts: a confirmation and when `unconfirmed.txt` goes (11), `applying/` there or just removed (6), no trigger, stale and not stale (8), damaged and a failing read (5), a write that fails, before the window, a later start (3); `UPD-UPDATED`'s `summary` (6); the audit event `update_applied` (4) | 43 |

The rows: record 5.7 table B.8 ("When an app confirms", "`applying/` exists", "`unconfirmed.txt` names this app's
version `V`", "`unconfirmed.txt` is stale", "Which systems 'have a root artifact'", "A write that fails", "R1 and
`drive-release.json`"); under "PR-7b's offer and notice values": "`UPD-UPDATED`", "The confirmation module"; 5.2
(`unconfirmed.txt`, `confirmed/<v>_<os>`, `launch-count.txt`, `launch-count-<anything>.txt`); 5.3 "`unconfirmed.txt`",
"`launch-count.txt`"; 5.9 `Unconfirmed` (the app's reading, which the confirmation's reader shares); the events row of
5.4 (`confirmed`, `unconfirmed-stale`); 5.4 "Step (1)'s place" (the confirmation waits for the removal); 8.6
`update_applied`.

## The point the first writing left open, as the record rules it at `112b892d`

The first writing held one open point: whether `confirmed version=V` is logged by a start that finds
`confirmed/V_<os>` already there. The record now says (5.7 "`unconfirmed.txt` names this app's version `V`"): "when
this start created `confirmed/V_<os>` newly, show `UPD-UPDATED` once and log `confirmed version=V`; a start that finds
`confirmed/V_<os>` already there logs no `confirmed` line". So `cf-already-confirmed-here` holds an empty `log`, and so
does `cf-write-fails` (a start whose write failed made nothing newly). No `open` list is left.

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

## Not pinned here

- A folder or a link at `updates/unconfirmed.txt` (the reader's answer "not a file").
- Whether the stale rule's deletion also takes `updates/launch-count-*.txt` (the row names `launch-count.txt` alone).
- Which line a start that confirms on a drive that cannot be written leaves (its `update.log` line cannot land).
