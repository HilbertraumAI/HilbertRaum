# How to read the start-file cases

Data only: nothing here is run. A case says what lies on a drive, how one start file is started on it, and what the
design record (`docs/app-updates.md` 5.6, F-7) says happens: the lines printed, the lines appended to
`updates/update.log` and `updates/last-result.txt`, the drive afterwards, the exit code where the record states one,
and what was started. T7.10's harness builds the drive, runs the twin's start file and compares. Every expected value
comes from the record row the case's `why` names.

## The files

| File | Holds |
|---|---|
| `drive.json` | `twins`, `lines` (table B.7's exact lines), `startedEnv` (the two variables every started app is given), `stands` (the stand-in files), `bases` (named drive states) |
| `rule1.json` | rule 1 by its markers, the fall-through with its three reasons, `/check`'s guard, the plain start |
| `counter.json` | the `unconfirmed.txt` read and the counter: when it acts, the count's matrix, the in-flight probe, (i), (ii) with each of its ends, (iii) |
| `rule2.json` | rule 2: its three picks, the start in place, odd names, the `.command`'s order |
| `rule3-check.json` | rule 3 with and without `updates/`, `/check` with and without `update.log` |
| `roots-env.json` | the hostile root names (`roots`) and the inherited environment (`cases`) |

No point is open: there is no `open.json` (the three of the first writing are ruled; `PROVENANCE.md`).

`today-lines.json` is not this writer's: T7.10 writes it into this folder, with its own provenance and manifest line,
from `launchers/` at `23d4aad4` (the lines the record cites by file and line number; unchanged since `95e05214`),
before the start files are changed. It holds **templates of today's printed lines**, not source lines: a
`{"today": ...}` marker below resolves to a template of the line or lines a start file prints today, with `{root}`
(the drive root), `{app}` (the one artifact's name) and `{apps}` (the artifacts a refusal lists) where the printed
text carries them. T7.10 builds each template from the cited lines at `23d4aad4` and its harness fills it per case,
from the case's own root and drive; the harness states how it decodes console output (the code page), and compares
everything but the root's own bytes exactly. So today's text is held by a source that is independent of the new start
files. This writer neither wrote nor read `today-lines.json`.

## A case

`id` (unique in this folder), `why` (the record sections by number and the row or paragraph names in double quotes, then
what the case is), `twins`, optional `needs`, `before`, and either `event` with `expect` or `sameAs`, or `steps` (a list
of `event` and `expect`: one start after the other on the same drive). A step begins only when everything the previous
step started (an app or the apply script) has ended and no process holds an artifact of the drive, except the files
this step's `held` names.

- `twins`: `cmd` (`Start HilbertRaum.cmd` on `win32`), `sh` (`start-hilbertraum.sh` on `linux`), `command`
  (`Start HilbertRaum.command` on `darwin`). The case is run once per twin named.
- `needs`: `fs-folds-case` (the drive's file system matches names without regard to case: NTFS, exFAT, APFS as macOS
  formats it); `fs-case-exact` (it does not: ext4); `file-symlink` (the host can make a symbolic link to a file: macOS
  and Linux; Windows with the privilege to make symbolic links or Developer Mode, on NTFS). A case with a `link` entry
  that runs the cmd twin carries it; a host that cannot make one skips the row and counts it, never passes it. A link to
  a path that does not exist (a dangling link) is made as such: its target is never created. What the bash a bash start
  file runs under answers (T7.0e round 3; sh and command): `bash-drops-nul` (`read` drops a NUL byte from what it
  returns: `a<NUL>b c` reads as `ab c`), `bash-keeps-nul` (the byte stays and ends the shell string there: `a<NUL>b c`
  reads as `a`), `bash-func-env` (a function exported in the form `BASH_FUNC_<name>%%=() { ...; }` reaches it as a
  function). Each is measured once per run with that bash itself, the one the start file's own first line names, never
  from a version string; a row whose need the host's bash does not meet, or where neither NUL answer is measured, is
  skipped and counted, never passed. `fs-keeps-modes` (T7.0e round 5; sh and command): the folder the drives are made
  in keeps a file's mode as set: a file that begins `#!` set to mode 644 reads back with no execute bit and is no
  executable to the host's bash (`test -x`), and set to 755 reads back with its three execute bits (ext4, APFS; not
  NTFS under Git Bash, where a mode sets only the read-only attribute and bash takes a file that begins `#!` as
  executable whatever its mode, nor a drvfs mount without metadata). Measured once per run, never from a name; a host
  that does not keep modes skips the row and counts it, never passes it. A case with an entry planted without its
  execute bit (`x: false`) carries it.
- `sameAs`: the expected end is, value for value, the `expect` of the named case. `before.sameAs`: the drive before is
  that case's too. `tokenIs`: the `<token>` of the appended `last-result.txt` line is exactly this.

## Placeholders

In a path: `{start}` is the twin's start file; `{app:<v>}` the twin's artifact name with that version part
(`drive.json` `twins.<twin>.app`: `HilbertRaum-<v>-portable.exe`, `HilbertRaum-<v>.AppImage`,
`HilbertRaum-<v>-mac-arm64.app.zip`; the version part may be any text); `{app.lower:<v>}` that name in lower case;
`{other.app:<v>}` the artifact name of another system (the AppImage name for cmd and command, the portable-exe name for
sh); `{apply}` the twin's apply script name (`apply.cmd`, `apply.sh`); `{other.apply}` the other one; `{os}` the twin's
system; `{other.os}` another one of `win32`, `darwin`, `linux`. `{other.os}` is the system of `{other.app}`.

In an expected log line: `{os}` is the twin's system. `<token>` in a `last-result.txt` line is 3 to 15 decimal digits
(`%RANDOM%%RANDOM%%RANDOM%` / `$RANDOM$RANDOM$RANDOM`, record 5.1): matched by shape.

## The drive before

`before.base` names a state in `drive.json` `bases`; a base may `extends` another. `before.set` then replaces, adds or
removes (`null`) paths. Paths are relative to the drive root, with forward slashes; a folder exists when a path lies in
it. Nothing else is on the drive: no `updates/` folder unless a path lies in it.

An entry is exactly one of:

- `text`: the file's exact bytes, as a JSON string (ASCII; a CR is written `\r`);
- `lines` with `eol`: each line followed by the line end: `lf`; `crlf`; `own` (CR LF for cmd, LF for sh and command: the
  file as this twin's scripts write it); `other` (the other twin's);
- `hex`: the file's exact bytes in hex;
- `empty: true`: a file of no bytes; `dir: true`: an empty folder; `link`: a symbolic link to that root-relative path;
- `script: start`: the start file under test, byte for byte, at its root name;
- `stand`: a stand-in the harness makes, named in `drive.json` `stands`. Each tag has its own bytes, so a move can be
  told afterwards. `kind: app` is an artifact of the twin's system that can be started and reports its start and the
  two variables it was given; `kind: app-folder` a `*.app` folder; `kind: file` plain bytes; `kind: apply-recorder` an
  apply script that only records its arguments and working folder and ends. On the sh and command twins a staged member
  is planted without its execute bit (the import writes none: `bundle.ts:482`; record 5.5's bash rules, L2-26 (c)), and
  an artifact at the root or in `updates/previous/` with it (it ran from there: record 5.6 "Rule 2"; T7.10 review Q2).
  `x: false` on such a `stand` (sh, command; T7.0e round 5; `needs: fs-keeps-modes`): the artifact is planted
  **without** its execute bit. Before the start the harness asks the twin's bash whether it takes the file as an
  executable (`test -x`); a yes is the harness's error, never a pass (the means did not take).

`before.root` (T7.0e round 5): the drive root is a folder named as the root of that id in `roots-env.json` `roots.names`
(a root made by its name, never a `kind` root, and one that names the case's twins); the expected end is the case's own.
A host whose file system cannot hold the name skips the row and counts it.

`before.outside`: entries (the same forms as `before.set`) planted in a folder outside the drive that the harness makes
beside the scratch root (never inside it, never a parent of it); `{outside}` is that folder's absolute path. The folder
exists for every case, empty when `outside` is absent. An entry planted outside is a file of its own: holding it holds
no file of the drive (a stand-in there is a copy of its own, never a link to the bytes of a stand-in on the drive).

`config/drive.json` is `{}`.

## The event

- `run`: `start` (the start file by its full path, no argument, as a double-click runs it; the working folder is not
  the drive root) or `check` (the same with the one argument `/check` for cmd, `--check` for sh and command).
- `cmd` / `bash`: the part of the event that holds for the cmd twin only, or for sh and command only.
- `held` (cmd): a file another process holds open for the whole start (`until: end`). `share: read` denies writing and
  deleting (a running instance's hold: the in-flight probe reads "held"); `share: read+write` denies deleting only (the
  probe reads "free", a move fails). A `held` path may begin with `{outside}/`: that file of the outside folder is held
  as `held` says. In an `env` value `{outside}` is that folder's absolute path too (`{outside}\no-such-cmd.exe` names
  a file that does not exist, as `journal-states`' `env-comspec-names-a-missing-file` uses it).
- `cmd.replaceAtPause: true` (T7.0e round 2; record 5.6 "Every path ends in one parsed block"): the start file is
  replaced while it waits at its pause. The start file's stdin is a pipe (every other row's stdin stays ignored). The
  harness waits until the start's output ends in cmd's pause prompt while the start still runs; it then replaces
  `{start}` by one rename with a decoy start file; then it sends one key and closes stdin. The decoy is the harness's own
  text, longer than the start file: at whatever byte offset cmd reads on in it, the next whole line writes a marker file
  at the drive root and starts nothing. The expected end is the case's own `expect` (or its `sameAs`), with two rules the
  key adds: `{start}` holds the decoy's bytes afterwards (proof that the replacement happened), and the decoy's marker is
  absent; `rest: unchanged` does not judge `{start}`. The case's `printed` holds `{"pause": "cmd"}`: a row whose start
  ends before a pause prompt appears fails, and one whose rename fails is the harness's error, never a pass.
- `cmd.delayedExpansion: true` (T7.0e round 5; record 5.6 "The order", the `.cmd`'s head): the start file's cmd runs
  with delayed expansion on from its start (`cmd.exe /v:on`, as a host with `DelayedExpansion=1` starts every cmd).
  The harness's proof that it did: the start's output redirection names its file through a variable in `!` form, which
  only delayed expansion turns into the output file's name; a run whose output lands under the name as written, or
  nowhere, fails.
- `attributes` (cmd): `readOnly: true` sets the file's read-only attribute.
- `bash.stdout` (sh, command; T7.0e round 3; record 5.6 "Every message before the start stands in
  `( ... ) 2>/dev/null || true`"): the start file's standard output cannot be written: `closed` (a closed descriptor),
  `full` (`/dev/full`: every write fails, no space left on the device), `dead-pipe` (a pipe whose only reader has ended
  before the start runs: a write raises SIGPIPE, at its default, which ends a writer that does not take it). Its standard
  error alone goes to the harness's file. The expected end is the case's `expect` (or its `sameAs`) but for `printed`,
  which is not judged (the lines cannot be written where they would be read); instead the captured standard error must
  hold nothing. Every app the start starts must find its standard output unwritable (the harness's proof that the event
  took). A host that cannot make the output (no `/dev/full`, as on macOS; a dead pipe that does not end its writer by
  SIGPIPE) skips the row and counts it, never passes it. So does a host whose `env` does not hand a closed descriptor on
  for a twin whose start file's first line goes through it (`#!/usr/bin/env bash`, the sh twin's; a Rust program such
  as uutils' `env`, Ubuntu 26.04's, opens `/dev/null` on a closed standard descriptor before its main runs; PR-7a CI
  round 1), measured, never named: the same two-line file finds its standard output writable through that first line
  and closed through the host's bash named directly; that twin's `closed` rows skip, counted, while the command twin's
  (`#!/bin/bash`) run.
- `bash.byRelativePath: true` (sh, command; T7.0e round 3; record 5.6 "The order"): the start file is started by a
  relative path, `<root name>/<start file>`, from the drive root's parent, as a terminal starts a Kit's file by a relative
  name: that parent is its working folder, and the name reaches it as written (its `$0` relative). Every app the start
  starts must have run in that parent (the harness's proof).
- `bash.sessionLeader: true` (sh, command; T7.0e round 4; record 5.6 "Rule 1, `start-hilbertraum.sh` and `Start
  HilbertRaum.command`": the start file run by a terminal or file manager that runs the file itself leads the terminal's
  session, and its end hangs the terminal up): the start file is the first process of a new session whose controlling
  terminal is a pty (util-linux `script -qec`), started by its full path with no argument, its standard input that pty
  and its output the harness's file. Its end ends the session's leader, so the terminal hangs up. The harness's proof:
  the process that becomes the start file is the session's leader (its session, process group and the terminal's
  foreground group are its own number, and it has a terminal), and it is the start file's own bash. A host without such a
  `script` (macOS's BSD `script`, Git Bash: measured with the harness's own form, never taken from a name) skips the row
  and counts it, never passes it.
- `applyLives` (`<n>s`, 1 to 10; every twin; T7.0e round 3; record 5.6 "Rule 1": the resume is started in the
  background, then the start file exits; the plan's PA-1, the launcher never waits): the apply-recorder stand-in that
  rule 1 starts, once it has recorded, lives on for that time and then ends. The row passes only when the start file has
  ended before the stand-in ends (the harness looks at the moment it sees the start's end) and the stand-in has lived its
  time (its end is seen after the run). The step's end starts an apply.
- `running` (bash): a process holds the file open, as a running instance would.
- `faults`: an operation that fails every time it is tried during the start: `op` `move` (`from`, `to`; `to: ""` is the
  root), `write` or `append` (`path`), `create` (`in`: no new entry can be made in that folder; `in: ""` is the root
  too). A fault names a file or folder of the drive before. How the harness causes it is its own, within one rule:
  **the means never plants, removes or changes an entry of the drive before** (no folder at a file's name, no file
  planted at a marker's name: rule 1 would take the next marker, and that is another case). What fits: a handle with
  the sharing that denies the operation, an access rule on the named file or folder (an access-list entry on Windows,
  `chmod` on macOS and Linux) inside the scratch root, a stub of the program first on `PATH` that fails for the named
  file. A fault's `note` says which. The start files read no test variable. Beside `write` and `append`:
  - `mode` (`path`): changing that file's mode fails every time: a stub of `chmod` first on `PATH` that prints one line
    on stderr and fails for the named file, and hands every other call on.
  - `no-program` (`program`): the start finds no such program: a stub of that name first on `PATH` that writes nothing
    and exits 127 on every call, bash's own code for a command not found. It names no entry of the drive and changes
    none.
  - `unreadable` (`path`; sh and command; T7.0e round 3): the file cannot be opened for reading: its mode loses every
    read bit (`chmod` inside the scratch root); a write bit it has stays, so with a `write` fault on the same path its
    mode is 000. The harness then fails to read it itself before the start (else its error, never a pass), and restores
    the mode before the drive is read. A host where a mode denies the start's user no read (root; NTFS under Git Bash,
    where a mode sets only the read-only attribute) skips the row and counts it.
- `env`, `unsetEnv`: the environment the start file inherits. An `env` entry for `SHELLOPTS` (sh, command; T7.0e round
  4) must reach the start file's own bash: every option it names is on there as it starts, before its first line, or the
  row fails (bash holds `SHELLOPTS` read-only, so the variable is handed over in the spawn's environment, never by an
  assignment inside a bash script, which would not reach the child). The harness's proof is a `BASH_ENV` file of its own,
  which bash reads as it starts; so such a row gives no `BASH_ENV` itself and names neither `verbose` nor `xtrace`, whose
  output would show that file's lines.

## The expected end

- `printed`: the lines of table B.7 the start prints, in order. A string is one exact output line (`""`: an empty
  line); strings that follow one another are one unbroken run of output lines. Every other line the start files print
  is today's text, which the record gives by file and line number and these cases do not hold: `{"today": <name>}`
  stands where the record places such text (`no-app-refusal`, `two-apps-refusal`, `check-report-to-app-line`: the
  `/check` report up to and with its `App        :` line, `check-report-rest`: what follows, if anything), and
  T7.10's `today-lines.json` gives its template, filled per case with `{root}`, `{app}` and `{apps}` (above). The
  start's output, stdout and stderr together as the console shows them, is exactly the listed items, plus the
  `.command`'s unpack line (`today-lines.json` `afterListed`) where it applies. Here a `{"today": ...}` marker is its
  filled template and `{"pause": "cmd"}` is cmd's own prompt. Any other line fails the row. The `.command`'s unpack line (`today-lines.json` `afterListed`) and its one `ditto` call come exactly when the start runs
  a zip (at the root, picked by rule 2, or in place) whose cache folder `$HOME/Library/Caches/HilbertRaum/<zip name less
  .zip>` does not exist before that start, the line after every listed item; otherwise neither (today's file at
  `23d4aad4` `:107`, `:128-129`, `:155`, which record 5.6 "Rule 2, `Start HilbertRaum.command`" runs unchanged on the
  picked entry; T7.10 review B-3).
  `{"pause": "cmd"}`: here the `.cmd` waits for a key (cmd's own prompt text is the system's); sh and command never
  wait. `{"verbatim": <path>}`: the bytes of that file, as `type` / `cat` prints them. `[]`: no line of table B.7.
- `log`: the lines this start appends to `updates/update.log`, in order, and no others (`[]`: none, and a missing file
  or folder is not created). Each is appended as an empty line and then the line (record 5.1, G0): the twin's line end,
  the line, the line end. A line here stops before its time field: the appended line is this text, one space, and
  `d="..."` (cmd: any bytes but CR, LF and `"` between the quotes) or `t=<YYYY-MM-DDTHH:MM:SSZ>` (sh, command). An
  entry may be `{"text": <line>, "time": "empty"}` (sh and command): the appended line is that text, one space, and
  `t=` with nothing after it, framed as every line is (the twin's line end, the line, the line end). The bash time is the
  start's own UTC time (T7.0e round 3; record 5.3, the line's time field: the app and bash write UTC; 5.6, bash's
  `t=<UTC>`): every `t=` a bash start file appends names a second from the one before its spawn to the one after its
  end, whatever `TZ` it inherits.
- `lastResult`: the lines this start appends to `updates/last-result.txt`, in the same append form; `[]`: none. An entry
  may be `{line, readerValid: false, whyNot}`: the line is appended, and no `last-result.txt` reader counts it (record
  5.3).
- `started`: `{"app": <path>}` the artifact started (for the `.command` a zip: the app its unpack branch runs on; a
  `*.app` folder: the app it opens); `inPlace: true`: it is started where it lies in `updates/previous/`;
  `env: root` (on every app a start file starts, at the root or in place): it finds `HILBERTRAUM_DRIVE_ROOT` and
  `HILBERTRAUM_MANIFESTS_DIR` with exactly the twin's values of `drive.json` `startedEnv`, where `{root}` is the drive
  root as the start file names its own folder, with no separator at its end (record 5.6 "The order": cmd `%~dp0`, with
  its trailing `\`, and `%~dp0model-manifests`; bash the folder as `CDPATH='' command cd "$(command dirname "$0")" &&
  command pwd` prints it from the start's own working folder, with no trailing `/`, and that folder + `/model-manifests`;
  the record's root line since `9925cc94`, T7.0e round 3: for every start without an exported `CDPATH` or `cd`
  function the same folder as the line before it, `cd "$(dirname "$0")" && pwd`, which `drive.json`'s prose quotes). `{"apply": ["resume"], "cwd": "updates/applying"}`: rule 1
  started the apply script in that folder with that one argument, and nothing else. With `env` (cmd; T7.0e round 2;
  record 5.6 "Why the prefix"), a map: for each name, the exact value the apply script inherited, or `null` for "not
  defined"; the apply-recorder stand-in records the names the map gives. `{"picked": true}`: the entry
  `pick` chose. `null`: nothing is started.
- `pick` (rule 2's `pick=first`): exactly one of `oneOf` has moved to the root under its own name and is the app
  started; which one is the host's listing order (record 5.6 "Rule 2 as text"); `byNameOrder` is the one where the
  folder lists in name order (NTFS; bash under `LC_ALL=C`).
- `exit`: the start file's exit code, only where the record states one. `byTwin`: per twin; a twin not named is not
  asserted (the bash files end in `exec` of the app).
- `after`: the drive afterwards.
  - `paths`: `absent`; `is` (the file or folder has the bytes of that stand-in; with `x: true`, on sh and command, it
    has its execute bit too: T7.0e round 5); `lines` with `eol`: exact bytes; `empty`; `unchanged` (as before the
    event, byte for byte).
  - `only`: the folder holds exactly these names.
  - `rest: unchanged`: every path of the drive before that `paths` does not name is as it was, byte for byte
    (`update.log` and `last-result.txt` up to the appended lines; with `pick`, the picked entry aside).
  - `unstated`: paths the case asserts nothing about.
  - `outside: "unchanged"`: every entry of the outside folder is as it was planted, byte for byte, and the folder
    holds nothing else.

A start file makes no path that no key of the expected end names (T7.8a review M-2; T7.10b round 16, the orchestrator's
ruling of 2026-12-05). Every path of the drive afterwards that was not on it before the start must be named, else the
row fails: a path `paths` names, whatever it expects there (with `is` of an `app-folder` stand-in, also the folder's own
`Contents/MacOS/<name>` and the folders between); an `only` folder and every name it lists; what `unstated` names, and
everything below it; `updates/update.log` where `log` holds a line, and `updates/last-result.txt` where `lastResult`
does; `pick`'s entry at the root, and below it what lay below that entry in `updates/previous/` before. A named path
names the folders it lies in. The markers, `launch-count.txt` and every other file a start file makes are named by the
case's `paths` where its row expects them. Everything the harness and its stand-ins write lies outside the drive (their
records; the `.command`'s unpack cache, in the scratch `HOME`), so no path of the drive is left aside. And the folder the
start file was started from (the event's working folder: never the drive root; with `bash.byRelativePath` the drive
root's parent) holds no entry afterwards that it did not hold before the start; in the drive root's parent the harness's
own capture of the start's output, and the dead pipe of `bash.stdout: dead-pipe`, are left aside by name. A path of
the drive before is judged by `paths`, `only` and `rest` as above; where `log` is `[]`, `updates/update.log` is as
before. _Was:_ "A path no key names is not asserted, with one exception: where `log` is `[]`, `updates/update.log` is as
before."

## The hostile roots

`roots-env.json` `roots`: `names` (each with the twins it applies to; non-ASCII names are written as `\u` escapes),
`scenarios` (case ids) and `rule`: every scenario is run under every root, for each twin of the root, and its expected
end is the scenario's, unchanged. `bashOnly: true` marks a root that is run for sh and command only (its `why` says
why); every other root is run for all three twins.

A root may carry `kind` in place of `name`, the drive root being the root of a drive letter: `subst` (a free letter the
harness picks, maps onto a scratch folder and removes afterwards; no privilege is needed, so CI runs it). Every scenario
runs under it for the root's twins, and its expected end is the scenario's, unchanged. `{root}` of `drive.json`
`startedEnv` is then the letter and its colon, so `HILBERTRAUM_DRIVE_ROOT` is `<letter>:\` and
`HILBERTRAUM_MANIFESTS_DIR` is `<letter>:\model-manifests`; the same `{root}` fills a `{"today": ...}` template.
