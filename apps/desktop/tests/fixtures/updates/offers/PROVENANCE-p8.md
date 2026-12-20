# Provenance of P8's addendum: `offers-p8.json`

An addendum to this folder (F-19 P8 adds): one new file; `offers.json`, `older-than-drive.json` and their
`PROVENANCE.md` stand unchanged (with P8 their `continue` offers carry `mode` `forward` and `to` null, which they do not
assert). Written from the record alone by the wave's golden writer (Opus 5.5, task T8.0g, Delta-140, 2026-12-18),
before any of PR-8a's code existed: `docs/app-updates.md` on `feat/updates-drive-content`, begun at `14f6a7eb`, first
finished at `c57dbdcc`, whose lines 2747 ("Where the offers show": the "Go back" folder's line and button) and 3883
("The channel": a press on "Continue going back") are rows here, and settled at **`b41b1f61`** (c57dbdcc and the
orchestrator's 21 edits tagged "T8.0g STOP Sn" / "T8.0g Q1/Q3/Q4"; none changes a row used here). No code was read.
The form is `offers.json`'s `matrix`; the drives are `../go-back/bases.json`'s and `../handoff/bases.json`'s.

## The rows behind it

5.7 `offer` (P8 adds: `mode` and `to` from `applying/handoff.txt`'s `mode` and `to` lines as the apply reads them),
"Where the offers show (R-4, R-5)" (c57dbdcc: `updates.goBack.inProgress.*` under `UPD-IN-PROGRESS`, "Continue going
back" `updates.goBack.continue.*`, its offer and dialog with no code), 6.10 "The channel" (c57dbdcc: the press texts, the
cap, the lead line); T8.C's key list for the `NoVersion` forms.

No open point.

**Correction, 2026-12-19 (T7.5b's STOP 2; the orchestrator, from the record):** `offers-p8.json`
`p8of02-back-folder-to-unusable` held `to 1.0`, which is usable by record 5.3 (1 to 64 characters of `[0-9A-Za-z.+-]`,
a digit first, no `..`, no `.` at the end), so 5.7's `to` would be `"1.0"`, not null. Its line is now `to 1.0.0.`,
which ends in a dot (the record's own example of an unusable value); `to` stays null and the `NoVersion` keys stand.
No other case changes.
