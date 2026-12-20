# Provenance: the "After the update" facts and card (F-32)

Written from the record alone by the wave's golden writer (Opus 5.5, task T8.0g, Delta-140, 2026-12-18), before any
of PR-8a's code existed: `docs/app-updates.md` on `feat/updates-drive-content`, begun at `14f6a7eb`, first finished at
`c57dbdcc` and settled at **`b41b1f61`** (c57dbdcc and the orchestrator's 21 edits tagged "T8.0g STOP Sn" / "T8.0g
Q1/Q3/Q4", which rule this folder's open points S5, S9 and S10; `impl/p8/T8.0g/stop-rulings.md`). Of c57dbdcc's four
changed lines one is a row here: 3824 ("The \"After the update\" card": the engine part (2) has no heading of its own;
PR-8a leaves part (2) empty, so no case changes). No code was read. The
manifests are synthetic (`g32-*` ids) in the shape of `../../readers/f23-manifests/single/a01-base.yaml`.

## The rows behind each file

| File | Record rows |
|---|---|
| `world.json` | 6.4 "What counts as a new model", "The part" (`{size}`); 6.9 "W-32's lines", "`updates/after-update.txt`" (the repointed cap) |
| `facts.json` | 6.4 "What counts as a new model" (usable, not in the mirror's walk before the reconcile, a download block for the main file, no `download.withdrawn`, not installed; a missing mirror lists nothing); 6.9 "W-32's lines" (repointed, withdrawn, shadowed, and their size), "`updates/after-update.txt`" (written at every (2b), also with no fact line; the line order) |
| `facts-file.json` | 6.9 "`updates/after-update.txt`, the card's facts" (the grammar, 65,536 bytes, skipped lines, the repointed cap, the first line) |
| `channel.json` | 6.9 "The \"After the update\" card" ("Its data": `models:afterUpdate`, the answer's shape, names and sizes, installed facts left out, `models:afterUpdateChanged`) |
| `card.json` | 6.4 "The part", "When it shows, and how long", "Where its state is kept", "What clears it"; 6.9 "The \"After the update\" card", "W-32's lines"; 5.7 "One notice at a time" (P8: Home's slot never chooses `UPD-UPDATED`); owner 2026-12-18 O-1, O-2 |

The texts' keys are those T8.C's deck and the record name (`updates.after.*`, `updates.outcome.updated.*`,
`updates.staged.summaryTitle`, `app.noticeGoToModels`, `common.dismiss`, `models.downloads.*`); no text is held.

## Open points: none (S5, S9 and S10 resolved at `b41b1f61`)

- **S5: resolved** (6.9 "`updates/after-update.txt`", three edits tagged "T8.0g STOP S5"). (1) "ASCII, LF line ends,
  one LF at the end (the reader also takes a last line with no LF)": `facts.json`'s cases now carry `eol: "lf"`;
  `facts-file.json` `f10` reads a last line with no LF. (2) The reader skips "a line whose `<id>` is not in the
  bundle's id set": `f08`. (3) `<bytes>` is written without leading zeros, `0` when the sum is 0 (shown as
  `redownloadNoSize`), and the reader reads leading zeros as the same number: `f09` (`0` and `0400`, taken as 0 and
  400). `../hook/` asserts the file's bytes with `eol: "lf"` too.
- **S9: resolved** (6.9 "The \"After the update\" card", tagged "T8.0g STOP S9"): a `shadowed` change's `name` is its
  id, the one name its line shows; no user file is read at the call (the third reading, (c)). The `open` entry is gone;
  `channel.json` `ch05` added; `card.json` unchanged (its shadowed entry already carried `name: "g32-own"`).
- **S10: resolved** (6.9 "`updates/after-update.txt`", tagged "T8.0g STOP S10"): a file of another version or over
  65,536 bytes makes `models:afterUpdate` answer `null` (reading (a); so an x stores no dismissal, O-1). The `open`
  entry is gone; `channel.json` `ch06` and `ch07` added; `card.json` `cd18` unchanged.

## Golden change

- **T8.0g round 3, 2026-12-18:** digit-only hashes made hex strings with a letter; YAML read them as numbers, so F-23
  rejected files the cases mean as valid (T8.1's STOP on `../overlay/` `d15`). In `world.json` the `bundle`'s
  `g32-new`, `g32-inst`, `g32-nodl`, `g32-wdnew`, `g32-old`, `g32-unsup`, `g32-vis` (and its `mmproj`), `g32-own` and
  `g32-own2`, and the `mirror`'s `chat/g32-old`, `chat/g32-unsup`, `chat/g32-rep`, `chat/g32-own2`, `mine/g32-own`
  and `mine/g32-own2`, now hold a digit and `f`, 32 times, where they held one digit 64 times (equal hashes stay
  equal, as `g32-inst` and `g32-own2`; different ones different, as the bundle's and the mirror's `g32-rep`); the
  `table`'s lines for these texts follow. The cases built on the world have new input bytes: `facts.json` `w01`-`w03`
  and `channel.json` `ch01`-`ch07`. No expected value changed meaning: the cases always meant these manifests valid.
  All 22 manifest texts parse with the repo's `yaml` package (not the app's code) with every key F-23 reads as a
  string a string and every number a number.

## Readings this folder takes

- `<bytes>` of a `repointed` line is the card's `{size}` (the sum of the newly pinned files absent or present with
  another size), in decimal without leading zeros (S5).
- `channel.json` `ch01` leaves out the repointed-in-place `g32-rep`: whether a file of another size reads `installed`
  under `computeInstallState` with `skipHash` is the screen's rule, which the record names and does not state.
