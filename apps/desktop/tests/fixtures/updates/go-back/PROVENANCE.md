# Provenance: "Go back" (T7.5b: F-6, F-13, F-14, F-19, F-20 P8 adds)

Written from the record alone by the wave's golden writer (Opus 5.5, task T8.0g, Delta-140, 2026-12-18), before any
of PR-8a's code existed: `docs/app-updates.md` on `feat/updates-drive-content`, begun at `14f6a7eb`, first finished at
`c57dbdcc` and settled at **`b41b1f61`** (c57dbdcc and the orchestrator's 21 edits tagged "T8.0g STOP Sn" / "T8.0g
Q1/Q3/Q4", which rule this folder's STOP points; `impl/p8/T8.0g/stop-rulings.md`). Of c57dbdcc's four changed lines
two are rows here: 2747 ("Where the offers show": a "Go back"
folder's line in the import button's place is `updates.goBack.inProgress.*` under `UPD-IN-PROGRESS`, its button
"Continue going back" carries no code) and 3883 ("The channel": a press on "Continue going back" shows the same press
texts, its cap of three `updates.goBack.blocked.*`, a refusal the lead line). No code was read. The drive builds on
`../hook/bases.json`'s `done-p8`; the record's bytes before and after (`bases.json`) were serialized with a scratch
script as `../../readers/f13-drive-release/expected-record.json` is (two spaces, one LF at the end).

## The rows behind each file

| File | Record rows |
|---|---|
| `bases.json` | 6.10 "When it is offered", "`handoff.txt`", "The scripts"; 8.5 "When \"Go back\" writes, and what" |
| `offered.json` | 6.10 "Where, at P8" (O-4), "When it is offered" (O-4; G-13); 11 U7 (any system's confirmation); 6.9 "How long it may take" (hidden until (2b)) |
| `answers.json` | 6.10 "The channel" (the press texts; c57dbdcc), "Its answers before the lock" (O-3), "The refusals' texts"; 8.5 "When \"Go back\" writes" (the record check); 5.4 "The hand-off's update.log events" (the refusal lines, what writes nothing) |
| `handoff-file.json` | 6.10 "`handoff.txt`", "The scripts"; 5.3 (Continue keeps `mode` and `to`); 5.4 "`applying/` write order" |
| `restore.json` | 6.10 "The order", "Who puts it back, and how" (G-1), "What it logs"; 8.5 "When \"Go back\" writes, and what", "How both write", "What it logs" |
| `after-lock.json` | 5.4 "After a failed spawn" (P8 adds), "Start acknowledgement", the `finish-<n>` cap (b); 5.8 "F-20 (P8 adds)"; 6.10 "After a \"Go back\" that did not move the apps" (O-7); 6.10 "The channel" (c57dbdcc: "Continue going back"'s cap) |

## STOP points: all resolved at `b41b1f61`

- **S1: resolved** (6.10 "The channel", tagged "T8.0g STOP S1"): `update.log`'s own lines before the lock are
  `handoff-refused`, `handoff-aborted` and, for a refusal by the failed-hand-off count (5.4 (d)),
  `handoff-failed class=finish-cap` (reading (a)). `answers.json` `ga08` asserts
  `handoff-failed version=1.1.0 class=finish-cap code=UPD-HELPER-BLOCKED`; nothing is appended to `last-result.txt`.
- **S2: resolved** (6.10 "What it logs" and "Its answers before the lock", tagged "T8.0g STOP S2"): a `back` call's
  hand-off lines name the running version, before and after the lock (the app's own, not data-fed); the record check
  logs `reason=cant-read` with the reader's error code as `err` (no `syscall`) for an `unreadable` record, and
  `reason=cant-write` with no `err` and no `syscall` for a `config/` that is not a real folder or a folder at
  `config/drive-release.json.tmp` (reading (a) for both). `version=<S2>` is now `version=1.1.0` (`ga05`, `ga07`,
  `ga09`, `ga14`, `ga15`, `ga20`); `ga10` to `ga12` carry their lines; `answers.json`'s `versionField` note is gone and
  `restore.json`'s contract names the running version.
- **S3: resolved** (8.5 "What it logs", tagged "T8.0g STOP S3"): `err=<E> syscall=<C>` on a failed call; `restore.json`
  `gr13` asserts `err=EPERM`.
- **S7: resolved** (6.10 "Its answers before the lock", tagged "T8.0g STOP S7"): "none when the offer's conditions no
  longer hold ..., except \"no entry at `updates/applying`\", which keeps its own step below" (reading (b)).
  `answers.json` `ga06` is refused `UPD-IN-PROGRESS`, logs `handoff-refused version=1.1.0 reason=in-progress
  code=UPD-IN-PROGRESS`, and shows the lead line above `UPD-IN-PROGRESS`'s approved message in its go-back form
  (`updates.goBack.inProgress.*`, 5.7 "Where the offers show").
- **S13: resolved** (6.10 "Who puts it back, and how", tagged "T8.0g STOP S13"): such a kept path, and one whose file
  is no longer ours, counts in `kept=`; one with no entry counts nowhere (reading (a)). `restore.json` `gr05` asserts
  `kept: 1` (`model-manifests/chat/g29-b.yaml`).

## Readings this folder takes

- `restored=` counts every saved file put back, written where there was no entry or replaced where the file was ours.
- The `helper-blocked` lines' `<v>` is the running version (5.4 "After a failed spawn" (P8 adds): "`<v>` the running
  version, `handoff.txt`'s version"); "Continue going back"'s cap line names `handoff.txt`'s version, as P7's
  `continue` does.
- `gr07`: with a `saved.txt` of another version nothing under `content/` is read; whether a line is logged is not
  asserted (routed to T7.5b with the default "no line", as 8.5's "logs a line only when it writes or fails";
  `stop-rulings.md`, "Other open marks").

**Note, 2026-12-19 (T7.5b's STOP 1; the orchestrator):** `offered.json`'s `offered` and `version` are read from
`updates:status`'s `drive.goBack`, a field the record now names (5.7 `drive`, 1.6 F-14 P8 adds); no case changes.

**Correction, 2026-12-19 (T7.5b's STOP 3; the orchestrator, from the record):** `after-lock.json`
`gb03-continue-going-back-at-the-cap` built `finish-1` to `finish-3` of this computer and boot with a dead pid and no
`started`, a folder the start step removes as `stuck` (record 5.4 "A3" (b)), so the call would find no folder and
answer `none`. It had no `atStart`, which `../handoff/schema.md` requires for such a case. It now carries
`../handoff/cap.json` `cap-b-boot-300-is-this-boot`'s `atStart` (`folder` `left`, `reason` `in-progress`, `finish-3`
put in place after the start step) and its `given`; every expected value stands. No other case changes.
