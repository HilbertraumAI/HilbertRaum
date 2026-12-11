# How to read the confirmation cases (F-22)

Data only. The shared words (a case, the host, the drive, the placeholders, the expected end) are
`../handoff/schema.md`'s. This file adds what is new here. Every expected value comes from the record row the case's
`why` names (record 5.7, table B.8: "When an app confirms" to "R1 and `drive-release.json`", and under "PR-7b's offer
and notice values" the rows "`UPD-UPDATED`" and "The confirmation module"; 5.3 `unconfirmed.txt` and
`launch-count.txt`; 5.9 `Unconfirmed`; 8.6 `update_applied`).

## The file

`cases.json`: `bases` (the drive states of this folder) and `cases`. In every case the app that starts is version
`1.1.0` unless `host.running` says otherwise; `{os}` is the system it runs on. A case is one start of that app on the
drive: the start step, then the first window. The confirmation runs when the first window shows, after step (1)'s
removal has ended (record 5.7 "When an app confirms", "The confirmation module").

A `drive` with `from` takes its `base` from that file (`../handoff/bases.json`); without it, from this file's `bases`.
Placeholders added here: `{other.os}` and `{third.os}` are the two systems that are not this one;
`{other.artifact:<v>}` is another system's artifact name with that version.

## The expected end

- `confirms`: `true`: this start records a confirmation (the row "`unconfirmed.txt` names this app's version `V`");
  `false`: it records none.
- `newly`: `true`: this start made `updates/confirmed/<V>_<os>` newly.
- `log`, `after`, `status`: as in the shared schema. `status.updated` is the `updated` field of the next
  `updates:status` answer.
- `window`: the notice the start shows for the confirmation (`UPD-UPDATED`), or `null`.
- `audit`: the audit events the update service hands on, with their metadata, and when.

`notPinned` names what the record does not word and no case asserts. The one point the first writing left open is
ruled in the record and filled (`PROVENANCE.md`).
