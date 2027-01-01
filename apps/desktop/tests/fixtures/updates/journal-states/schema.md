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
  folder of `PATH`), `dir-link` (the scratch root's file system can hold a folder link: a junction on NTFS, a symbolic
  link on macOS and Linux; exFAT cannot), `file-symlink` (the host can make a symbolic link to a file: macOS and Linux;
  Windows with the privilege to make symbolic links or Developer Mode, on NTFS; a Windows host without either, as the
  wave's box, skips its cmd rows and counts them: they run where an account can make the link, a CI windows leg whose
  account holds the privilege or the owner's admin session), `write-refusal` (the harness can refuse
  exactly the one named write while every later write lands: the `io-error` or `applied` line into a `last-result.txt`
  the drive did not hold, the envelope copy, the `update.log` lines that follow; a volume that merely runs full does not
  do it; box only, and pending on every host until a harness has such a means, the reason in the row's title: "no
  means on this host"; cmd has none), `volume` (the run is given a real volume whole, to use its root folder as the
  drive root: a disk image the owner mounts at an admin prompt; box only, and pending until such a volume exists, the
  reason in the row's title), `cloud-files` (cmd: the host can register a Cloud Files sync root of the harness's own and
  make placeholders that cmd sees as `before.cloud` says, with a provider as it says there: Windows 10 1709 or later, an
  NTFS scratch volume; registering one changes the system, so the row is box only and runs in the owner's admin session
  alone, never against the user's own sync client; until then it is skipped and counted with "no cloud-files means on
  this host", the reason in the row's title. sh and command: always met, the need asks nothing of them: their rows use
  `before.home` and run in CI). A row whose need the host does not meet is skipped and counted.
- `sameAs`: the expected end is, value for value, the `expect` of the named case of this folder.

## Placeholders

In a path: `{script}` is the twin's script name (`apply.cmd` or `apply.sh`); `{artifact:<v>}` is the artifact name of
the system the twin runs on, with that version (`drive.json` `names.artifact`).

In a text file's bytes (`text`, `lines`) or an `env` value: `{pid}` is the process the event names (`pid`: `dead`,
the default, a number no live process has; `app`, the live process of `bash.app`); `{pid.dead}` such a number;
`{pid.pad11}` the same process as `{pid}`, its number written with zeros in front to exactly 11 digits (equal in
value, one digit too long for a `pid`; the script's argument stays `{pid}` as it is); `{pid.pad10}` the same, written
with zeros in front to exactly 10 digits (equal in value, and inside a `pid`'s limit); `{host.os}` the twin's system;
`{other.os}` another one of `win32`, `darwin`, `linux`; `{host.boot}` this computer's boot time in epoch seconds as
the twin's own wait reads it; `{host.boot+3600}` that plus 3600; `{host.boot.pad13}` `{host.boot}` written with zeros
in front to exactly 13 digits (equal in value, one digit too long for a `boot`); `{live.pid}` and `{live.lstart}` a
live process of the harness and its start time as `LC_ALL=C TZ=UTC ps -p <pid> -o lstart=` prints it;
`{live.lstart.wide}` `{live.lstart}` with every run of blanks written twice as long and one blank added in front and at
the end (the same start time under record 5.5 "Lock, bash"'s compare); `{host.path}` the harness's `PATH`;
`{outside}` the absolute path of the folder outside the drive (`before.outside`, below), also in a link's `to`.

A `%` in a stand-in's name (`{artifact:1.0%f.0}`) is no placeholder: the name is literal, and a harness that builds a
command line or a cmd script from a path must not let `%f` be expanded.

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
  (it ran from there: record 5.6 "Rule 2"; T7.10 review Q2). `x: false` on a `stand` (sh, command): a root or
  `previous/` artifact planted **without** its execute bit;
- `link`: the string form is a symbolic link to that root-relative path (the sibling vocabulary,
  `start-file-cases/schema.md`). The object form `{"kind": "dir" or "file", "to": "{outside}/<path>"}` is a link to a
  target outside the drive: `kind: dir` a folder link (a symbolic link on sh and command, a **junction** on cmd); `kind:
  file` a symbolic link to a file on every twin. With `"holds": "base"` the entries the drive before holds below this
  path are planted in the target folder instead, and reached through the link;
- `staged`: `staged.txt` as release 1 writes it (record 4.6): for each member named, `<size> <name>` and LF, `<size>` the
  decimal byte count of the stand-in or script planted at `files/<name>`. `sizes` changes one: `real+1` lists one more
  than the file holds, `real-1` one less, `0real` the true size with one `0` in front. A member named in `staged` whose
  file the case removes is listed with the size its stand-in would have.

`config/drive.json` is `{}`. `handoff.txt` is written with LF, as release 1's app writes it.

`before.outside`: entries (the same forms as `before.set`) planted in a folder outside the drive that the harness makes
beside the scratch root (never inside it, never a parent of it); `{outside}` is that folder's absolute path; the folder
exists for every case, empty when `outside` is absent. `before.spell` (cmd): `{"<path>": "<name>"}`, the folder at that
path is made under this spelling of its last name on a file system that folds case; every path of the case still names
it by the base's spelling, and in the expected end (`paths`, `only`) a name with a spelling is matched under either;
`event.cwd` may spell the working folder a third way.

A folder at a file's name is a path below it in `before.set` (`updates/applying/journal.tmp/keep.txt`: a folder exists
when a path lies in it); where the base holds a file at the name, the case sets the name to `{"dir": true}` and the file
below it.

### Where the drive root lies (T7.0d, the synced folders)

- `before.cloud` (**cmd only**; sh and command ignore it; `needs: cloud-files`): `{"<path>": "folder" or "file" or
  "file-online-only"}`, `""` being the drive root. The entry at that path is a Cloud Files placeholder: a folder a sync
  client has taken over (`folder`), a file that is present on the computer (`file`), or a file whose data is online only
  (`file-online-only`). **Exactly the named entries are placeholders; every other entry of the drive is plain** (a tree
  the client has not converted yet, a state the record names). The drive root then lies inside a sync root of the
  harness's own, registered for the row at a scratch folder above the drive root (register, connect, convert the named
  entries, dehydrate the online-only one) and unregistered and removed with the row; never the user's own client or
  folders. What the script must be able to see, as the record measured it for OneDrive: the entry's `%~a` holds `l`;
  `dir /a /-c` of its parent prints for a folder the same type word as for `.`, and for a file its size, in parentheses
  when online-only. **An online-only entry stays online-only until the script meets it:** (1) no snapshot and no
  `rest` comparison reads an online-only entry's data: before and after the run it is judged by its name, its attributes
  and its size only (reading or hashing its bytes would fetch them and make it a present file), and after the run it
  must still be online-only; (2) the check that cmd sees each `cloud` entry as the case says runs last, right before
  the start, after every planting step and every snapshot; (3) a row whose online-only file was filled before the start
  is skipped and counted, never passed (the script would have met a present file), and so is a row with any `cloud`
  entry cmd does not see as above: never run. **The harness's provider lets the script's own renames and deletes of
  placeholders go through**, as OneDrive does (the final `rmdir /s /q` of a placeholder `updates\applying`, the move of a
  placeholder file, writes into placeholder folders, the removal of a placeholder `updates\staging\<to>`); a provider
  that blocks them or never acknowledges them would fail a correct script. No row starts an online-only file or reads
  its data: the one online-only entry is another system's artifact.
- `before.home` (**sh and command only**; cmd ignores it): `{"at": "<path>", "through": "<path>", "given": "link" or
  "trailing-slash" or "upper-case"}`, `through` and `given` optional. The drive root is the folder `$HOME/<at>` of a
  **scratch home** the harness makes, and the script's environment names that home as `HOME` **by its physical path**
  (no symbolic link in it: on macOS `/var` and `/tmp` are links). `through`: a symbolic link at `$HOME/<through>` leads
  to the drive root, and the script is started through it (its working folder is `<link>/updates/applying`). `given:
  "link"`: `HOME` is instead the path of a symbolic link that leads to the scratch home (the root still lies under the
  home's physical path, and the script is started by that physical path); `given: "trailing-slash"`: `HOME` is the
  physical path with one `/` at its end; `given: "upper-case"`: `HOME` is the physical path with every ASCII `a`-`z`
  upper-cased and nothing else changed, nothing being made at that path (the root's place and the start stay as the
  case says); the row is skipped and counted, never passed, when that form equals the physical path, on `sh` when
  anything exists at it, and on `command` when it does not name the same folder as the home (a case-sensitive volume:
  the case presumes macOS's case-insensitive default) on a host that stands in for macOS; on a macOS host that last
  guard is a harness failure, never a skip (a case-sensitive runner or `TMPDIR`: there the case must run). **An
  `event.env` or `event.unsetEnv` entry for `HOME` wins over the field**: the placement stays, and the script inherits
  that `HOME`, or none.
- `before.through` (every twin; `needs: dir-link`): `{"kind": "dir"}`: the drive root itself is reached through a
  folder link the harness makes beside the scratch root (cmd: a junction; sh and command: a symbolic link), and the
  script is started through it (its working folder is `<link>/updates/applying`). Nothing on the drive is a link.

**`{root}` when the script is started through a link.** `drive.json` `startedEnv` says what `{root}` is: for cmd the
root as the script names it from `%~dp0..\..\`; for sh and command exactly what `cd "$(dirname "$0")/../.." && pwd`
prints (record 5.5 "Arguments"). Through a link that answer depends on `PWD`, so the harness starts the script as the
frozen side does, and the value follows: `start: handoff` sets the working folder and passes **no `PWD` naming it**
(the app's spawn sets a working folder and drops and adds no `PWD`, record 5.4 "`cwd` (both systems)": whatever `PWD`
the script inherits names another folder, and the shell takes its own physical path), so for sh and command `{root}` is
**the root's physical path**; `start: rule1` runs as the start file's rule 1 does, `cd "$DIR/updates/applying"` in a
subshell before the start (record 5.6 "Rule 1"), so the script inherits a `PWD` naming the working folder as it was
spelled, and `{root}` is **the link's path**; cmd: `%~dp0` is the script's own path as it was started, so `{root}` is
the link's path for either start. Every `through` case of `before.home` and `before.through` is a `handoff`.

## The event

- `start`: `handoff` (as release 1's app spawns it, record 5.4: the twin's shell, the script by `.\apply.cmd` or
  `./apply.sh`, the one argument `{pid}`, the working folder `<root>/updates/applying`, detached, stdin ignored);
  `rule1` (as a start file's rule 1 starts it, record 5.6: the one argument `resume`, the same working folder);
  `args` (the same as `handoff`, with `argv` as the whole argument list, and `cwd` as the working folder when given).
- `shell` (sh): the program that starts the script instead of the twin's own shell (`/bin/sh`, with the need
  `sh-is-not-bash`).
- `cmd` / `bash`: the part of the event that holds for the cmd twin only, or for sh and command only.
- `held` (cmd): a file another process holds open for the time `until` says: `end`, the whole run; `delay`, released
  after a fixed delay that is below `budget` (the harness's own clock: nothing the script does releases it); `<n>s`, a
  hold of that many seconds (for a row that must outlast one bound and stay inside another, always with `needs:
  slow`). `delay` and `<n>s` count from the hold's start, which is the spawn unless `when: created`. In a retry case
  `delay` is the harness's 1.5 s: below the 2 s floor of the bound the retry has (record 5.5 "The delay and its budgets
  (cmd)": 500 attempts are at least 2 s at 4 ms or more an attempt; bash: 3 tries, 2 s); on a host more than three
  times faster than the box that floor is not kept, and such a row may end as the bound running out (the record's own
  limit). A harness note says for every delayed hold whether the script's step met it (the step came while the hold
  stood): a step that came after the release is a slow run, not a proof. `share: read` denies writing and deleting (the
  running app's own hold: the write-open probe reads "held"); `share: read+write` denies deleting only (the probe
  reads "free", a move fails). `note`: words for the reader.
- `held[].when: created` (cmd): the hold is not taken before the start: the harness takes it as soon as the path exists
  (a file the run itself writes), with the given `share`, and keeps it for `until`. **A hold not taken before the
  script's rename makes the row skipped and counted, never passed** (the run then met no hold and proves nothing): cmd
  writes and renames the file within milliseconds, so a watching holder may be late, and cmd's retry of these renames
  is proven only when the hold lands. Whether it landed is judged by whether the holder opened the file under its temp
  name (the rename then came after the hold and met it), never by the final name's creation time, which an NTFS rename
  keeps. For `journal.tmp` the means does not race: an access rule on `updates/applying/` that denies delete to the new
  file by inheritance and denies delete-child on the folder itself, set at the spawn and removed at the delay (without
  the delete-child part the folder's own right lets the rename through); the rule reaches the entries the folder
  already holds for the delay (their bytes and names stay). **Late is not missing** (PR-7a exit review L-2): a hold
  the watching holder did not take is judged by the drive the run left, never by what the holder happened to see. Each
  held name has its rename target from the record's write rules: `updates/unconfirmed.tmp` is renamed to
  `updates/unconfirmed.txt` (5.5 B.5 "J2 journal open"), a record's `updates/applied/<name>.tmp` to `<name>` (5.5 "J5's
  records"), a start file's `<name>.new` at the root to `<name>` (5.5 "Start files", (3) and (4)); a case holds no other
  name this way (`journal.tmp` is held by the access rule above, which does not race). The held name still there, or
  its target made or replaced by the run (absent before, or another file or other bytes after), is a hold taken too
  late: the row is skipped and counted. Neither is a name the script never wrote: the row fails, since a case holds a
  name the run writes on the case's way. What the holder saw is in the run's log, as evidence only. A skipped run
  excuses only the problems that name the held file (its path from the root or its name), the held step's own; any
  other problem fails the row, which is then not skipped.
- `pid` and `app` (bash): `pid: app` makes `{pid}` the live process `app` describes: `comm` is the last part of what
  `ps -o comm=` prints for it; `lives` is `end` or `delay` as `until` above, or `zombie` (Linux: the process has exited
  and its parent has not reaped it, so `ps -o stat=` starts with `Z`, for the whole run). `live`: a live process of the
  harness that `{live.pid}` and `{live.lstart}` name.
- `note`: words for the reader.
- `unreadable`: the file cannot be read for the time given (`1s`), then it can.
- `faults`: an operation that fails every time it is tried during the event: `op` `move` or `copy` (`from`, `to`; `to:
  ""` is the root; a `to` ending in `/` names the folder the source lands in, under whatever name, as `to: ""` does for
  the root), `write`, `append` or `delete` (`path`), `create` (`in`: no new entry can be made in that folder). A
  fault names a file or folder of the drive before, or a temp name the run itself makes (`*.tmp`, `*.new`) on its way
  to a name that is there. How the harness causes it is its own, within one rule: **the means never plants, removes or
  changes an entry of the drive before** (no folder at a file's name, no file planted at a marker's name: that would be
  another case). What fits: a handle with the sharing that denies the operation, an access rule on the named file or
  folder (an access-list entry on Windows, `chmod` on macOS and Linux) inside the scratch root, a stub of the program
  first on `PATH` that fails for the named file. Every fault's `note` says which, and the means fails the named
  operation only (a hold that also fails a later rename of the same file makes another case). The scripts read no test
  variable. `times: <n>` (sh, command): the operation fails the first `n` times it is tried and works from then on (the
  stub keeps a count in a file outside the drive; cmd's "for a moment" is `until: delay`). After the run the harness
  reads that count: a count below `n` (the script tried the operation fewer than `n` times, or made it past the stub)
  fails the row, as a means that did not take (T7.8a review M-1; T7.10b round 16). `stores: "nothing"` or
  `"half"` on `write` and `copy`: the operation makes the name and refuses the data: afterwards the target exists and
  holds no byte, or the first half of the bytes it should hold; nothing else fails (a copy on sh and command: a stub of
  `cp`; a redirection on any twin, and `copy` on cmd: `needs: write-refusal`). A `delete` fault's stub fails for the
  named file whenever a call names it and removes that call's other names; a call that does not name it is handed on;
  where the target is a folder the row stubs `rm` and `rmdir` alike.
- `attributes: [{"path", "readOnly": true}]`: the file is given the read-only attribute before the start (cmd); on sh
  and command the same entry clears the file's write permission (`chmod a-w`), its folder still writable.
- `lockHolder: true`: a live holder has the twin's lock for the whole event (cmd: `apply.lock` held open with no
  sharing; bash: `apply.lock.d/owner` naming a live process with its `lstart`); the markers of `before` lie beside it.
- `env`, `unsetEnv`, `exportedFunctions`: the environment the script inherits. An `env` entry for `SHELLOPTS` (sh,
  command; T7.0e round 4) must reach the script's own bash: every option it names is on there as it starts, before the
  script's first line, or the row fails (bash holds `SHELLOPTS` read-only, so the variable is handed over in the
  spawn's environment, never by an assignment inside a bash script, which would not reach the child). The harness's
  proof is a `BASH_ENV` file of its own, which bash reads as it starts; so such a row gives no `BASH_ENV` itself and
  names neither `verbose` nor `xtrace`. bash in POSIX mode reads no `BASH_ENV`: a row that also inherits
  `POSIXLY_CORRECT`, or whose `SHELLOPTS` names `posix`, carries no such proof (the run log says so).
- `endAfter`: the row ends the script itself after that time.
- `park`: `at: first-out-move`: the script is held the first time it tries to move a root artifact into
  `updates/previous/` (the harness's own means, as for `faults`). The expected end is the drive and the log at that
  moment; the row then ends the script. Every terminal end removes `updates/applying/`, so this is where the bytes of
  `journal.txt` are read. `at: after-move` with `from`, `to` (sh, command): as `first-out-move`, but the script is held
  right after that move is done (the stub of `mv` does the move and does not return).
- `instances: 2` with `sync: {"op": "create", "path"}` (sh, command): the script is started twice, each start as `start`
  says (two processes, one event). `sync` makes the two meet: a stub of `mkdir` first on `PATH` holds each instance's
  first `mkdir` of that path until both instances have asked, then hands both on. The meeting has a timeout (5 s): an
  instance whose peer never asks is let go, and the row is skipped and counted with "no meeting", never passed and
  never failed. The expected end is the drive after both have ended.
- `instances` with `sync: {"op": "put-back", "path", "until"}` (sh, command; record 5.5 "Lock, bash" (4), #1156): the
  script started twice on the stale lock folder `path`. Stubs of `mv`, `mkdir` and `rm` first on `PATH` hold the two so
  that instance 1 wins the takeover, and instance 2, which judged the same stale owner, renames instance 1's fresh
  `owner` away before instance 1 has read it back. Instance 2 puts it back only `until: next-turn`: when instance 1 has
  missed it and asks for the folder again; `until: marker`: when instance 1 has also looked again and left its marker
  `seen.<pid>`; `until: third-takes` (`instances: 3`): when instance 3, started in the meantime, has looked twice, found
  no owner and is about to rename the folder away, which it does when instance 1 first removes a name in the folder or
  has ended. No case has `faults` or `park` beside it. Every step is the script's own, so a step that never comes (15 s
  or more) fails the row; it is never skipped.

A case asserts outcomes, never durations. A wait that must run out uses `budget 1` in `handoff.txt`; a case with a
larger `budget` that runs out carries `needs: slow`.

## The expected end

- `state`: the name of the end, for the reader: table B.5's `T-done`, `T-refused`, `T-io-error`, `T-aborted`,
  `T-nothing`, `timeout` (not terminal), or `lock-busy`, `refused-to-run` (the arguments or folder check), `no-bash`,
  `cut-script` (a script cut short: nothing runs), `waiting` (the row ends a script that still waits), `parked` (the
  row looks while the script is held, `park`), `lock-not-made` (the bash twin's lock folder could not be made, or a
  stale one could not be removed: the run logs its `started` line, deletes no marker, starts nothing and exits 0; not
  terminal, record 5.5 "Lock, bash").
- `log`: the lines this run appends to `updates/update.log`, in order, and no others. Each is appended as an empty line
  and then the line (record 5.1, G0): the twin's line end, the line, the line end. A line here stops before its time
  field: the appended line is this text, one space, and `d="..."` (cmd: any bytes but CR, LF and `"` between the
  quotes) or `t=<YYYY-MM-DDTHH:MM:SSZ>` (sh, command). An entry may be `byTwin` (keys `cmd`, `sh`, `command`, or `bash`
  for both bash twins; `nAtLeast` is the least value of the bash line's `<n>`) or `anyOrder` (these lines, in either
  order). No entry leaves a reading open. With `event.instances`, `log` is `{"instances": {"one": [...], "other":
  {"anyOf": [[...], ...]}}}`: `one` the lines of the one instance that runs the apply, in order, each exactly once;
  the other instance's lines (of three: those of the two others together) are exactly one of the `anyOf` sequences; the
  lines of the instances may interleave in the file, each instance's own lines keep their order, and no other line is
  appended. `lastResult` and `started` are the
  event's as a whole.
- `lastResult`: the lines this run appends to `updates/last-result.txt`, in order (the same append form); `[]`: none.
- The synced end's words (record `7aaead54`, `91156c9d`), which any closed list of log words or `last-result.txt` codes
  a harness keeps must take: the `aborted` event's `reason=synced`, the `result` event's `code=synced-folder` (for the
  T-aborted end with `reason=synced`; the other T-aborted ends keep `code=aborted`) and the `last-result.txt` code
  `synced-folder`.
- `started`: what the final line or final step starts: `artifact` (the root artifact of that name), `open` (darwin:
  that root file handed to `open`), or `null` (nothing starts). `byTwin` as above. `env: root` (on every start): what
  is started finds `HILBERTRAUM_DRIVE_ROOT` and `HILBERTRAUM_MANIFESTS_DIR` with exactly the twin's values of
  `drive.json` `startedEnv` (record 5.5 "The new app's start": cmd `<root>\` with its trailing backslash and
  `<root>\model-manifests`, the final line's text; sh and command, on Linux and on macOS alike, as the bash start files
  set them: `<root>` with no trailing `/`, and `<root>/model-manifests`); `startedEnv.root` says what `{root}` is for
  each twin. Whatever is started runs with the drive root as its working folder, and it is started only after
  `updates/applying/` is gone (the CE-1 rule; lifted by `unstated` naming `updates/applying`, below).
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
    (decimal) and `lstart` (the rest of the line) once; record 5.5 "Lock, bash"); `link: true` (the path is a link, to
    the same target as before the event; for a path that was no link before, the link that was moved there, target
    unchanged). On a path that was a link before, `is` and `lines` mean a regular file of the drive with those bytes,
    no longer a link. A path of the drive before that the end removes (a stale temp file, a link the apply removes as
    the link itself) is named `absent` here: `rest: unchanged` asks for every other path byte for byte.
  - `only`: the folder (`""` is the root) holds exactly these names (names starting `._` and `.DS_Store` aside, and a
    path `unstated` names); `[]`: no entry lies in it. Every forward `T-done` lists `updates` and `updates/applied`,
    so a temp file left behind (`unconfirmed.tmp`, `<to>.json.tmp`, `<to>.dsse.json.tmp`) fails the row;
    `updates/staging/` itself stays: the record removes `updates/staging/<to>/` only.
  - `rest: unchanged`: every path of the drive before that `paths` does not name is as it was, byte for byte
    (`update.log` and `last-result.txt` up to the appended lines).
  - `mayExist`: names the record lets the run leave (a lock); `unstated`: paths the case asserts nothing about; a
    folder named there is not asserted, nor anything below it (`rest: unchanged` does not reach into it).
    **`unstated` naming `updates/applying` also lifts the CE-1 order check of `started`**: the case's hold keeps a file
    in the folder for the whole run, so cmd's final line starts the root's artifact after a removal the held file cut
    short (record 5.5 "The new app's start"; 5.4 "A finished or dead `applying/`" is the backstop); the order of the
    line is still the record's, only its outcome on the folder cannot be asserted.
  - `outside: "unchanged"`: every entry of the outside folder is as it was planted, byte for byte, and the folder holds
    no other entry.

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

A root may carry: `scenarios` (the case ids this root runs, in place of the list's six); `ci` (an array: the scenarios a
CI run takes for this root, each of them, for each of the root's twins, in place of the list's rule); `kind` in place
of `name`, the drive root being the root of a drive letter: `subst` (a free letter the harness picks, maps onto a
scratch folder and removes afterwards; no privilege is needed, so CI runs it: it joins the fixed subset as one more
root) or `volume-root` (the root folder of a real volume, `needs: volume`; its root's `only` list leaves aside the
entries the volume root held before the drive was planted, at least `System Volume Information` and `$RECYCLE.BIN`,
and the before and after snapshot behind `rest: unchanged` skips the same entries); `{root}` of `startedEnv` is then
the letter and its colon; `box: true` (the root is run on the box only, never in CI); `needs` as for a case.
