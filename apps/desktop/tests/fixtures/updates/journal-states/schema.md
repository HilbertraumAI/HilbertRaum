# How to read the journal-state cases

Data only: nothing here is run. A case says what lies on a drive, how one apply script is started on it, and what the
design record (`docs/app-updates.md`) says is there afterwards. T7.10's harness builds the drive, runs the script of the
twin and compares. Every expected value comes from the record row the case's `why` names.

## The files

| File | Holds |
|---|---|
| `drive.json` | `twins`, `names`, `startedEnv` (the two variables whatever is started is given), `stands` (the stand-in files), `bases` (named drive states) |
| `states.json` | table B.5's states J0 to J6 and `timeout`, each resumed |
| `ends.json` | the terminal ends T-refused, T-io-error, T-aborted, T-nothing as a run reaches them |
| `handoff.json` | what an apply reads from `handoff.txt`: the version, `budget`, `mode`, the wait's gate |
| `journal-file.json` | a `journal.txt` that exists: usable, unusable in each form, unreadable for a while |
| `apply.json` | artifact names and their case rule, `from-<os>` `unknown`, per-system files, `back` and `fallback`, J5's records, the start files' deferral, the inherited environment |
| `lock-args.json` | the arguments and folder check, the bash preamble, a script cut short, the two locks |
| `cross-os.json` | one fixture set resumed by every twin |
| `roots.json` | the hostile root names (`roots`): six of the cases above, each run again under every name ("The hostile roots" below) |

No point is open: there is no `open.json` (the points of the first two writings are ruled; `PROVENANCE.md`).

## A case

`id` (unique in this folder), `why` (the record sections by number and the row or paragraph names in double quotes, then
what the case is), `twins`, optional `needs`, `before`, `event`, and `expect` or `sameAs`.

- `twins`: `cmd` (`apply.cmd` on `win32`), `sh` (`apply.sh` on `linux`), `command` (`apply.sh` on `darwin`). The case is
  run once per twin named. `sh-on-another-system` is `apply.sh` under a shell whose `uname -s` is neither `Darwin` nor
  `Linux` (one case).
- Where a twin runs: the `sh` twin of `apply.sh` runs on Linux only (CI's ubuntu leg, or WSL on the box), never under
  Git Bash: there `uname -s` prints `MINGW...`, and the preamble ends the script before it does anything (record 5.5,
  the one `sh-on-another-system` case holds exactly that). The `command` twin runs on macOS only, `cmd` on Windows only.
  A row whose twin's system is not the host's is skipped and counted, never run under a stand-in shell.
- `needs`: `slow` (the row waits longer than a CI row may, which uses `budget 1`: the box only, never CI), `no-bash` (a
  host with no bash at `/bin/bash`, `/usr/bin/bash` or on `PATH`), `sh-is-not-bash` (the host's `/bin/sh` is not bash:
  dash, as on Debian and Ubuntu), `bash-only-on-path` (no `/bin/bash` and no `/usr/bin/bash`; bash lies in an absolute
  folder of `PATH`). A row whose need the host does not meet is skipped and counted.
- `sameAs`: the expected end is, value for value, the `expect` of the named case of this folder.

## Placeholders

In a path: `{script}` is the twin's script name (`apply.cmd` or `apply.sh`); `{artifact:<v>}` is the artifact name of
the system the twin runs on, with that version (`drive.json` `names.artifact`).

In a text file's bytes (`text`, `lines`) or an `env` value: `{pid}` is the process the event names (`pid`: `dead`,
the default, a number no live process has; `app`, the live process of `bash.app`); `{pid.dead}` such a number;
`{pid.pad11}` the same process as `{pid}`, its number written with zeros in front to exactly 11 digits (equal in
value, one digit too long for a `pid`; the script's argument stays `{pid}` as it is); `{host.os}` the twin's system;
`{other.os}` another one of `win32`, `darwin`, `linux`; `{host.boot}` this computer's boot time in epoch seconds as
the twin's own wait reads it; `{host.boot+3600}` that plus 3600; `{host.boot.pad13}` `{host.boot}` written with zeros
in front to exactly 13 digits (equal in value, one digit too long for a `boot`); `{live.pid}` and `{live.lstart}` a
live process of the harness and its start time as `LC_ALL=C TZ=UTC ps -p <pid> -o lstart=` prints it; `{host.path}`
the harness's `PATH`.

In an expected log line: `{os}` is the twin's system; `<n>` one or more decimal digits; `{wait}` is `attempts=<n>`
(cmd) or `s=<n>` (sh, command); `{wait0}` is `attempts=<n>` (cmd) or `s=0` (sh, command: the record says bash logs
`s=0` when it does not wait). `<token>` in a `last-result.txt` or `unconfirmed.txt` line is 3 to 15 decimal digits
(`%RANDOM%%RANDOM%%RANDOM%` / `$RANDOM$RANDOM$RANDOM`, record 5.1): matched by shape.

## The drive before

`before.base` names a state in `drive.json` `bases` (`null`: an empty root); a base may `extends` another. `before.set`
then replaces, adds or removes (`null`) paths. Paths are relative to the drive root, with forward slashes; a folder
exists when a path lies in it. Nothing else is on the drive.

An entry is exactly one of:

- `text`: the file's exact bytes, as a JSON string (ASCII; a CR is written `\r`);
- `lines` with `eol`: each line followed by the line end: `lf`; `crlf`; `own` (the twin's own writer: CR LF for cmd, LF
  for sh and command: the file as an earlier run of the same script left it); `other` (the other twin's);
- `hex`: the file's exact bytes in hex;
- `empty: true`: a file of no bytes; `dir: true`: an empty folder;
- `script`: the script under test of that name, byte for byte (`apply.cmd`, `apply.sh`). With `cut`, a copy cut short:
  `first-half` is the first half of its bytes (rounded down); `last-line` is the script without its last non-empty
  line and whatever follows that line;
- `stand`: a stand-in the harness makes, named in `drive.json` `stands`. Each tag has its own bytes, so a move or a copy
  can be told afterwards. `kind: app` is an artifact; the one of the system the twin runs on must be startable and
  report its start; another system's is plain bytes. `kind: app-folder` is a `*.app` folder with a file inside.
  `kind: file` is plain bytes. `kind: program` records that it was run (it must never run). `os: {os}` is the twin's
  system. On the sh and command twins a staged member is planted without its execute bit (the import writes none:
  `bundle.ts:482`; record 5.5's bash rules, L2-26 (c)), and an artifact at the root or in `updates/previous/` with it
  (it ran from there: record 5.6 "Rule 2"; T7.10 review Q2);
- `staged`: `staged.txt` as release 1 writes it (record 4.6): for each member named, `<size> <name>` and LF, `<size>` the
  decimal byte count of the stand-in or script planted at `files/<name>`. `sizes` changes one: `real+1` lists one more
  than the file holds, `real-1` one less, `0real` the true size with one `0` in front. A member named in `staged` whose
  file the case removes is listed with the size its stand-in would have.

`config/drive.json` is `{}`. `handoff.txt` is written with LF, as release 1's app writes it.

## The event

- `start`: `handoff` (as release 1's app spawns it, record 5.4: the twin's shell, the script by `.\apply.cmd` or
  `./apply.sh`, the one argument `{pid}`, the working folder `<root>/updates/applying`, detached, stdin ignored);
  `rule1` (as a start file's rule 1 starts it, record 5.6: the one argument `resume`, the same working folder);
  `args` (the same as `handoff`, with `argv` as the whole argument list, and `cwd` as the working folder when given).
- `shell` (sh): the program that starts the script instead of the twin's own shell (`/bin/sh`, with the need
  `sh-is-not-bash`).
- `cmd` / `bash`: the part of the event that holds for the cmd twin only, or for sh and command only.
- `held` (cmd): a file another process holds open for the time `until` says: `end`, the whole run; `delay`, released
  after a fixed delay that is below `budget` (the harness's own clock: nothing the script does releases it). `share:
  read` denies writing and deleting (the running app's own hold: the write-open probe reads "held"); `share:
  read+write` denies deleting only (the probe reads "free", a move fails).
- `pid` and `app` (bash): `pid: app` makes `{pid}` the live process `app` describes: `comm` is the last part of what
  `ps -o comm=` prints for it; `lives` is `end` or `delay` as `until` above, or `zombie` (Linux: the process has exited
  and its parent has not reaped it, so `ps -o stat=` starts with `Z`, for the whole run). `live`: a live process of the
  harness that `{live.pid}` and `{live.lstart}` name.
- `note`: words for the reader.
- `unreadable`: the file cannot be read for the time given (`1s`), then it can.
- `faults`: an operation that fails every time it is tried during the event: `op` `move` or `copy` (`from`, `to`; `to:
  ""` is the root), `write`, `append` or `delete` (`path`), `create` (`in`: no new entry can be made in that folder). A
  fault names a file or folder of the drive before, or a temp name the run itself makes (`*.tmp`, `*.new`) on its way
  to a name that is there. How the harness causes it is its own, within one rule: **the means never plants, removes or
  changes an entry of the drive before** (no folder at a file's name, no file planted at a marker's name: that would be
  another case). What fits: a handle with the sharing that denies the operation, an access rule on the named file or
  folder (an access-list entry on Windows, `chmod` on macOS and Linux) inside the scratch root, a stub of the program
  first on `PATH` that fails for the named file. Every fault's `note` says which, and the means fails the named
  operation only (a hold that also fails a later rename of the same file makes another case). The scripts read no test
  variable.
- `lockHolder: true`: a live holder has the twin's lock for the whole event (cmd: `apply.lock` held open with no
  sharing; bash: `apply.lock.d/owner` naming a live process with its `lstart`); the markers of `before` lie beside it.
- `env`, `unsetEnv`, `exportedFunctions`: the environment the script inherits.
- `endAfter`: the row ends the script itself after that time.
- `park`: `at: first-out-move`: the script is held the first time it tries to move a root artifact into
  `updates/previous/` (the harness's own means, as for `faults`). The expected end is the drive and the log at that
  moment; the row then ends the script. Every terminal end removes `updates/applying/`, so this is where the bytes of
  `journal.txt` are read.

A case asserts outcomes, never durations. A wait that must run out uses `budget 1` in `handoff.txt`; a case with a
larger `budget` that runs out carries `needs: slow`.

## The expected end

- `state`: the name of the end, for the reader: table B.5's `T-done`, `T-refused`, `T-io-error`, `T-aborted`,
  `T-nothing`, `timeout` (not terminal), or `lock-busy`, `refused-to-run` (the arguments or folder check), `no-bash`,
  `cut-script` (a script cut short: nothing runs), `waiting` (the row ends a script that still waits), `parked` (the
  row looks while the script is held, `park`).
- `log`: the lines this run appends to `updates/update.log`, in order, and no others. Each is appended as an empty line
  and then the line (record 5.1, G0): the twin's line end, the line, the line end. A line here stops before its time
  field: the appended line is this text, one space, and `d="..."` (cmd: any bytes but CR, LF and `"` between the
  quotes) or `t=<YYYY-MM-DDTHH:MM:SSZ>` (sh, command). An entry may be `byTwin` (keys `cmd`, `sh`, `command`, or `bash`
  for both bash twins; `nAtLeast` is the least value of the bash line's `<n>`) or `anyOrder` (these lines, in either
  order). No entry leaves a reading open.
- `lastResult`: the lines this run appends to `updates/last-result.txt`, in order (the same append form); `[]`: none.
- `started`: what the final line or final step starts: `artifact` (the root artifact of that name), `open` (darwin:
  that root file handed to `open`), or `null` (nothing starts). `byTwin` as above. `env: root` (on every start): what
  is started finds `HILBERTRAUM_DRIVE_ROOT` and `HILBERTRAUM_MANIFESTS_DIR` with exactly the twin's values of
  `drive.json` `startedEnv` (record 5.5 "The new app's start": cmd `<root>\` with its trailing backslash and
  `<root>\model-manifests`, the final line's text; sh and command, on Linux and on macOS alike, as the bash start files
  set them: `<root>` with no trailing `/`, and `<root>/model-manifests`); `startedEnv.root` says what `{root}` is for
  each twin. Whatever is started runs with the drive root as its working folder, and it is started only after
  `updates/applying/` is gone (the CE-1 rule).
- `startedEnv` (one case): of what is started, the variables that are not set (`unset`), those of which no entry lies
  under the given folder (`noEntryUnder`) and the entries that are still there (`kept`). `{appdir}` in an `env` value
  is a folder the harness makes, standing for the old AppImage's mount.
- `exit`: the script's exit code, only where the record states one.
- `budgetUsed`: the wait floor the script must have used (what the record says `handoff.txt`'s `budget` reads as).
- `after`: the drive afterwards.
  - `paths`: `absent`; `is` (the file or folder has the bytes of that stand-in; `x: true`: on sh and command it has its
    execute bit); `lines` with `eol`, or `text`: exact bytes, `<token>` by shape; `empty`; `dir` (a folder is there);
    `unchanged` (as before the event, byte for byte); `bashOwner` (sh and command only: the bash lock's `owner` file,
    `key value` lines with LF, each of `pid` (decimal: the script's own process), `os` (the twin's system), `boot`
    (decimal) and `lstart` (the rest of the line) once; record 5.5 "Lock, bash").
  - `only`: the folder (`""` is the root) holds exactly these names (names starting `._` and `.DS_Store` aside, and a
    path `unstated` names); `[]`: no entry lies in it. Every forward `T-done` lists `updates` and `updates/applied`,
    so a temp file left behind (`unconfirmed.tmp`, `<to>.json.tmp`, `<to>.dsse.json.tmp`) fails the row;
    `updates/staging/` itself stays: the record removes `updates/staging/<to>/` only.
  - `rest: unchanged`: every path of the drive before that `paths` does not name is as it was, byte for byte
    (`update.log` and `last-result.txt` up to the appended lines).
  - `mayExist`: names the record lets the run leave (a lock); `unstated`: paths the case asserts nothing about.

A path no key names is not asserted.

## The hostile roots

`roots.json` `roots`: `names` (each with the twins it applies to; non-ASCII names are written as `\u` escapes; the same
23 names for every twin and 6 names for sh and command only as `start-file-cases/roots-env.json` holds), `scenarios`
(six case ids of this folder) and `rule`: a scenario is run with the drive root in a folder of exactly that name, for
each twin of the root, and its expected end is the scenario's, unchanged: the apply behaves as under the plain root,
and what it starts finds the two variables of `drive.json` `startedEnv` with `{root}` that folder. `bashOnly: true`
marks a root that is run for sh and command only (its `why` says why).

What runs where (`ci`): a CI run takes a fixed subset in which every root stands once and every scenario stands at
least once (T7.10's harness names the pairs); the full product of roots, scenarios and twins runs only under T7.10's
box variable. A name the host's file system cannot hold is skipped and counted.
