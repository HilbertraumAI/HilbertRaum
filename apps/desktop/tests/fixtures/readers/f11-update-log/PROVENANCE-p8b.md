# Provenance of PR-8b's addendum: `vectors-p8b.json`

An addendum to this folder (F-11, PR-8b's events): one new file. `vectors.json`, `vectors-import.json`,
`vectors-unlock.json`, `vectors-handoff.json`, `vectors-p8.json` and their provenance files stand unchanged. Written
from the record alone by the wave's golden writer (Opus 5.5, task T8.0h, 2026-12-20), before PR-8b registered any
event: `docs/app-updates.md` at **`d2d2241b`** on `feat/updates-engines`. No code was read. The frame (`r1-app <os>
<event> k=v ... t=...`, at most 256 bytes with its LF), the time and the token rules are `vectors.json`'s. The emit
form is `vectors-handoff.json`'s, as `vectors-p8.json` uses it.

## The rows behind it

| Event | Record rows |
|---|---|
| `engines-pruned` | 1.6 (P8's new events; every count is rule I); 6.6 "The prune", "Its line": `engines-pruned removed=<n> failed=<n>`, only when it removed or failed something |
| `drive-definitions` | 1.6; 6.5 "The yaml and the notices (T8.4, B3)": one line `drive-definitions written=<n> kept=<n> failed=<n>` |

These are the only `update.log` lines the record names for PR-8b: 1.6 lists P8's nine new events, and
`vectors-p8.json` holds the seven that are PR-8a's. Neither event has a closed list: both carry counts only.

## Readings

- Keys in the order the record writes them.
- A count that fails rule I is dropped as a field, and the line is still written (record 1.6, as `vectors-p8.json`
  `counts` says). See q4 and q10.
- Lines are given for `win32` unless a vector names `platform` (q5 `darwin`, q11 `linux`).

## STOPs: none

Locked by `../../golden-fixtures.sha256`.
