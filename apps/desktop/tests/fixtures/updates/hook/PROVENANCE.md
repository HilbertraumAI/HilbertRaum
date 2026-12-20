# Provenance: the post-update hook (F-22 P8 adds, F-13 P8 adds)

Written from the record alone by the wave's golden writer (Opus 5.5, task T8.0g, Delta-140, 2026-12-18), before any
of PR-8a's code existed: `docs/app-updates.md` on `feat/updates-drive-content`, begun at `14f6a7eb`, first finished at
`c57dbdcc` (whose four changed lines touch no row this folder rests on) and settled at **`b41b1f61`** (c57dbdcc and the
orchestrator's 21 edits tagged "T8.0g STOP Sn" / "T8.0g Q1/Q3/Q4", which rule this folder's open points and Q1;
`impl/p8/T8.0g/stop-rulings.md`). No code was read. The drive builds on
`../confirm/cases.json`'s base `updated` and `../owned-hashes/world.json`; the counts of the lines were worked out by
hand from those files and checked with a scratch script.

## The rows behind each file

| File | Record rows |
|---|---|
| `bases.json` | 6.9 "The trigger", "The per-drive part"; 6.10 "The previous content set: folder and contents"; 8.5 "What the hook writes" |
| `trigger.json` | 6.9 "The trigger" (confirmStart, no `updates/applying`, `updates/confirmed/<running>_<system>` by `lstat` under a real folder, this start or an earlier one; a dev build never), "The per-drive part, and when it is done"; 6.2 and 6.3 (a copied app gets no reconcile); 8.5 "When the hook writes" (CF-32) |
| `order.json` | 6.9 "The order", "How long it may take, and what the user sees", "The re-verification (2a)", "What it logs", "`updates/after-update.txt`"; 6.10 "Who saves it, and when", "The previous content set"; 6.3 (the reconcile); 8.5 "What the hook writes", "What it logs" |
| `reverify.json` | 6.9 "The re-verification (2a)", "What it logs"; 5.7 `appDamaged`, "One notice at a time" (P8), "The outcome notices' buttons" (P8), "The notice channel" and "When a shown notice is logged" (P8), "The notices that carry \"Copy details for support\"" (P8); table B.9 `UPD-APP-DAMAGED` |
| `rerun.json` | 6.9 "A run after a kill", "The per-drive part"; 6.10 "Who saves it, and when" |
| `content-save.json` | 6.10 "The previous content set: folder and contents", "Who saves it, and when" |

## Open points: the STOP points are resolved at `b41b1f61`

- **S3: resolved** (6.9 "What it logs", tagged "T8.0g STOP S3"): a failed save logs `err=<E> syscall=<C>`, the error
  code's key as in every earlier event (`code=` stays an `UPD-*` reference). `order.json` `or05` asserts `err=EIO`.
- **S5: resolved** (`../after-update/PROVENANCE.md`): `after-update.txt` is its lines each ended by LF; `eolOpen` is
  now `eol: "lf"` (`order.json` `or01`, `or02`, `or05`; `rerun.json` `rr02`; `content-save.json` `cs02`).
- **S8: resolved** (`../owned-hashes/PROVENANCE.md`): `rerun.json` `rr04` asserts `chat=unchanged`.
- **S11: resolved** (6.10 "The previous content set", tagged "T8.0g STOP S11"): `added.txt` holds the paths in
  code-unit order, each ended by LF; `linesAnyOrder` with `bytesOpen` is now `lines` with `eol: "lf"` (`order.json`
  `or01`, `or02`; `rerun.json` `rr02`; `content-save.json` `cs02`; and `bases.json` `done-p8`'s `added.txt`, given in
  that form so the base holds what the hook writes).
- **S12: resolved** (6.9 "What it logs", tagged "T8.0g STOP S12"): `starts` counts the start files of those systems at
  whose name `lstat` found an entry, of any kind (reading (b)); with no check all three counts are 0. The `open` entry
  is gone; `reverify.json` `rv10` (this system's start file absent: `apps=3 starts=2 damaged=0`) added.
- Still open, routed to T8.3 (not a STOP; `stop-rulings.md`, "Other open marks"): the counts of a failed save
  (`or05`'s `saved=<n> added=<n>` and its `open`); the orchestrator's default is the counts a successful save would
  log, so that `result=` alone tells the end.

## Not asserted

The counts of a failed save's `content-saved` line (above), the line (if any) a skipped (2b) writes, the words that log
a `previous/` or `content/` that is not a real folder (routed to T8.3 with the defaults: no `content-saved` line for a
skip; `result=failed` with no `err` for a folder that is not real), and the `cache-pruned` line (the macOS cache prune,
T8.6, is no case here; its F-11 line is in `../../readers/f11-update-log/vectors-p8.json`).

## Scope: P7's `confirm/` runs without the hook (T8.0g Q1)

Record 6.9 "The trigger" (tagged "T8.0g Q1"): "The hook is a dependency the composition root passes to the update
service; P7's golden `confirm/` (10.9) states the confirmation alone, run on a service built without it, so its cases
(`rest` unchanged, `config/drive-release.json` absent) stand, and the hook's writes after the same confirmation are P8's
golden `hook/`, on `confirm/`'s base `updated`." Table B.8's row "R1 and `drive-release.json`" was aligned with 8.5 and
6.9 in the same commit. By the drafter's count, 30 of `../confirm/cases.json`'s 88 cases are confirming starts of the
drive's app that end with this system's marker present, and 26 of those assert `rest: "unchanged"`
(`cf-first-system-confirms` among them); all stand as written, and no byte of `../confirm/` changes. T8.3 keeps the P7
harnesses (`updates-confirm`, `updates-notice`, `updates-service`) building the service with no hook, and adds one row
that runs `confirm/`'s base `updated` with the hook passed and meets `order.json` `or01`.

**Correction, 2026-12-19 (T8.3's STOP; the orchestrator, from the record):** `trigger.json` `tr06-applying-present`
held only `updates/applying/handoff.txt`, which the start step (1) removes (record 5.4 "A finished or dead
`applying/`", reason `no-script`) before `confirm()` runs, so the folder no longer stood when the hook was judged and the
case could not hold. Its `updates/applying/` is now an update in progress that step (1) leaves (the scripts,
`started`, `journal.txt`, `step-saved`, as `../confirm/cases.json` `cf-applying-exists-version-at-the-root`), so "no
entry stands at `updates/applying`" (6.9 "The trigger") is what keeps the hook from running. No other case changes.

**Correction, 2026-12-20 (T8.8a fix round 1, K14; review r4 n1; FR-code):** `order.json` `or05-save-fails` asserted
`saved=<n> added=<n>` with an `open` mark ("the counts of a failed save"). The record now states them (fix round 1,
D-R): a failed save logs the counts of the plan, the paths it was to save and to add, counted before any write, as a
successful save does, so that `result=` alone tells the end (the orchestrator's default above). On `updated-p8` the
plan is `or01`'s: `saved=5 added=3`. The line is now
`r1-app {os} content-saved version=1.1.0 saved=5 added=3 facts=written result=failed` and the `open` mark is gone;
the "Still open" and "Not asserted" mentions of those counts above are superseded. No other case changes.
