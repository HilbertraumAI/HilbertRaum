# How to read the engine pin folder cases (F-31)

Data only: nothing here is run. A case says what lies on a drive, what the host is, what happens (a start, a resolve
of a program, an engine job, a channel call), and what the design record says is there afterwards. Every expected
value comes from the record row the case's `why` names (`docs/app-updates.md` at `d2d2241b`: 6.6 "P8's
engine-folder values", 6.5 "P8's engine values after an update", 6.7 "P8's change to this install"). The code is
written later against these files.

The shared words are `../handoff/schema.md`'s (a case, `id`, `why`, `host`, `drive` with `base` and `set`, the
placeholders, `event` with `faults`, `during` and `given`, `expect` with `log`, `after`, `paths`, `rest`, `then`) and
`../owned-hashes/schema.md`'s (`{"t": ...}`, `{"envelope": ...}`, `{"record": ...}`). This file adds what is new
for PR-8b's folders: `../engine-pins/` and `../engine-offer/` read their cases with these words.

## The world (`world.json`)

- `osdir`: a system token (`win32`, `darwin`, `linux`) to its runtime folder name (`win`, `mac`, `linux`).
- `families`: each family's folder under `runtime/`, whether it is optional, and the runtime folders that hold the
  chat engine's net.
- `versions`: three app versions (`1.0.0`, `1.1.0`, `1.2.0`) and each one's pins.
- `copies`: every engine copy a case names, `<short>-<rt>[-cpu]-<pin>`: its files (each with its exact `text`, its
  `sha256` and `bytes`) and its install marker (`marker`, and `markerText`: the marker's exact bytes).
- `archives`, keyed `<family>:<rt>:<pin>[:cpu]`: the archive that holds a copy's files, its name, its `kind`
  (`zip`, `tar.gz`) and its address. The harness builds each archive before the case runs. Where release 1's
  install, as built, expects another layout for an archive kind (a top folder in a `.tar.gz`), the harness builds
  that layout. The cases assert only the bytes of the files.
- `yaml.templates`: each version's bundled `runtime-sources.yaml`, with `{sha256:<archive name>}` and
  `{size:<archive name>}` for the harness to fill in. `yaml:<version>` names a template once it is filled.
- `texts`: named file contents, as `../owned-hashes/world.json`'s.
- `bundle.byVersion`: the running version's `<process.resourcesPath>`: its yaml, its `DRIVE-NOTICES.md` and its
  owned-hash table, given as lines (`path`, `of`, `version`, `shipped`) that the harness writes in F-29's format.
- `bases`: the drive states the cases start from: `kit-1.0.0`, `updated-1.1.0`, `updated-1.2.0` and
  `went-back-1.0.0`. Each one's `note` says what it is.

## The host

| Key | Meaning | Default |
|---|---|---|
| `os` | the systems the case holds on (a list); `{rt}` below is each one's runtime folder name | the list the case gives |
| `running` | the app's version; its pins are `world.json` `versions` | the version of the base's root apps |
| `packaged` | `app.isPackaged` | `true` |
| `workspace` | `unlocked` or `locked` | `unlocked` |
| `free` | the drive's free space, in words | enough |
| `internet`, `policy` | the internet switch (`on`, `off`); the policy's `allow_model_downloads` | `on`; downloads allowed |

`yamlChange`: the bundled yaml of the running version with this change (a family's `version`, or a build's
`sha256`, in words where no value fits).

## Placeholders

- `{rt}`: the host's runtime folder name. `{RT}`: the same in capitals (`WIN`, `MAC`, `LINUX`). `{other.rt}`:
  the runtime folder name of a system that is not the host's.
- `{exe}`: `.exe` on `win32`; nothing on `darwin` and `linux`.
- `{os}`: the host's system token, as in the shared schema (in log lines and in `updates/confirmed/<v>_{os}`).
- `{name:<archive key>}`: that archive's name (`world.json` `archives`).
- An archive key or a copy name with `{rt}` names the host's own.

## The drive (`drive`)

`base` is one of `world.json` `bases`. `set` adds, replaces or removes (`null`) paths. An entry in `set` replaces
whatever the base holds at that path **and below it**. Paths are relative to the drive root. An entry is one of the
shared schema's, or one of these:

- `{"copy": "<name>"}`: a folder holding that copy's files, each with its text, and its marker at
  `.hilbertraum-runtime.json` with `markerText`, and nothing else. A llama.cpp copy's net is a second entry at
  `<folder>/cpu`. Changes to the copy, in the same entry:
  - `drop`: these files are not there (a recorded file gone).
  - `replace`: a path of the copy holds this entry instead, e.g. `{"dir": true}`.
  - `add`: these files are there too.
  - `marker`: `"absent"` (no marker file), `"folder"` (a folder at its name), or `{"text": ...}` (these bytes
    instead of `markerText`).
  - `markerSet`: the marker is the copy's marker with these fields replaced (as compact JSON, one LF at the end).
- `onlyOn`: the entry is there only on these host systems (the net on `win32` and `linux`). The same key on an
  item of a list (an archive, a chosen file, a missing name) means the item is there only on those hosts.
- `{"linkTo": "<path>"}`: a junction to that path on `win32` and a symbolic link to it on `darwin` and `linux`.
  `outside: true`: the path is relative to a folder outside the drive that the harness makes. `outsideHolds` (a
  case key) gives what that folder holds.
- `{"junction": "<path>", "byVolume": true}` (`win32`): a junction whose target is named by its volume
  (`\\?\Volume{...}\...`). `lstat` reads such a junction as a folder (record 6.6 "Every removal").
  `{"link": "<path>"}`: a symbolic link.
- `{"perOs": {"win32": ..., "darwin": ..., "linux": ...}}`: the entry each host system has at that path.
- `{"archivePart": "<archive key>", "bytes": <n>}`: a file holding the first `n` bytes of that archive.
- `{"copyFile": "<copy name>", "file": "<path in the copy>"}`: a file with the bytes of that file of the copy.
- `{"yaml": "<version>"}`: that version's yaml template, filled.
- `{"envelope": {...}}` as `../owned-hashes/schema.md` says, with `engines`: the payload's `engines` (2.4), as
  family to pin.
- `{"file": "<tag>"}`, `{"dir": true}`, `{"empty": true}`, `{"text": ...}`, `{"t": ...}`, `{"record": ...}` as the
  shared schemas say.

## The event (`event`)

- `start: true`: one start of the app on this drive. This runs F-22's confirmation and the hook with its step (5a),
  the prune, when their triggers hold, and the start's cleanup beside `recoverEngineSwaps`.
- `resolve`: a family, or a list of families: one resolve of each family's program. `resolves: 2` means two
  resolves, and `between` is what changes in between (a `set`). `status: true` means the engine status is read.
- `job`: one engine job, started from the window: `families`, `kind` (`install`, `update`, `reinstall`) and `way`
  (`download` or `file`). The download way serves each archive of the bundled yaml at its address. How the harness
  intercepts the requests is its own; no network is used.
- `call`: a call of `engine:installFromFiles` with its `arg`. `window.returns` is what the system's file window
  returns (`as`: the chosen file's path, which the harness makes outside the drive under a folder `picked/`;
  `archive`: the file holds that archive's bytes; `sizeOf` with `otherBytes`: a file of that archive's length with
  other bytes; `text`: these bytes). `"closed with no file"` means no file is returned.
- `click`: the window button clicked (by key). `screen`: the screen shown (`aiModel`).
- `faults` as the shared schema says. `op` may also be `write`, `rename` or `rm`. `every: true` means every call
  fails so while the event runs, including retries.
- `killedAfter` (`install.json` `ct*`): the step after which an earlier run was killed. The case's drive is what
  that kill left.

## The expected end (`expect`)

| Key | Meaning |
|---|---|
| `complete` | whether the running pin's folder is complete (6.6 "Complete") |
| `runsFrom` | per family, the path the program is resolved to |
| `net` | the chat engine's net, a path or `none` |
| `status` | the engine status: per family `installed` (the chosen copy's marker version), `relation` (F-24's), `problem` (`none`, or the damaged-files problem as built); and `afterUpdate`, `interrupted`, `offered` |
| `mode` | `pinFolder` (6.6 "Pin-folder mode") or `release1` (release 1's own install, as built) |
| `after` | the drive afterwards. In `paths`: `absent`, `unchanged`, `present` (an entry stands; its content is not asserted), `{"installed": "<copy name>"}`, `{"installedOf": "the running version's pin"}`, `{"yaml": ...}`, `{"t": ...}`. `rest: "runtime"` means every path under `runtime/` that `paths` does not name is as it was. Paths outside `runtime/` are not asserted unless named; the hook's other steps are `../hook/`'s. With no `rest`, only `paths` is asserted. `unstated`: paths not asserted |
| `{"installed": "<copy name>"}` | that folder holds exactly the copy's files, byte for byte, and `.hilbertraum-runtime.json`, whose `version` is the copy's pin and whose `binaries` map equals the copy's. The marker's other bytes are F-24's writer's (as built). A llama.cpp copy's net is a second path `<folder>/cpu`, so the folder holds that `cpu/` too |
| `acts`, `order` | the file-system acts or the install's steps in their order (each file's own `how` says how) |
| `jobEnd` | the job's end: `result` (`done`, `failed`), `reason` where the record names one, and its values |
| `paused`, `resumed` | the families whose users the switch paused; whether step (f) resumed them |
| `invalidated` | `invalidateBinaryVerification` (CF-35), in words |
| `linesOf` | per event, the `update.log` lines of that event the run appends, in order, without the time field, and no other line of that event. Other events' lines are not asserted. `[]` means none |
| `audit` | the audit events the job records, in order, with the metadata fields asserted. `target: "absent"` means no `target` field |
| `window` | what the window shows, by key (never a text) |
| `first`, `second` | the expectation at the first and at the second resolve |
| `before` | what holds before the event (a resolve, the window's buttons) |
| `then` | what a later event meets |
| `open` | a STOP: the record leaves this value open. `PROVENANCE.md` gives the two readings. No expected value is given for it. No case holds one now: the orchestrator's rulings gave STOPs S1 to S6 their values (`PROVENANCE.md`, "Values from the orchestrator's rulings") |

`notAsserted` in a file lists what its cases leave out. A key a case does not hold is not asserted.
