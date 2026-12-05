# The apply scripts' journal states (app-update wave, T7.0b; W-21, and the files F-6 writes for the apply)

Written on 2026-11-30 and 2026-12-01 by the wave's golden writer (Fable 5.2, task T7.0b), against the design record
`docs/app-updates.md` at commit `728c75cf` (branch `feat/updates-apply-scripts`; the file's sha256
`08ed777125ca2a1981d94221a8b85c8d4407af9cbe589503cf0d0bccd73414e7`) and then, in a second pass on 2026-12-01, at
`f641529b` (sha256 `055acdba1c48f7de582909beccc222de35036d466377d0ce92085ece3a32bc39`) and in a third at `c8301d81`
(sha256 `7e79871a6e08a576e1ee8a87dc18a5a379d07ae2e9143ab0723a4411f2e6f6d8`), the two commits that rule in the
record the points the earlier writings had left open (below), and, after an independent review, in a fix round at
`f617dae5` (sha256 `ea546238aaea3ac8645bb14572586c5d05ecf715c0584138045fae1b5fa4724a`), which settles how the scripts
read their files, and, after the reviewer's focused re-check, in a second and last fix round at `2427aa02` (sha256
`70ffb0feda222d32ce4d94b97a1810300e22d87f1155c37b271c6f6f06fc0c35`; `baeef2fe`, between the two, says when one of J5's
records counts as written), **before any apply script existed** (`apply.cmd`
and `apply.sh` are written afterwards, by another model, against these files through T7.10's harness). Every expected
value is stated from a row of the record, which the case's `why` names by section and row; none comes from a script, a
probe or a test. The apply scripts are replaceable, but the states they must converge on are what release 1's frozen
side leaves and reads (record 5.1 "Frozen since", 5.5), so a changed row here after release 1 is an owner call (record
1.5). Locked by `../../golden-fixtures.sha256`.

## What the writer read

The record's 1.6, 4.2, 4.4, 4.5, 4.6, all of 5 (5.1 to 5.12), 6.10, 8.2, 10.3 and 11.3; the task's two briefs and
T7.0's value summary (working papers: a guide to what is needed, never a source of a value); for the form only:
`../import/PROVENANCE.md` and the head of `../import/cases.json`, the first 40 lines of
`../../readers/f11-update-log/PROVENANCE.md`, `../../golden-fixtures.sha256`, and the golden-manifest rows of
`tests/integration/repo-hygiene.test.ts`. For the second pass: the record's eight changed places at `f641529b` (its
diff against `728c75cf`, all inside 5.5 and 5.6) and the orchestrator's rulings sheet, which says which record text
settles which point and is no source of a value. For the third pass: the record's one changed row at `c8301d81` (5.5
"The new app's start", two places). For the fix round: the review of these files and the orchestrator's disposition of
it (which say what to add, and are no source of a value), and the record's changed places at `f617dae5` (5.5 "Reading
`handoff.txt`", the `started` row, "Move order, per system" (b), "Start files"). For the second fix round: the
reviewer's re-check and the disposition's section on it, and the record's changed places at `baeef2fe` (5.5 "J5's
records") and at `2427aa02` (5.5 "Reading `handoff.txt`" and 5.6's limits: two recorded limits of cmd's reads, on which
no value here depends).

Not read: `launchers/`, anything under `src/` or `scripts/`, `tests/helpers/`, the launcher, apply and script test files,
`../../release-tooling/apply/`, T7.0's probes and reviews, P1's spike harnesses, and every other section of the record.

## The files

| File | Cases | What it holds |
|---|---|---|
| `schema.md` | | how to read every field |
| `drive.json` | | the twins, the names, the two variables whatever is started is given (`startedEnv`), the stand-ins, the named drive states |
| `states.json` | 35 | table B.5's states J0, J1, J2, J3, J4, J4 saved, J5, J6 and `timeout`, each resumed (by `resume`, and with `<pid>` where the record tells them apart); J6 with `done` (three cases) and `done` without `step-result` after a T-refused, a T-io-error and a T-aborted end (three cases); a `timeout` that rested in J1 and in J3; J2 and J3 with `step-launchers`, J2's install with a deferred member; a J3 resume with `unconfirmed.txt` gone and a confirmation there; the journal's bytes as written |
| `ends.json` | 35 | T-refused (a size with a leading zero included), T-io-error (each `step`, the rollback, `updates/previous/` that cannot be made, an `unconfirmed.txt` of another version kept), T-aborted (`mode`: unknown, empty, a third field, a first line that decides, no usable `to`; `confirmed`), T-nothing (`applying/` holding only the scripts, and a root artifact whose version part is not usable: `start version=unknown`) |
| `handoff.json` | 45 | the version (empty, `.`, `..`, `1.0.0.`, a `?` prefix, a third field, a first line that decides, 64 and 65 characters, 26 and 27 bytes for the writer token), `budget` (2, 08, x, 0, 86400, 86401, six digits, a third field, absent), the first-line rule, the wait's gate on macOS and Linux (a live pid of 11 digits, the host's boot of 13 digits, a zombie) |
| `journal-file.json` | 21 | a `journal.txt` that exists: unusable in sixteen forms (T-aborted `reason=journal`), usable with unknown lines, unreadable for one second, against `handoff.txt`, with the wait running out |
| `apply.json` | 41 | the case rule of artifact names on both twins, `from-<os>` `unknown` and `none`, per-system update files, the prune, `back` and `fallback` (their J5 and J6 resumes and their T-io-error included), the rollback with `from-<os>` `unknown`, J5's records (each `not-recorded`), the start files' `deferred` and `unsaved`, the inherited environment |
| `lock-args.json` | 28 | the arguments (none, two, a word, digits and a letter, 10 and 11 digits) and the folder check, another system, no bash, `apply.sh` started by a `/bin/sh` that is not bash, a script cut short, `lock-busy` from `resume` and from `<pid>`, the bash lock's stale rules, each twin ignoring the other's lock |
| `cross-os.json` | 4 | one fixture set (J3 as cmd left it, J3 as bash left it, J0 handed off elsewhere, J4 saved) resumed by every twin |
| `roots.json` | | 29 hostile root names (the 23 for every twin and the 6 for sh and command only that `../start-file-cases/roots-env.json` holds) by 6 scenarios of the files above, each behaving as under the plain root |

209 cases, 575 case-and-twin runs, and the roots (29 names by 6 scenarios: 486 runs as the full product, of which CI
takes a fixed subset, `schema.md`). T7.10 writes the harness that reads them; nothing here is executable. There is no
`open.json`: no point is open.

## How the values were stated

By hand, as literals in the task's authoring script (kept with the wave's working papers, `impl/p7/T7.0b/author/`),
which only lays them out as JSON; a case whose expected end equals another's names it (`sameAs`). A second script
(`check.mjs`, same place) reads the files back and holds them against the record's own text: every section a `why`
names is one of the sections above, every quoted row name stands in them, every expected log line is one of the 13
events of record 5.5's table with its fields in the table's order, every writer token fits 32 bytes, every expected
`last-result.txt` line is valid under record 5.3's reader rule, every `applied/<to>.json` is the record's one-line form,
every folder listing agrees with the drive before plus the stated changes, every forward `T-done` lists `updates/` and
`updates/applied/`, every fault names something the drive before holds, and the roots are the 29 names of
`../start-file-cases/roots-env.json`, name for name, over the six scenarios.

- **Log lines**: record 5.5 "The apply's `update.log` events" (the event, then its fields in the order given), framed
  as record 5.3 says (`<writer> <os> <event> [<field>...] <time>`). Compared up to the time field.
- **The writer token**: `apply-<version>` when the apply's own version is usable and the token fits 32 bytes, else
  `apply` (record 5.3, 5.5 "The apply's own version"); `apply` on every line of a run that ends `reason=journal`.
- **Counts the record gives no number for** (`waited attempts=<n>`, a wait's seconds) are matched by shape. A wait
  that runs out on the cmd twin is `attempts=<budget x 250>` (record 5.5 "Wait, Windows").
- **Tokens** are 3 to 15 decimal digits, matched by shape (record 5.1).
- **Sizes** in `staged.txt` are the stand-ins' own (the harness makes the artifacts; on Windows a startable stand-in is
  a real program, so no size is fixed here); `real+1`, `real-1` and `0real` state the other-size cases.
- **The two variables of a start** (`drive.json` `startedEnv`): for sh and command the exact strings of record 5.5
  "The new app's start" (the root as `cd "$(dirname "$0")/../.." && pwd` prints it, with no trailing `/`, and that +
  `/model-manifests`). For cmd the record gives `<root>\` and `<root>\model-manifests` and names the root as
  `%~dp0..\..\` (5.5 "Arguments") without saying that its `..` parts are resolved: the values are compared after
  resolving them, the one trailing backslash of `HILBERTRAUM_DRIVE_ROOT` required.
- **Boundaries**, a value at the limit and one past it: a version of 64 and of 65 characters; 26 and 27 bytes for the
  writer token; `budget` 86400 and 86401; a `<pid>` argument of 10 and of 11 digits; a `pid` line of 11 digits and a
  `boot` line of 13. The rows that must wait longer than `budget 1` carry `needs: ["slow"]`.
- **Faults** name a file or folder the drive before holds; the means never changes that drive (`schema.md`). So a write
  that must fail is stated on a drive where its file is there (an older `unconfirmed.txt`, a `last-result.txt` with a
  `cleared` line), or as a create denial on a folder that is there (`updates/applied/`).

## What the record did not decide, and how it was ruled (`f641529b`, `c8301d81`)

The first writing (against `728c75cf`) stated no expected value for eight points of this folder and named one record
sentence that had fallen behind (S-a); the second writing met two more (O-12, O-13). The record's author ruled each in
the record, tagged `T7.0b O-n` and `S-a`, and the later writings state them from those rows, never from a ruling's own
wording. None is open now:

| Point | Record row (O-1 to O-8 and S-a at `f641529b`, O-12 and O-13 at `c8301d81`) | Cases |
|---|---|---|
| O-1: an instance that finds `done` | 5.5 "The new app's start", and the paragraph below B.5: it skips the wait, finishes by existence the terminal removals `done` precedes, and its lines are `started` then `start` | `j6-done-resume`, `j6-done-resume-staging-already-gone`, `j6-done-resume-skips-the-wait` |
| O-2: a READ ME kept in J2 | 5.5 "Start files": it counts in no field (`replaced=3 deferred=0`) | `j0-no-start-files-readme-kept` |
| O-3: a third field | 5.5 "Reading `handoff.txt`": a line holds exactly two fields; a third makes the value unusable; `journal.txt` by the same rule | `handoff-version-third-field`, `handoff-budget-third-field`, `wait-gate-os-third-field`, `aborted-mode-third-field`, `aborted-back-to-third-field`, `journal-to-third-field`, `journal-from-third-field` |
| O-4: a resume that finds J6 | 5.5's events table, `result`: written with J5's `last-result.txt` line, before `step-result`; neither again | `j6-resume` |
| O-5: an empty `mode` | 5.5 "Reading `handoff.txt`": unusable, T-aborted; only no `mode` line at all is `forward` | `aborted-mode-empty`, `aborted-mode-only-blanks`, `journal-mode-empty` |
| O-6: one argument, neither `resume` nor a pid | 5.5 "Arguments": a `<pid>` is 1 to 10 decimal digits; any other single argument is another list | `args-word`, `args-digits-then-a-letter`, `args-11-digits`, and the limit `args-pid-10-digits` |
| O-7: the first line of a key | 5.5 "Reading `handoff.txt`": it decides; a later line of the key is never read | `handoff-first-version-line-empty`, `-not-usable`, `-third-field`, `-damaged`, `aborted-mode-empty-then-forward`, `aborted-back-to-first-line-decides`, `journal-first-line-of-a-key-decides` |
| O-8: a size with a leading zero | 5.5 "A staged member's size": `member=size` | `refused-member-size-leading-zero` |
| S-a: where a timeout rests | 5.5 "Wait, Windows" and B.5's `timeout` row: in the state the run found, moving nothing | `timeout-j1-app`, `timeout-j1-resume`, `j3-resume-wait-runs-out`, `journal-unusable-wait-runs-out`, `timeout-state-resume`, `timeout-state-j3-resume` |

| O-12: `done` without `step-result` | 5.5 "The new app's start": the step files go in every end; `updates/staging/<to>/` only when `step-result` shows a T-done, since the other ends keep staging | `done-after-refused-resume`, `done-after-io-error-resume`, `done-after-aborted-resume` (the staged update stays), beside the three `j6-done-...` cases (it goes) |
| O-13: the two variables `apply.sh` hands on | 5.5 "The new app's start": as the bash start files set them, `<root>` with no trailing `/`, and `<root>/model-manifests` | `drive.json` `startedEnv`; `env: root` on every start of every case (270 marks in the files) |

## The review and its fix round (`f617dae5`, 2026-12-01)

An independent reviewer (Opus 5.5) read the 191 + 146 cases of the third writing against the record with a checker of
its own and found them sound with limits. The record's author ruled its points; four went into the record at
`f617dae5`, and the values below are stated from those rows.

| Point | Ruling | Where it stands |
|---|---|---|
| M-1: a damaged first line of a key | Record 5.5 "Reading `handoff.txt`": G0's damaged-line rule does not apply to the apply's reads; a line whose first field is a known key is that key's line whatever its bytes, and a byte outside the set fails the value's test | `handoff-first-version-line-damaged` stands as written (T-nothing) |
| M-2: no hostile root for the apply | accepted | `roots.json`: the 29 names over `j0-app`, `j3-resume`, `ioerr-in-other-size-j3`, `nothing-only-scripts-resume`, `aborted-mode-unknown`, `lock-busy-resume` |
| m-1: the `started` line's writer token | Record 5.5, the `started` row: both reads, each with its three reads, come before the line | no case changed |
| m-2: who makes `updates/previous/` | Record 5.5 "Move order, per system" (b) and "Start files" (1): made first when missing; when it cannot be made, (b)'s move fails | no case changed; the failing branch is `ioerr-previous-cannot-be-made` |
| m-3: a deferred member's `<name>.new` | Record 5.5 "Start files": a deferred member leaves none | no case changed |
| m-4: a 2 s wait on CI | accepted | `handoff-budget-2` carries `needs: ["slow"]` |
| m-5: the length limits of `pid` and `boot` | accepted | `wait-gate-pid-11-digits` names the live HilbertRaum process with zeros in front (`{pid.pad11}`), `wait-gate-boot-13-digits` this computer's boot with zeros in front (`{host.boot.pad13}`: the review's `0{host.boot}` would be 11 digits, inside the limit); each with `budget 1` |
| m-6: record branches with no case | accepted, each from its record row | `back-io-error-in-fails-j3`, `fallback-io-error-in-fails`, `fwd-io-error-rollback-from-unknown`, `fwd-envelope-copy-not-written`, `j0-no-start-files-member-deferred`, `back-j5-resume`, `back-j6-resume`, `fallback-j5-resume`, `fallback-j6-resume`, `j3-resume-unconfirmed-missing-confirmed-exists`, `ioerr-unconfirmed-names-another-version`, `nothing-root-artifact-version-not-usable`, `wait-gate-zombie`, `preamble-started-by-sh-reexecs-bash`, `preamble-bash-only-on-path`, `cut-script-first-half`, `cut-script-last-line-missing` |
| m-7: temp files unseen after T-done | accepted | `only` for `updates` and `updates/applied` in every forward T-done |
| m-9: event mechanics | accepted | (a) no fault's means changes the drive before (`schema.md`), and three fault cases are restated to fit: `ioerr-unconfirmed-not-written`, `fwd-result-line-not-written`, and `fwd-records-folder-not-writable` (it replaces `fwd-applied-json-not-written`: a create denial on `updates/applied/` fails both records); (b) a hold is released after a fixed delay below `budget` (`until: delay`); (c) the `sh` twin runs on Linux only (`schema.md`) |

m-8 is the start files' (`../start-file-cases/`); m-10 is T7.10's.

## The focused re-check and the second fix round (`baeef2fe`, `2427aa02`, 2026-12-01)

The reviewer read the fix round again (its own checker over 355 cases; a cmd skeleton built from the record's texts met
`roots.json` on 12 of the hardest names under both kinds of spawn, bash on 14 names) and closed M-2, and M-1 and the
sample with limits. Its points, as ruled:

| Point | Ruling | Where it stands |
|---|---|---|
| N-1, N-3, N-4: cmd's reads under console code page 65001; a NUL inside a line; what "Continue the update" keeps | record limits and wording (`2427aa02`, 5.5 "Reading `handoff.txt`") | no case changed. `handoff-first-version-line-damaged` (T-nothing) holds for cmd under a single-byte console code page, the one the hand-off's own spawn gives and T7.10's harness runs every cmd row at (N-2); under 65001 the record's limit applies and the value reads as usable. No case pins a NUL line as equal across the twins, and none may |
| N-2: how a cmd row is spawned | T7.10's: in its own console at the system's OEM code page, never with pipes from the harness's console | not this folder's |
| N-5: a fault means that changed its case | the cmd means of `fwd-start-file-copy-to-previous-fails` is an access rule that denies read data on the file, inside the scratch root (the reviewer measured that the copy then fails and the rename is done, which is the case's `replaced=4 deferred=0 unsaved=1`); a hold with delete sharing only also fails the rename and defers the name | the fault's `note` |
| N-6: a `.tmp` exempt from the listing | Record 5.5 "J5's records" at `baeef2fe`: a record that is not written leaves no `.tmp` | `fwd-envelope-copy-not-written` states `updates/applied/1.1.0.dsse.json.tmp` absent; its `unstated` is gone |
| N-7: what `wait-gate-pid-11-digits` can fail | the case stays as it is: its value is right. **Its limit**: on Linux `ps` (procps) rejects a pid written with zeros in front ("process ID list syntax error"), so a reader without the 10-digit limit finds no process either and also logs `s=0`: on Linux the case cannot fail that reader. It may tell the two apart on macOS, which was not run. `wait-gate-boot-13-digits` does tell them apart where the two boot values are compared as decimal numbers | here |
| N-8: faults without a method note | every fault now carries its `note` (the eleven the re-check lists, and the bash rename of `fwd-start-file-rename-bound-runs-out`): a cmd move or delete by a hold with read and write sharing and no delete sharing, a bash one by a stub first on `PATH` | the faults' `note`s; `check.mjs` requires one on every fault |

## Readings that stand

Each is the record's own wording as this writer read it; the record's author confirmed all of them on 2026-12-01.

- The lines of one run stand in the order of record 5.5's event table: the cause (`io-error`, `aborted`,
  `not-recorded`) before `result`, `result` before `start`; a rollback's `moved` lines between `io-error` and `result`
  ("before the rollback").
- A rollback move of `to` out of the root is `dir=out`, a move of `from-<os>` back is `dir=in` (B.5 T-io-error: "`to`
  out, each `from-<os>` back in").
- `member=missing` covers a missing `staged.txt`, a missing staging folder, a member not listed and a listed file that
  is gone; `member=size` another size.
- A wait that runs out on a resume from J3 logs `timeout`, appends `timeout <journal's version> <token>` and moves
  nothing (the paragraph below B.5: every run that holds the lock runs J1's wait first; since `f641529b` also 5.5
  "Wait, Windows" and B.5's `timeout` row, S-a).
- T-refused, T-aborted and T-nothing leave `updates/staging/` as it was (only J6 removes it).
- `mode Forward` is another value (G0: codes are compared byte for byte).
- (a)'s prune removes a `*.app` folder from `updates/previous/` too (a `darwin` artifact).
- A resume from J4 saved logs `unsaved=0` (it skips sub-step (1)); `replaced=` counts the names whose member stands at
  the root, whichever run put it there.
- The execute bit is asserted on sh and command only for files this run installs.
- The two out-moves of one system (`from-<os>` `unknown`) may come in either order.

Two readings are the fix round's own, made after that confirmation; the orchestrator confirmed both on 2026-12-01:

- After a forward T-done `updates/staging/` itself is still there: B.5's J6 removes `updates/staging/<to>/` whole, and
  names nothing above it. So the `only` list of `updates/` holds `staging`.
- When neither J5 record can be written, the two `not-recorded` lines stand in the order of "J5's records" (2) and
  (3): `what=applied-json`, then `what=applied-dsse` (`fwd-records-folder-not-writable`).

## T7.0e round 4: an inherited `keyword` handed to a rule-1 resume (2026-12-05)

Written by **Opus 5.5** as T7.0e round 4 (its full section: `../start-file-cases/PROVENANCE.md`), against the record at
`ea9281ce` (sha256 `54b4b8bc8a35cc6fb97bf1b226ab96f36a2e87fa58b0b40c2794a0331900dde8`), after T7.4b's second Fable
review, R2-m4: an inherited `SHELLOPTS` holding `keyword` made `apply.sh`'s body take its assignment arguments as bare
names (it created `started`, logged one line with no writer and no event, and left `applying/` as it was); the body's
option line now ends in `+o keyword` (5.5 "`apply.sh`: preamble, options, signals, `PATH`", `ea9281ce`). One case, at
the end of `apply.json`: `env-bash-keyword-resume` (sh, command), the drive of `j0-resume` with `SHELLOPTS=keyword` in
the environment of a rule-1 resume, `sameAs` `j0-resume`. Red on a copy of `apply.sh` at `770f4101...` (the line
without `+o keyword`: no line of `j0-resume`'s twelve, nothing moved, 31 problems), green on `7c9f2ad6...`, in WSL. The
schema's `env` paragraph now says how the harness proves that an inherited `SHELLOPTS` reached the script's bash (a
`BASH_ENV` of its own) and where it cannot (POSIX mode: `env-bash-shell-options`, which also inherits
`POSIXLY_CORRECT`, carries no such proof). 377 cases, 941 case-and-twin runs since.

## T7.10b round 16: a `times` fault must be met (2026-12-05)

Written by **Opus 5.5** as T7.10b round 16, after T7.8a's class-B review (M-1: a copy of `apply.sh` whose journal
rename was one `/bin/mv -f`, past the `mv` stub and with no retry, passed `retry-journal-rename-released`, whose end is
`j0-app`'s) and the orchestrator's ruling of 2026-12-05. Only `schema.md` changed: the `times` sentence of "faults" now
says that the harness reads the stub's count after the run and fails the row when it is below `n`, as a means that did
not take. No case and no value changed (377 cases, 941 case-and-twin runs). The eleven cases with `times` pass with
`apply.sh` at `7c9f2ad6...` for both bash twins, each count equal to its `times` (WSL; the command twin with a Mac's
`uname` and `sysctl` stood in); the copy above now fails `retry-journal-rename-released` (0 of 1), and with the stub's
fault switched off on a copy of the harness all eleven fail, where nine of them passed before. The sibling folder's new
rule for paths no key names (`../start-file-cases/schema.md`) is not this folder's: these cases keep their `only` lists.

## PR-7a exit fix round: a J2 resume with no start file, links at the markers and logs, a late hold (2026-12-05)

Written by **Opus 5.5** as PR-7a's exit fix round, after the exit code review's M-1, L-1 and L-2, against the record at
`c86eac73` (`docs/app-updates.md` sha256 `615395ae596a78727023579f0805d11380dcd18dd2393f39b0dd5c7d40a08178`), which this
round does not change. Seven cases appended at the ends of two files; no case and no value of an earlier writing
changed. Every value is stated from the record row the case's `why` names, after the scripts existed: each case was run
against them only after it was written.

- `states.json`, M-1 (`apply.cmd`'s resume skipped J2's start-file install): `j2-no-start-files-resume` and
  `j2-no-start-files-readme-kept-resume` (the argument `resume`, rule 1's form), `j2-no-start-files-continue` and
  `j2-no-start-files-readme-kept-continue` (R1's "Continue the update", the hand-off's form: `started` deleted before the
  spawn, `finish-1`, the apply started with `<pid>`), all three twins: the drive of `j2` with none of the three start
  files at the root (and no `READ ME FIRST.txt`, or the old one). From 5.5 B.5 "J2 journal open" (the install, then
  `step-launchers`; "the resume's condition"), "Start files" (**When**: in J2, before any artifact moves; the J2 rule for
  a `READ ME FIRST.txt` already there; what `replaced` counts, T7.0b O-2), the paragraph below B.5 (a `step-launchers`
  written in J2 skips only the start-file steps) and 5.4 "Continue the update". Red on `apply.cmd` at `c86eac73`
  (`launchers` logged after the six moves; with the old `READ ME FIRST.txt`, J4's `replaced=4` and the old file in
  `previous/`), green after the fix, and green on `apply.sh` (`7c9f2ad6...`) for sh and command in WSL.
- `apply.json`, L-1 (`apply.cmd` wrote markers and log lines through a file link): `link-started-is-a-file-link`,
  `link-update-log-is-a-file-link`, `link-last-result-is-a-file-link`, all three twins, `needs: file-symlink`: a
  symbolic link to a file outside the drive at `updates/applying/started`, `updates/update.log` or
  `updates/last-result.txt`. From 5.5 "Move order, per system" (links and junctions: never written through; the names
  the apply first deletes are the files it writes, never the two logs), "First action", "J5's records" (a result line
  that cannot be appended logs `not-recorded what=result-line` in every mode) and 4.5 "Links under `updates/`". Green on
  `apply.sh` for sh and command in WSL; red on three copies of `apply.sh`, each without one of its link guards
  (`hr_touch`, `hr_log`, `hr_result_line`): the file outside changed. **The cmd rows skip on the wave's box** (it cannot
  make a symbolic link to a file: no privilege, no Developer Mode), counted; they run where an account can make one (a CI
  windows leg whose account holds the privilege, or the owner's admin session).
- Not written: a link at `done`, `step-launchers`, `step-result` or `step-saved`. Each of those writes follows a test of
  the same name (`if exist` / `[ -e ]`: a link there reads as the step done), so a link that stands before a run never
  reaches the write, and what a link found at a step file's name means the record does not say. `apply.cmd` writes them
  through the same guard as `started`.
- `schema.md`: `file-symlink`'s skip on a Windows host without the privilege; `held[].when: created`, **late is not
  missing** (L-2): a hold not taken is judged by the drive the run left, by the held name's rename target, which the
  schema names from the record's write rules (`unconfirmed.tmp` to `unconfirmed.txt`, a record's `.tmp`, a start
  file's `.new`): that target written by the run (or the held name left) is a hold taken too late, a skip; neither is a
  name the script never wrote, a failure; a skipped run excuses only the problems that name the held file. No case
  changed for it: the three `when: created` holds (`apply.json`) name `updates/applying/journal.tmp`, whose access rule
  does not race, `updates/unconfirmed.tmp` and `updates/applied/1.1.0.json.tmp`.

384 cases, 962 case-and-twin runs since.

## Not pinned here

Durations; the exit code of an apply (the record states one for the arguments check and for no bash only); what a
non-terminal end leaves of the lock; the bash twins' wait at exactly 300 s of boot difference (a host's boot time is
read to the second from its uptime); the console window; `setsid` and `nohup`; anything of PR-7b (the hand-off's own
writes, the confirmation). A J5 record whose temp name or final name already lies in `updates/applied/` and cannot be
replaced: the fix round found the record silent on it, and since `baeef2fe` 5.5 "J5's records" rules it (`not-recorded`
with `reason=not-written`, the `.tmp` deleted, an older record left as it is); no case builds that drive.

No NUL case is stated as equal across the twins by its reading: `journal-zeroed` is a file of zero bytes only, which
has no usable line under any reading.

## No key

No file here holds a key, a signature or a seed. `hilbertraum-release.dsse.json` is a stand-in of plain bytes: the
apply copies it and never reads it.
