# Update support runbook (internal)

For the people who answer support about app updates on a HilbertRaum AI Kit. This page is internal:
it is never copied to a drive (the drive tools copy only `user-guide.md`, `troubleshooting.md` and
`PRIVACY.md`), it
holds no secret and no personal detail, and it describes what the app and its scripts do, never how to
get around a check. The design record is [`app-updates.md`](app-updates.md) (§5 for the hand-off, the
scripts, the start files and the outcome; §5.9 for the support details); where this page and the record
differ, the record wins. The user-facing answers for every reference code are in
[`troubleshooting.md`](troubleshooting.md) "Update messages and their reference codes", which is also
on every drive. The named states below are those of the update's state model (S0 to S13); a user's
drive is in exactly one of them at a time.

Release 1 has no way back to an earlier version from inside the app: never offer or promise one.

## What the user can send

**"Copy update details for support"** (on update messages, in **Settings → Updates**, and on the
unlock screen under **Updates and help…**) puts a block of plain ASCII text on the clipboard. It starts
with `HilbertRaum support details`, then one `<label>: <value>` line per field: `Reference` (the
message's code, or `none`), `App version`, `System`, `Apps on the drive` (`<os>=<version>` per app at
the drive's top level), `Start files` (`same`, `different`, `missing`, `not listed` or `not checked`
against the installed update's signed list), `Drive release record`, `Support end`, `Update policy`,
`Staged update`, `Update in progress` (`no`, or `yes version=<v> launches=<0-3> hand-offs=<0-3>
started=<yes or no>`), `Unconfirmed`, `Last update results` (the last three lines of
`updates/last-result.txt`), `Update log (last 40 lines)`, `Free space` and `Drive writable` (`yes`, or
`no code=<UPD-…>`). A field that could not be read says so (`not read`, `not checked`, `unknown`).
Paths and account names are removed from the copied log lines as a best effort; ask the user not to
send anything else from the drive.

**The launcher's check** (`"Start HilbertRaum.cmd" /check` on Windows, `--check` on macOS and Linux)
prints the drive root, the model-descriptions folder, the app it would start and the support log's
lines (or "none on this drive"), and starts nothing; when it finds two apps it prints only that refusal
and the files' names.

**`updates/update.log` lines** have the form `<writer> <os> <event> <key>=<value>… <time>`: writer
`r1-app` (the first sold version's app), `r1-launcher` (its start files), `apply-<version>` or `apply`
(an update script); a later version's app writes its own writer name. Times are UTC (`t=`), except the
lines of the Windows start file and of `apply.cmd`, which carry `d="…"` in the computer's own date and
time format.

**`updates/last-result.txt` lines** have the form `<code> <version> <token> [<field>…]`; the last valid
line decides what the app shows. Codes: `applied`, `cleared`, `fallback`, `went-back`, `incomplete`,
`timeout`, `io-error`, `synced-folder`, `helper-blocked` (with `os=` and `boot=`), `blocked`,
`restored`; any other code is a later version's.

**A version ending in `-e2e`** anywhere in the details (`App version`, `Apps on the drive`, a log line)
means a build of the update walk, a test build, got out to a user. Escalate to the maintainers at once.

## The states

Each state lists what the support log shows, what the copied details show, a short reply (English,
then German) and what to do by hand. "The update file" is the file the user installed the update from.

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
- **By hand:** nothing; each start through the start file resumes it (up to three times), then the app
  offers **Continue the update**.

### S4x: the update script missing from the drive

- **Log:** `r1-launcher <os> launcher-fallthrough reason=no-script code=UPD-LAUNCH-FALLTHROUGH`.
  **Continue the update** copies the script back from the prepared update. When it cannot be copied
  back, the app removes the unfinished update at its start or at **Continue the update**
  (`applying-removed version=<v> reason=no-script`), and offers **Restart and update** again while a
  prepared update is still there.
- **Details:** `Update in progress: yes …`; `Staged update` names the version when the prepared update
  is still there.
- **Reply:** "A security program may have removed part of the update. Choose Continue the update in
  HilbertRaum. If the update then does not start, see the steps in the message." / "Ein
  Sicherheitsprogramm hat vielleicht einen Teil des Updates entfernt. Wähle in HilbertRaum „Update
  fortsetzen“. Wenn das Update dann nicht startet, folge den Schritten in der Meldung."
- **By hand:** ask the user to look in the security program's quarantine for `apply.cmd` or `apply.sh`.

### S5: the update script running, waiting for the old app to close

- **Log:** `apply-<v> <os> started by=app`, a resume's `lock-busy marker=<…>`, then `waited
  attempts=<n>` (Windows) or `waited s=<n>`; when the wait runs out, `timeout …` and a `timeout` line in
  `last-result.txt`.
- **Details:** `Update in progress: yes … started=yes`.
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
  `fallback <v> …` in `last-result.txt`.
- **Details:** `Reference: UPD-FALLBACK` (or `UPD-FALLBACK-AGAIN` the second time); `Apps on the drive`
  the previous version.
- **Reply:** "The new version did not start, so your drive is back on the previous one; your workspace
  is unchanged. Choose Try again and pick the update file once more." / "Die neue Version ist nicht
  gestartet, deshalb läuft dein Laufwerk wieder mit der vorherigen; dein Arbeitsbereich ist
  unverändert. Wähle „Erneut versuchen“ und wähle die Update-Datei noch einmal aus."
- **By hand:** after `UPD-FALLBACK-AGAIN` or `UPD-BLOCKED`, the computer's security settings are the
  likely cause: another computer, or the IT administrator.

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

- Not reachable with the first sold version alone: only a later version's script writes it. The app
  shows `UPD-WENT-BACK`; the reply is "Nothing to do." / "Du musst nichts tun."

### S11: the old app still running after the update

- **Log:** no line of its own.
- **Details:** `App version` older than `Apps on the drive`.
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

- **Log:** `handoff-failed version=<v> class=<blocked, no-shell, spawn-failed, cwd-too-long,
  cwd-missing-or-too-long or write-failed> code=UPD-HELPER-BLOCKED`, or `handoff-no-ack version=<v>
  code=UPD-HELPER-BLOCKED`; after three tries `class=finish-cap`; `helper-blocked <v> <token> os=<os>
  boot=<boot>` in `last-result.txt`.
- **Details:** `Reference: UPD-HELPER-BLOCKED`; `Update in progress` `yes … started=no`, or `no` when
  the failed start removed it.
- **Reply:** "A security program on this computer may be blocking the update. Choose Try again on this
  computer; if that does not help, finish the update on another computer, or ask your IT administrator
  to allow HilbertRaum to install its updates." / "Ein Sicherheitsprogramm auf diesem Computer blockiert
  vielleicht das Update. Wähle „Auf diesem Computer erneut versuchen“; wenn das nicht hilft, schließe
  das Update an einem anderen Computer ab, oder bitte deine IT-Betreuung, HilbertRaum das Installieren
  seiner Updates zu erlauben."
- **By hand:** HilbertRaum tries at most three times per computer and boot (the `finish-<n>` markers,
  or the `helper-blocked` lines of this `os=` and `boot=`). The tries come back after a **Restart** of
  the computer, on another computer, and (for the count of `helper-blocked` lines) after the update is
  imported again (its `cleared` line). On Windows ask for Restart, not Shut down: with Fast Startup on,
  Windows' default on most computers, a shut-down keeps the same boot, so the tries stay used up
  ([`app-updates.md`](app-updates.md) §5.3 `boot`, §5.4 "`finish-<n>` cap"). For the IT administrator,
  `user-guide.md` §14 "Computers that control what may run";
  `class=cwd-too-long` means the HilbertRaum folder is too deep on Windows (move it closer to the top of
  the drive). On a drive opened through a network path the update cannot start either
  ([`known-limitations.md`](known-limitations.md) "App updates: the hand-off").
