# Provenance: the owned-hash table and the reconcile (F-29)

Written from the record alone by the wave's golden writer (Opus 5.5, task T8.0g, Delta-140, 2026-12-18), before any of
PR-8a's code existed: the design record `docs/app-updates.md` on `feat/updates-drive-content`, begun at `14f6a7eb`,
first finished at `c57dbdcc` and settled at **`b41b1f61`** (c57dbdcc and the orchestrator's 21 edits tagged "T8.0g
STOP Sn" / "T8.0g Q1/Q3/Q4", which rule this folder's open point; `impl/p8/T8.0g/stop-rulings.md`). No code was read; no expected value was taken from any program's output. The hashes, the table's
bytes and the line orders were worked out with a scratch script from the texts held here.

## The rows behind each file

| File | Record rows |
|---|---|
| `world.json` | 6.2 "The bundled files" (the sources under `drive-content/`, `model-manifests/`, `apply/`, `owned-hashes.txt`); 6.3 "The table's format" (the two tables' bytes) |
| `table.json` | 6.3 "The table's format" (format, header, fields, order, the reader's three or four fields, 4 MiB, the first line, skipped lines, the record's example line `LICENSE<TAB>3972dc97...6986<TAB>0.1.31`), "The owned files" (which paths a line may name) |
| `owned-paths.json` | 6.3 "The owned files (drive paths)", "Two owned paths the reconcile never writes", "The rule, per path" (shipped and retired from the table only; `START_FILE_NAMES` never retired; no usable table), "App-owned chat manifests, all or nothing", "How it writes" (`<P>.tmp`) |
| `reconcile.json` | 6.3 "The rule, per path", "A file whose hash is unknown", "A retired manifest with model files on the drive", "App-owned chat manifests, all or nothing", "How it writes", "Start files", "What it logs"; 6.2 "The execute bit"; each case's `why` names its row |

The table is synthetic: its paths are the record's owned paths, its versions and bytes this folder's own. The manifests
carry ids `g29-*` that no bundle ships.

## Readings this folder takes (no second reading found)

- `written=` counts every file the reconcile wrote, added or replaced; `kept=` every path whose outcome by the rule is
  "kept" (another hash, a file over 16 MiB, a folder, a link, a junction, a retired path the table does not list at
  those bytes, a retired manifest that names a present model file), with no usable table every existing file at an
  owned path (its hash unknown, 6.3 "A file whose hash is unknown"); "nothing" (equal bytes, or no entry at a retired
  path) counts nowhere.
- A table line ending in CR does not match the grammar (the version field holds the CR) and is skipped (`t06`).

## Open points: none (S8 resolved)

- **S8, `O-chat-unchanged`: resolved** at `b41b1f61` (6.3 "What it logs", tagged "T8.0g STOP S8"): `skipped` the group
  kept whole, `unchanged` the group handled and none of its paths needed a write or a removal, `refreshed` the group
  handled and at least one of its paths written, removed or failed (reading (a)). The `open` entry is gone; the case
  `r15-chat-group-unchanged` was added, and `../hook/rerun.json` `rr04` now asserts `chat=unchanged`.

## Golden change

- **T8.0g round 3, 2026-12-18:** digit-only hashes made hex strings with a letter; YAML read them as numbers, so F-23
  rejected files the cases mean as valid (T8.1's STOP on `../overlay/` `d15`). In `world.json` the eight manifest
  texts (`chat-a-1.0.0`, `chat-a-1.1.0`, `chat-a-user`, `chat-b-1.1.0`, `chat-old-1.0.0`, `kept-1.0.0`, `kept-1.1.0`,
  `gone-1.0.0`) now hold a digit and `f`, 32 times, where they held one digit 64 times (equal hashes stay equal,
  different ones different). Their `sha256`, the two tables (`golden`, `renamed`) and the tables' `sha256` follow, and
  so do `table.json`'s `t01`, `t03`, `t04`, `t05`, `t07` and `t08` (the golden table's bytes and the lines read from
  them). Every case that builds on these texts, the tables or `world.json`'s bundle has new input bytes:
  `reconcile.json` `r01`-`r15`, and in `../hook/` and `../go-back/` every case that lays the bundle down or names a
  changed text (their own files are unchanged: they name texts, not bytes). No expected value changed meaning: the
  cases always meant these manifests valid. The 8 texts parse with the repo's `yaml` package (not the app's code) with
  every key F-23 reads as a string a string and every number a number. The junk lines of `t06` (`0000...`, `1111...`
  and the rest) are table lines, not YAML, each skipped for another reason, and stay as they were.
- **Wording, 2026-12-20 (T8.8a fix round 1, K2; reviews r1 run 3, r6 F2a):** `reconcile.json` `r12-execute-bit`'s
  `why` follows the record's 6.2 "The execute bit" as fix round 1 states it: the mode 0755 is given to the work file
  `<P>.tmp`, through its own open handle, before the rename (_Was:_ "after each write"). The `why` text alone changed;
  no expected value, input or case changed. `r13-chmod-fails`' faults still name P, and the reconcile test maps them to
  the mode change of P's work file.

## Not covered

A parent of an owned path that is not a real folder (6.3 "How it writes"), a folder at `<P>.tmp`, a source that is a
link, a retired start-file name, and `bundled` null (the reconcile removes nothing): the record gives their outcome but
not how each counts in the `reconciled` line, so no case asserts them.
