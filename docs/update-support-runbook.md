# Update support runbook (internal)

For the people who answer support about app updates on a HilbertRaum AI Kit. This page is internal:
it is never copied to a drive (the drive tools copy only `user-guide.md`, `troubleshooting.md` and
`PRIVACY.md`), it
holds no secret and no personal detail, and it describes what the app and its scripts do, never how to
get around a check. The design record is [`app-updates.md`](app-updates.md) (§5 for the hand-off, the
scripts, the start files and the outcome; §5.9 for the support details); where this page and the record
differ, the record wins. The user-facing answers for every reference code are in
[`troubleshooting.md`](troubleshooting.md) "Update messages and their reference codes", which is also
on every drive. The named states S0 to S13 below are those of the update's state model; a user's
drive is in exactly one of them at a time. S14 to S18 come from what a later version does on the drive
after an update (the check of its apps, the drive record, **Go back**, a Mac's cache of unpacked
copies) and can stand beside one of them ([`app-updates.md`](app-updates.md) §6.9, §6.10).

Release 1 has no way back to an earlier version from inside the app: never offer or promise one to a
user on it. A later version offers **Go back to version {version}** after an update, while the version
before it is still on the drive (S14, S15, S17).

**On Linux** the start file is `start-hilbertraum.sh`, and Ubuntu's file manager opens it in a text
editor on a double-click. When the user is on Linux, add this to every reply below that says
"double-click Start HilbertRaum" (the app's own text, `updates.notice.linuxStartFile`): "On Linux,
Start HilbertRaum is the file start-hilbertraum.sh on the drive. If a double-click only opens it in a
text editor, right-click it and choose Run as a Program. A Terminal window then opens as well: leave it
open while HilbertRaum runs." / "Unter Linux ist „Start HilbertRaum“ die Datei start-hilbertraum.sh auf
dem Laufwerk. Wenn ein Doppelklick sie nur in einem Texteditor öffnet, klicke mit der rechten Maustaste
darauf und wähle „Als Anwendung ausführen“. Dabei öffnet sich auch ein Terminal-Fenster: Lass es
geöffnet, solange HilbertRaum läuft."

## What the user can send

**"Copy update details for support"** puts a block of plain ASCII text on the clipboard. The button is
in **Settings → Updates**, on the unlock screen under **Updates and help…**, and on the messages that
report a refusal, a warning, a reminder or an outcome; the offers (`UPD-READY`, `UPD-CONTINUE`),
`UPD-UPDATED` and `UPD-MAC-CACHE-COPY` have none. Copied in Settings or on the unlock screen, the text
says `Reference: none`; the last start's `notice code=<…>` lines then name what the app showed.

The text starts with `HilbertRaum support details`, then one `<label>: <value>` line per field:

- `Reference` (the code of the message the button was on, or `none`), `App version`, `System`, `Apps on
  the drive` (`<os>=<version>` per app at the drive's top level), `Support end`, `Update policy`.
- `Start files`: `same`, `different`, `missing` or `not listed` against the signed list of the update
  that installed the running version; `not checked` when none did (always on the first sold version).
- `Drive release record`: the version in the drive's `config/drive-release.json` (the `startup` line's
  `release=`). The first sold version never writes it; a later version does once it has opened.
- `Staged update`: the prepared version, `none` or `not checked`. The app checks the prepared update
  once per start and never while an update is in progress: `not checked` beside `Update in progress:
  yes` is normal and does not say whether the prepared update is still on the drive.
- `Update in progress`: `no`, or `yes version=<v> launches=<0-3> hand-offs=<0-3> started=<yes or no>`:
  `launches` counts the resumes a start file began, `hand-offs` the app's hand-offs (three of either is
  the limit per computer and boot; an update script that gets going clears both); `started=yes` says
  that an update script began (its first action leaves this mark), not that one still runs.
- `Unconfirmed` (the newly installed version, until every system on the drive has opened it once),
  `Last update results` (the last three lines of `updates/last-result.txt`), `Update log (last 40
  lines)`, `Free space`, `Drive writable` (`yes`, or `no code=<UPD-…>`).

A field that could not be read says so (`not read`, `not checked`, `unknown`). Paths and account names
are removed from the copied log lines as a best effort; ask the user not to send anything else from the
drive.

**The launcher's check** (`"Start HilbertRaum.cmd" /check` on Windows, `--check` on macOS and Linux)
prints the drive root, the model-descriptions folder, the app it would start and the support log's
lines (or "none on this drive"), and starts nothing; when it finds two apps it prints only that refusal
and the files' names.

**`updates/update.log` lines** have the form `<writer> <os> <event> <key>=<value>… <time>`, each after
an empty line (every writer puts one first). Writers: `r1-app` (the first sold version's app),
`r1-launcher` (its start files), `apply-<version>` or `apply` (an update script); a later version's app
writes its own writer name, and its start files write `lb`. An update replaces the start files with
the new version's (`launchers replaced=<n>`), so the start-file lines after it are theirs: they read
`r1-launcher` only while the new version ships the first sold version's start-file text, or from a start
file whose replacement was deferred (`deferred=<n>` above 0: that file stays as it was). Times are UTC
(`t=`), except the lines of the Windows start file and of `apply.cmd`, which carry `d="…"`: that
computer's local date and time in its own format, with no time zone (for the offset, compare a start
file's line with the app's `startup` line seconds after it).

Other lines of the first sold version. The app: `startup` (once per start from the drive), `unlock
result=<…> user_version=<n> writer=<v> applied=<…>` (once per unlock attempt; `writer` and `applied`
are the workspace's own note of who last wrote it, no update result), `staging-discarded` (**Don't
install this update**), `handoff-started … ms=<n>` (the update script answered after `<n>` ms and the
app closed), `applying-removed … reason=<done, no-script, no-version, stuck or not-a-folder>` (the app
removed an unfinished update that was finished or dead), `notice code=<…>` (a message shown; once per
code and start), `start-failed`, `import-staged` (an update file imported and prepared), `import-refused`,
`import-cancelled`, `staging-swept` (a prepared update removed at a start). The start files:
`launcher-fallthrough reason=<no-script, marker-not-created or markers-used>`, `counter-skip`,
`counter-stop`, `launcher-restore`. An update script: `launchers replaced=<n> deferred=<n> unsaved=<n>`
(start files replaced, left as they were, not saved to `updates/previous/`), `io-error`, `aborted`.

A later version's app adds, after an update: `reverified` (the check of its apps, S14), `content-saved`
(HilbertRaum's own files on the drive saved for **Go back** before it replaces them), `reconciled` (those
files brought up to date), `release-written` (the drive record, S16), `cache-pruned` (a Mac's cache,
S18), and for **Go back** `go-back` and `content-restored` (S17). Each carries counts, versions and
closed words only.

A `reconciled` line **without an update before it**, as a rule the first line of the log, comes from
HilbertRaum setting the drive up itself: at the first start from that drive the user chose to keep the data
there ([`drive-layout.md`](drive-layout.md) "A drive the app sets up itself"). `failed=<n>` counts files of
HilbertRaum's that could not be written then; the drive works without them, and the next update adds
them. If the setup itself fails, the screen has a button of its own, **Copy details for support**: the version, the
system, the step (`check`, `probe`, `config`, `policy`, `policy-check`, `marker`, `marker-check`) and the
system's error code. Up to the step `marker` nothing but `config/` and small files of HilbertRaum's own is on
the drive, and trying again is safe.

**`updates/last-result.txt` lines** have the form `<code> <version> <token> [<field>…]`; the last valid
line decides what the app shows. Codes: `applied`, `cleared` (the version was imported again after an
attempt that failed), `fallback`, `went-back`, `incomplete`, `timeout`, `io-error`, `synced-folder`,
`helper-blocked` (with `os=` and `boot=`: one computer since its last restart; `boot` is its start
time in seconds, and two values within 300 s count as one; a later version adds `mode=back` after
`boot=` for a **Go back**, S17), `blocked`, `restored`; any other code is a later version's.
`<token>` is a random word (hex or digits) that only makes the line unique.

**A version ending in `-e2e`** anywhere in the details (`App version`, `Apps on the drive`, a log line)
means a build of the update walk, a test build, got out to a user. Escalate to the maintainers at once.

## Where to look first

Take the first line that fits, then check it against the state's own log lines.

1. A version ending in `-e2e` anywhere: escalate (above). Two versions for one system in `Apps on the
   drive`: S6x. `App version` older than **this system's** entry there: S11. `Reference:
   UPD-APP-DAMAGED`: S14. `Reference: UPD-GO-BACK-…`: S17.
2. `Update in progress: yes …` (`Staged update: not checked` is normal here; when the newest hand-off
   lines follow a `go-back version=<v> to=<t>` line, the states below are those of a **Go back**, S17):
   - `Drive writable: no code=…`: S12;
   - a start-file line `launcher-fallthrough reason=no-script` after the newest hand-off line: S4x,
     whatever `started=` is;
   - the newest hand-off line is `handoff-failed` or `handoff-no-ack`, no `apply-<v>` line after: S13;
   - `apply-<v>` lines with `journal` or `moved`, and no `result` after them: S6;
   - `started=yes` with `apply-<v> … started` or `waited` lines, or a last result `timeout`: S5;
   - `started=no`: S4.
3. `Update in progress: no`. The last line of `Last update results` can be an earlier attempt's, so look for a
   newer import first:
   - `Reference: UPD-FILE-DAMAGED-ON-DRIVE`, or a `reason=member-missing` or `reason=damaged` line after the
     newest `import-staged` line: S2d;
   - `Staged update: <v>` while that last line is none, `cleared` or names another version: S2, or S3 when the
     newest hand-off line is `handoff-refused` or `handoff-aborted`;
   - otherwise go by that last line:
     - `helper-blocked`: S13, or S17 when the line ends `mode=back`; `fallback`: S8 (S8s while
       `Unconfirmed` still names the version);
     - `went-back`: S10, or S15 when HilbertRaum no longer opens on this kind of computer;
     - `io-error` or `synced-folder` that names `App version`, with a `go-back` line before it: S17;
     - `applied`: S7 while `Unconfirmed: <v>` and no `confirmed version=<v>` line; S7m with a
       `counter-stop reason=confirmed` line; otherwise S9;
     - another outcome: its row in `troubleshooting.md` "After an update";
     - none, or `cleared`: a `staging-swept` line at the last start: S1; else S0.

Two states stand beside any of these and are found by their own lines: S16 (`release-written …
result=not-written` at every start) and S18 (a Mac's `cache-pruned` line, or an older drive that
unpacks again on a Mac).

## The states

Each state lists what the support log shows, what the copied details show, a short reply (English,
then German) and what to do by hand. "The update file" is the file the user installed the update from.
In S14 to S18, `<v>` is the version an update installed and `<t>` the version before it, which **Go
back** returns to.

### S0: nothing in progress

- **Log:** `r1-app <os> startup …` lines; after a finished update also the lines of S7 and S9.
- **Details:** `Staged update: none`, `Update in progress: no`, `Unconfirmed: none`.
- **Reply:** "No update is waiting or running on your drive. To update, download the update file and
  choose Install update from a file… in Settings → Updates." / "Auf deinem Laufwerk wartet kein Update
  und es läuft keines. Zum Aktualisieren lade die Update-Datei herunter und wähle unter Einstellungen →
  Updates „Update aus Datei installieren…“."
- **By hand:** nothing.

### S1: an import that was cut short

- **Log:** no `import-staged` line for the run; at the next start `r1-app <os> staging-swept n=<n>
  reason=<incoming, no-marker, invalid-marker, not-a-folder or link>`.
- **Details:** after that start `Staged update: none`.
- **Reply:** "The update was not prepared completely, and HilbertRaum has cleaned it up. Please choose
  Install update from a file… once more." / "Das Update wurde nicht vollständig vorbereitet, und
  HilbertRaum hat es wieder entfernt. Wähle bitte noch einmal „Update aus Datei installieren…“."
- **By hand:** nothing; if it repeats, check free space (`Free space`) and `Drive writable`.

### S2: an update prepared, not installed

- **Log:** `r1-app <os> import-staged version=<v> …`.
- **Details:** `Staged update: <v>`, `Update in progress: no`.
- **Reply:** "The update is prepared on your drive. Choose Restart and update to install it, or Don't
  install this update to remove it." / "Das Update ist auf deinem Laufwerk vorbereitet. Wähle „Neu
  starten und aktualisieren“, um es zu installieren, oder „Dieses Update nicht installieren“, um es zu
  entfernen."
- **By hand:** nothing.

### S2d: a prepared update damaged on the drive

- **Log:** `r1-app <os> handoff-refused version=<v> reason=damaged code=UPD-FILE-DAMAGED-ON-DRIVE` at
  **Restart and update**, or at a start `staging-swept n=<n> reason=member-missing
  code=UPD-FILE-DAMAGED-ON-DRIVE`; `notice code=UPD-FILE-DAMAGED-ON-DRIVE` once it was shown.
- **Details:** `Reference: UPD-FILE-DAMAGED-ON-DRIVE`; `Staged update: none` (the folder was removed).
- **Reply:** "The prepared update was damaged on the drive and has been removed. Please install it once
  more from the update file." / "Das vorbereitete Update war auf dem Laufwerk beschädigt und wurde
  entfernt. Installiere es bitte noch einmal aus der Update-Datei."
- **By hand:** if it repeats on one computer, a security program there may change files on the drive:
  try another computer.

### S3: "Restart and update" pressed, the checks or the close under way

- **Log:** a refusal `handoff-refused version=<v> reason=<…> code=<…>`, a cancel `handoff-aborted
  version=<v>`, or, after the confirm, a lock that failed `handoff-refused version=<v>
  reason=lock-failed` or `reason=working-copy-lost`. A killed app writes nothing more.
- **Details:** `Staged update: <v>`, `Update in progress: no`.
- **Reply:** "Nothing was installed and your workspace is unchanged. Choose Restart and update again
  when you are ready." / "Es wurde nichts installiert, und dein Arbeitsbereich ist unverändert. Wähle
  „Neu starten und aktualisieren“ noch einmal, wenn du bereit bist."
- **By hand:** for a refusal, the code's row in `troubleshooting.md`.

### S4: the update handed on, no update script running

- **Log:** `handoff-spawned version=<v>`, then no `apply-<v>` lines; or `handoff-failed version=<v>
  class=<…> code=UPD-HELPER-BLOCKED` (see S13).
- **Details:** `Update in progress: yes version=<v> launches=<n> hand-offs=<n> started=no`.
- **Reply:** "Your update is not finished yet. Double-click Start HilbertRaum on the drive, or choose
  Continue the update in HilbertRaum." / "Dein Update ist noch nicht abgeschlossen. Doppelklicke auf dem
  Laufwerk auf „Start HilbertRaum“ oder wähle in HilbertRaum „Update fortsetzen“."
- **By hand:** nothing; each start through the start file resumes it (up to three times: `launches`),
  then the app offers **Continue the update**: in the message at its start (`notice
  code=UPD-CONTINUE`), in Settings → Updates and on the unlock screen.

### S4x: the update script missing from the drive

- **Log:** `r1-launcher <os> launcher-fallthrough reason=no-script code=UPD-LAUNCH-FALLTHROUGH` at each
  start through the start file; often before it `handoff-spawned`, `handoff-started … ms=<n>` and then
  not one `apply-<v>` line (the script began and was removed before its first line). While the prepared
  update still holds the script, the app shows `notice code=UPD-CONTINUE`, and **Continue the update**
  copies it back. When it does not, the app removes the unfinished update at its start or at
  **Continue the update** (`applying-removed version=<v> reason=no-script`); its next check of the
  prepared update, at that start or the one after, finds it incomplete and removes it too
  (`staging-swept n=<n> reason=member-missing code=UPD-FILE-DAMAGED-ON-DRIVE`): S2d, and the user
  installs from the update file again. (**Restart and update** comes back only when the unfinished
  update had lost its version too, `version=unknown`, and the prepared update is whole.)
- **Details:** `Update in progress: yes version=<v> …`, usually with `started=yes` (the script began
  before it was removed): that is S5's mark too, and the `reason=no-script` line decides for S4x.
  `launches` does not grow: a start that falls through begins no resume. `Staged update: not checked`,
  as always while an update is in progress. `Reference: none`: the offer has no copy button.
- **Reply:** "A security program may have removed part of the update. Choose Continue the update in
  HilbertRaum. If the update then does not start, see the steps in the message." / "Ein
  Sicherheitsprogramm hat vielleicht einen Teil des Updates entfernt. Wähle in HilbertRaum „Update
  fortsetzen“. Wenn das Update dann nicht startet, folge den Schritten in der Meldung."
- **By hand:** ask the user to look in the security program's quarantine for `apply.cmd` or `apply.sh`.
  A hit confirms the cause; nothing has to be put back by hand (**Continue the update** copies the
  script back). If it is removed or blocked again, treat it as S13 (`user-guide.md` §14 "Computers
  that control what may run"). If **Continue the update** seems to do nothing, ask the user to quit and
  start HilbertRaum from the drive again: the app checks the prepared update only at a start.

### S5: the update script running, waiting for the old app to close

- **Log:** `apply-<v> <os> started by=app` (`by=start-file` for a resume), a resume's `lock-busy
  marker=<…>`, then `waited attempts=<n>` (Windows) or `waited s=<n>`; when the wait runs out, `timeout
  …` and a `timeout` line in `last-result.txt`.
- **Details:** `Update in progress: yes … started=yes`. That alone is not enough: a script began, but
  nothing watches it once it has answered and the app has closed. `handoff-started` and then not one
  `apply-<v>` line: the script was stopped or removed as it began (S4x once a start file logs
  `reason=no-script`). A script ended from outside logs nothing more; a start file then resumes it.
- **Reply:** "The update is running. Please wait a few minutes and do not unplug the drive. If
  HilbertRaum has not opened again by then, double-click Start HilbertRaum on the drive." / "Das Update
  läuft. Warte bitte ein paar Minuten und zieh das Laufwerk nicht ab. Wenn sich HilbertRaum bis dahin
  nicht wieder geöffnet hat, doppelklicke auf dem Laufwerk auf „Start HilbertRaum“."
- **By hand:** for `UPD-TIMEOUT`, a restart of the computer releases an app that did not close.

### S6: cut short while the apps were being moved

- **Log:** `apply-<v> <os> journal mode=forward to=<v>`, `moved … dir=out` without the matching
  `dir=in`, then no `result`.
- **Details:** `Update in progress: yes …`; `Apps on the drive` can lack a system.
- **Reply:** "The update was interrupted. Double-click Start HilbertRaum on the drive: it finishes the
  update. Please do not move or delete any files." / "Das Update wurde unterbrochen. Doppelklicke auf dem
  Laufwerk auf „Start HilbertRaum“: Damit wird das Update abgeschlossen. Bitte verschiebe oder lösche
  keine Dateien."
- **By hand:** if the update was started on another kind of computer, starting the drive there once
  finishes it too.

### S6x: two apps at the top after an update

- **Log:** the update script's `moved os=<os> dir=out version=<old>`, then, before its `moved os=<os>
  dir=in version=<v>`, a start file's `r1-launcher <os> launcher-fallthrough reason=markers-used
  code=UPD-LAUNCH-FALLTHROUGH` and `launcher-restore pick=<…>`, near the update script's `started
  by=start-file` and `lock-busy marker=launch-<n>` lines of the starts just before it, all within a
  second; from then on `r1-launcher <os> launcher-two-apps count=2` at each start. The launcher was
  started several times within a split second while the update moved the apps: the one way to two apps
  during an update that the record names ([`app-updates.md`](app-updates.md) §5.6 "Recorded limits of
  the start files' text"). In this state `/check` (`--check`) prints only the refusal and the files'
  names, not the log.
- **Details:** only from a HilbertRaum that is still open, since the launcher starts neither app: `Apps
  on the drive` lists two versions for one system; `Update in progress: no` once the update has ended.
- **Reply:** "Please don't delete anything yet. Send us the file updates/update.log from the drive, and
  what the launcher prints with /check (on a Mac or Linux: --check)." / "Bitte lösche noch nichts.
  Schick uns die Datei updates/update.log vom Laufwerk und das, was die Startdatei mit /check (am Mac
  und unter Linux: --check) ausgibt."
- **By hand:** none yet: ask the user not to delete either app file and to wait for your answer. In
  this state `updates/previous/` no longer holds the older app (the start file moved it back to the top
  level), so the older app file is the only version left to go back to if the new one does not open.
  Never ask the user to delete `updates/` or `workspace/`.

### S7: the new version in place, its first start not yet confirmed

- **Log:** `apply-<v> <os> result code=applied`, `start os=<os> version=<v>`; `applied <v> …` in
  `last-result.txt`.
- **Details:** `Unconfirmed: <v>`, `Apps on the drive` the new version.
- **Reply:** "The update is installed. Start HilbertRaum with Start HilbertRaum on the drive; the first
  start can take a little longer." / "Das Update ist installiert. Starte HilbertRaum mit „Start
  HilbertRaum“ auf dem Laufwerk; der erste Start kann etwas länger dauern."
- **By hand:** nothing; if the new version does not open, see S8 and S7m.

### S7m: confirmed on one computer, not opening on another

- **Log:** on the computer where it does not open, `r1-launcher <os> counter-stop reason=confirmed
  version=<v> code=UPD-LAUNCH-CANT-START`.
- **Details:** `Unconfirmed: <v>` until every system on the drive has started it once.
- **Reply:** "The new version opened on another computer, but not on this one. Please use the computer
  where it opened; on this one, a security setting may be stopping it." / "Die neue Version hat sich an
  einem anderen Computer geöffnet, aber nicht an diesem. Nimm bitte den Computer, an dem sie sich
  geöffnet hat; an diesem hält sie vielleicht eine Sicherheitseinstellung auf."
- **By hand:** the user's IT administrator allows the new version on that computer.

### S8: back on the previous version after three starts

- **Log:** `r1-launcher <os> counter n=<1-3> version=<v>`, then `counter-fallback version=<v>`;
  `fallback <v> …` in `last-result.txt`. Starts through the start file are counted until the new
  version's first window shows (`confirmed version=<v>`; the card "HilbertRaum could not start" is not
  one); the update script's own start (`start os=<os> version=<v>`) is not counted on Windows and
  Linux; the third counted start goes back instead. Windows does not count a start made while the app
  runs or is still starting (`counter-skip reason=in-flight`; Mac and Linux: no such test yet), so
  counts in a row there mean the new app was refused or had ended, not that it was slow (a first start
  can take over a minute). On a Mac, ask what the Terminal window said: "Could not unpack all of …"
  means the new version's file on the drive could not be read whole (the drive was removed during the
  start, or the file is damaged); the log has no line for it, and the reply is the same.
- **Details:** `Reference: UPD-FALLBACK` (or `UPD-FALLBACK-AGAIN` the second time); `Apps on the drive`
  the previous version **for this system only**: on a Kit with more systems the others keep the new
  version (`darwin=1.1.0, linux=1.1.0, win32=1.0.0` after a fallback on Windows), which is expected.
- **Reply:** "The new version did not start, so your drive is back on the previous one; your workspace
  is unchanged. Choose Try again and pick the update file once more." / "Die neue Version ist nicht
  gestartet, deshalb läuft dein Laufwerk wieder mit der vorherigen; dein Arbeitsbereich ist
  unverändert. Wähle „Erneut versuchen“ und wähle die Update-Datei noch einmal aus." When `Apps on the
  drive` shows the new version for another system, add: "On a <Mac or Linux computer> your drive still
  starts the new version. If you work there first, this computer may not open your workspace until the
  update is installed here too." / "An einem <Mac oder Linux-Computer> startet dein Laufwerk weiterhin
  die neue Version. Wenn du zuerst dort arbeitest, öffnet dieser Computer deinen Arbeitsbereich
  vielleicht erst wieder, wenn das Update auch hier installiert ist."
- **By hand:** after `UPD-FALLBACK-AGAIN` (it has no **Try again** button; the import is in Settings →
  Updates) or `UPD-BLOCKED`, the computer's security settings are the likely cause: another computer,
  or the IT administrator. The same update file is accepted again (the import adds a `cleared` line),
  and its update script brings every system to the new version, a split drive included. On the systems
  that kept the new version no starts are counted any more, so nothing goes back there; if the new
  version changes the workspace there, the previous version here refuses to open it and changes nothing
  (`troubleshooting.md` "The unlock screen says this version can't read the workspace"). While the drive
  stays split, each start of the new version on those systems repeats its work on the drive after an
  update (its `reverified`, `reconciled` and `release-written` lines at every start, with the hashing of
  S16; the drive record keeps the previous version), so those starts are slower, and **Go back** is not
  offered there; installing the update again ends both ([`app-updates.md`](app-updates.md) §6.9 "The
  per-drive part, and when it is done").

### S8s: back on the previous version, the confirmation file left

- **Log:** at the next start of the app, `r1-app <os> unconfirmed-stale version=<v> reason=stale`.
- **Details:** `Unconfirmed: <v>` before that start, `none` after it.
- **Reply:** as S8.
- **By hand:** nothing: the app removes the stale file itself.

### S9: the new version confirmed

- **Log:** `<writer> <os> confirmed version=<v>`; the message `UPD-UPDATED` once.
- **Details:** `Unconfirmed: none` once every system on the drive has started it (until then it still
  names the version: normal on a drive used on two kinds of computer).
- **Reply:** "Your drive was updated to version <v>." / "Dein Laufwerk wurde auf Version <v>
  aktualisiert."
- **By hand:** nothing.

### S10: a `went-back` line

- Not reachable with the first sold version alone: only a later version's script writes it, when its
  **Go back** worked (S17's log lines, ending `result code=went-back`). The app shows `UPD-WENT-BACK`;
  the reply is "Nothing to do." / "Du musst nichts tun." When the version gone back to does not open:
  S15.

### S11: the old app still running after the update

- **Log:** no line of its own (an app that finds a newer app for its system at its start writes nothing
  to the drive, not even `startup`).
- **Details:** `App version` older than **this system's** entry in `Apps on the drive`; a newer entry
  for another system only is S8's split drive. `Reference: UPD-OLDER-THAN-DRIVE` from that message.
- **Reply:** "Your drive already has the newer version. Please quit HilbertRaum, then double-click
  Start HilbertRaum on the drive." / "Dein Laufwerk hat schon die neuere Version. Beende HilbertRaum und
  doppelklicke dann auf dem Laufwerk auf „Start HilbertRaum“."
- **By hand:** nothing.

### S12: the drive cannot be written, an update in progress

- **Log:** often nothing new: neither the start file nor the app can add a line to a write-protected
  drive.
- **Details:** `Drive writable: no code=UPD-DRIVE-READ-ONLY` (or `UPD-CANT-WRITE-DRIVE`), `Update in
  progress: yes …`; a closed update message can come back at every start.
- **Reply:** "Your drive is write-protected, so the update cannot go on. Please make it writable (the
  lock switch on a stick or card, or a computer that allows writing to USB drives), then start
  HilbertRaum from the drive again." / "Dein Laufwerk ist schreibgeschützt, deshalb kann das Update nicht
  weiterlaufen. Heb den Schreibschutz bitte auf (den Schalter am Stick oder an der Karte, oder nimm einen
  Computer, der das Schreiben auf USB-Laufwerke erlaubt) und starte HilbertRaum dann wieder vom
  Laufwerk."
- **By hand:** the IT administrator, when a policy makes USB drives read-only.

### S13: the update script blocked on this computer

- **Log:** `handoff-failed version=<v> class=<…> code=UPD-HELPER-BLOCKED` (the script could not be
  started), or `handoff-spawned` and then `handoff-no-ack version=<v> code=UPD-HELPER-BLOCKED` (it was
  started and gave no sign within 10 s); such a try adds `helper-blocked <v> <token> os=<os>
  boot=<boot>` to `last-result.txt`. The workspace is locked by then: HilbertRaum shows the message for
  at most 60 s, then closes. Classes: `blocked` (access denied: the computer refused to start its
  command interpreter for the script), `no-shell` (no command interpreter found), `cwd-too-long`
  (Windows: the HilbertRaum folder is too deep; move it closer to the top of the drive),
  `cwd-missing-or-too-long` (`updates/applying/` was gone or too deep), `write-failed` (the update's
  files could not be written there: see `Drive writable`, `Free space`), `spawn-failed` (another system
  error), `finish-cap` (the three tries were used up: nothing was started, and HilbertRaum stays open).
- **Details:** `Reference: UPD-HELPER-BLOCKED`. `Update in progress: no` after a failed **Restart and
  update** (the app took the unfinished update away; the prepared one stays, `Staged update: <v>`), or
  `yes … started=no` after `handoff-no-ack` or a failed **Continue the update**.
- **Reply:** "A security program on this computer may be blocking the update. Choose Try again on this
  computer; if that does not help, finish the update on another computer, or ask your IT administrator
  to allow HilbertRaum to install its updates." / "Ein Sicherheitsprogramm auf diesem Computer blockiert
  vielleicht das Update. Wähle „Auf diesem Computer erneut versuchen“; wenn das nicht hilft, schließe
  das Update an einem anderen Computer ab, oder bitte deine IT-Betreuung, HilbertRaum das Installieren
  seiner Updates zu erlauben."
- **By hand:** HilbertRaum tries at most three times per computer and boot. The tries used are the
  higher of `hand-offs=<n>` and the `helper-blocked` lines in a row at the end of `Last update results`
  that name this version, this `os=` and this `boot=`. After one or two the app offers **Restart and
  update** again (**Continue the update** while one is in progress), and the message's **Try again on
  this computer** does the same; after three, neither shows. The tries come back after a **Restart**
  of the computer, on another computer, and (while no update is in progress) after the update is
  imported again (its `cleared` line). On Windows ask for Restart, not Shut down: with Fast Startup on,
  Windows' default on most computers, a shut-down keeps the same boot, so the tries stay used up
  ([`app-updates.md`](app-updates.md) §5.3 `boot`, §5.4 "`finish-<n>` cap"). For the IT administrator,
  `user-guide.md` §14 "Computers that control what may run". On a drive opened through a network path
  the update cannot start either ([`known-limitations.md`](known-limitations.md) "App updates: the
  hand-off"); the details hide paths, so ask the user how the drive is connected.

### S14: an app on the drive damaged after an update (`UPD-APP-DAMAGED`)

- **Log:** at every start of the new version `<v>`, `reverified version=<v> apps=<n> starts=<n>
  damaged=<n> envelope=verified` with `damaged` above 0, and no `release-written` line after it: while
  an app is damaged the new version does not write its drive record, so the check comes back at every
  start until the apps match; `notice code=UPD-APP-DAMAGED` once the message was shown. The check
  compares each app of version `<v>` at the drive's top level with the size and checksum of the
  verified update it came from, and counts a folder or a link at that system's start file's name as
  damage. It is a check against accidents (a copy cut short or swapped by mistake), not against someone
  who can write the drive. `envelope=missing` or `envelope=invalid`: no check was made (`damaged=0`).
- **Details:** `Reference: UPD-APP-DAMAGED` (the message stands on Home and in Settings → Updates after
  the unlock, never on the unlock screen, and names the systems); `Drive release record` is not `<v>`
  yet.
- **Reply:** "HilbertRaum's app for <Windows, Mac or Linux> on your drive is damaged. To repair it,
  choose Go back to version <t> in Settings → Updates, then install version <v> once more from its
  update file." / "Die App von HilbertRaum für <Windows, Mac oder Linux> auf deinem Laufwerk ist
  beschädigt. Um das zu reparieren, wähle unter Einstellungen → Updates „Zurück zu Version <t>“ und
  installiere danach Version <v> noch einmal aus ihrer Update-Datei." When the message offers no Go
  back (it says that HilbertRaum can’t repair this from here): "A security program on this computer may
  be changing files on your drive. Please try another computer, or ask your IT administrator." /
  "Vielleicht verändert ein Sicherheitsprogramm auf diesem Computer Dateien auf deinem Laufwerk.
  Versuch es bitte an einem anderen Computer, oder wende dich an deine IT-Betreuung."
- **By hand:** the two steps, in this order ([`troubleshooting.md`](troubleshooting.md) "After an
  update"). Never ask for `<v>`'s update file to be installed on `<v>` itself: that answers
  `UPD-SAME-OR-OLDER`. After **Go back**, version `<t>` accepts it, and its update script writes every
  app and start file anew. A user who no longer has the file can download it again (the message names
  the address). **Go back** is offered while `updates/previous/` still holds version `<t>` for every
  system at the top level, until the next update replaces it; when it fails, S17. Without it: another
  computer, or a later update, whose update script writes the apps anew too. If the damage comes back
  after the two steps on one computer, a security program there may change files on the drive (as S2d).
  The message and **Go back** can come a little after the window: the open screen reads them again once
  HilbertRaum's work on the drive after the update has got that far, but when that work failed or had
  nothing to do, Home and Settings show them only when opened again. So before you send the reply for a
  message without **Go back**, ask the user to open Settings → Updates once more
  ([`app-updates.md`](app-updates.md) §6.9, the row "The "After the update" card").

### S15: the version gone back to does not start

- **Log:** a **Go back** that ended: `go-back version=<v> to=<t>`, the update script's `journal
  mode=back to=<t>` and `moved …` lines, `result code=went-back` and `start os=<os> version=<t>`;
  `went-back <v> <token>` in `last-result.txt`. Then no `startup version=<t>` line of this `<os>`, and
  no `counter` lines: after a **Go back** no `unconfirmed.txt` names `<t>`, so the start files do not
  go back on their own as they do in S8.
- **Details:** none from this computer, since HilbertRaum does not open there. The launcher's check
  (`/check`, `--check`) prints the log's lines and the app it would start (version `<t>`); on a drive
  also used with another kind of computer, the details copied there show the same lines.
- **Reply:** "The previous version on your drive does not start on this computer. To get the newer
  version back: at the top level of the drive, delete the file HilbertRaum-<t>-portable.exe (on a Mac
  HilbertRaum-<t>-mac-arm64.app.zip, on Linux HilbertRaum-<t>.AppImage), leave the updates folder as
  it is, and double-click Start HilbertRaum." / "Die vorherige Version auf deinem Laufwerk startet an
  diesem Computer nicht. So bekommst du die neuere Version zurück: Lösche auf der obersten Ebene des
  Laufwerks die Datei HilbertRaum-<t>-portable.exe (am Mac HilbertRaum-<t>-mac-arm64.app.zip, unter
  Linux HilbertRaum-<t>.AppImage), lass den Ordner updates, wie er ist, und doppelklicke dann auf
  „Start HilbertRaum“."
- **By hand:** **Go back** does not check the kept app before it moves it back, so an app damaged
  while it lay in `updates/previous/` does not start ([`app-updates.md`](app-updates.md) §6.10 "Its
  answers before the lock"). Before you send the reply, check in `/check`'s output that the top level
  holds one app for this system, of version `<t>` (two: S6x). With none there, the start file's rule 2
  moves the app kept in `updates/previous/` (version `<v>`, which the **Go back** put there) to the top
  level and starts it (`launcher-restore pick=<…>`, or `launcher-restore-in-place` when it starts the
  app where it lies). The other systems' apps stay on `<t>`: on a drive used with more than one kind of
  computer, that is a split drive, as after S8's fallback. Never ask the user to delete `updates/` or
  `workspace/` ([`troubleshooting.md`](troubleshooting.md) "The previous version doesn't start after Go
  back"). After that repair `<v>` never confirms again on that system (the **Go back** removed its
  confirmation files, and no `unconfirmed.txt` names `<v>`), so the drive record keeps `<t>` and **Go
  back** is not offered there; the next update ends this, and nothing is lost meanwhile
  ([`app-updates.md`](app-updates.md) §6.10 "Its answers before the lock").

### S16: the drive record never written

- **Log:** at every start of the new version `<v>`: `reverified …`, `reconciled …`, then
  `release-written version=none seen=none by=hook result=not-written reason=<reason>` (with `err=` and
  `syscall=` when a call failed). The new version's work on the drive after an update counts as done
  once `config/drive-release.json` names `<v>`; until then it runs again at every start, hashing every
  app of `<v>` at the top level (S14's check) and, when it gets as far as building the record
  (`too-large`, `write-failed`, `read-back`), every app at the top level a second time, the start files
  and every file under `runtime/` too, so each start is slower ([`app-updates.md`](app-updates.md) §6.9
  "The per-drive part, and when it is done").
- **Details:** `Drive release record` never `<v>`: an earlier version, `absent` or `unreadable`.
- **Reply:** "HilbertRaum can't write one of its own files on your drive, so it repeats some of its
  work at every start and starts more slowly. Nothing is lost; we'll tell you what to change." /
  "HilbertRaum kann eine seiner eigenen Dateien auf deinem Laufwerk nicht schreiben, deshalb wiederholt
  es bei jedem Start einen Teil seiner Arbeit und startet langsamer. Es geht nichts verloren; wir sagen
  dir, was zu ändern ist."
- **By hand,** by `reason` ([`troubleshooting.md`](troubleshooting.md) "The drive record is never
  written"):
  - `not-a-file`: something other than a file (a folder, a link) stands at `config/drive-release.json`.
    Ask the user to move that one entry out of `config/`; the next start writes the record.
  - `not-a-folder`: `config/` on the drive is not a plain folder (a link or a junction, for example).
    Never ask the user to move or replace `config/`: it holds the workspace's key file
    (`config/workspace.json`). Escalate to the maintainers.
  - `too-large`: the record would be larger than 1 MiB (1,048,576 bytes). Escalate with the details.
  - `unreadable`, `write-failed` or `read-back`: once, a passing failure that the next start tries
    again; at every start, check `Drive writable` and `Free space` (a write-protected drive: as S12),
    then escalate. A `write-failed` at every start on a writable drive with space free has three
    lasting causes the details do not tell apart: a field kept in the record that is nested too deep to
    write, a folder at `config/drive-release.json.tmp`, or an entry under `runtime/` that cannot be
    read. Escalate it with the details.

  While an app is damaged (S14) no `release-written` line comes at all: that is S14, not this state.

### S17: a "Go back" refused, failed or not finished (`UPD-GO-BACK-…`)

- **Log:** a **Go back** uses the hand-off and the update script of an update, the other way: `<v>` is
  the version left, `<t>` the one gone back to. A refusal before the confirm writes `handoff-refused
  version=<v> reason=<…> code=<…>` and no `go-back` line; the message then starts "HilbertRaum can’t go
  back to version <t> right now. You keep using version <v>." above an update's code and advice (its
  row in `troubleshooting.md`), except two with texts of their own: `UPD-GO-BACK-NOT-DRIVE-APP` (logged
  `code=UPD-NOT-DRIVE-APP`) and, at the cap of three tries, `UPD-GO-BACK-BLOCKED` (logged
  `handoff-failed … class=finish-cap`). After the confirm: `go-back version=<v> to=<t>`; after the lock
  `release-written … by=go-back …` (when the drive record names a version other than `<t>`) and
  `content-restored version=<t> restored=<n> removed=<n> kept=<n> failed=<n>` (when HilbertRaum's own
  files were saved for it); then S4's hand-off lines and the update script's, with `journal mode=back
  to=<t>`, ending `result code=went-back` (S10). A failed hand-off's `helper-blocked` line ends
  `mode=back`.
- **Details:** `Reference:` one of the codes below; while a **Go back** is unfinished, `Update in
  progress: yes version=<v> …` (the version left, not `<t>`).
- **Reply:** "HilbertRaum has not gone back yet, so you are still on version <v>, and your workspace is
  unchanged. Please follow the steps in the message under What you can do." / "HilbertRaum ist noch
  nicht zur vorherigen Version zurückgekehrt, deshalb verwendest du weiter Version <v>, und dein
  Arbeitsbereich ist unverändert. Folge bitte den Schritten in der Meldung unter „Was du tun kannst“."
- **By hand,** by code ([`troubleshooting.md`](troubleshooting.md) "Going back to the previous
  version"):
  - `UPD-GO-BACK-NOT-DRIVE-APP`: the running copy is not the app at the drive's top level that **Start
    HilbertRaum** opens. Nothing was changed: the user quits it, starts HilbertRaum with the start file
    and goes back from there.
  - `UPD-GO-BACK-BLOCKED`: as S13, with `mode=back` on the `helper-blocked` lines, and the same classes
    and the same three tries per computer and boot. After the confirm, the box "Going back couldn’t
    start." stands for at most 60 s, then HilbertRaum closes, and its next start on this computer and
    boot shows the code; there the message's **Try again on this computer** (on Home and on the unlock
    screen) makes the **Go back** call once **Go back** is offered again, which the open screen learns
    by itself once HilbertRaum's work on the drive at that start has got that far (if it does not
    show, the user opens Settings → Updates again). A `handoff-failed …
    class=write-failed` line right after a
    `release-written … by=go-back result=not-written reason=<…>` line was the drive record, not a
    security program: S16's reasons.
  - `UPD-GO-BACK-IO-ERROR`: the update script's `io-error step=<…>` and `result code=io-error`; it put
    back what it had moved. Check `Drive writable` and `Free space`, then **Go back** once more.
  - `UPD-GO-BACK-TIMEOUT`: the update script's `timeout …` while the **Go back** is still in progress,
    as S5: **Continue going back to version <t>** (the offer, code `UPD-CONTINUE`) finishes it, as does
    a restart of the computer and then **Start HilbertRaum**.
  - `UPD-GO-BACK-SYNCED`: `result code=synced-folder`: the HilbertRaum folder is kept in sync with an
    online storage service; as for `UPD-SYNCED-FOLDER`, the whole folder is moved out of it.

  After a **Go back** that left the apps on `<v>` (`UPD-GO-BACK-BLOCKED`, `UPD-GO-BACK-IO-ERROR`,
  `UPD-GO-BACK-SYNCED`), the drive record and HilbertRaum's own files on the drive may already be
  `<t>`'s. The next start of `<v>` sets them right (S16's lines again, ending `release-written … by=hook
  result=written`) and then offers **Go back** again; the open screen shows it without being opened
  again, unless that work failed (then Settings → Updates opened once more shows it). On the card
  "HilbertRaum could not start" **Go back** is offered once `<v>` has started properly on any computer,
  with no wait for that work. Nothing to do by hand.

### S18: on a Mac, an older drive unpacks again (`cache-pruned`)

- **Log:** on a Mac, at a start of a version that an update installed, `cache-pruned caches=<n>
  partials=<n> kept=<n>`, only when an entry was removed or kept. A Mac keeps the unpacked copies of
  HilbertRaum in one folder per Mac account, `~/Library/Caches/HilbertRaum/`, one folder per version
  (`HilbertRaum-<w>-mac-arm64.app`, about 400 MB each). `caches` counts the older versions' copies
  removed, `partials` the left-over unpacks of older versions whose process has ended, `kept` the
  entries whose listing, rename or removal failed (each tried again at the next start).
- **Details:** nothing of its own, and no message. The user reports that an older HilbertRaum drive
  unpacks again (a Terminal window and a longer start) after a newer one was used under the same Mac
  account.
- **Reply:** "This is expected when two HilbertRaum drives of different versions are used under one
  Mac account: the newer one removes the older one's unpacked copy, and the older drive unpacks it again
  at its next start. That costs time only; nothing is lost." / "Das ist zu erwarten, wenn zwei
  HilbertRaum-Laufwerke mit verschiedenen Versionen unter einem Mac-Benutzerkonto verwendet werden: Das
  neuere entfernt die entpackte Kopie des älteren, und das ältere Laufwerk entpackt sie beim nächsten
  Start noch einmal. Das kostet nur Zeit; es geht nichts verloren."
- **By hand:** nothing. Such a start removes the copies of the versions below the running one, except
  every version the drive's own `updates/previous/` holds (the **Go back** target keeps its copy), and
  never touches an unpack whose process still runs ([`app-updates.md`](app-updates.md) §6.9 "The macOS
  cache prune: which entries"; [`troubleshooting.md`](troubleshooting.md) "On a Mac, an older
  HilbertRaum drive unpacks again after a newer one was used"). `kept` above 0 once is tried again at
  the next start; above 0 at every start, escalate with the lines.
