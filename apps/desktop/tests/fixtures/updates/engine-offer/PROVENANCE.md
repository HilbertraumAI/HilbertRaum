# Provenance of `engine-offer/` (record 6.5)

Written from the record alone by the wave's golden writer (Opus 5.5, task T8.0h, 2026-12-20), before any of PR-8b's
code existed: `docs/app-updates.md` at **`d2d2241b`** on `feat/updates-engines`. No code was read. The keys come from
T8.C's key list (`impl/p8/T8.C/keys-en-de.json`). It was used only for which keys exist, never for their texts. The
world is `../engine-pins/world.json`'s (synthetic).

## The rows behind it

| File | Record rows |
|---|---|
| `offer.json` | 6.5 "The trigger"; "Which families are offered"; "When the offer stands"; "Where it shows; one card, one primary"; "A cut-off install"; 6.6 "Pin-folder mode" (the offer tests `updates/previous/` alone); 6.6 "The lookup" (the net) |
| `consent.json` | 6.5 "The consent (OV3; review findings 3, 7)"; "Where it shows" (the title by parts); 6.6 "The install into the pin folder" (`engine:plan` and the consent name every build) |
| `file-way.json` | 6.5 "The file way: the window and the files"; "The file way, the internet switch and the policy"; "Refusals and failures, and who picks their texts"; "The audit events"; "The card's part (2)" (a failure, then the buttons); "The trigger" and "When the offer stands" (fw27, fw28: ruling S4); 6.6 "The switch"; 8.6 (via 6.5's audit row) |
| `definitions.json` | 6.5 "The yaml and the notices (T8.4, B3)"; 6.3 "The rule, per path" (a) and "How it writes" (the one-path rule it names) |

## Readings these files take

- **T8.M finding (b)** (brief-notes, T8.5a): while `updates/applying/` stands, the offer does not stand (6.5 "The
  trigger": "never while `updates/applying/` exists"). So "the existing notice (#516, `models.engineUpdate.*`)
  stays as built" (6.5 "When the offer stands"), and `offer.json` of03 asserts that form. #516's notice, as built,
  can then start an engine download while `applying/` stands. T8.5a's build keeps that residual; the record names
  no change to it, and no case here holds that download. The file way is refused `notOffered` then (ruling S4,
  below: `file-way.json` fw27).
- **Equal bytes** (`definitions.json`). A drive file whose bytes equal the bundle's counts in none of the three
  counts. 6.3 (a) separates "a regular file whose bytes equal `S` -> nothing" from "anything else ... -> kept", and
  6.5 says "the second finds equal bytes and writes nothing".
- **`notReplaced` `locked`** shows `updates.engine.file.locked`. The record lists the two words together among the
  words that "get file-way texts", and T8.C adds one key for them.
- **The audit message.** `Engine install from a file started: ` is asserted as the message's start. The form of
  `<families>` is the build's.

## Values from the orchestrator's rulings

Round 1 left two STOPs here with no expected value. The orchestrator ruled on them on 2026-12-20
(`impl/p8/T8.0h/rulings-1.md`, under C19). These values come from those rulings, not from the record's words alone.
T8.Db (PR-8b's docs) writes each ruling into the record as a clause cited "T8.0h ruling S<n>"; each case's `why`
cites its ruling the same way.

- **S4, reading (a)** (`file-way.json` fw27, fw28). The file way is refused `notOffered` whenever "When the offer
  stands" does not hold, whole: an entry at `updates/applying/` included (fw27), and the trigger (fw28: this
  system's `updates/confirmed/1.1.0_<os>` gone and `updates/unconfirmed.txt` naming 1.1.0). The window never offers
  the way then; main's re-test is there for a race or a crafted call, and it fails closed. A download outside the
  offer is #516's update as built (the T8.M residual above), not a case here. fw28 writes `unconfirmed.txt` in the
  form `../confirm/cases.json` uses (`1.1.0 271828182845` and an LF).
- **S5, reading (a)** (`file-way.json` fw07). A duplicate of an accepted archive is not in `ignored`, and nothing
  stands under the done line. The record names the `ignored` list for a file that fits no needed archive only; the
  duplicate is "ignored unread: neither refused nor copied", a separate sentence with no list.

## A correction in round 2

- `file-way.json` fw13 sets a whole `{rt}@v1.8.7` (the copy that makes the voice engine `same`, so not offered) and
  asserted it `absent` after the refusal. A refusal changes nothing, so it now asserts `unchanged`.

## Corrections at T8.5b (2026-12-20, `impl/p8/T8.5b/rulings-1.md`)

- **Q-1** (`file-way.json` fw26). `host.os` narrows to `win32` (_Was:_ win32, darwin, linux), as T8.5a ruling A3 did for
  `../engine-pins/install.json` in12-a: "a rename still refused after its retries" is Windows' held-file refusal
  (`renameMayClear`, win32 only). On macOS and Linux a refused rename is a permission problem and ends the job
  `install`, by the general failure.
- **Q-2** (`file-way.json` fw25). The entry at `{rt}@b13000` gains `"marker": "absent"` (_Was:_ the copy's marker
  written). With its marker, an incomplete entry at `<P>` reads as the damaged-files problem (6.6 "The lookup"), so the
  family is not offered and the call was refused `notOffered` before the switch. Without a marker it is "a delete cut
  short and shows nothing": the offer stands, and the switch's step (a) meets the entry and refuses busy.

## Not asserted

- The existing notice's own keys and buttons (#516, as built), the consent's item lines, the progress values.
- The refusals `noSources` and `noHostBuild` beyond "shown as they are".
- The job's end when the workspace locks at the switch (`notReplaced` `locked` or `cancelled`).
- A folder at `<path>.tmp` (6.3: "a folder there keeps `P`"): which count it takes.

Locked by `../../golden-fixtures.sha256`.
