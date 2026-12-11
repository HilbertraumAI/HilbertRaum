# The later-script duties: an addendum to the journal states (app-update wave, T7.0g)

Written on 2026-12-11 by the wave's golden writer (Fable 5.2, task T7.0g), from the design record alone,
`docs/app-updates.md` at commit `2fc75dba` (branch `feat/updates-apply`) and then, in a second pass on the same day,
at `112b892d`, the commit that rules in the record the points the first writing had left open (below), **before
`launchers/apply/apply.cmd` and `apply.sh` carried the duties**: a PR-7b task changes the two scripts afterwards
against these rows (record 5.5: "a PR-7b task changes `launchers/apply/apply.cmd` and `apply.sh` ... against golden
rows written from this record first (T7.0g's `journal-states/` addendum) and the scripts' harness"). Every expected
value is stated from a row of the record, which the case's `why` names; none comes from a script, a probe or a test,
and the writer opened neither script. Three new files, `duties.json`, `duties-schema.md` and this one; no existing
file of the folder was changed (`PROVENANCE.md`, `schema.md`, `drive.json` and the case files are byte for byte as
they were). Locked by `../../golden-fixtures.sha256`.

## What the writer read

The record at `2fc75dba`: 5.1 to 5.5 (the duty row "Every later apply script, for A3 and every step-(1) removal",
"Markers on the lock", "Nothing to resume", "The new app's start", "The apply's own version", the events table with
`result`'s `yielded`, table B.5 with its `yielded` row and the paragraphs below it), 5.4 "Step (1)'s place" and "A3"
(why the duties exist), and the PR-7b bullet of 11.3. For the second pass: the record's changed places at `112b892d`
inside those rows (its difference from `2fc75dba`, read from the two commits' texts), the orchestrator's rulings sheet
and T7.0f's "Fix round 5" notes, which say which record text settles which point and are no source of a value. The
task's briefs and T7.0f's "Fix round 4" list of the scripts' duties (a guide to what is needed). For the form only:
this folder's `schema.md`, `drive.json`, the case ids of its files, and whole the cases `duties.json` points to
(`done-final-step-cut-handoff-left-resume`, `j0-app`, `j3-resume`, `back-app`) with a few neighbours of the same shape
(`lock-busy-app`, `lock-busy-resume`, the `nothing-*`, `journal-*` and `done-*` rows). The full list of what the task
read is `../handoff/PROVENANCE.md`'s.

## The cases

26 cases in `duties.json`, each for the twins it names (`cmd`, `sh`, `command`):

| Duty (record 5.5, the duty row) | Cases |
|---|---|
| after the lock, a `done` that stands is tested first, whatever the rest gives | `duty-done-first-handoff-gone`, `duty-done-first-another-handoff`, `duty-done-first-journal-appeared`, `duty-done-first-own-script-gone` (sh, command) |
| the bash twins: the own script gone: the end at once (no wait, no start, the own marker deleted, one `result code=nothing-to-resume` line, the lock given back), whatever journal or `handoff.txt` stands | `duty-own-script-gone-resume`, `duty-own-script-gone-app`, `duty-own-script-gone-journal-stands` (each sh, command) |
| a cmd whose `apply.cmd` is gone ends at its next line and writes nothing more | `duty-cmd-own-script-gone-resume`, `duty-cmd-own-script-gone-app`, `duty-cmd-own-script-gone-journal-stands` (each cmd) |
| the re-read: a journal that stands (one that appeared since the start included: new for cmd) decides, and one that appeared sets the writer token | `duty-journal-appeared`, `duty-journal-appeared-sets-the-writer-token`, `duty-journal-stands-another-handoff` |
| the re-read: the same hand-off: on, by what the re-read gave (`mode` and `to` included); a file that cannot be read gets the spread reads | `duty-same-handoff-goes-on`, `duty-same-handoff-reread-gives-mode-and-to`, `duty-handoff-unreadable-for-a-second-then-the-same` |
| the re-read: `handoff.txt` gone, no journal: the end at once | `duty-handoff-gone-app`, `duty-handoff-gone-resume` |
| the re-read: another hand-off (another `version`, `pid`, `os` or `boot`, or one where none stood): the yield at once, its exact state and its `result code=yielded` line with the start's writer token | `duty-yield-other-pid-app`, `duty-yield-other-boot-app`, `duty-yield-other-os-app`, `duty-yield-other-version-app`, `duty-yield-resume-highest-launch-marker`, `duty-yield-resume-no-launch-marker`, `duty-yield-handoff-appears`, `duty-yield-handoff-unreadable-for-good` |

Ten cases end as an existing case does (`sameAs`, one of them with its first log line replaced): the duty changes
nothing there, or sends the run down a path the folder already pins. The yield's state is table B.5's `yielded` row and
"Markers on the lock": the folder as the newer hand-off left it, less the one marker the yielding start caused (started
with `<pid>`: the highest `finish-<n>`; with `resume`: the highest `launch-<n>`; none when there is none); no journal,
no `done`, no `last-result.txt` line, no `waited` line; the bash lock folder given back (`apply.lock.d` absent), the
cmd lock file allowed to stay (B.1: its presence means nothing). The end at once leaves the folder the same way: as
the run found it, less that one marker.

## The three points of the first writing, as the record rules them at `112b892d`

| Point | The record's ruling (row) | What changed here |
|---|---|---|
| the cmd twin with its own script gone | 5.5 the duty row: the own-script check is for the bash twins only; "a `cmd` whose `apply.cmd` is gone needs no such check: it reads its file line by line and ends at its next line, writing nothing more (no T-nothing, no final line)" | three cmd rows, state `ended-at-next-line` |
| the writer token after the lock | 5.5 the duty row and "The apply's own version": when the re-read finds `handoff.txt` gone or naming another hand-off, every line after the lock keeps the token the run started with; a journal that appeared sets it from that journal's `version` | every line states its token; `duty-journal-appeared-sets-the-writer-token` is new |
| a yield and J1's wait | 5.5 the duty row, table B.5 "yielded" and the paragraph below B.5: a yield comes at once after the re-read, with no J1 wait and no `waited` line | the yield rows hold `started` and `result code=yielded` and no other line |

The same commit changed two ends the first writing had as T-nothing (record 5.5 the duty row, "Nothing to resume",
table B.5 "T-nothing", the `result` event): a run whose re-read finds `handoff.txt` gone and no journal, and a bash run
that finds its own `apply.sh` gone, end at once. The five rows of those ends (`duty-handoff-gone-*`,
`duty-own-script-gone-*`) are rewritten to that end: no `waited` line, no `done`, no start, the own marker deleted, the
folder left.

## Readings that stand (the writer's, each from the record's words; a reviewer may ask for a ruling)

- **With `done` standing nothing is re-read**, so the run's lines keep the writer token its start gave (the four
  `duty-done-first-*` cases end as `done-final-step-cut-handoff-left-resume`).
- **A cmd that ends at its next line touches no marker** (`duty-cmd-own-script-gone-*`): the record says it "writes
  nothing more"; the rows hold the markers as they were, and let the lock file `apply.lock` stand or not (B.1: its
  presence means nothing).
- **The end at once and the yield delete their one marker and no other** ("the re-read comes ... before the deletion
  of every marker that 'Markers on the lock' asks of the instance that takes the lock"): the other markers stay.
- **A `handoff.txt` that cannot be read for the whole run counts as another hand-off after the spread reads**, and
  with no journal the run yields (`duty-yield-handoff-unreadable-for-good`).
- **A run that started with no version keeps the token `apply` when it yields** (`duty-yield-handoff-appears`): the
  token it started with is its `started` line's.

## Not pinned here

- `handoff.txt` rewritten with the same values in other bytes (a `pid` with zeros in front, CR LF line ends): the
  record says "the same `version` and the same `pid`, `os` and `boot` lines".
- A `done` that appears while the script is held before its lock (which terminal removals it then finishes), and a
  cmd whose `apply.cmd` is gone while `done` stands.
- A yield or an end at once when the lock cannot be given back, and two scripts that both yield.
- A script that passes its gate after `handoff.txt` went (no `handoff.txt` at its start's reads): it keeps "Nothing to
  resume", the wait and the T-nothing end, which `ends.json` already holds (`nothing-staged-but-no-handoff`).

## No key

No file here holds a key, a signature or a seed.
