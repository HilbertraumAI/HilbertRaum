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
| `rule1.json` | 38 | rule 1 with no, one, two and three markers and the lowest free one; the fall-through's three reasons (`no-script`, `marker-not-created`, `markers-used`); a file and a dangling link at `updates/applying`; `/check` with the script present; the plain start with and without `updates/`; T7.0e: a whole read-only drive, rule 1 beside two root apps and beside an app in `previous/`, three resumes then the fall-through, the app's mode that cannot change (sh), the markers used with no `date` (sh, command); T7.0e round 2: the environment the resume inherits (cmd); T7.0e round 3: the fall-through's two printing states with a standard output that cannot be written (closed, `/dev/full`, a dead pipe; sh, command), the `.command`'s first-run unpack with the same, a start by a relative path, rule 1's resume that lives on (the start never waits; every twin); T7.0e round 4: the same with the start file leading a session on a pty (sh, command); T7.0e round 5: the root's app without its execute bit (sh, where the file system keeps modes) |
| `counter.json` | 103 | T7.0e: a link at `confirmed/<UV>_*` (dangling, live), three counted starts, CE-F5 and CE-D1 as three starts, another Kit's app running, an underscore version carried by the root's app (never a valid UV: no count, also at a count of 2); the `unconfirmed.txt` read (valid forms; 64 and 65 characters; one field; a `;` line; `"` and `&`; `*`; `?`-prefixed lines; `%`, `!`, `$(...)`, backticks; a NUL byte, per twin and, for the bash files, per what their bash does with it); when the counter acts and the case rule; the count for every `launch-count.txt` content the record names; the write failing; the Windows in-flight probe and the bash files without one; (i) with a confirmation of this, another and a later system; (ii) the fallback and each of its ends; (iii); T7.0e round 2: (i) with the start file replaced while it waits at the pause (cmd); T7.0e round 3: (i) and (iii) with a standard output that cannot be written, `unconfirmed.txt` and `launch-count.txt` that cannot be read (sh, command); T7.0e round 4: (iii) with a folder at the root artifact's own name in `previous/` beside one other artifact (every twin, no `needs`) |
| `rule2.json` | 21 | `pick=only`, `pick=other`, `pick=first`; the start in place; odd artifact names; the case rule; nothing to restore; `/check` moving nothing; the `.command`'s folders before zips; T7.0e round 2: the no-app refusal with the start file replaced while it waits at its pause (cmd) |
| `rule3-check.json` | 14 | rule 3 with and without `updates/`, three apps, a folder and a zip, under `/check`; `/check` with no `updates/`, no `update.log`, an `update.log`, a link at its name, a count pending, no app; T7.0e: two apps, the first carrying UV; T7.0e round 2: two apps with the start file replaced while it waits at rule 3's pause (cmd) |
| `roots-env.json` | 26 | 29 hostile root names and (T7.0e) a `subst` letter root, by 12 scenarios (each behaves as the plain root); the inherited environment (exported `failglob`, `noclobber`, `noglob`, `nullglob`, `dotglob`, `nocaseglob`; `COPYCMD=/-Y`; a missing `ComSpec`; `DATE`, `TIME` and `RANDOM` set; T7.0e: `POSIXLY_CORRECT=1`, a `ComSpec` naming a file that does not exist; T7.0e round 3: an exported `CDPATH=.` and an exported `cd` function with a start by a relative path, a `TZ` far from UTC; T7.0e round 4: an exported `keyword` (`SHELLOPTS`) at a plain start and at a first count; T7.0e round 5: a cmd with delayed expansion on, in the root `wow!`) |

202 cases, 485 case-and-twin runs, and the roots (30 by 12 scenarios, each for the twins the root applies to); T7.0e
round 2's four cmd cases, round 3's 24 cases (46 runs), round 4's 4 cases (9 runs) and round 5's 2 cases (2 runs: 1
cmd, 1 sh) among them (their sections below).
T7.0e's addendum (22 cases and the `subst` root, in three batches; the draft at `dfc55289…`) has its own section below;
T7.10b folded each batch in, byte for byte.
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
  (`uv-nul-byte-cmd`). **No NUL case is stated as equal across the twins.** (T7.0e round 3, record `9925cc94`: valid for
  the bash files where their bash drops the byte, bash 4.3 and later; where it keeps it, as Bash 3.2 should, the `.cmd`'s
  answer, `uv-nul-byte-bash-keeps-nul`; each row runs only where its bash answers so, measured.)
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

## The start-file addendum (T7.0e, Δ-97, 2026-12-04)

Written by another writer than the folder's first: **Opus 5.5** (a fresh writer, task T7.0e). It never saw the start
files, the apply scripts, or the start-file tasks' papers. It worked from the design record alone, in three passes:

| Pass | Record commit | The record file's sha256 |
|---|---|---|
| the first writing | `0512787c` | `56c7741f05fea1d12267deb0f65432d4cfafa2fe7440ae6fb2371d6c677dbf21` |
| after the orchestrator's rulings, and batch 2 | `11d7b214` | `47843ae6f22006a69bffef016a1d22d759854e445a38790fb00100bcb35954d2` |
| batch 3, after the review | `d5df6a1e` | `76baf4cf17e8b3eaac5b4d4ad924578f323ccb6b38729754b9e8af522dab2c3c` |

Each later commit changed only the record rows named below. This folder's files were unchanged across the three.
The draft the orchestrator folded in is `impl/p7/T7.0e/draft/cases.json`, sha256
`dfc55289953ea4623d372c60a48968eabd40ef8b9a377472ad040abf43b022a9`.

**Where the scenarios came from.** Not from the record. They came from:
- the gap lists of the two start-file tasks (T7.4a, T7.4b), as the orchestrator's brief gave them;
- the orchestrator's batch 2 (G-10, G-11, G-12);
- the review's findings (batch 3).

The writer did not read those tasks' papers. **Only the expected values are independent of the code**: each comes
from a record row its `why` names. Where a request's premise disagreed with the record, the record won (D-1, below).

### What the writer read

- The record:
  - 5.6 in full, with tables B.6 and B.7;
  - 5.2, 5.3's head, 5.7, 5.8's head;
  - 5.11 "A slow first start", 10.3's model gaps, 10.6's spike 10 row, 11.3's start-file lines;
  - the diffs of `0512787c`, `11d7b214` and `d5df6a1e`.
- This folder at HEAD: `schema.md`, this file, `drive.json`, and the five case files.
- For vocabulary only: `../journal-states/schema.md` and T7.0c's schema additions.
- To understand scenario 7, never as a value: the plan's PA-234 and CE-D1 sentences, and entry decision D-2.
- For batch 3: the review (`impl/p7/T7.0e/review.md`).

### What the writer did not read

- `launchers/` (the start files and the apply scripts);
- the start-file and apply-script tasks' papers (T7.2, T7.3, T7.4a, T7.4b);
- T7.10 and T7.10b, the synced-folder reviews and analysis;
- `tests/helpers/` and the integration tests;
- `today-lines.json`, which is built from today's start files: exported with the folder, deleted unread.

### What it added

22 cases and one root. With them the folder holds 168 cases, 424 case-and-twin runs, and 30 roots by 12 scenarios.

| File | Cases |
|---|---|
| `rule1.json` | `r1-marker-not-created-read-only-drive`; `r1-resume-before-two-root-apps`, `r1-fallthrough-then-two-apps`, `r1-resume-with-an-app-in-previous`, `r1-fallthrough-with-an-app-in-previous-no-fallback`; `r1-three-resumes-then-fallthrough`; `plain-start-app-mode-cannot-change` (sh); `r1-markers-used-no-date` (sh, command) |
| `counter.json` | `ctr-i-confirmed-is-a-dangling-link`, `ctr-i-confirmed-is-a-live-link`; `ctr-three-counted-starts-then-fallback`, `ctr-ce-f5-confirmed-elsewhere-three-starts`; `ctr-ce-d1-three-held-starts` (cmd), `ctr-another-kit-running-three-starts` (cmd); `uv-underscore-root-carries-it`, `uv-underscore-root-carries-it-count-2` |
| `rule3-check.json` | `r3-two-apps-first-carries-uv` |
| `roots-env.json` | cases `env-bash-posixly-correct-resume`, `-count`, `-marker-not-created` (sh, command); `env-cmd-comspec-names-a-missing-file-resume`, `-count` (cmd). Root: `subst-drive-root` (cmd, `kind: subst`) |

### The STOPs and how they were ruled (2026-12-04)

| Point | Ruling | Where it stands |
|---|---|---|
| STOP-R1: the bash start files under an inherited `POSIXLY_CORRECT=1` (the record had no rule; in POSIX mode a failed redirection on the special builtin `:` ends the shell, so rule 1's marker line would end the file silently) | the orchestrator measured it in WSL, bash 5.2 (exit 1, no output). The owner cleared POSIX mode at the top of both bash files: the line after the options line is `unset POSIXLY_CORRECT; set +o posix` (record `11d7b214`) | `env-bash-posixly-correct-marker-not-created` pins the line; `-resume` and `-count` guard "behaves as without it" |
| STOP-R2: a read-only mount at step (5)'s `chmod` | record `11d7b214` quotes today's `chmod +x "$APP" 2>/dev/null \|\| true`. A harness cannot make such a mount without root | `r1-marker-not-created-read-only-drive` uses a permission-bit refusal. The review's M-1 added the `mode` fault and `plain-start-app-mode-cannot-change` (sh) |
| S1 `needs: file-symlink` | adopted | the two link cases |
| S2 `printedOnly` | dropped: the harness's printed-lines comparison already rejects a stray line (T7.4a's run failed on cmd's extra "Access is denied."). After the review, `schema.md`'s `printed` says so (m-1) | no key |
| S3 `kind: subst`, S4 the outside folder, S5 the `steps` sentence | adopted, as `journal-states` has them; reworded after the review (m-2, m-3, m-4) | `schema.md` |
| D-1: G-11 asked for the counter to act on a version holding `_` | the record makes such a version no valid `UV`: 5.6 "The `unconfirmed.txt` read" and "When it acts", 5.3's version test, and 5.2's `confirmed/<v>_*` argument. The cases follow the record, against the request's premise; the reviewer confirmed it | `uv-underscore-root-carries-it`, `-count-2`: no count, no message, no fallback |
| O-1: no record line on a second Kit | the record's 11.3 line at `d5df6a1e`: starts another Kit's app swallows are counted, and three of them fall back | `ctr-another-kit-running-three-starts`'s `why` cites it |

### The review (Fable 5.2, 2026-12-04) and batch 3

Verdict: sound with limits, no blocker. All 21 entries of the first two batches were traced to their rows, and the
fold was clean.

| Point | Disposition |
|---|---|
| M-1: the guarded `chmod` pinned by no case | `schema.md` fault `op: "mode"` (a stub `chmod` first on `PATH` that prints one line on stderr and fails for the named file); case `plain-start-app-mode-cannot-change` (sh; the record gives the guarded `chmod` for the `.sh` only, so `command` does not apply) |
| M-2: the cmd link rows skip where no file symbolic link can be made | the orchestrator's: a CI and admin-session check, not a golden change |
| m-1 | `printed`: the output, stdout and stderr together, is exactly the listed items plus the `afterListed` line where it applies |
| m-2, m-3, m-4 | S3, S4 and S5 reworded |
| m-5 | the record's 11.3 line (O-1) |
| m-6 | the other system's artifact planted at CE-F5's root; no expected value changed (each twin counts by its own glob) |
| m-7 | this section |
| m-8 | `schema.md` fault `op: "no-program"` (a stub that exits 127) and a log entry `{"text", "time": "empty"}`; case `r1-markers-used-no-date` (sh, command): `hr_log` writes its line once, with an empty `t=` |

### Not pinned here (T7.0e)

- **A read-only mount.** No case makes one (it needs root). The `mode` fault stands for its failing `chmod`.
  Chmod-made faults, and the whole-drive case's `chmod -R a-w`, hold only under a harness that does not run as root.
- **The cmd twin of the two link cases**, wherever the host cannot make a file symbolic link: skipped and counted,
  and so pinning nothing there (M-2). That cmd counts a dangling link at `confirmed/<UV>_*` is the record's word
  ("in all three start files"), not a measurement here.
- **macOS for the POSIX pin.** The divergence was measured under bash 5.2 (WSL) only. The macos leg's Bash 3.2 runs
  it first. A 3.2 that did not end there would make the `command` row green either way.
- **Today's lines** (the head, the counts, step (5) beyond the frozen texts), held by the record by line number
  only. The `ComSpec` cases rest on them reading no `%ComSpec%`, as the older `env-cmd-comspec-missing-*` do. The
  `no-program` stub assumes they call no `date`. (Since T7.0e round 5 the `.cmd`'s head and bash step (5)'s
  `chmod` line, which the record states inline, are held: its section below.)
- **The `.command`'s mode change** (the record gives the guarded `chmod` for the `.sh` only); rule 2's start in place
  with a failing `chmod`.
- Durations, and the order a non-NTFS folder lists in. `r3-two-apps-first-carries-uv`'s "first listed" holds where
  the folder lists in name order. Its end does not depend on the order.

No file of this addendum holds a key, a signature or a seed.

## T7.0e round 2: replaced while it waits, and the resume's environment (2026-12-04)

Written by **Opus 5.5** as T7.0e round 2 together with T7.10b round 12: one writer for the cases and for the harness
support they need, against the record at `447d91b5` (`docs/app-updates.md` sha256
`ba3628635b63ba33f7de2706375ac004894527e73fd6b34840a191076a4b1028`). Unlike the folder's earlier writers, this one had
read the start file under test (`launchers/Start HilbertRaum.cmd` as T7.4a's round 3 left it, sha256 `bda09781...`), the
harness, and the first Fable review of that start file (`impl/p7/T7.4a/review.md`). **The expected values are still the
record's:** the three rows replaced at a pause take their whole `expect` from their twins by `sameAs` (values written by
T7.0b, unchanged here); the two rules their kind adds are 5.6 "Every path ends in one parsed block" ("no path reads a
line after the block it ends in"); the resume's environment is 5.6 "Why the prefix" with 5.6 "The order" and the frozen
text of "Rule 1, `Start HilbertRaum.cmd`", and its other values are `r1-first-resume`'s.

**The review findings** (T7.4a's first Fable review, sections 4 and 8):
- **M-2:** "Every path ends in one parsed block" was held by no row. The harness starts every start file with stdin
  ignored, so cmd's `pause` never waits; T7.4a's M96 (step (5)'s `exit /b 0` dropped) and the review's RA (step (5)'s
  parentheses dropped) were green on every golden.
- **m-2:** the `(goto) 2>nul & ` prefix's measured side effect was held by no row; T7.4a's M08 (the prefix dropped) was
  green on every golden.

**What it added** (the schema's "The event" `cmd.replaceAtPause`, and `started`'s `env` map on an apply):

| File | Case | Twin of | What it holds |
|---|---|---|---|
| `counter.json` | `ctr-i-confirmed-on-this-system-replaced-at-pause` | `ctr-i-confirmed-on-this-system` | counter (i)'s `UPD-LAUNCH-CANT-START` pause, then step (5)'s start: the app starts once, exit 0, no decoy line |
| `rule3-check.json` | `r3-two-apps-replaced-at-pause` | `r3-two-apps` | rule 3's refusal: exit 1, nothing started, no decoy line |
| `rule2.json` | `r2-nothing-in-previous-replaced-at-pause` | `r2-nothing-in-previous` | today's no-app refusal: its printed lines and exit 1, no decoy line |
| `rule1.json` | `r1-resume-gets-the-starting-environment` | `r1-first-resume` (drive) | `COPYCMD=/-Y` inherited, `HILBERTRAUM_DRIVE_ROOT`, `HILBERTRAUM_MANIFESTS_DIR` and `N` not: the resume sees `COPYCMD` = `/-Y` and none of the three |

All four are cmd only: the record gives the bash files no such rule (5.6: a running `bash` keeps reading the old file
through its open descriptor), and the `env` map is the cmd apply-recorder's to record.

**The proofs** (each mutant a copy of `bda09781...` with one change; T7.4a's and the review's mutants ported from their
round-2 copies, the two files differing in the head comment's lines 18-22 alone; the harness's command line, each run
with a scratch TEMP of its own; `impl/p7/T7.0e/round-2/`):

| Start file | New row | Its twin (the goldens before) |
|---|---|---|
| the tree's `bda09781...` | all four pass | pass |
| M08, the `(goto) 2>nul & ` prefix dropped | `r1-resume-gets-the-starting-environment` red: the resume inherited no `COPYCMD`, but both variables and `N` | `r1-first-resume` green |
| M96, step (5) without its `exit /b 0` | row 1 red: the decoy's marker (the app started, then the decoy's lines ran) | green |
| RA, step (5)'s parentheses dropped | row 1 red: no app started, the decoy's marker | green |
| RD, rule 3's block without its `exit /b 1` | row 2 red: the decoy's marker, exit 0 | red already (it reads on to step (5)) |
| NA, the no-app block without its `exit /b 1` | row 3 red: the decoy's marker, exit 0 | red already (exit 0) |
| RE, rule 3's `pause` and `exit /b 1` moved after its block | row 2 red: the decoy's marker | green |
| NB, the no-app block's `pause` and `exit /b 1` moved after it | row 3 red: the decoy's marker | green |

The harness's own teeth: a copy with the rename switched off fails rows 1 to 3 ("does not hold the decoy's bytes"); a
copy whose rename always fails ends row 1 as a harness error; a start file without counter (i)'s `pause` fails row 1
("the start ended before its output ended in cmd's pause prompt").

**Not pinned here (round 2):**
- Rule 1's block and rule 2's start in place have no pause to hold them open: no row replaces the start file there. The
  record's spike 10b part 2 measurement of the block form is their evidence (the review's M-2).
- Counter (iii)'s pause: it stands in the same step (5) block as (i)'s, which row 1 holds.
- `LockBatchFilesWhenInUse` = 1: every row ran at 0, the box's value; no row here runs at 1.
- A rename the box's antivirus holds for longer than the harness's retry: a harness error, never a pass.

No file of this round holds a key, a signature or a seed.

## T7.0e round 3: the bash start files' gaps from their first Fable review (2026-12-04)

Written by **Opus 5.5** as T7.0e round 3 together with T7.10b round 13 (the harness support), against the record at
`ef303cfb` (`docs/app-updates.md` sha256 `bf9bbfbf230e5d133177da20dcf4b3849230f79b0fd6bf9fa5dcbb3d067e01e5`; the rows
used were ruled at `9925cc94` and `ef303cfb`). Like round 2's writer, this one had read the start files under test
(`launchers/start-hilbertraum.sh` sha256 `8ea24b1d...`, `launchers/Start HilbertRaum.command` `74a0e885...`, T7.4b round
6), the harness, and the review (`impl/p7/T7.4b/review.md`). **The expected values are still the record's**: every new
case but three takes its whole `expect` by `sameAs` from a case written before it, and the `why` names the row that
makes that end hold under the case's event; the three m-6 cases state their ends from 5.6 "Count" and "The
`unconfirmed.txt` read".

**The review findings** (T7.4b's first Fable review):
- **M-1:** a message that cannot be written ended the start file before it started the app; the record now has every
  message before the start in `( ... ) 2>/dev/null || true` (`9925cc94`) and the `.command`'s first-run unpack notice in
  `( echo "..." ) 2>/dev/null || true` (`ef303cfb`). No row closed a start's output: T7.4b's `sh-msg-bare`, `cm-msg-bare`
  and `cm-unpack-notice-bare` were green on every golden.
- **M-2:** `uv-nul-byte-bash` holds only where bash drops a NUL from what `read` returns (4.3 and later); the record's
  limits paragraph now says so per bash version (`9925cc94`).
- **m-2:** the root line now reads `CDPATH='' command cd "$(command dirname "$0")" && command pwd` (`9925cc94`); no row
  started a start file by a relative path, so `sh-root-today` and `cm-root-today` were green.
- **m-6:** no row made a drive file unreadable; the review's RC and RI (the `|| true` of the two reads dropped) were green.
- **m-7:** the `BASHOPTS` rows on a Mac ("Not pinned here", below).
- **m-9 / PA-1:** no row held "the launcher never waits"; the foreground resume (the review's MB) was green.
- **Wish (probe 21):** a `TZ` with the logged hour compared. Done (`env-bash-tz-far-from-utc-count` and the schema's bash
  time rule). Not done: `trap '' HUP` as a session leader (probe 14: a pseudo-terminal, `script(1)`, whose options
  differ on macOS) and two writers through `hr_log` (probe 15: a race a single row shows in 78 of 2,400 lines at best).

**What it added** (schema.md: the needs `bash-drops-nul`, `bash-keeps-nul`, `bash-func-env`; the event keys
`bash.stdout`, `bash.byRelativePath`, `applyLives`; the fault `unreadable`; `log`'s bash time rule; `started`'s bash root
form as the record now gives it):

| File | Cases | Twins | Event | Expected end |
|---|---|---|---|---|
| `rule1.json` | `r1-markers-used-stdout-closed`, `-full`, `-dead-pipe`; `r1-no-script-stdout-*` | sh, command | `bash.stdout` | `sameAs` the plain case: its log line, the app started |
| `rule1.json` | `plain-start-first-unpack-stdout-*` | command | `bash.stdout` (a first start: no unpack cache) | `sameAs` `plain-start-no-updates-folder`: the zip unpacked once, its app started |
| `rule1.json` | `plain-start-by-relative-path` | sh, command | `bash.byRelativePath` | `sameAs` `plain-start-no-updates-folder` (the control of the two below) |
| `rule1.json` | `r1-first-resume-start-never-waits` | cmd, sh, command | `applyLives: 2s` | `sameAs` `r1-first-resume`, the start ended before the resume |
| `counter.json` | `ctr-i-confirmed-on-this-system-stdout-*`, `ctr-iii-previous-empty-stdout-*` | sh, command | `bash.stdout` | `sameAs` the plain case |
| `counter.json` | `uv-unreadable-no-count` | sh, command | `unconfirmed.txt` unreadable | no UV: no count, no line, the app started, the file kept |
| `counter.json` | `count-unreadable-reads-as-0` | sh, command | `launch-count.txt` unreadable, writable (count 2) | read as 0: `counter n=1`, rewritten `1 1.1.0` ("Count": an unreadable file reads as 0 and is rewritten as `1 <UV>`) |
| `counter.json` | `count-unreadable-not-written` | sh, command | the same, and not writable (mode 000) | read as 0, the write fails: `counter-skip reason=not-written`, the file kept (count-not-written's end) |
| `counter.json` | `uv-nul-byte-bash-keeps-nul` | sh, command | needs `bash-keeps-nul` | `sameAs` `uv-nul-byte-cmd`: no count, no line |
| `roots-env.json` | `env-bash-cdpath-relative-start`, `env-bash-cd-function-relative-start` (needs `bash-func-env`) | sh, command | `bash.byRelativePath`, `env` | `sameAs` `plain-start-no-updates-folder` |
| `roots-env.json` | `env-bash-tz-far-from-utc-count` | sh, command | `env` `TZ=JST-9` | `sameAs` `count-1-gives-2`, its time UTC |

**Changed:** `uv-nul-byte-bash` gains `needs: ["bash-drops-nul"]` and its `why` quotes the record's sentence as it now
stands (its _Was:_ given there); its values are unchanged.

**The proofs** (each mutant a copy of the start file under test with one change, `impl/p7/T7.0e/round-3/mut/`; swept in
WSL, Ubuntu 24.04, bash 5.2, against the new rows and their plain twins; the cmd row on the box):

| Mutant (sha256) | New rows red | Plain twins |
|---|---|---|
| `sh-msg-bare` `f470de69` / `cm-msg-bare` `fbd20712` (T7.4b round 5) | the six fall-through rows of its twin | green |
| `sh-msg-i-bare` `3c8de089` / `cm-msg-i-bare` `852c1d51` | the three counter (i) rows of its twin | green |
| `sh-msg-iii-bare` `93c4218e` / `cm-msg-iii-bare` `447578aa` | the three counter (iii) rows of its twin | green |
| `cm-unpack-notice-bare` `4298072a` (T7.4b round 6; round 5's file) | the three unpack rows and the twelve other `[command]` output rows (each is a first start) | green |
| `sh-root-today` `c2049c75` / `cm-root-today` `a999495b` (T7.4b round 5) | `env-bash-cdpath-relative-start`, `env-bash-cd-function-relative-start` of its twin | green, and `plain-start-by-relative-path` green |
| RC-sh `c5c05882` / RC-cm `48d7ca86` (the review's RC and its twin) | `uv-unreadable-no-count` | green |
| RI-sh `b3895a34` / RI-cm `de63d165` | `count-unreadable-reads-as-0`, `count-unreadable-not-written` | green |
| `sh-r1-foreground` `d23b0461` / `cm-r1-foreground` `d1117082` (the `&` removed) | `r1-first-resume-start-never-waits` | `r1-first-resume` green |
| `cmd-r1-wait` `cdcd9722` (`start "" /min /wait`, a copy of `Start HilbertRaum.cmd` `bda09781...`) | `r1-first-resume-start-never-waits [cmd]` | `r1-first-resume` green |
| RU-sh `c76a9c96` / RU-cm `bb4162b5` (the log's `date` without `-u`) | `env-bash-tz-far-from-utc-count` on any host; in WSL, whose local time is not UTC, every row whose start logs a line too (the bash time rule) | red too in WSL (the rule holds on every bash row); on a host at UTC only the `TZ` row |

The NUL pair has no start-file mutant: which of the two runs is the host's bash's answer (WSL: `uv-nul-byte-bash` runs
and passes, `-keeps-nul` skips; the macOS leg's `/bin/bash` 3.2 should run the other).

**The harness's own teeth** (a copy of the harness with one means switched off; its rows, against the start files
under test): the start's output left to the harness's file: all 27 output rows fail; a dead pipe whose reader lives on:
the dead-pipe rows skip, counted (the host probe sees the writer live); the relative start off: the three relative rows
fail; the relative start by bash's own `exec` (which hands the kernel an absolute name): a harness error; `applyLives`
off: the never-waits row fails on all three twins; the unreadable mode off: a harness error; the bash facts' skip off:
`uv-nul-byte-bash-keeps-nul` fails in WSL; the exported function kept from the start: its row fails; the bash time rule
off: RU-sh and RU-cm pass `env-bash-tz-far-from-utc-count`.

**Not pinned here (round 3):**
- Where each new row skips, per system: the macOS leg has no `/dev/full` (the `-full` rows skip there, both twins);
  under Git Bash (the local sh leg) a dead pipe does not end its writer by SIGPIPE and a mode denies no read (those rows
  skip); exactly one of the two NUL rows runs per bash, and `env-bash-cd-function-relative-start` skips where the bash
  takes no `BASH_FUNC_cd%%`.
- A real desktop session's output (M-1's file manager): the three outputs stand in for it.
- `trap '' HUP` under a terminal's hang-up, two writers at once (above).

No file of this round holds a key, a signature or a seed.

## T7.0e round 4: the golden gaps from the second Fable review of the bash start files (2026-12-05)

Written by **Opus 5.5** as T7.0e round 4 together with T7.10b round 14 (the harness support), against the record at
`ea9281ce` (`docs/app-updates.md` sha256 `54b4b8bc8a35cc6fb97bf1b226ab96f36a2e87fa58b0b40c2794a0331900dde8`). This writer
had read the start files under test (T7.4b round 7: `launchers/start-hilbertraum.sh` sha256 `d9c69257...`,
`launchers/Start HilbertRaum.command` `7ec94d0c...`, `launchers/Start HilbertRaum.cmd` `bda09781...`), the harness and
the review (`impl/p7/T7.4b/review-2.md`). **The expected values are the record's**: three new cases take their whole
`expect` by `sameAs` from a case written before them, and the `why` names the row that makes that end hold under the
case's event; the fourth states its end from 5.6 "At `n` = 3 (ii)" and "(iii)".

**The review findings** (T7.4b's second Fable review):
- **R2-m4:** an exported `SHELLOPTS` holding `keyword` made bash take `export HILBERTRAUM_DRIVE_ROOT="$DIR"` as a bare
  `export`: the app started without its two variables on every path that logs nothing, and every path that logs ended
  at `hr_log` with no app. The record's guard line now carries `+o keyword` (5.6 "How the order stands in the files",
  `ea9281ce`; `apply.sh`'s body line too, 5.5). No row inherited `keyword`.
- **R2-m6:** counter (ii)'s "no entry at the root artifact's own name" had one row, which needs `fs-folds-case`, so no
  Linux leg held it for the `.sh`; review mutant m3 (the third test removed) was green on both bash twins.
- **R2-m5 (a):** no row ran a start file as the leader of a terminal's session, so `trap '' HUP` (review mutant m1) was
  green; the round-3 wish (a pty through `script(1)`) is done here for Linux. **(b)**, a committed test of 5.6's frozen
  text against the files, is `tests/integration/launcher-frozen-text.test.ts` (no golden: it reads the record itself).

**What it added** (schema.md: the event key `bash.sessionLeader`; `env`'s `SHELLOPTS` rule, the harness's proof that the
variable reached the start file's own bash):

| File | Cases | Twins | Event | Expected end |
|---|---|---|---|---|
| `roots-env.json` | `env-bash-keyword-plain-start` | sh, command | `env` `SHELLOPTS=keyword` | `sameAs` `plain-start-no-updates-folder`: the app gets both variables, nothing printed |
| `roots-env.json` | `env-bash-keyword-first-count` | sh, command | the same, a first count (a path that logs) | `sameAs` `uv-valid-first-count` |
| `counter.json` | `ctr-iii-entry-at-root-name-in-previous` | cmd, sh, command | a third count; `previous/` holds `{app:1.0.0}` and an empty folder named `{app:1.1.0}` | (iii): the message (cmd: and its pause), `counter n=3`, `counter-stop reason=nothing-to-restore`, nothing moved, the folder and the previous file kept |
| `rule1.json` | `r1-first-resume-session-leader` | sh, command | `bash.sessionLeader`, `applyLives: 2s` | `sameAs` `r1-first-resume`, the resume living its 2 s after the session's leader ended |

How (iii) was checked for each twin before it was written: a folder is no artifact for any twin (the `.cmd`'s
`for %%f in ("…\HilbertRaum-*-portable.exe")` lists files only; the bash files count `previous/` entries with `[ -f ]`, and
the `.command`'s `previous/*.app` glob does not match a name ending in `.app.zip`), so `previous/` holds exactly one
artifact, which does not carry `UV`; the third test, `if exist "%~dp0updates\previous\%RNN%"` / `[ -e … ]`, answers yes
for a folder, so (ii) does not hold and (iii) does.

**The proofs** (copies only: `impl/p7/T7.0e/round-4/mut/`; the bash rows swept in WSL, Ubuntu 24.04, bash 5.2, against
the new rows and their twins; the cmd row on the box):

| Mutant (sha256) | New rows red | Twins |
|---|---|---|
| the files at `ef303cfb` (`8ea24b1d...`, `74a0e885...`: the guard line without `+o keyword`) | `env-bash-keyword-plain-start` (both variables unset, `export`'s list printed), `env-bash-keyword-first-count` (no line, no app), both twins | `plain-start-no-updates-folder`, `uv-valid-first-count` green |
| m3, counter (ii)'s third test removed: sh `425c7b28`, command `516f7fb2`, cmd `d0601911` (mine: `if defined RN if exist "%~dp0updates\previous\%RNN%" set "CMSG=NOTHING"` removed) | `ctr-iii-entry-at-root-name-in-previous` on each twin (bash: a `fallback` line and `counter-stop reason=move-failed`; cmd: the fallback ran, `counter-fallback` logged and the previous version started) | `ctr-ii-fallback`, `ctr-iii-previous-empty` green |
| m1, `trap '' HUP` removed: sh `a1afc8c6`, command `0741c07d` | `r1-first-resume-session-leader`, both twins, in 3 of 3 sweeps (the resume never started) | `r1-first-resume`, `r1-first-resume-start-never-waits` green |

**The harness's own teeth** (a copy of the harness with one means off, against the start files under test): the
inherited `SHELLOPTS` dropped from the spawn: every row that inherits one fails (the two new rows and the four
`noclobber`/`noglob` rows, both twins: "started with braceexpand:hashall:interactive-comments, without …"); the pty off
(the start file run by the plain detached spawn): the session row fails ("no session's leader on a terminal"); the pty
made but the start file a child of `script(1)`'s shell: the session row fails ("the start file's bash is not the
session's leader"). In both pty teeth the resume lived: only the proof tells them from the row.

**Where the new rows skip, per system:** `r1-first-resume-session-leader` runs where util-linux `script` makes a pty
session (the ubuntu leg; WSL), and skips, counted, on the macOS leg (BSD `script`) and under Git Bash (no `script`):
measured by the harness each run, never read from a name. The other three run on every leg of their twins. Every macOS
answer here is read, not run (no Mac).

**Not pinned here (round 4):** the app a resume starts staying in the terminal's session without `setsid` (no row
starts a real app from a resume); a real terminal emulator's window close, and macOS's Terminal (spike 3).

## T7.0e round 5: the `.cmd`'s head and whole-file rules, and bash step (5)'s `chmod` (2026-12-05)

Written by **Opus 5.5** as T7.0e round 5 together with T7.10b round 15 (the harness support), against the record at
`053efe0a` (`docs/app-updates.md` sha256 `3e087d05e9ce0fb9db1694f13da0ec5cc46f003c6fcbc82e5bd7a5623c57a6cd`). This writer
had read the start files under test (`launchers/Start HilbertRaum.cmd` sha256 `bda09781...`, `start-hilbertraum.sh`
`d9c69257...`, `Start HilbertRaum.command` `7ec94d0c...`), the harness and the review (`impl/p7/T7.8a/review-1-f7.md`).
**The expected values are the record's**: one new case takes its whole `expect` by `sameAs`, and the `why` names the
rows that make that end hold under the case's event; the other states its end from 5.6 "How the order stands in the
files" (bash step (5): today's `chmod +x "$APP" 2>/dev/null || true` and `exec`).

**The review findings** (T7.8a's first Fable review of F-7):
- **m-1:** the `.cmd`'s head (5.6 "The order": `setlocal enableextensions disabledelayedexpansion`, then
  `set "COPYCMD="`) and its whole-file rules (no label, no `goto` or `call` that names one; every `pause` and every
  `start` in a parenthesised block that ends in `exit /b`) were held by no test: the review's c1234 passed the
  frozen-text test and every cmd row. Under delayed expansion on, in a root named `wow!`, the tree's file worked and a
  bare `setlocal` ended "Could not find".
- **m-2:** bash step (5)'s `chmod` line was held by no test: the review's b8 (the line removed) passed the frozen-text
  test and every bash row, since every stand-in app is planted with its execute bit.

The text half of both is `tests/integration/launcher-frozen-text.test.ts` (no golden: it reads the record itself): the
head as the file's first two commands, the label, `goto` and `call` rules, the `pause` and `start` block rule, and the
`chmod` line right before the `exec` line of `start-hilbertraum.sh`.

**What it added** (schema.md: the need `fs-keeps-modes`; `before.root`; `x: false` on a stand-in, with the harness's
proof before the start; the event key `cmd.delayedExpansion`, with its proof; `is` with `x: true`):

| File | Case | Twins | Event | Expected end |
|---|---|---|---|---|
| `roots-env.json` | `env-cmd-delayed-expansion-bang-root` | cmd | `cmd.delayedExpansion` at the root `wow!` (`before.root: bang`) | `sameAs` `plain-start-no-updates-folder` (5.6 "The order"; "The fall-through"'s known limit names `!` with `^` only) |
| `rule1.json` | `plain-start-app-without-execute-bit` | sh (`needs: fs-keeps-modes`) | a plain start, the root's AppImage planted with `x: false` | the app started with both variables, nothing printed or logged, `updates/` not made; afterwards the AppImage has its execute bit |

How the twins were checked before writing: the record gives the `chmod` to bash step (5) and the `.command` its
unpack branch ("or the `.command`'s unpack branch and start, unchanged"), and the `.command` holds no `chmod` line: so the
row is `sh` only, as `plain-start-app-mode-cannot-change` is. The cmd row's root holds `!` without `^`, the one form of
`!` the record's limit leaves out.

**The proofs** (copies only: `impl/p7/T7.0e/round-5/mut/`; the cmd row on the box, the sh row in WSL, Ubuntu 24.04,
bash 5.2):

| Mutant (sha256) | New row red | Twins |
|---|---|---|
| c1234-combined `8617ef8e` (T7.8a's: a bare `setlocal`, no `set "COPYCMD="`, two labels, a `goto`, a `call :label`) | `env-cmd-delayed-expansion-bang-root`: "Could not find the HilbertRaum app on this drive.", exit 1, nothing started | `plain-start-no-updates-folder` green |
| b8-no-chmod `7050972e` (T7.8a's: the `chmod` line removed) | `plain-start-app-without-execute-bit`: bash's "Permission denied" printed, nothing started, no execute bit | `plain-start-no-updates-folder`, `plain-start-app-mode-cannot-change` green |

**The harness's own teeth** (a copy of the harness with one means off, against the start files under test):
`/v:on` dropped from the spawn: the cmd row fails ("its output went to the name as written"); the fact
`fs-keeps-modes` met on every host: under Git Bash and on a drvfs folder in WSL (no mode kept) the sh row is the
harness's error (the planting's own proof: the twin's bash takes the file as an executable), never a pass; the fact and
that proof both off, on drvfs: b8 passes, which is what the row would be without them; the `x: false` planting off
(the file left executable): the harness's error.

**Where the new rows skip, per system:** `plain-start-app-without-execute-bit` runs on the ubuntu leg (ext4: measured
in WSL) and, read and not run, on the macOS leg (APFS keeps modes, and its `[sh]` twin runs there); under Git Bash on
NTFS it skips, counted (measured). `env-cmd-delayed-expansion-bang-root` runs on the windows legs.

**Not pinned here (round 5):** the head under the registry value `DelayedExpansion=1` itself (`/v:on` stands in for it,
as in T7.8a's probe; no system setting is changed); `COPYCMD` left as inherited (equivalent while every `move` carries
`/y`: T7.4a review M97); a root holding `!` with `^`, or `%<a defined variable>%` (the record's limit: no line runs);
the `.command`'s mode change (the record gives it no `chmod`); the block scan of the frozen-text test follows cmd's
grouping only as far as this file needs (its head comment says how far; a file it cannot follow fails it).

No file of this round holds a key, a signature or a seed.

## T7.10b round 16: a path no key names fails the row (2026-12-05)

Written by **Opus 5.5** as T7.10b round 16, after T7.8a's class-B review (M-2: a start file that made one more file at
the drive root, in `updates/` or in the folder it was started from passed every start-file row) and the orchestrator's
ruling of 2026-12-05 (the schema is the test contract; the record, the start files and the cases do not change). Only
`schema.md` changed: the last paragraph of "The expected end" now says that a path that was not on the drive before the
start and that no key of the case names fails the row, which keys name a path, and that the folder the start file was
started from holds nothing new afterwards; the sentence it replaces stands there as its _Was:_. No case, no expected
value and no count changed (202 cases, 485 case-and-twin runs). The harness holds it (`judgeNewPaths`,
`judgeStartFolder`).

Against the start files at `9d8a02a3` (`Start HilbertRaum.cmd` `bda09781...`, `start-hilbertraum.sh` `d9c69257...`,
`Start HilbertRaum.command` `7ec94d0c...`) every start-file row passes as before: cmd 167, 2 skipped (the two link
cases; the box, the harness's command line); sh 193, 1 host skip, 1 skipped run; command 201, the same two (WSL, a
Mac's `uname` and `sysctl` stood in). So no case needs a path the record names and the case does not. Red where they
were green: T7.8a's stray copies of `start-hilbertraum.sh` (D, an empty file at the root under `--check` and before
the app's start: 166 of 193 sh rows, the other 27 never reach either line; C, an empty file in the working folder: 193
of 193), and a copy of the `.cmd` that writes an empty file at the root under `/check` (10 of 169 cmd rows: the six
`/check` cases that reach the report and four roots' rows of the two `check-*` scenarios).

The journal cases (`../journal-states/`) keep their `only` lists and their schema's "A path no key names is not
asserted."

## Not pinned here

Durations; today's lines (T7.10's `today-lines.json` holds their templates; of them, the `.cmd`'s head and bash step
(5)'s `chmod`, which the record states inline, are `launcher-frozen-text.test.ts`'s since T7.0e round 5, with one row
each for what they do); the bash files' exit code after a start (they end in `exec` of the app); what the `.command`'s
unpack branch does with a zip; `setsid` and `nohup` of rule 1 (the cases assert that the resume was started in
`updates/applying` with the one argument `resume`, since T7.0e round 3 that the start file ended before it did, and since
round 4 that it lives on after the start file, the leader of a pty session, has ended: `trap '' HUP`'s own row, Linux
only; the words themselves are `launcher-frozen-text.test.ts`'s); the recorded limit of the `.cmd` under a path holding
`%<a defined variable>%`, or `!` with `^` on a host with `DelayedExpansion=1` (record 5.6, 11.3: no line of the start
file runs there, which is no contract to hold).

The options line's `shopt` half on a Mac (T7.4b Fable review m-7): the cases that export `BASHOPTS`
(`env-bash-failglob-plain-start`, `env-bash-failglob-counter-iii`, `env-bash-nullglob-dotglob`,
`env-bash-nocaseglob-is-switched-off`) prove nothing under the Mac's `/bin/bash` 3.2, which has no `BASHOPTS` (bash's
NEWS gives it to bash 4.1): there it is an ordinary variable, and the `[command]` rows pass with or without the options
line. Only the ubuntu leg (and a bash 4.1 or later wherever the `[sh]` twin runs) holds that line's `shopt` half; the
`SHELLOPTS` rows hold its `set` half on both legs.

## No key

No file here holds a key, a signature or a seed.
