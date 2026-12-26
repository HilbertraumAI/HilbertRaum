# How to read the later-script duty cases (`duties.json`)

An addendum to this folder (T7.0g, for the PR-7b task that gives `launchers/apply/apply.cmd` and `apply.sh` the duties
of record 5.5 "Every later apply script, for A3 and every step-(1) removal"). `schema.md` says how to read a case, and
`drive.json` holds the twins, the names, the stand-ins and the bases; neither file is changed. This file adds only the
words `duties.json` needs.

## What is new in the event

- `beforeLock`: the script is held after its start's reads of `handoff.txt` and `journal.txt` (each with its spread
  reads, record 5.3 "An open journal") and before it takes its lock. While it is held, the drive is changed as
  `beforeLock` says, and then the script is let go. How a harness holds it there is its own (as for `park` and
  `faults` in `schema.md`: no test variable is read by the scripts, and the means never changes an entry on its own).
  - `set`: paths added, replaced or removed (`null`), in the forms of `before.set`.
  - `becomes`: the drive is changed to exactly that state (`base` and `set`, as `before`).
  - `unreadable`: the file cannot be read from the moment the script is let go, for the time `until` says (`1s`, or
    `end`: the whole rest of the run), as `event.unreadable` in `schema.md`.
  In the expected end, `unchanged` and `rest: unchanged` compare with the drive as `beforeLock` left it.
- `{pid.other}` in a text file's bytes: a number that is not `{pid}` (another app process: another hand-off).
- `needs: cmd-file-removable` (cmd): the host lets the harness remove the file of a running `apply.cmd`: the registry
  value `LockBatchFilesWhenInUse` is 0. At 1 cmd holds the running script (record 5.5 "The new app's start") and the
  file cannot be removed; the row is then skipped and counted, never passed. No harness changes that value.

## What is new in the expected end

- `state: "yielded"`: table B.5's `yielded` (not terminal): the folder as the newer hand-off left it, less the one
  marker the yielding start caused; no lock of the yielding script; no `done`; no `last-result.txt` line; no `waited`
  line.
- `state: "ended-at-once"`: the duty row's two ends at once (a bash script's own `apply.sh` gone; `handoff.txt` gone
  and no journal). Not terminal and no T-nothing: no wait, no move, no `done`, no start, no `last-result.txt` line; the
  one marker its own start caused deleted; one line, `result code=nothing-to-resume`, with the writer token the run
  started with; the lock given back; the folder otherwise as it found it.
- `state: "ended-at-next-line"` (cmd): a cmd whose `apply.cmd` is gone ends at its next line and writes nothing more:
  no line after its `started` line, no marker touched, no `done`, no start.
- `sameAs` with `but`: the named case's `expect`, with the entries `but` names replaced. `but.log` maps an index of
  that case's `log` (from 0) to the line that stands there instead.

The three points the first writing left open (the cmd twin with its own script gone, the writer token after the lock,
a yield and J1's wait) are ruled in the record at `112b892d` and filled; `duties-PROVENANCE.md` says how.
