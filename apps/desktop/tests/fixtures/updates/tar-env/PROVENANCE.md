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

## Values from the orchestrator's rulings

- **T8.5a ruling A2** (`children.json` program p04; 2026-12-20, `impl/p8/T8.5a/rulings-a1.md`). p04's `program` is
  `C:\Windows\System32\tar.exe` (_Was:_ `tar`). With neither `SystemRoot` nor `windir` in the app's environment,
  `resolveTarBinary` (release 1's code, unchanged by F-33: R-3, G-26 "record (d) only; the program choice is not
  changed") takes `C:\Windows`, and the file is present. The record's sentence in 6.7 "The two tar children" and
  "What stays, recorded" (d) left that fallback out; T8.Db completes it ("by the app's `SystemRoot`, else `windir`,
  else `C:\Windows`").
- **P11b entry ruling R-3** (`children.json` program p10, p11, p12; 2026-12-21, `impl/p11b/entry-decisions.md`;
  task T11.F33, from F-33's second Fable review, T8.8b r8 m2). Three rows added, written from the record alone,
  `docs/app-updates.md` at **`77bfb164`**, 6.7. The order was decided as built (T8.5a ruling A2, T8.8 r2 n1;
  T8.5a `report-a.md`: "tar at /usr/bin before /bin; SystemRoot before windir") and written into the record by
  T8.Db. The record's words:
  - "The two tar children": "on Windows `<SystemRoot>\System32\tar.exe`, by the app's `SystemRoot`, else
    `windir`, else `C:\Windows`; on macOS and Linux `/usr/bin/tar`, else `/bin/tar`, when present; else the bare
    `tar`".
  - "What stays, recorded" (d): "`<SystemRoot>\System32\tar.exe` by the app's `SystemRoot`, else `windir`, else
    the fixed `C:\Windows` (never a lookup; only when neither name is set; no start file sets or clears either)",
    and "on a Windows not installed on `C:` whose app has neither name set, the candidate lies on another volume
    (T8.8 r2 n1); where none exists the bare `tar` is run".
  - p10 (both names set and different): `SystemRoot`'s root. p12 (both `/usr/bin/tar` and `/bin/tar`):
    `/usr/bin/tar`.
  - p11 (`SystemRoot` set and its file absent, `windir`'s root and `C:\Windows` each holding one): the bare `tar`.
    A reading: the "else" steps of (d) choose the root by the names set, not by the files present. `C:\Windows` is
    tried "only when neither name is set", and Windows has one candidate ("the candidate"), so where it is absent
    "none exists".
  - The two `notAsserted` lines these rows answer go (_Was:_ "both `/usr/bin/tar` and `/bin/tar` present (which is
    taken first)", "`SystemRoot` and `windir` both set and different"). One true line takes their place: an empty
    `SystemRoot` or `windir`.
  - No existing expected value changed.
- **T11.F33, r8 n2** (`env.json` `notAsserted`). The empty value's line said the question was open. The record
  answers it (6.7 "As built in PR-8b": "A kept variable whose value is empty is copied as it is"). The line now
  says so and names the test row that holds it. No vector was added and no expected value changed.

## Not asserted

- A variable the parent holds with an empty value: no vector here. The record's "As built" sentence is held by
  `engine-tar-env.test.ts`, which runs every vector with each value emptied (T11.F33).
- Two names that differ only in case in an object handed in on Windows.
- An empty `SystemRoot` or `windir`: whether a name held with an empty value is "set" for (d). The record does not
  say.
- The listing's `stdio` beyond its input.

Locked by `../../golden-fixtures.sha256`.
