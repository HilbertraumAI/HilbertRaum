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

**Added, 2026-12-20 (T8.8a fix round 1, K10; owner answer C22; FR-code, Opus 5.5, from the rule alone, before the
code):** `offered.json` `go17-failed-start-marker-present` and `go18-failed-start-no-marker`. The rule (C22, record
6.10 "When it is offered" as fix round 1 words it): on a failed start (the start-failure card; no hook runs in that
process) "Go back" is offered when an entry `updates/confirmed/<running>_<s>` exists for any system `<s>`, every other
condition unchanged; the "hook passed (2b) or the per-drive part done" condition applies to a start that runs the
hook. `go17`: the marker stands, the per-drive part is not done (no `config/drive-release.json`) -> offered, 1.0.0.
`go18`: no marker of 1.1.0 on any system (the update's first start failed before any system confirmed it) -> hidden.
Their `given` names the failed start; the harness maps it to a hook that never ran and tells the service the start
failed. No other case changes.

**Correction, 2026-12-20 (T8.8a fix round 1, K13; `ci-p8-1.md`; FR-code):** `answers.json` `ga03-older-than-drive`
adds only a Windows root app (`HilbertRaum-1.2.0-portable.exe`), which is "a root artifact of this system" (record
5.7 "Older than the drive", `:2739`) only on Windows; on macOS and Linux the running app is not older than the drive
and the case cannot hold. It now carries `"host": { "os": "win32" }`. Its expected values stand.

**Added and corrected, 2026-12-22 (P13 R3; owner answer C53; Opus 5.6, after the code):** C53: "Go back" follows the
same rule as an update: refused on a managed drive and with an invalid policy value, allowed with a missing or damaged
policy file. `answers.json` gains `ga21-policy-file-missing-or-damaged` (a `config/policy.json` cut off in the middle ->
`confirm`, 1.0.0, no line; the missing file is `ready` itself, which holds none, as in `ga17`), and `ga15`'s `why` no
longer says that a drive whose policy file cannot be read may not go back; its expected values stand. The app behaved
so before C53 and is unchanged, and its policy reader and hand-off were read before this case was written, so the case
is not independent of the code; its values are stated from C53 and record 6.10 "Its answers before the lock" as
corrected that day. No other case changes.
