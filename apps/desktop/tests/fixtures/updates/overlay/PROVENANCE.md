# Provenance: the overlay (F-28)

Written from the record alone by the wave's golden writer (Opus 5.5, task T8.0g, Delta-140, 2026-12-18), before any of
PR-8a's code existed: `docs/app-updates.md` on `feat/updates-drive-content`, begun at `14f6a7eb`, first finished at
`c57dbdcc` and settled at **`b41b1f61`** (c57dbdcc and the orchestrator's 21 edits tagged "T8.0g STOP Sn" / "T8.0g
Q1/Q3/Q4"; neither commit changed a row this folder rests on). No code was read. The manifests are
synthetic (`g28-*` ids), in the shape of `../../readers/f23-manifests/single/a01-base.yaml`; the invalid ones drop the
top-level `sha256`, as F-23's golden `d02-missing-required` does.

## The rows behind each file

| File | Record rows |
|---|---|
| `discovery.json` | 6.2 "P8's G-3 values": "The one reader every consumer goes through" (the answer `{ manifests, unsupported, errors, shadowed }`), "An id in both the bundle and the drive" (the bundle's id set, shadowed, the order, both folders' `unsupported` and `errors`, `bundled` null), "A user manifest with an app-owned id", "The overlay" (an overlay that cannot be used; a link at its own path followed), "F-23 as release 1 applies it"; 6.11 F-23 (the walk, newer manifests, `runtime-sources.yaml` skipped) |
| `sources.json` | 6.2 "The bundled manifests", "The overlay" |
| `skills.json` | 6.2 the bullet "App skills are bundled too", "P8's G-3 values" "App skills"; 6.3 "The owned files" (`app-skills/` not owned) |

## Golden change

- **T8.0g round 3, 2026-12-18:** digit-only hashes made hex strings with a letter; YAML read them as numbers, so F-23
  rejected files the cases mean as valid (T8.1's STOP on `d15`). A hash that was one digit 64 times is now that digit
  and `f`, 32 times (`1111...` became `1f1f...`); equal hashes stay equal, different ones stay different, and no
  expected value changed. Input bytes changed in `discovery.json` `d15` only (the overlay's `chat/g28-a.yaml`,
  `chat/g28-later.yaml`, `chat/g28-new.yaml`). All 44 manifest texts here were then parsed with the repo's `yaml`
  package (not the app's code): every key F-23 reads as a string is a string and every number a number, except in
  `d07` and `d08`, whose files lack the top-level `sha256`, the one reason their cases name.

## Readings this folder takes

- `d09`: an id the bundle lists as newer shadows a usable overlay entry of that id. The record states the bundle's id
  set as "every id the bundle's F-23 walk lists, in `manifests` or `unsupported`", and F-23's "usable beats newer" holds
  "inside each folder"; so the overlay entry is shadowed and the model is not selectable.
- An invalid overlay file of a drive-only id is an `errors` entry, as today (the record's _Was:_ for the bundled-id
  case says such a file was an `errors` entry; inside the overlay F-23 holds as built).

## Not asserted

- The one content-free line an overlay that cannot be used logs: the record names no event and no file for it (the
  orchestrator routes it to T8.1 as an `app.log` line, since no `update.log` event covers it; `stop-rulings.md`).
- The order of several `shadowed` entries (`d15`): compare as a set.

No open point.
