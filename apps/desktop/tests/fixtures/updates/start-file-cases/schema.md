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
of `event` and `expect`: one start after the other on the same drive).

- `twins`: `cmd` (`Start HilbertRaum.cmd` on `win32`), `sh` (`start-hilbertraum.sh` on `linux`), `command`
  (`Start HilbertRaum.command` on `darwin`). The case is run once per twin named.
- `needs`: `fs-folds-case` (the drive's file system matches names without regard to case: NTFS, exFAT, APFS as macOS
  formats it); `fs-case-exact` (it does not: ext4).
- `sameAs`: the expected end is, value for value, the `expect` of the named case. `before.sameAs`: the drive before is
  that case's too. `tokenIs`: the `<token>` of the appended `last-result.txt` line is exactly this.

## Placeholders

In a path: `{start}` is the twin's start file; `{app:<v>}` the twin's artifact name with that version part
(`drive.json` `twins.<twin>.app`: `HilbertRaum-<v>-portable.exe`, `HilbertRaum-<v>.AppImage`,
`HilbertRaum-<v>-mac-arm64.app.zip`; the version part may be any text); `{app.lower:<v>}` that name in lower case;
`{other.app:<v>}` the artifact name of another system (the AppImage name for cmd and command, the portable-exe name for
sh); `{apply}` the twin's apply script name (`apply.cmd`, `apply.sh`); `{other.apply}` the other one; `{os}` the twin's
system; `{other.os}` another one of `win32`, `darwin`, `linux`.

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

`config/drive.json` is `{}`.

## The event

- `run`: `start` (the start file by its full path, no argument, as a double-click runs it; the working folder is not
  the drive root) or `check` (the same with the one argument `/check` for cmd, `--check` for sh and command).
- `cmd` / `bash`: the part of the event that holds for the cmd twin only, or for sh and command only.
- `held` (cmd): a file another process holds open for the whole start (`until: end`). `share: read` denies writing and
  deleting (a running instance's hold: the in-flight probe reads "held"); `share: read+write` denies deleting only (the
  probe reads "free", a move fails).
- `attributes` (cmd): `readOnly: true` sets the file's read-only attribute.
- `running` (bash): a process holds the file open, as a running instance would.
- `faults`: an operation that fails every time it is tried during the start: `op` `move` (`from`, `to`; `to: ""` is the
  root), `write` or `append` (`path`), `create` (`in`: no new entry can be made in that folder). A fault names a file
  or folder of the drive before. How the harness causes it is its own, within one rule: **the means never plants,
  removes or changes an entry of the drive before** (no folder at a file's name, no file planted at a marker's name:
  rule 1 would take the next marker, and that is another case). What fits: a handle with the sharing that denies the
  operation, an access rule on the named file or folder (an access-list entry on Windows, `chmod` on macOS and Linux)
  inside the scratch root, a stub of the program first on `PATH` that fails for the named file. A fault's `note` says
  which. The start files read no test variable.
- `env`, `unsetEnv`: the environment the start file inherits.

## The expected end

- `printed`: the lines of table B.7 the start prints, in order. A string is one exact output line (`""`: an empty
  line); strings that follow one another are one unbroken run of output lines. Every other line the start files print
  is today's text, which the record gives by file and line number and these cases do not hold: `{"today": <name>}`
  stands where the record places such text (`no-app-refusal`, `two-apps-refusal`, `check-report-to-app-line`: the
  `/check` report up to and with its `App        :` line, `check-report-rest`: what follows, if anything), and
  T7.10's `today-lines.json` gives its template, filled per case with `{root}`, `{app}` and `{apps}` (above). Today's
  lines may also stand before or after the listed items (a start-up line, the `.command`'s unpack messages). The
  `.command`'s unpack line (`today-lines.json` `afterListed`) and its one `ditto` call come exactly when the start runs
  a zip (at the root, picked by rule 2, or in place) whose cache folder `$HOME/Library/Caches/HilbertRaum/<zip name less
  .zip>` does not exist before that start, the line after every listed item; otherwise neither (today's file at
  `23d4aad4` `:107`, `:128-129`, `:155`, which record 5.6 "Rule 2, `Start HilbertRaum.command`" runs unchanged on the
  picked entry; T7.10 review B-3).
  `{"pause": "cmd"}`: here the `.cmd` waits for a key (cmd's own prompt text is the system's); sh and command never
  wait. `{"verbatim": <path>}`: the bytes of that file, as `type` / `cat` prints them. `[]`: no line of table B.7.
- `log`: the lines this start appends to `updates/update.log`, in order, and no others (`[]`: none, and a missing file
  or folder is not created). Each is appended as an empty line and then the line (record 5.1, G0): the twin's line end,
  the line, the line end. A line here stops before its time field: the appended line is this text, one space, and
  `d="..."` (cmd: any bytes but CR, LF and `"` between the quotes) or `t=<YYYY-MM-DDTHH:MM:SSZ>` (sh, command).
- `lastResult`: the lines this start appends to `updates/last-result.txt`, in the same append form; `[]`: none. An entry
  may be `{line, readerValid: false, whyNot}`: the line is appended, and no `last-result.txt` reader counts it (record
  5.3).
- `started`: `{"app": <path>}` the artifact started (for the `.command` a zip: the app its unpack branch runs on; a
  `*.app` folder: the app it opens); `inPlace: true`: it is started where it lies in `updates/previous/`;
  `env: root` (on every app a start file starts, at the root or in place): it finds `HILBERTRAUM_DRIVE_ROOT` and
  `HILBERTRAUM_MANIFESTS_DIR` with exactly the twin's values of `drive.json` `startedEnv`, where `{root}` is the drive
  root as the start file names its own folder, with no separator at its end (record 5.6 "The order": cmd `%~dp0`, with
  its trailing `\`, and `%~dp0model-manifests`; bash the folder as `cd "$(dirname "$0")" && pwd` prints it, with no
  trailing `/`, and that folder + `/model-manifests`). `{"apply": ["resume"], "cwd": "updates/applying"}`: rule 1
  started the apply script in that folder with that one argument, and nothing else. `{"picked": true}`: the entry
  `pick` chose. `null`: nothing is started.
- `pick` (rule 2's `pick=first`): exactly one of `oneOf` has moved to the root under its own name and is the app
  started; which one is the host's listing order (record 5.6 "Rule 2 as text"); `byNameOrder` is the one where the
  folder lists in name order (NTFS; bash under `LC_ALL=C`).
- `exit`: the start file's exit code, only where the record states one. `byTwin`: per twin; a twin not named is not
  asserted (the bash files end in `exec` of the app).
- `after`: the drive afterwards.
  - `paths`: `absent`; `is` (the file or folder has the bytes of that stand-in); `lines` with `eol`: exact bytes;
    `empty`; `unchanged` (as before the event, byte for byte).
  - `only`: the folder holds exactly these names.
  - `rest: unchanged`: every path of the drive before that `paths` does not name is as it was, byte for byte
    (`update.log` and `last-result.txt` up to the appended lines; with `pick`, the picked entry aside).
  - `unstated`: paths the case asserts nothing about.

A path no key names is not asserted, with one exception: where `log` is `[]`, `updates/update.log` is as before.

## The hostile roots

`roots-env.json` `roots`: `names` (each with the twins it applies to; non-ASCII names are written as `\u` escapes),
`scenarios` (case ids) and `rule`: every scenario is run under every root, for each twin of the root, and its expected
end is the scenario's, unchanged. `bashOnly: true` marks a root that is run for sh and command only (its `why` says
why); every other root is run for all three twins.
