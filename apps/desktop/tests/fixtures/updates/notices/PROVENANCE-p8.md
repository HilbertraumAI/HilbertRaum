# Provenance of P8's addendum: `codes-p8.json`, `outcome-p8.json`

An addendum to this folder (F-20 P8 adds; F-14 P8 adds): two new files; `codes.json`, `outcome.json`, `channel.json`,
`places.json` and their `PROVENANCE.md` stand unchanged. Written from the record alone by the wave's golden writer
(Opus 5.5, task T8.0g, Delta-140, 2026-12-18), before any of PR-8a's code existed: `docs/app-updates.md` on
`feat/updates-drive-content`, begun at `14f6a7eb`, first finished at `c57dbdcc` and settled at **`b41b1f61`**
(c57dbdcc and the orchestrator's 21 edits tagged "T8.0g STOP Sn" / "T8.0g Q1/Q3/Q4"). No code was read. The shared words are
`../handoff/schema.md`'s and `schema.md`'s (`outcome-p8.json` is in `outcome.json`'s form, its drives
`../go-back/bases.json`'s); the keys and codes are those of the record and of T8.C's deck's key list.

## The rows behind each file

| File | Record rows |
|---|---|
| `codes-p8.json` | 1.6 (the six codes; the five notices; 26); 5.8 table B.9 (the six rows and keys), "F-20 (P8 adds)"; 5.7 "One notice at a time" (P8), "The outcome notices' buttons" (P8: "Try again on this computer" on `UPD-GO-BACK-BLOCKED` only, never where "Go back" stands in the same place; no button on the other four), "The notice channel" (P8: 26 codes; `closed` of a go-back outcome writes `last-result.seen` as its forward twin's, of `UPD-APP-DAMAGED` nothing), "When a shown notice is logged" (P8: `drive.appDamaged` not null; the outcome), "'Last update attempt'" (P8), "The notices that carry \"Copy details for support\"" (P8: the six appended in order); 6.9 "The re-verification (2a)"; 6.10 "The refusals' texts" |
| `outcome-p8.json` | 5.8 "F-20 (P8 adds)" (the `mode=` field, the three writers, the folder test, `params.to`, `params.retry`, the forward reading), 5.7 `outcome`, `offer` and `lastAttempt` (P8 adds) |

## Readings this addendum takes

- The go-back outcomes and `UPD-APP-DAMAGED` carry the copy button: 5.7 "The notices that carry \"Copy details for
  support\"" names P8's six codes in the list that decides the button.
- `UPD-GO-BACK-BLOCKED`'s button is the key `updates.outcome.helperBlocked.retry` ("Try again on this computer"), the
  one key of that label in T8.C's key list.
- `p8o03`: a read of `updates/previous/` that fails gives `to` null and so `retry` false ("Go back" is not offered
  without that folder's test).

- Which `update.log` list the codes join (Q4, settled at `b41b1f61`, 1.6 and 5.8 tagged "T8.0g Q4"): the five that
  are notices join the code list of the `notice` event (`channelCodes`); `UPD-GO-BACK-NOT-DRIVE-APP` is a refusal's
  reference code only and joins no `update.log` list (a back call's `handoff-refused` line keeps `UPD-NOT-DRIVE-APP`).
  `codes-p8.json`'s `supportReferenceCodes.why` now says so; no value changed.

No open point of its own; the go-back refusals' points are `../go-back/PROVENANCE.md`'s (all resolved).

**Correction, 2026-12-19 (T7.5b's STOP 2, found again here; the orchestrator, from the record):** `outcome-p8.json`
`p8o09-timeout-back-to-unusable` held `to 1.0`, which is usable by record 5.3 (1 to 64 characters of `[0-9A-Za-z.+-]`,
a digit first, no `..`, no `.` at the end), so `to` would be `"1.0"`, not null. Its line is now `to 1.0.0.`, which ends
in a dot (the record's own example of an unusable value); `to` stays null in `outcome.params` and `offer`, and the
`NoVersion` keys stand. No other case changes.
