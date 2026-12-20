# Provenance of `engine-pins/` (F-31)

Written from the record alone by the wave's golden writer (Opus 5.5, task T8.0h, 2026-12-20), before any of PR-8b's
code existed: `docs/app-updates.md` at **`d2d2241b`** on `feat/updates-engines`. No code was read: nothing under
`apps/desktop/src/`, `scripts/`, `launchers/` or the test helpers. The record parts read were 1.6 (the F-24, F-31 and
F-33 rows and the paragraph after them), 6.1 to 6.10, 8.2, 8.5, 8.6 and 11. Round 2 (2026-12-20) added 6.11's lines
4162 to 4185 only: "Duties the pin folders put on every later version (F-31)", duties 1 to 6, and "Free for later use,
never read, cleaned or pruned by release 1" (granted by the orchestrator's ruling S6). The repo's
`model-manifests/runtime-sources.yaml` at `d2d2241b` was read as data (`git show`) for `pin.json` `extractTo` only.
Every value of `world.json` is synthetic: the pins, the copies and the archives are made up so that the cases can be
built on any computer. Only the shapes come from the record.

## The rows behind it

| File | Record rows |
|---|---|
| `world.json` | 6.6's head (`<os>` is the runtime folder name); "The pin"; "The pin folder and its two work folders"; 6.5 "The yaml and the notices" (the bundle); 6.3 "The table's format" (via `../owned-hashes/`) |
| `pin.json` | 1.6 F-31; 6.6 "The pin"; "The pin folder and its two work folders" |
| `complete.json` | 6.6 "Complete"; "Every removal under `runtime/<family dir>/`" (the real-folder test) |
| `lookup.json` | 6.6 "The lookup"; "What release 1 does with another pin's folders"; "The pin" (another spelling) |
| `mode.json` | 6.6 "Pin-folder mode: an install after an update, told from an ordinary one" |
| `removal.json` | 6.6 "Every removal under `runtime/<family dir>/`"; "The switch" (c), (d); "The install into the pin folder" (the failure path); "The start's cleanup"; "The prune" |
| `cleanup.json` | 6.6 "The start's cleanup"; "The prune" ("Names"); 6.5 "A cut-off install" |
| `prune.json` | 6.6 "The prune"; "Every removal under `runtime/<family dir>/`"; "The pin"; 6.9 "The order" (step 5a) |
| `install.json` | 6.6 "The install into the pin folder"; "The switch"; "The start's cleanup"; 6.6's head; 6.5 "A cut-off install", "When the new engine takes over", "The yaml and the notices", "The audit events" |
| `release1.json` | 1.6 F-31 ("what release 1 does with another pin's folders ...; the duties it puts on later versions"); 6.6 "What release 1 does with another pin's folders", "The prune", "Pin-folder mode", "The pin folder and its two work folders", "The lookup", "The start's cleanup"; 6.11 "Duties the pin folders put on every later version (F-31)" and "Free for later use, never read, cleaned or pruned by release 1"; 6.5 "Which families are offered" (duty 3) |

Each case's `why` names its rows and quotes the words it rests on.

## Readings these files take

- **Pins.** Every pair of pins a case orders is either two `b` tags with five digits each, or two dotted tags whose
  parts are one digit each. So F-24's order (6.11, outside the lines granted) is the plain numeric order for every
  pair. No case orders a `b` tag against a dotted one.
- **The prune's line** is the one `engines-pruned` line of a start. `linesOf` asserts it alone; the hook's other
  lines belong to `../hook/`.
- **`rest: "runtime"`.** The cases assert `runtime/` and the paths they name. The start's other hook steps (the
  reconcile, the record write) may write elsewhere. Those steps are `../hook/`'s.
- **A cut-off install.** The AI Model notice's after-update form shows `updates.engine.interrupted` after
  `updates.engine.how` and above the two buttons. 6.5 "A cut-off install" says: "the engine offer shows
  `updates.engine.interrupted` once, above the two buttons".
- **Kinds.** A job on a drive whose running version already has its pin in `<os>/` is a `reinstall`, and an update
  of an older copy is an `update`. The kind changes no expected value here. The pause rule follows from "an
  `install` with no copy before pauses nothing".
- **W's envelope.** `updated-1.1.0` keeps no envelope of 1.0.0, as a Kit built from release 1 has none. So on that
  base the prune removes no pin folder of either family (6.6 "The prune": "`W`'s envelope is missing"). By ruling S3
  it would still remove an older pin's `.new` or `.download` there; no case on that base holds one.

## Values from the orchestrator's rulings

Round 1 left four STOPs here (and two in `../engine-offer/`) with no expected value. The orchestrator ruled on them
on 2026-12-20 (`impl/p8/T8.0h/rulings-1.md`, under C19). These values come from those rulings, not from the record's
words alone. T8.Db (PR-8b's docs) writes each ruling into the record as a clause cited "T8.0h ruling S<n>"; each
case's `why` cites its ruling the same way.

- **S1, reading (a)** (`install.json` in08). The switch's busy refusal (6.6 "The switch" (a)) removes
  `<os>@<P>.new/` only. `<os>@<P>.download/` stays, and the next start's cleanup removes it (6.5 "A cut-off
  install"). The ruling's ground: 6.6 "The install into the pin folder" removes both folders on a failure "except
  the two cases of the next row", and (a) is one of the two.
- **S2, reading (b)** (`prune.json` pr18; `release1.json` r1-20). An entry that is not a real folder counts in
  `failed` only when it meets the other three conditions: a tag shape, `older`, and not `W`'s pin. A newer or
  `W`-pinned name is never a candidate, and 6.11's free list puts a shapeless `<os>@<x>` outside the prune. pr18
  holds four such entries; only `{rt}@b12110`, which meets all three, counts (`failed=1`). `removal.json` rv11 (an
  older pin's junction, counted) needed no change.
- **S3, reading (b)** (`prune.json` pr17, pr19, pr20). "No pin folder of that family is removed" keeps
  `<os>@<x>/` only. An older pin's `.new/` and `.download/` are still pruned (6.11 duty 5). pr17 holds the arm
  "`W`'s envelope is missing", pr19 the arm "`previous/` holds apps of more than one version", and pr20 the arm "its
  `engines` names nothing for the family". Each case's older pin is the pin of no version on the drive.
- **S6, reading (b)** (`release1.json` r1-10 to r1-21). 6.11 adds duties. The orchestrator granted 6.11's lines
  4162 to 4185, and the cases below hold what release 1's own behaviour can show of each duty: what it reads,
  writes, cleans or prunes. r1-07 to r1-09 stay as they were: 6.6's rows hold "from release 1 on".

- **T8.5a ruling A1** (`removal.json` rv13; 2026-12-20, `impl/p8/T8.5a/rulings-a1.md`). rv13's `expect.after.paths`
  gains `runtime/llama.cpp/{rt}@b12110/cpu/.hilbertraum-runtime.json`: `absent` (_Was:_ unnamed, so `rest: "runtime"`
  held it unchanged). 6.6 "Every removal under `runtime/<family dir>/`" removes a real folder marker first: its
  `.hilbertraum-runtime.json`, then `cpu/.hilbertraum-runtime.json` when `cpu` is a real folder, then the folder with
  `fs.promises.rm`. rv13's fault is on that `rm`, after both markers. On darwin there is no `cpu/`, so `absent` holds
  on every system. The case's `why` cites the ruling.
- **T8.5a ruling A3** (`install.json` in12-a; 2026-12-20, `impl/p8/T8.5a/rulings-a3.md`). in12-a's `host.os` narrows
  to `win32` (_Was:_ win32, darwin, linux). 6.6 "The switch": "A rename still refused after its retries ends the job
  `filesInUse`" is Windows' held-handle refusal: `renameWithRetry` retries only on win32 (`renameMayClear`,
  `fs-retry.ts:30`). On macOS and Linux a held file never refuses a rename, and EPERM there is a real permission
  problem, so the switch takes its general failure: the job ends `install`, and both work folders go. No POSIX twin:
  `fs-retry.test.ts` owns the platform split, and the general failure is held by other rows. The case's `why` cites the
  ruling.

## The duties (6.11) and release 1's side of them

Each duty binds "a later version". A release-1 case can hold only what release 1 itself reads, writes, cleans or
prunes. Where a duty binds only a later version's writer, no release-1 case can hold it; the last column says so.

| Duty (6.11) | Release 1's side: cases | What binds only a later version's writer (no release-1 case can hold it) |
|---|---|---|
| 1, `<os>@<pin>/` is shared by every version with that pin | r1-10: release 1 runs from its own pin folder that 1.1.0 wrote (kiwix_tools 3.8.1 is both versions' pin). r1-11: release 1 writes that shared folder as its install writes a copy | to write the folder "exactly as that version's own install writes it ..., or ... not write it". The "F-24's marker rules and the three duties above" that duty 1 names stand above the lines granted and are not asserted |
| 2, the pin byte for byte; one spelling for ever | r1-12: release 1 writes `{rt}@v1.8.6`, beside `{rt}@1.8.6`. r1-13: its start neither cleans nor prunes another spelling or its work folders. r1-14: its lookup does not read it | to keep one spelling of a pin for ever |
| 3, a new `version` for a build that must reach updated Kits | r1-15: a build at relation `same` is not offered, even when its bytes differ | to give such a build a new `version` |
| 4, another tag shape gets a new family key and family folder | r1-20, r1-21: release 1 never reads, cleans or prunes another family folder (the free list) | all of it: the new key and the new folder are a later writer's. A pin of another shape in one family folder needs F-24's order across shapes, which the lines granted do not give; not asserted |
| 5, nothing kept at `<os>@<x>.new` or `.download` | r1-16: release 1's start removes both work folders of its own pin, also of a pin it shares with 1.1.0. r1-17: its prune removes an older pin's work folders. r1-01, r1-02: a newer pin's stay | to keep nothing it needs there |
| 6, `<os>/` untouched while `previous/` holds an app; no prune removes `<os>/` | r1-19: release 1's job keeps off `<os>/` when `previous/` holds only another system's app. r1-18: its prune leaves `<os>/` holding an older copy. r1-02, r1-04: `<os>/` unchanged | none: release 1 holds both halves itself (6.6 "Pin-folder mode" and "The prune"). What "Go back" shows is not asserted |
| Free for later use, never read, cleaned or pruned by release 1 | r1-20: another system's names, other suffixes, shapeless pins (a link among them, not counted: ruling S2) and another family folder are never cleaned or pruned. r1-21: none of them is read | none |

## Not asserted (each file's `notAsserted` has its own)

- F-24's order across the two tag shapes, and pins F-24 cannot order (6.11, outside the lines granted).
- A dotted pin of other than three parts, and a 64-byte pin (2.4's `engines` row bounds the shapes; 2.4 was not read).
- A marker without a `binaries` map: "every required file of that build" names files of the plan as built.
- Which of `/usr/bin/tar` and `/bin/tar` comes first, when both exist (`../tar-env/`).

No file here holds a key, a signature or a seed: the harness makes the key pair for the envelopes at test time.
Locked by `../../golden-fixtures.sha256`.
