# How to read PR-7b's app-side cases

Data only: nothing here is run. A case says what lies on a drive, what the host is, what happens (a start of the app, a
call on a channel), and what the design record (`docs/app-updates.md`) says is there afterwards. The code is written
later against these files. Every expected value comes from the record row the case's `why` names.

This file holds the words that five folders share: `handoff/` (F-6), `../step1-removal/`, `../offers/` (F-19),
`../notices/` (F-20) and `../confirm/` (F-22). Each folder's own `schema.md` adds only what is new there.

## A case

`id` (unique in its folder), `why` (the record's sections by number and the row or paragraph names in double quotes,
then what the case is), then some of `host`, `drive`, `event` and `expect`. A file may hold `open`: points the record
leaves open or states two ways. No expected value is given for an open point; `PROVENANCE.md` lists each with its two
readings. (The nine points of the first writing are ruled in the record and filled; no file holds an `open` list
now.) A key that a case does not hold is not asserted.

## The host (`host`)

Defaults hold where a case names nothing.

| Key | Meaning | Default |
|---|---|---|
| `os` | the system the app runs on: `win32`, `darwin` or `linux` (`process.platform`) | each of the three, unless the case names one or a list |
| `running` | the app's own version (`app.getVersion()`) | `1.0.0` |
| `keys` | `set`: the build embeds a key set that verified the staged update; `empty`: it embeds none | `set` |
| `prepared` | the root is a prepared drive (`config/drive.json` is there) | `true` |
| `driveApp` | the running app is the drive's app (record 5.4 "Precondition") | `true` |
| `workspace` | `unlocked`, `locked` (the unlock screen), `create` (the create screen) or `start-failed` (the card "HilbertRaum could not start") | not asserted: the case holds in each |
| `policy` | what `readUpdatePolicy` gives now: `install` (`allowed`, `managed`, `invalid`) and `maxVersion` | `allowed`, no cap |
| `free` | the free bytes of the drive (`bavail` times `bsize`) | more than enough |

## Placeholders

In a file's text, a log line, a result line or an answer:

- `{os}`: the host's system token. `{other.os}`: another one of the three.
- `{pid}`: the app's own `process.pid`. `{ppid}`: its parent's. `{pid.dead}`: a number no live process has.
  `{pid.live}`: a live process that is neither the app nor its parent.
- `{boot}`: this computer's boot time in epoch seconds, as release 1 computes it (record 5.3 `boot`). `{boot+300}`,
  `{boot+301}`, `{boot-301}`: that number plus or minus so many seconds. `{boot:12}`, `{boot:13}`: that number written
  with leading zeros to 12 or 13 digits (T7.8).
- `{root}`: the drive root as release 1 resolved it.
- `<token16>`: 16 lower-case hex characters (record 5.1 "A token": release 1's app). `<uuid>`: a `crypto.randomUUID()`
  text. `<n>`: one or more decimal digits. Each is matched by its shape.
- `1.1.0` is the staged version in every case that does not say otherwise; `1.0.0` the running one.
- In a path: `{artifact:<v>}` is this system's artifact name with that version, and `{script}` this system's apply
  script (`bases.json` `artifact`, `scriptOf`).

## The drive (`drive`)

`base` names a state of `bases.json` in this folder; a base may extend another. `set` then adds, replaces or removes
(`null`) paths. Paths are relative to the drive root, with forward slashes; a folder exists when a path lies in it.
Nothing else is on the drive. An entry is exactly one of:

- `text`: the file's exact bytes as a JSON string (ASCII; LF written `\n`);
- `lines` with `eol` (`lf` or `crlf`): each line followed by that line end;
- `hex`: the file's exact bytes in hex;
- `empty: true`: a file of no bytes; `dir: true`: an empty folder;
- `file`: a tag: a regular file whose bytes do not matter, each tag with bytes of its own;
- `script`: the staged apply script of that member name, byte for byte;
- `link`: a symbolic link to that root-relative path; `junction` (win32): a junction to it; `outside: true` beside
  either: the target lies outside the drive, in a folder the harness makes;
- `stagedUpdate`: the whole folder `updates/staging/<version>/` as release 1's import leaves it (record 4.5 "The
  commit", 4.6): `staged.json`, `staged.txt`, the kept `hilbertraum-release.dsse.json` and `files/` with every member
  the file lists. `version` is its version; `signer: "embedded"` means the envelope verifies under a key the build under
  test embeds (the harness makes the key pair at test time; no file here holds a key); `members` names the members, by
  default the nine of `bases.json` `members`. A case changes one thing of it with a path below it in `set`, or with
  `change` (words: what differs from that folder).

## The event (`event`)

- `start: true`: one drive-aware start of the app on this drive: the start step's synchronous part, its asynchronous
  part, then the first window (record 4.5 "The start step", 5.7).
- `call`: one call of a channel: `channel` and `arg` (the argument object as the window sends it). `calls`: such calls
  in order, each with its own `expect`.
- `action`: short for a call of `updates:handoff`: `restart` is `{ action: 'restart', version: '1.1.0' }`, `continue`
  is `{ action: 'continue' }`.
- `given`: what else holds when the event comes, in words where no key fits.
- `atStart` (a call case only): how the start step of the case's process met `updates/applying`. A call case's
  `applying/` came after the start step: the start saw no folder, or saw it and left it present for a stated reason.
  A call case with no `atStart` has a drive the start step leaves as it is (no `updates/applying`, or a folder that
  step (1) leaves: an update in progress, or one left to its script for a live lock), so a harness may build the
  drive and then start the app. A case that holds `atStart` cannot be built so: the start step would remove its
  folder (record 5.4 "A finished or dead `applying/`", "A3") or see no staged update. The harness lets the start
  step meet the drive as `atStart` says, and puts the case's `drive` in place when the start step has ended (both
  parts), before the call. Its two forms:
  - `{"folder": "absent"}`: the start met the case's drive without `updates/applying`. Its sweep ran, so `staged`
    names the staged update where one is staged (record 4.5 "The start step" (3), (4)).
  - `{"folder": "left", "reason": "in-progress", "set": {...}}`: the start met the case's drive with `set` applied
    (paths added, replaced or removed, as in `drive.set`; `{"asBase": true}`: the path as the case's `base` holds
    it), and step (1) left that folder as an update in progress (it decided no removal). So no sweep ran, and
    `staged` is null for the whole process (record 4.5 "The start step" (2)). `given` says in words what came or
    went since.
- `faults`: a file-system call that fails while the event runs: `op`, `path`, `code` (the error's code) and `syscall`.
  How a harness causes it is its own; it never changes an entry of the drive before. `op: "read"`: every read of
  that file fails so while the event runs (the open, or the read after it), and the file's `lstat` still answers.
- `during`: what another process does while the event runs, with the step it comes after.

## The expected end (`expect`)

- `answer`: the answer's name: `none`, `busy`, `refused`, `confirm`, `aborted`, `expired`, `quitting` (the hand-off
  channel); `noted`, `ignored` (the notice channel). How the build spells the answer's shape is its own (record 5.4:
  "this build's (the shapes)"). With `refused`: `code`, `recheck` and, only where the record states them, `params`.
  With `confirm`: `token` (`<uuid>`) and `version`.
- `log`: the lines this event appends to `updates/update.log`, in order, and no others. Each stands here without its
  time field: the appended line is this text, one space and `t=<YYYY-MM-DDTHH:MM:SSZ>`, written as LF, the line, LF
  (record 5.3 "The frame"). `[]`: no line. An entry `{"line": "...", "then": ["err", "syscall"]}`: the line may go on
  with those keys, each with a value of its rule; the record does not state the values for that case.
- `lastResult`: the lines this event appends to `updates/last-result.txt`, in order (LF, the line, LF); `[]`: none.
- `after`: the drive afterwards. `paths`: `absent`; `unchanged` (as before the event, byte for byte); `empty`; `dir`;
  `text` or `lines` with `eol` (exact bytes, a placeholder by its shape). `rest: "unchanged"`: every path of the drive
  before that `paths` does not name is as it was (`update.log` and `last-result.txt` up to the appended lines).
  `unstated`: paths the case asserts nothing about.
- `shutdown`: `none` (no lock, no teardown, no quit, the window stays), `quit` (the hand-off's quit starts) or `exit`
  (`app.exit(0)`).
- `status`: fields of the next `updates:status` answer, by the record's names (`handoff`, and in the drive part `offer`,
  `outcome`, `lastAttempt`, `updated`, `olderThanDrive`, `staged`, `inProgress`, `sweeping`).
- `window`: what the window shows: a notice's `code`, the copy keys it uses (`keys`: catalog keys, never a text), its
  `buttons` (each by its key) and where it stands (`place`).
- `while`: what holds while the event runs (a `status` field, what the window shows), before its answer.
- `then`: what a later event meets, in the same words.

A section of a file may hold `how`: it says what the section's own keys mean. The ones used in this folder:
`afterCall` (the drive when the call has answered, in `after`'s words) and `afterSpawn` (what the redeemed `confirm`
then adds once the scripts are written); `justBeforeTheSpawn` (the drive at that moment; `sameBytesAs`: the file has
the bytes of the file at that path; `only`: the folder holds exactly these names); `lockResult`, `lockRuns`, `teardownRuns` and
`handsOff` (the quit's typed lock result and what follows); `box` and `end` (main's message box, and how the process
ends); `change` and `changeWords` (what differs from the base's staged update, as paths or in words); `blockLine` (a
line of the block `updates:supportDetails` answers); `expect` at the head of a section (the end every case of that
section has, `{code}` standing for the case's own `code`).

## The files of this folder

| File | Holds |
|---|---|
| `bases.json` | the member names and the named drive states |
| `handoff-file.json` | `handoff.txt`'s bytes at "Restart and update", the `boot` value, and the rewrite of "Continue the update" |
| `spawn.json` | the spawn's program, arguments, working folder and environment; the shell lookup; the precondition's compare; the failed-spawn classes |
| `order.json` | the checks before the lock in their order, each refusal with its code and its line; the answers of a junk argument |
| `cap.json` | the `finish-<n>` cap and the failed-hand-off count |
| `recheck.json` | the staged update verified again: kind 1, kind 2, a read that fails, the re-hash |
| `token.json` | the token, `busy`, `expired`, the progress field and cancel |
| `after-lock.json` | from the lock to the end of the app: the lock's result, the write order, the acknowledgement, a failed spawn, the box |
| `synced-folder.json` | the app's synced-folder check, as inputs and answers; the import's refusal by it, in its place in the import's order |
