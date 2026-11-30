# The fixture apply scripts (app-update wave, T5.4; until P7)

Written on 2026-11-29 by the implementer of T5.4 (Opus 5.5) from the record `docs/app-updates.md` §5.5 ("Name tables",
"cmd rules") and §2.4 (the members' row: the `install_as` values make-payload writes), by a writer script kept with the
wave's working papers (`impl/p5/T5.4/write-fixtures.mjs`), which states every byte. They stand in for P7's apply scripts
(`launchers/apply/`) until P7 lands; then `--apply` names that folder and these files go. Locked by
`../../golden-fixtures.sha256`.

| File | What it is | Source of its bytes |
|---|---|---|
| `apply.cmd` | a stand-in for P7's `launchers/apply/apply.cmd`: it does nothing and exits 0. ASCII only, CR LF. Its first comment says that it is a fixture P7 replaces; three `rem hilbertraum-name-table: <member>=<install_as>` lines carry the payload's whole `install_as` map (record §5.5 "Name tables") | the writer script (518 bytes, sha256 `a8e3aaa6dc2f69cbae1a4c57e872d698ddf42459f80d37f2be4544226a6463fd`) |
| `apply.sh` | a stand-in for P7's `launchers/apply/apply.sh`: it does nothing and exits 0. ASCII only, LF. Its first comment says that it is a fixture P7 replaces; three `# hilbertraum-name-table: <member>=<install_as>` lines carry the same map | the writer script (496 bytes, sha256 `1ef6433fe7cca9452292a13668aa9b122468708b121ce96405814353e394a542`) |

The map is record §2.4's: `read-me-first.txt` = `READ ME FIRST.txt`, `start-hilbertraum.cmd` = `Start HilbertRaum.cmd`,
`start-hilbertraum.command` = `Start HilbertRaum.command` (`start-hilbertraum.sh` has none: its root name is a member name).
A change of the start files' names or of the members with an `install_as` changes these lines; check-draft refuses a
release whose apply scripts' table differs from its payload's `install_as` values.

## Who reads these files

`tests/integration/release-tooling-builder.test.ts` (T5.4's rows: the name table as check-draft's `nameTableOf` reads it, the bytes'
form, the exit code, and a dry run's chain make-payload → a test signature → build-hrupdate → release 1's reader); T5.5's
payload job and T5.8's dry run pass this folder as `--apply` until P7.
