# Provenance of P8's addendum: `vectors-p8.json`

An addendum to this folder (F-11, P8's events): one new file; `vectors.json`, `vectors-import.json`,
`vectors-unlock.json`, `vectors-handoff.json` and their `PROVENANCE.md` stand unchanged. Written from the record alone
by the wave's golden writer (Opus 5.5, task T8.0g, Delta-140, 2026-12-18), before PR-8a registered any event:
`docs/app-updates.md` on `feat/updates-drive-content`, begun at `14f6a7eb`, first finished at `c57dbdcc` (that commit
changed no row used here) and settled at **`b41b1f61`** (c57dbdcc and the orchestrator's 21 edits tagged "T8.0g STOP
Sn" / "T8.0g Q1/Q3/Q4", among them 1.6 (S4, Q4), 6.3 (S8), 6.9 and 8.5 "What it logs" (S3, S12);
`impl/p8/T8.0g/stop-rulings.md`). No code was read. The frame (`r1-app <os> <event> k=v ... t=...`, at most 256 bytes with its
LF), the time and the token rules are `vectors.json`'s; the emit form is `vectors-handoff.json`'s.

## The rows behind it

| Event | Record rows |
|---|---|
| `reverified` | 1.6; 6.9 "The re-verification (2a)", "What it logs" |
| `content-saved` | 1.6; 6.9 "The save (2b)", "What it logs" |
| `reconciled` | 1.6; 6.3 "What it logs" (`chat=<refreshed or skipped or unchanged>`) |
| `release-written` | 1.6; 8.5 "What it logs" (`by=<hook or go-back>`, `result=<written or not-written>`, `replaced=damaged`, the reason list) |
| `cache-pruned` | 1.6; 6.9 "What it logs" (macOS only) |
| `go-back` | 1.6; 6.10 "What it logs" (`version=<running> to=<t>`, at the confirm) |
| `content-restored` | 1.6; 6.10 "Who puts it back", "What it logs" (version is the target) |
| `notice` | PR-7b's event; 1.6 and 5.7 "The notice channel" (P8): five codes join, 26; 1.6 and 5.8 (Q4): this is the `update.log` list they join |
| `handoff-refused` | PR-7b's event; 6.10: its code list is unchanged; a back call's line carries `UPD-NOT-DRIVE-APP`; 1.6 (Q4): `UPD-GO-BACK-NOT-DRIVE-APP` joins no `update.log` list |

`engines-pruned` and `drive-definitions` are PR-8b's (6.6, 6.5) and stand in no vector here. Every line is content-free
(6.9 "What it logs": counts, versions and closed words only; 6.3: skips by count only).

## Readings this addendum takes

- Keys in the order the record writes them in each row; the optional keys (`replaced`, `reason`, the failed call's
  two) after the four `release-written` always carries.
- A version the line names is rule V; a value the record lists is a closed list; `none` stands for an omitted
  `app_version` or an absent `highest_version_seen` (8.5).
- The longest lines are built with every field at its cap and stay at or under 256 bytes (the longest, `p25`, 236).

## Open points: none (S3, S4 resolved; S8 and S12 settled here too)

- **S3: resolved** (6.9 and 8.5 "What it logs", tagged "T8.0g STOP S3"): the failed call's error code is `err=<E>`, as
  in every earlier event (reading (b)). The `open` entry is gone: the `s3err-1..3` lines are now the emit vectors
  `p23`, `p24` and `p25`, the `s3code-*` lines are dropped, and the `content-saved` and `release-written` rules name
  the key `err`.
- **S4: resolved** (1.6, tagged "T8.0g STOP S4"): every count `<n>` in P8's lines is token rule I (`[0-9]{1,6}`), as
  the import's counts are (reading (a)); the rules now read "I (record 1.6)" and the file's `counts` says so.
- **S8** (6.3, "T8.0g STOP S8"): `p9`'s `chat=unchanged` is the group handled with nothing needed
  (`../../updates/owned-hashes/reconcile.json` `r15`).
- **S12** (6.9, "T8.0g STOP S12"): `reverified`'s `starts` rule reads "the start files found (an entry at the name)".
