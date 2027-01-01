# W-68 golden: release 1's SQLite, the floor of the schema texts (app-update wave, P11b T11.7)

Hand-written on 2026-12-21 at commit `5d8af406`, before the rows that read it (tests first), from W-68 and W-39
(plan section 2; the P11b entry decision B-5), the record's section 7.6 ("release 1's SQLite version is in the startup
line", `sqlite=` from `process.versions.sqlite`; "that version in the frozen register at the Kit tag") and section 7.7
(the schema duties), and the measurement `main/services/db.ts` records for the Electron this commit builds with:
"On 43.10.1 (DEP-9, 2026-12-20): Node 24.24.0, SQLite 3.54.1" (`electron-builder.yml`: `electronVersion: 43.10.1`).
No walk of a packaged build at this Electron had run when the file was written, so `candidate.sqlite` is DEP-9's
reading of the real binary, not a startup line.

Changed on 2026-12-31 for the move to Electron 45.8.3 (wave DEP-11, owner decision C75): `candidate.electron` names
45.8.3. `candidate.sqlite` stays 3.54.1, read off the 45.8.3 binary (the same SQLite source id as in 43.10.1).

One file, `floor.json`:
- `candidate`: the release-1 candidate's Electron (`electron`) and the SQLite inside it (`sqlite`), while release 1 is
  not tagged. An Electron bump changes `electron`, and `sqlite` with it when its Node brings another SQLite: read it
  off the new binary.
- `release1`: `null` until the release-1 tag. Then T11.14 writes `{ "sqlite": …, "electron": … }` from release 1's
  own packaged binary (its startup line's `sqlite=`), the value the frozen register holds, and the floor is that one
  for ever.

Read by `tests/integration/sqlite-schema-floor.test.ts` (W2: `candidate.electron` is the Electron the build uses; the
leg's SQLite is not above the floor, `release1` when set, else `candidate`; a leg above it skips with its version
named, P11b ruling OQ-3). Locked by `../../golden-fixtures.sha256`.
