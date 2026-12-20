# Provenance of `tar-env/` (F-33)

Written from the record alone by the wave's golden writer (Opus 5.5, task T8.0h, 2026-12-20), before any of PR-8b's
code existed: `docs/app-updates.md` at **`d2d2241b`** on `feat/updates-engines`. No code was read. The rows are
6.7's "P8's change to this install: the OS `tar`'s environment" ("The two tar children", "What each child is
given", "What stays, recorded") and 1.6 F-33 ("the engine installer's extract and link listing get only the
variables 6.7 keeps").

| File | Record rows |
|---|---|
| `env.json` | 6.7 "What each child is given" (t01 to t09); "What stays, recorded" (a) (`libuv`) |
| `children.json` | 6.7's head (both installs; one row per spawn); "The two tar children"; "What each child is given"; "What stays, recorded" (b) to (e) |

## Readings

- The variable values are made up. Only the names, their spelling and whether each is kept come from the record.
  No value is a real user's.
- The listing is spawned on every system for a `.tar.gz` whose extract failed. The record says it is "chosen by the
  archive's type, not by a test of the system". So `spawnRows` holds both children on all three systems.
- `t07`: on Linux the names are compared byte for byte, so `Path` and `path` are not `PATH` and are left out.

## STOPs: none

## Not asserted

- A variable the parent holds with an empty value (whether "one the parent lacks" covers it).
- Two names that differ only in case in an object handed in on Windows.
- Which of `/usr/bin/tar` and `/bin/tar` is taken when both exist, and `SystemRoot` against `windir` when both are
  set and differ (recorded (d) names both, but no order).
- The listing's `stdio` beyond its input.

Locked by `../../golden-fixtures.sha256`.
