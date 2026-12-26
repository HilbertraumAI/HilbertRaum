# How to read the step-(1) removal cases

Data only. The shared words (a case, the host, the drive, the placeholders, the expected end) are
`../handoff/schema.md`'s, and the drive states are `../handoff/bases.json`'s with the two bases `removal-bases.json`
adds. This file adds what is new here. Every expected value comes from the record row the case's `why` names (record
5.4 "A finished or dead `applying/`" and, under "PR-7b's hand-off values", the rows "Step (1)'s place in the start
step" and "A3: an `applying/` no script can be working on").

## The files

| File | Holds |
|---|---|
| `removal-bases.json` | the two drive states added here: a finished folder and a stuck one |
| `decision.json` | what step (1) decides at a quiet drive-aware start, from what lies on the drive, and what that start then offers |
| `removal.json` | the staged removal step by step: a look that finds a script, a removal that fails, a lock, a removal cut short; and the same removal inside "Continue the update" |

## The event

- `start: true`: a drive-aware start (as in the shared schema). Nothing else touches the drive unless `during` says so.
- `action: "continue"`: a `continue` call of `updates:handoff`; its finished-or-dead test is step (1)'s (record 5.4
  "Order before the lock").
- `atStart` (beside `action`): as in the shared schema. A call case's `applying/` came after the start step: the start
  saw no folder, or saw it and left it present for a stated reason. Every `continue` case here whose folder the start
  step would have removed holds it; where the folder was left at the start, no sweep ran and `staged` is null for the
  whole process (record 4.5 "The start step" (2)), so a removal inside the call brings no offer back in that run.
- `held` (win32): a file another process holds open, without sharing, for the whole event: an open of it for writing
  fails, and so does its removal.
- `pids`: what `process.kill(pid, 0)` answers for a pid the case names, where it is not the placeholder's own meaning:
  `{pid.live}` lives, `{pid.dead}` answers `ESRCH`; `"EPERM"` is a process that exists and may not be signalled.
- `during`: what another process does while the removal runs. Each entry has `after`, the step of the staged removal
  it comes right after, and `set` (paths added, changed or removed) or `touch` (the file is written over in place: its
  times change, its inode stays). The steps are named as the record names them: `decision` (the synchronous
  decision), `0`, `i`, `ii`, `iii`, `iv`, and inside (v) `v-journal` (after `journal.txt` went) and `v-listing`.
  `first-look` is the first look of (0) at a lock folder that cannot be judged yet; `iii-judged` is the moment in
  (iii) after the owner test of a lock folder and before the rename of its `owner`. A `held` beside `set` means the
  process that makes the change keeps that file open, without sharing, from then on. How a harness places its change
  between two steps is its own; it reads no test-only seam in the app.
- A placeholder may stand in a path too (`apply.lock.d.{pid.dead}`, `owner.{pid}`); `{other.script}` is the other
  twin's script name.
- `faults`: a removal that fails, or with `op: "read"` a read of `handoff.txt` or `journal.txt` that fails other than
  with `ENOENT` (shared schema).

## The expected end

- `decides`: what step (1) decides, for the reader: `not-a-folder` (A3 (a)), `finished`, `dead`, `stuck` (A3 (b)),
  `left-to-its-script` (finished or dead but for a live lock) or `none` (no removal: the folder stays as an update in
  progress, or as it is).
- `removed`: `true`: `updates/applying` is gone when the start step's asynchronous part has ended (an `lstat` answers
  `ENOENT`), and R1 treats it as absent everywhere. `false`: it is still there.
- `cutShort: true`: the removal began and did not end with the folder gone. The folder counts as present for this
  start: no sweep, no confirmation, an import answers `UPD-IN-PROGRESS`, `continue` answers `none`, `offer` is null.
  Nothing is written to `update.log`; `appLog` says what `app.log` gets: `code-and-syscall` (the failed call's code
  and system call, never a path) or `live-lock` (a fixed reason naming the live lock, with no code and no system
  call). `appLog` also stands, without `cutShort`, in a case whose read fails and decides nothing (no removal began).
- `log`, `after`, `status`: as in the shared schema. `status.offer` is the offer of the next `updates:status` answer
  once the asynchronous part has ended; `import` is the code an import then answers before the file dialog (`null`:
  none of this folder's; the import goes on).
- `continueAnswers`: what a `continue` call of `updates:handoff` answers in that start. `confirmationRuns`: whether
  the start confirmation runs at the first window (`../confirm/`). `secondLookAfterAtLeastSeconds`: the least time
  between the two looks at a lock folder that cannot be judged at the first.
- `order`: constraints on the order of the removals, each `[earlier, later]`.
- `never`: paths the removal never touches (the target of a link, a file named `owner`).
