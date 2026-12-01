# The start files' cases (app-update wave, T7.0b; F-7)

Written on 2026-11-30 and 2026-12-01 by the wave's golden writer (Fable 5.2, task T7.0b), against the design record
`docs/app-updates.md` at commit `728c75cf` (branch `feat/updates-apply-scripts`; the file's sha256
`08ed777125ca2a1981d94221a8b85c8d4407af9cbe589503cf0d0bccd73414e7`) and then, in a second pass on 2026-12-01, at
`f641529b` (sha256 `055acdba1c48f7de582909beccc222de35036d466377d0ce92085ece3a32bc39`), the commit that rules the
points the first writing had left open (below), and, after an independent review, in a fix round at `f617dae5`
(sha256 `ea546238aaea3ac8645bb14572586c5d05ecf715c0584138045fae1b5fa4724a`; no row of 5.6 changed between the two
commits), and, after the reviewer's focused re-check, in a second and last fix round at `2427aa02` (sha256
`70ffb0feda222d32ce4d94b97a1810300e22d87f1155c37b271c6f6f06fc0c35`; 5.6 gained one recorded limit there, on which no
value here depends), **before any of the three start files carried
the rules** (`Start HilbertRaum.cmd`, `Start HilbertRaum.command` and `start-hilbertraum.sh` are changed afterwards, by
another model, against these files through T7.10's harness). Every expected value is stated from a row of record 5.6
(table B.6, its frozen text and table B.7), which the case's `why` names; none comes from a start file, a probe or a
test. Release 1's start files give these answers for ever (F-7): a new case is a new row; a changed row after release 1
is an owner call (record 1.5). Locked by `../../golden-fixtures.sha256`.

## What the writer read

The record's 1.6, 4.2, 4.4, 4.5, 4.6, all of 5 (5.1 to 5.12), 6.10, 8.2, 10.3 and 11.3; the task's two briefs and
T7.0's value summary (working papers: a guide to what is needed, never a source of a value); for the form only:
`../import/PROVENANCE.md` and the head of `../import/cases.json`, the first 40 lines of
`../../readers/f11-update-log/PROVENANCE.md`, `../../golden-fixtures.sha256`, and the golden-manifest rows of
`tests/integration/repo-hygiene.test.ts`. For the second pass: the record's eight changed places at `f641529b` (its
diff against `728c75cf`) and the orchestrator's rulings sheet, which says which record text settles which point and is
no source of a value. For the fix round: the review of these files and the orchestrator's disposition of it (which say
what to change, and are no source of a value), and the record's changed places at `f617dae5` (all in 5.5). For the
second fix round: the reviewer's re-check and the disposition's section on it, and the record's changed places at
`baeef2fe` (5.5) and `2427aa02` (5.5, and the limits paragraph of 5.6).

Not read: `launchers/` (today's start files), anything under `src/` or `scripts/`, `tests/helpers/`, the launcher, apply
and script test files, T7.0's probes and reviews, P1's spike harnesses, and every other section of the record.

## The files

| File | Cases | What it holds |
|---|---|---|
| `schema.md` | | how to read every field |
| `drive.json` | | the twins, table B.7's lines, the two variables every started app is given (`startedEnv`), the stand-ins, the named drive states |
| `rule1.json` | 16 | rule 1 with no, one, two and three markers and the lowest free one; the fall-through's three reasons (`no-script`, `marker-not-created`, `markers-used`); a file and a dangling link at `updates/applying`; `/check` with the script present; the plain start with and without `updates/` |
| `counter.json` | 83 | the `unconfirmed.txt` read (valid forms; 64 and 65 characters; one field; a `;` line; `"` and `&`; `*`; `?`-prefixed lines; `%`, `!`, `$(...)`, backticks; a NUL byte, per twin); when the counter acts and the case rule; the count for every `launch-count.txt` content the record names; the write failing; the Windows in-flight probe and the bash files without one; (i) with a confirmation of this, another and a later system; (ii) the fallback and each of its ends; (iii) |
| `rule2.json` | 20 | `pick=only`, `pick=other`, `pick=first`; the start in place; odd artifact names; the case rule; nothing to restore; `/check` moving nothing; the `.command`'s folders before zips |
| `rule3-check.json` | 12 | rule 3 with and without `updates/`, three apps, a folder and a zip, under `/check`; `/check` with no `updates/`, no `update.log`, an `update.log`, a link at its name, a count pending, no app |
| `roots-env.json` | 15 | 29 hostile root names by 12 scenarios (each behaves as the plain root); the inherited environment (exported `failglob`, `noclobber`, `noglob`, `nullglob`, `dotglob`, `nocaseglob`; `COPYCMD=/-Y`; a missing `ComSpec`; `DATE`, `TIME` and `RANDOM` set) |

146 cases, 372 case-and-twin runs, and the roots (29 names by 12 scenarios, each for the twins the name applies to).
T7.10 writes the harness that reads them; nothing here is executable. There is no `open.json`: no point is open.
`today-lines.json` (below) is T7.10's file, not this writer's.

## How the values were stated

By hand, as literals in the task's authoring script (kept with the wave's working papers, `impl/p7/T7.0b/author/`),
which only lays them out as JSON. A second script (`check.mjs`, same place) reads the files back and holds them against
the record's own text: every section a `why` names is one of the sections above, every quoted row name stands in them,
every printed line is one of the backticked lines of table B.7 as that script reads them out of the record, every
expected log line is one of the 8 events of record 5.6's table with its fields in the table's order, every expected
`last-result.txt` line is valid under record 5.3's reader rule (or says why not), no `in-flight` line stands in a case
of a bash twin, no line is expected under `/check`, every root character the task lists has a root, and every fault
names something the drive before holds.

- **Printed lines**: table B.7, byte for byte, with the empty lines the frozen text puts around them (`echo.` /
  `echo`), and the `.cmd`'s `pause` where the record places it (in step (5)'s block, after counter (i) and (iii)).
- **Log lines**: record 5.6 "The start files' `update.log` events", framed as record 5.3 says; compared up to the time
  field. Each case states every line of the start, so a line too many fails as a line too few does.
- **The count** follows record 5.6 "Count" literally: the file text is compared, never computed with.
- **`pick=first`**: the log line and "one of the candidates"; `byNameOrder` names the one where the folder lists in name
  order (record 5.6 "Rule 2 as text").
- **A `fallback` line whose version is no SemVer** is stated as appended and as not valid for a reader
  (`ctr-ii-fallback-version-not-semver`).

## Twin differences, as the record makes them

- The `.cmd` skips the count while the root artifact is held (`count-in-flight-windows`,
  `count-in-flight-read-only-attribute`); the bash files have no probe and count (`count-running-app-bash-has-no-probe`).
- The `.cmd` waits for a key after counter (i) and (iii) and prints them in step (5)'s block; the bash files print them
  at the counter and never wait.
- A NUL byte: `2.0.0<NUL> tok` is a valid line for the bash files (`uv-nul-byte-bash`) and not for the `.cmd`
  (`uv-nul-byte-cmd`). **No NUL case is stated as equal across the twins.**
- The case rule: the `.cmd` folds the fixed parts of a name and takes the version as written; the bash files compare
  byte for byte (the `ctr-win32-...`, `ctr-bash-...`, `ctr-iii-...` and `r2-...` cases that name it).
- A link at `update.log` is not followed by the bash files' `/check` (`check-update-log-is-a-link`).
- The `.command` counts and picks `*.app` folders before zips, and its counter acts only on a root with no `*.app` and
  one zip.

## What the record did not decide or hold, and how it was ruled (2026-12-01)

The first writing raised three points for this folder; none is open now.

| Point | Ruling | Where it stands |
|---|---|---|
| O-9: the hostile root characters | **The task's brief is the source of the character list**, not a record row: space, `&`, `%`, `^`, `!`, `(`, `'`, `,`, `;`, `=`, `#`, `+`, `@`, `[ ]`, `{ }`, an umlaut, Cyrillic, CJK (by the ruling these are the list of the wave's carried fact CF-17). The roots stay as written. Six more roots (`$`, a backtick, `"`, `*` and `?`, a backslash, a leading `-`) are **bash-only**: they are run for sh and command alone, a Windows name cannot hold some of them, and their `why` is the quoting of the frozen bash texts (record 5.6) | `roots-env.json`: 23 roots for every twin, 6 marked `bashOnly` |
| O-10: today's lines | The `{"today": ...}` markers stay. T7.10 writes `today-lines.json` into this folder from `launchers/` at `23d4aad4` (the lines the record cites by file and line number, unchanged since `95e05214`), with its own provenance, before the start files are changed, and its harness resolves each marker against it (since the review's m-8, below: against a template of the printed line). This writer neither wrote nor read that file | `schema.md` |
| O-11: the two variables | Record 5.6 "The order" at `f641529b`: cmd `HILBERTRAUM_DRIVE_ROOT=%~dp0` with its trailing `\` and `HILBERTRAUM_MANIFESTS_DIR=%~dp0model-manifests`; bash the start file's folder as `cd "$(dirname "$0")" && pwd` prints it, with no trailing `/`, and that folder + `/model-manifests` | `drive.json` `startedEnv`; `env: root` on every start of an app (111 starts), the roots' scenarios included |

## The review and its fix round (`f617dae5`, 2026-12-01)

An independent reviewer (Opus 5.5) read the 146 cases against the record with a checker of its own, ran the record's
frozen read blocks, the cmd counter and rule 2 on scratch roots, and found the cases sound with limits. Two of its
points are this folder's; no expected printed line, log line or `last-result.txt` line changed.

| Point | Ruling | Where it stands |
|---|---|---|
| m-8: a `{"today": ...}` marker stands for printed output, which carries the root and the artifact names, not for source lines | accepted: `today-lines.json` holds templates of today's printed lines with `{root}`, `{app}` and `{apps}`, which T7.10 builds from the cited lines at `23d4aad4` and its harness fills per case; the harness states how it decodes console output (the code page). This writer still neither writes nor reads that file | `schema.md` |
| m-9 (a): a fault whose means changes the case | accepted: no fault's means plants, removes or changes an entry of the drive before | `schema.md`; `r1-marker-not-created` is a create denial on `updates/applying` (a folder planted at `launch-1` would make rule 1 take `launch-2` and resume); `count-not-written` and `ctr-ii-result-line-not-written` name a file that is there and now state that it stays byte for byte |

The reviewer's M-2 (hostile roots for the apply scripts) is `../journal-states/roots.json`, which holds the same 29
names as `roots-env.json`.

## The focused re-check and the second fix round (`2427aa02`, 2026-12-01)

The reviewer read the fix round again and closed its sample with limits. Two of its points touch this folder; no
expected value changed.

| Point | Ruling | Where it stands |
|---|---|---|
| N-1: under console code page 65001 the `.cmd`'s character test passes a lone non-ASCII byte | a recorded limit (`2427aa02`, 5.6's limits): harmless for the start files, since such a version names no file | no case depends on it: the one case whose `unconfirmed.txt` holds such a byte, `uv-damaged-only-in-the-rest-of-the-line`, holds it in the second field, which the version's test does not read |
| N-8: faults without a method note | every fault carries its `note` | the bash move faults of `ctr-ii-first-move-fails`, `ctr-ii-move-back-fails`, `r2-in-place-held` and `r2-in-place-other`: a stub of `mv` first on `PATH` (the frozen bash texts call `mv` by name); the cmd twin of each has its hold in the event |

## Not pinned here

Durations; today's lines (T7.10's `today-lines.json` holds their templates); the bash files' exit code after a start (they end in `exec` of the app); what the `.command`'s
unpack branch does with a zip; `setsid`, `nohup` and `trap '' HUP` of rule 1 (the cases assert that the resume was
started in `updates/applying` with the one argument `resume`); the recorded limit of the `.cmd` under a path holding
`%<a defined variable>%`, or `!` with `^` on a host with `DelayedExpansion=1` (record 5.6, 11.3: no line of the start
file runs there, which is no contract to hold).

## No key

No file here holds a key, a signature or a seed.
