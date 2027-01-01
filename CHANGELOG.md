# Changelog

All notable changes to **HilbertRaum** are recorded here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/);
the project aims to follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html)
from its first public `1.0.0` release onward.

> **Pre-1.0.** HilbertRaum has been public since **2026-07-12** and has shipped releases
> since that day: **v0.1.50** was the first, **v0.1.66** is the newest regular release, and
> **v0.1.67** is a pre-release for testers. Versions have stayed in the
> `0.1.x` line and SemVer applies from `1.0.0` on — a `0.1.x` bump is a release checkpoint,
> not a compatibility promise. Tags below `v0.1.50` (and `v0.1.51`) have no GitHub release
> page today and no notes here; one of them, `v0.1.46` (2026-07-10), was a pre-release
> handed to testers while the repository was still private; its release page has since been
> removed (#241).

> **What belongs in this file:** what changed **for the person using the app**, one section
> per released version. **What does not:** the product's overall feature list (see the
> [README](README.md) and [`docs/product-vision.md`](docs/product-vision.md)) and the
> engineering history — waves, audits, design records, internal decisions — which lives in
> [`BUILD_STATE.md`](BUILD_STATE.md) and [`docs/build-log.md`](docs/build-log.md). Each
> release page is built from the section matching the version being tagged
> (`.github/workflows/release.yml`), so entries are written for someone using HilbertRaum,
> not for a contributor.

## [Unreleased]

Updating a drive from a file: the code is in 0.1.67, but that version carries no update key, so it can't be used there. What
does work in 0.1.67 is told in its own section below. The ten entries about it stay as they were written before 0.1.67:

### Added

- **HilbertRaum asks where to keep your data when you start it from a USB stick.** On Windows, the first start of the
  downloaded app from a stick or another drive now asks: next to the app on that drive, or in your user account on this
  computer. If you choose the drive, HilbertRaum sets it up (its start files, guides and settings), asks you to quit and
  start it again, and from then on your chats, documents and models are on the drive and travel with it. It overwrites
  none of your own files there. If you already have a workspace on the computer, nothing changes and nothing is asked.
  The choice can't be changed in the app later. On Linux and on a Mac nothing is asked yet (#1146).

### Changed

- **The check every update file must pass.** This version contains the check an update file has to pass: it
  accepts only a file signed with one of the public keys built into the app, checks it entirely offline, and
  refuses anything else with a reason. This version carries no update key yet, so it accepts no update file
  (importing one is described below). Each start now notes in the app's diagnostics log
  how many update keys the app carries (a number only, never a key), and the project's release builds for
  Windows, macOS and Linux check that the key list inside each package matches the one in the source code's key
  file.
- **How an update file is read and prepared on the drive.** HilbertRaum reads an update file and gets it ready on
  the drive entirely offline, also before the workspace is unlocked: it uses nothing of the file before its
  signature checks out, copies its parts into the drive's `updates/` folder while it checks each one, and tidies
  away a half-copied update at the next start (where you start an import: the entry below). The drive's support
  log notes each import and tidy-up, with codes and counts only. For maintainers:
  each release build now records the date of the commit it was built from (the future age and end-of-support
  reminders count from it), the release workflow checks that date inside each package, and each build first lists
  any changed files, since a build from a changed tree records no date.
- **An update file can now be imported and prepared on the drive** (installing it: the entry
  "Restart and update" below). **Settings → Updates** is a new tab: this version and its date, **Install
  update from a file…**, and the update prepared on the drive with **Don’t install this update** to
  remove it. The import is also offered on the unlock screen without unlocking (**Updates and help…**,
  and in the messages an update can fix) and, for some causes, on the screen shown when HilbertRaum
  could not start. HilbertRaum checks the file entirely offline and copies it into the drive's
  `updates/` folder, and this version still carries no update key: until it does, the button's place
  shows "This copy of HilbertRaum can’t install update files." Home and Settings → Updates also
  show a reminder once this version is 6 months old (**Hide for 6 months** hides it on this computer)
  and, on a Kit, once its support period has ended. A Mac copy opened from its folder on the Mac
  instead of from the drive now says so (**Start HilbertRaum on the drive**). **Copy update
  details for support** puts plain text about the drive's update state on the clipboard for a support
  request; the privacy notice says what it holds. Settings → Diagnostics (advanced) shows the prepared
  update, and its Activity panel notes an update prepared while the workspace was unlocked. For
  administrators: the drive's `config/policy.json` can block updates or allow them only up to a version
  you approved (the user guide, "Managing updates (for administrators)").
- **The start files now know what to do during an update, and the Linux AppImage no longer needs FUSE 2.** The
  start files on the drive (`Start HilbertRaum`, `Start HilbertRaum.command`, `start-hilbertraum.sh`) can now
  finish an update that was cut short, and bring back the previous version when a newly installed one has not
  opened after three starts. Three smaller things change too:
  when a start file refuses to start because it finds two app versions on the drive, it adds "If this appeared
  after an update, do not delete anything yet."; its `--check` (`/check` on Windows) also shows the drive's support
  log; and it adds a line to that log when it refuses two apps or acts on an update. On Linux the AppImage now
  starts without the older FUSE 2 library (`libfuse2`), which newer distributions no longer install, and needs
  FUSE 3 (`fuse3`) instead; started with `APPIMAGE_EXTRACT_AND_RUN=1` it keeps its unpacked copy in the temporary
  folder for the next start. A desktop shortcut made from the AppImage now keeps Chromium's sandbox wherever the
  system allows it. For maintainers: the two update scripts each update file will carry are in `launchers/apply/`,
  the release workflow puts them into the update's file list, and the Windows test jobs on Node 24 run in four
  parts instead of two.
- **Restart and update: a prepared update is now installed from inside HilbertRaum.** **Restart and update** (in
  Settings → Updates, on the unlock screen and on Home) checks the prepared update again, asks before it stops a
  running document task or loses changes it could not save, and asks **Restart HilbertRaum now?** HilbertRaum then
  locks the workspace, closes, replaces itself on the drive for every system on it and opens again by itself; this
  can take a few minutes with no HilbertRaum window open. It then says "HilbertRaum was updated to version …", with
  what the update changes when the file says so. An update that was cut short goes on at the next start from the
  drive, or with **Continue the update**. When an update can't start or finish, HilbertRaum says what happened and
  what to do, with a reference code, and your workspace is unchanged; Settings → Updates and **Updates and help…**
  show the **Last update attempt**. A copy older than the version on the drive now says so and offers only **Quit
  HilbertRaum**, so it never opens the drive's workspace. The troubleshooting guide on the drive lists every update
  message with what to do, and `READ ME FIRST.txt` explains updates in English and German. The Activity panel notes
  an installed update and a return to the previous version, and the drive's support log notes each step of an
  update. For administrators: the user guide's "Managing updates" now covers updating drives you block, computers
  that control which programs may run, and the files' hashes per Kit release. Where your organization manages
  updates, **Continue the update** is still offered for an update that was already started, with "An update was
  already started on this drive. You can still finish it." **Copy update details for support** finds the Linux
  start file on the drive after an update. For maintainers: a manual test,
  `apps/desktop/tests/manual/update-walk.test.ts`, builds two test versions of the Windows app, updates the
  older to the newer on scratch drive roots, also when the update is cut short, and checks what each step left
  on the drive; it runs only with `HILBERTRAUM_UPDATE_WALK=1`, so `npm test` skips it.
- **After an update, the new version brings the drive up to date, and you can go back to the previous
  version.** HilbertRaum now reads the list of AI models and the skills it ships inside the app itself, so the
  list is never out of date after an update. A model definition you added to the drive's `model-manifests` folder
  is still listed; one you edited under the ID of a built-in model is not used any more, so save it under a
  different ID. After the first start of a new version, HilbertRaum checks its apps on the drive against the update
  they came from, brings its own files on the drive up to date (the user guide, the troubleshooting guide, the list
  of models and the license files) and keeps every file you changed as it is; a file you put back to an older
  version HilbertRaum once shipped counts as its own and is replaced. The start files are replaced by the update
  itself, also one you changed. On a Mac it also removes the
  unpacked copies of older versions it left on that Mac, except the one it can go back to. A new **After the
  update** card on Home and on the AI Model screen says that HilbertRaum was updated and lists new models you can
  download and changes to the models on your drive, with **Go to AI Model**. **Go back to version {n}** (in
  Settings → Updates, under **Updates and help…** on the unlock screen and on the card shown when HilbertRaum
  could not start, once the new version has started properly on any computer) returns the whole drive to the
  version before the update, with its own files as they were, except the start files and a file you changed;
  your workspace, your models and the AI engine stay as they are, and to install the newer version again you need
  its update file. It asks first, as **Restart and update** does, says what happens when going back can't start
  or finish, and offers **Continue going back** for one that was cut short. If a new version finds its app on the
  drive damaged or incomplete, it says so and how to repair it. All new texts are in the ten languages of the app,
  and the troubleshooting guide and the user guide explain each message. For Kit builders: the final check now
  requires `app-skills` and `model-manifests` on a Kit to be exactly the release's own, and refuses a leftover
  folder of an AI-engine version in `runtime`. For maintainers: every pull request that changes a file the update
  refreshes on the drive regenerates `scripts/release/owned-hashes.txt` with `node scripts/release/owned-hashes.mjs`.
- **After an update, a newer AI engine can be installed by download or from files, and going back keeps a working
  engine.** When a new version of HilbertRaum brings a newer AI engine (the program that runs the AI models) or a
  newer voice engine, the **After the update** card and the AI Model screen offer it with two buttons: **Download
  AI engine**, which needs internet access once, and **Install AI engine from a file…**, for a computer without
  internet: HilbertRaum lists the files to download on another computer and where to get them, and checks each file
  you choose against the size and checksum built into the app before it uses it. Until then HilbertRaum keeps
  working with the engine it has. The new engine goes into a folder of its own for that version, next to the
  engine the drive already had, so after **Go back to version {n}** the earlier version still starts the engine it
  had. Replacing the engine is refused, with a message, while it is in use or the workspace is locked; an
  installation that was cut short is cleaned up at the next start, and the offer then says so. After such an
  installation HilbertRaum also brings the drive's list of engine downloads (`model-manifests/runtime-sources.yaml`)
  and its notices file (`DRIVE-NOTICES.md`) up to date, and keeps either file if you changed it. If the new
  engine's files are later found damaged, a notice says so ("The new AI engine's files are damaged") and you can
  install it again either way. All new texts are in the ten languages of the app, and the troubleshooting guide and
  the user guide explain each message.
- **For Kit builders:** `build-commercial-drive` needs the Kit's support end, `-SupportEnd YYYY-MM`
  (`--support-end`), on every run but `-VerifyOnly`, writes it once to `config/kit-support.txt`, and writes the
  drive's release record as its last write before the final check; that check also refuses a Kit without these,
  one that was started, an unrecorded file in an engine folder, an unpacked macOS `.app` and a read-only app at
  the root.
- **A release page will list a few more files.** From the next release on: an AI-engine zip for Linux beside the
  Windows and macOS ones (for offline installs), `hilbertraum-release-payload.json` (the list of the version's files
  for the in-app update) and `hilbertraum-release-sbom.cdx.json` (the software bill of materials). A release made
  for HilbertRaum AI Kits also carries its signature file, `hilbertraum-release.dsse.json`, and four update files
  (`HilbertRaum_Update_<version>.hrupdate` for all systems, and one each for Windows, macOS and Linux), which are
  for updating a drive from inside the app. To install the app you still need only the one file for your computer.
- **For Kit builders:** `build-commercial-drive` now also needs the release's signed file,
  `-ReleaseEnvelope` (`--release-envelope`): a Kit is built only from a published, signed release's own apps and
  start files, and no drive passes the final check before the project's release keys exist.
- **Answers that are still being written show fewer stray characters.** Bold, italic or struck-through text that holds a
  link or a source mark such as `[S1]` no longer shows its `**`, `*` or `~~` while the rest of it arrives, and a link
  whose address holds brackets or a title shows its label at once (#1144).

### Fixed

- **A saved conversation now says when an answer is incomplete.** The file that **Save** in a chat writes now carries, in
  English, what the chat shows beside each message: how much of the document an answer covers (where the app recorded it),
  that a reply was cut off or stopped and why, and that a question got no answer. Before, such an answer read as complete
  in the file (#1019).
- **The message about a workspace from a newer version no longer names a button that is not there.** When you unlock such a
  workspace in a copy that can't install update files, the lock screen used to say "choose Install update from a file…",
  although a line stood in that button's place. It now says that you need the newer version, and the line below says what
  to do in this copy. The same goes for the message that this version can't read the workspace.
- **The top of the lock screen can always be reached.** When a long message made the card taller than the window, its top,
  often with the heading, was cut off, and scrolling did not bring it back.
- **An antivirus scan or a backup that is reading the AI engine no longer makes the app blame your AI model.** On
  Windows, if another program was using one of the engine's files at the moment a model started, the app could say the
  model "could not be loaded on this computer" and not try it again until the next restart, or switch the graphics
  card off. Now it says that the AI engine could not read one of its files just now and asks you to try again in a
  minute; the model and the graphics card stay as they were. A graphics card that an earlier version switched off for
  this reason is switched on again, unless it was the engine's program file itself that was in use: then **Try GPU
  again** is needed once. Dictation, audio import, translation, image questions and document search handle it the same
  way. If Windows refuses one of the engine's files for good (a security program or
  a file permission), the AI Model screen says that Windows security blocked the engine instead of blaming the model
  (#1102).
- **A freshly installed AI engine that loses a file can be installed again.** If a security program takes or changes a
  file of the engine right after its install, the AI Model screen now says so, asks you to allow the engine's files in
  that program first, and offers **Install the AI engine again**. Before, it named the Visual C++ Redistributable as the
  likely cause on Windows and offered no new install. The same goes for the voice engine. After a start that fails over
  the engine's own files, HilbertRaum now also checks those files again, instead of going by its first check until it is
  restarted (#1026).
- **When a virus scanner removes a file of the AI engine during its installation**, the message no longer blames the
  download's layout. It says to try again (#1017).
- **Cleaning up after an engine install no longer reaches through a link** placed at one of the installer's temporary
  folders on the drive (#1120).
- **HilbertRaum now also says why the model in use was not started when another model's definition is broken.** One
  broken file in the drive's `model-manifests/` folder used to silence the notice that the model in use isn't
  available in this version, although the file was another model's. Now only a file or folder that cannot be read just
  now, or a broken definition that may be that model's own, holds the notice back. The notice also no longer appears
  when the drive's `model-manifests/` folder cannot be read for a moment (#1062).
- **The knowledge-pack tools can no longer be "installed" while downloads are blocked.** When the drive's policy or
  **Allow internet access for downloads and updates** in Settings blocks downloads, **Install…** on the AI Model screen
  and **Install the knowledge-pack tools…** under Documents → Knowledge packs were still enabled and opened a window
  whose **Start download** could not be pressed. Both buttons, and their **Try again**, are now disabled with the reason
  beside them, like the other downloads. If the app cannot read the details of the tools, or refuses to start the
  download, it now says why there instead of doing nothing. **Download OCR files** no longer says that the drive's
  policy disables downloads when the app could not read that policy (#1105).
- **After an unlock, the Tab key goes on in the screen that opens.** The first Tab after the password used to start at the
  top of the window, in the navigation bar. It now goes to the first control of the open screen; Shift+Tab goes back to
  the bar. Most screens, the lock screen and an evidence review among them, also no longer send screen readers an empty
  alert each time they open (#1093, #1137).
- **The buttons of the update screens are tied to the text beside them.** A screen reader can now read that text with the
  button, for example the question that "Cancel" answers. If you leave the screen after **Copy update details for support**
  and are back before it answers, the result now shows beside the button you see (#1092, #1093).
- **"Could not load models" on the AI Model screen now reaches a screen reader.** It was only shown before (#1093).
- **A damaged text-recognition (OCR) language file is reported at once.** When such a file was cut short, for example
  by a broken copy, the app took 30 seconds to show text recognition as unavailable. It now does so right away (#1049).
- **On Linux, the messages about updates now name the right start file.** They said "double-click Start HilbertRaum on
  the drive", but on Linux that file is called `start-hilbertraum.sh`, and Ubuntu's file manager opens it in a text
  editor instead of starting it. Where a message says so, one more paragraph now appears on Linux: which file it is, and
  that you right-click it, choose **Run as a Program** and leave the Terminal window open while HilbertRaum runs. The
  user guide and the troubleshooting guide say the same.
- **A reply that was cut off or stopped inside a code block no longer turns the rest of a saved conversation into code.**
  The file that **Save** in a chat writes now closes the block after such a reply. Before, a Markdown viewer showed the
  messages after it as code (#1138).
- **An evidence pack now says when an answer covers only the beginning of a document.** Such an answer was described as
  "whole-document analysis", and the pack could say that every section had been available to the AI. Now the part
  "Coverage and limitations" begins with a warning, as an HTML file and as a PDF, and the pack states only the numbers
  of sections that are true for the answer. If the answer compared several documents, the warning says that it does not
  fully cover all of them. An older answer that was both cut off and stopped now shows both. A pack that you already
  saved stays as it is; create the evidence pack again from the same review to get the correct one (#1140).
- **The install of the knowledge-pack tools helps more when something goes wrong.** If cancelling the running install
  fails with an error, the app now shows it under the progress. And if it could not read the details of the tools, the
  install button no longer stays disabled until you open the screen again: pressing it reads them once more. After a
  failed install, **Try again** and the reason why it is disabled no longer stand apart on a wide window (#1137).
- **Sideways pages are turned upright again as soon as a damaged file is replaced.** When the file that text recognition
  uses to tell which way up a page is was damaged, pages stayed as they were until a restart, although the app said after
  a new download "Text recognition is ready — no restart needed." (#1137)
- **A damaged language file for text recognition no longer goes unnoticed.** If the app's German file was empty or held
  no language data, German pages were read with English alone, and nothing said so (the same the other way round). Text
  recognition now stays off, for both languages, until the file is replaced: **Documents** says that it could not start
  and offers to download the files again, as the **AI Model** screen does. A damaged file for another language that you
  added yourself is left out, and text recognition goes on with the rest (#1137).
- **When Windows refuses to remove a link, HilbertRaum no longer empties the folder the link leads to.** Windows can
  refuse because of an access rule, for example. This concerned a link that was itself to be deleted and a link inside
  a deleted folder. The link now stays, and so does everything it leads to. HilbertRaum makes no such links itself
  (#1141).
- **HilbertRaum says "on this computer" when your data is on the computer.** If you start the downloaded app without a
  drive that was set up for it, your chats, documents and models are kept in your user account on the computer, but the
  app said "Everything stays on this drive". The lock screen, the first steps, the messages when something goes wrong and
  **Settings → Privacy & data** now name the right place. If you started the app from a stick, the lock screen also says
  that your workspace is not on that stick. **Settings → Privacy & data** now says in words where your data is. On a
  prepared drive, one line is new: if the computer also holds a HilbertRaum workspace of its own, the lock screen tells
  you, and how to open that one (not on a Mac). The troubleshooting guide says how to bring your data from the computer to a
  stick (#1146).
- **The warning on Home is now completely in your language.** When the check at the start found a problem, for example a
  drive that is nearly full, the last sentence of the yellow box was in English, whichever of the other nine languages
  you had chosen.
- **A model that is too big for the drive's format is no longer downloaded for nothing.** A drive formatted as FAT32
  can't hold a file of 4 GB or more. Such a model was downloaded up to 4 GB, then the app told you to check that the
  drive is not full, and every new try stopped at the same place. On Windows the app now asks the drive before the
  download and says what the format can't do and what helps. On macOS and Linux it says so when the download stops.
  The unfinished file, which nothing could complete, is deleted from the drive.
- **The app no longer blames the drive's policy when it could not read it.** If that read failed, the AI Model screen
  and the message after an update said "Downloads are disabled by this drive’s policy.", even without any such rule.
  They now say that HilbertRaum couldn't check whether downloads are allowed, and to open the screen again (#1137).
- **When a model can't be downloaded, started, restarted or stopped, the reason is now where you pressed.** It appeared
  only below the whole list of models, so after **Start download** or **Use this model** nothing seemed to happen, for
  example when the drive did not have enough free space or the model's file was damaged. It now stands on the model's
  card, right below its buttons.
- **An AI model's file that another program is using no longer counts as a broken model.** When an antivirus scan or a backup
  had the file open at the moment you started the model, the app said that the model could not be loaded and refused it until
  a restart, or switched the graphics card off for good, or showed a raw error. It now says that another program may be using
  the file, and once that program is done, the next try starts the model. The same goes for the models for translation,
  images and voice; search and reranking work again at the next try too (#1102).
- **On Linux, the app says why voice doesn't work on a processor without AVX2.** The voice engine can't run there. After the
  first recording that fails, the app now names the reason instead of asking you to try again every time (#1079).
- **The app now says on screen when an answer covers only the beginning of a document.** For such an answer, the review and
  the chat's list of sources spoke of the whole document. The evidence pack is put right too (its own entry is above).
  Answers you already have show the new texts as well (#1154). And when an answer compares two documents, the label under it
  no longer speaks of "the document": it says whether all of the documents are fully covered. A saved conversation says the
  same.
- **A copied or saved summary says when it covers only the beginning of the document.** Before, only the preview said so
  (#1139).
- **A list answer, for example to "List all invoices", now shows how much was read,** as other answers from documents do. It
  says "the whole document" only for one document that was read in full (#1152).
- **Writing a finished download to the disk no longer holds up the app.** With a 2 GB model on a computer's internal disk the
  whole app stood still for about half a second, and longer with a larger model. You can also cancel during this step (#1016).
- **A folder link at the AI engine's place that leads nowhere no longer makes every engine install fail.** If you once moved
  the engine and left a link behind, and its target is gone or on a disk that is not connected, the install now removes the
  link and puts the engine in its place. HilbertRaum makes no such links itself (#1141).
- **When text recognition (OCR) can't start, the app no longer blames its own version.** A damaged language file can be the
  cause as well, so the messages now only say that it could not start. Two messages about exporting an original file that is
  missing or has changed no longer promise an export that may not work either (#1137, #1146).
- **Texts about models, the AI engine and other files no longer say "on this drive" when your data is on the computer.** On the
  AI Model screen, the tab "On this drive" is now called "Installed". The list of other computers on the Performance screen
  shows only when your data is on a drive. And **Settings → Privacy & data** no longer says that every setting is in the
  workspace folder: a few display settings, such as the language, stay in your user account on the computer (#1155).
- **"Copy update details for support" no longer makes a text flicker.** At each press, "HilbertRaum is checking the update
  files on this drive…" appeared for an instant and the lines below it jumped. It now shows only when collecting the details
  takes longer than 0.3 seconds (#1092).
- **A copied access key no longer stays on the clipboard after you quit.** HilbertRaum clears the key about a minute after you
  copy it; if you quit sooner, it now clears it then. Anything else you copied since stays.
- **On Windows, the window no longer freezes while the app checks a model's file,** for example after a download or with
  **Check all model files**. It stood still for up to two seconds at a time. The check is also faster: about three times in
  our measurement.

### Security

- **Electron 43.10.1 → 45.8.3**, the browser engine the app runs on, with the security fixes released since; Chromium moves
  from 150 to 156. **On a Mac, HilbertRaum now needs macOS 13 (Ventura) or newer.** On macOS 12, keep the version you have.
  Windows and Linux need what they needed before, and workspaces open exactly as before.

## [0.1.67] — 2026-12-30

A pre-release for testers. New, in short: voice dictation can be installed on a Mac and on Linux, the built-in skills come
with every download, and the app says more clearly why it or its AI engine can't start. Security fixes concern Electron, the
reading of spreadsheet files (CSV) and the check of an engine's files before it starts.

Much of the work on updating a drive from a file is already in this version, but it carries no update key, so **it can't
install update files**. You move to the next version by downloading it and putting it in place of this one.

**Only the Windows app has been tried by hand so far.** The Mac and Linux apps were tested on GitHub's computers (macOS 15,
Ubuntu 24.04), not yet by a person at a Mac or a Linux desktop. That goes for everything below that names a Mac or Linux, for
example the voice engine, the Mac start file's new check (#1126) and installing the AI engine from inside the app onto an
exFAT stick (#1022). If the app doesn't start, keep using 0.1.66. If something else fails there, please open an issue.

### Added

- **Voice dictation and audio import can now be installed on a Mac and on Linux.** The AI Model screen offers **Install
  voice engine** on Macs with Apple Silicon (macOS 12 or newer) and on x64 Linux (glibc 2.34 or newer and a processor with
  AVX2), as it already did on Windows. HilbertRaum builds these two engines itself, from the same whisper.cpp source as the
  Windows one. On a computer there is no voice engine for (an Intel Mac, Linux on ARM), the app now says so. On a Linux
  processor without AVX2 the engine installs but can't run, and the app only says that the recording could not be
  transcribed.
- **The nine built-in skills now come with every download**, for contracts, invoices, meeting minutes and redacting
  documents, for example. Until now they were there only on a drive set up with the project's drive scripts. The app reads
  them from inside itself and no longer from the drive's `app-skills` folder: keep your own skills in `user-skills`. If one of
  yours has the same ID as a built-in one, the built-in one is used and yours is switched off.
- **Settings → Updates, a new tab.** It shows this version and its date, and where new versions are listed. HilbertRaum
  still never looks for updates by itself. In this version the tab says "This copy of HilbertRaum can’t install update
  files." The unlock screen has a new link, **Updates and help…**, which shows the same line. When this version is six
  months old, the tab and Home remind you to look for a newer one; **Hide for 6 months** hides that on this computer.
  **Copy update details for support** copies plain text for a support request; the privacy notice says what it holds.
- **A drive set up for HilbertRaum now keeps a short support log, `updates/update.log`.** The app adds a line at each start,
  at a start that failed and after each attempt to unlock the workspace, wrong passwords included: the versions involved, the
  outcome as a fixed word and the time. It never holds a file name, a path, your text or a password. It is not encrypted:
  anyone who holds the drive can read when HilbertRaum was started and unlocked. The privacy notice describes it.
- **Settings → Diagnostics (advanced) shows which app version the drive was set up with**, in the new row "Version recorded
  on the drive". It reads "not recorded" on a drive without such a record, and when the drive scripts ran before the app
  file was at the drive's root. The drive scripts write the record on a computer with Node.js 22.18 or later. The row
  "Prepared drive" is now called "Drive set up for HilbertRaum".

### Changed

- **HilbertRaum recognises what a newer version left on the drive, and leaves it alone.** A workspace, AI model, skill or
  knowledge pack from a newer version is shown as needing a newer version instead of being opened, changed or called
  damaged, and what a newer version read from your statements and invoices is not replaced. The lock screen then says that
  your workspace is unchanged and where newer versions are listed. Some of these messages tell you to install the update in
  **Settings → Updates** or to choose **Install update from a file…**. This version can't do that: download the newer
  version instead.
- **An older copy no longer opens the workspace of a drive that holds a newer version.** It says so and offers only
  **Quit HilbertRaum**. On a Mac, a copy opened from the Mac instead of from the drive (from the Dock, for example) now
  says so too.
- **The list of AI models now comes from the app itself**, so it always fits its version. A model definition you added to the
  drive's `model-manifests` folder is still listed. One you edited under the ID of a built-in model is not used any more:
  save it under an ID of its own.
- **An AI model this version doesn't know is no longer shown as starting for ever.** The app doesn't start it, says so once
  after you unlock, and Home shows "Choose a model". Your choice is not changed.
- **After compatibility mode, the graphics card gets another try when the AI engine changes**, for example after an engine
  update or when the drive moves between a Mac and a Windows computer. If the trouble returns, HilbertRaum switches back to
  the processor by itself.
- **On Linux the AppImage needs FUSE 3 (`fuse3`) instead of the older FUSE 2 (`libfuse2`)**, which newer distributions no
  longer install. Started with `APPIMAGE_EXTRACT_AND_RUN=1`, it keeps its unpacked copy in the temporary folder for the next
  start. A desktop shortcut made from the AppImage now keeps Chromium's sandbox wherever the system allows it.
- **The start files say more when they find two app versions on a drive:** "If this appeared after an update, do not delete
  anything yet." That is about updates installed from inside HilbertRaum. After you replaced the app by hand, delete the
  older file. Their `--check` (`/check` on Windows) also shows the drive's support log. A drive you set up earlier keeps the
  start files it has until you copy the new ones onto it, from the `launchers` folder of the source code.
- **Answers that are still being written show fewer stray characters, and unlocking is quicker.** A `__` left open on an
  earlier line, or a new list item, no longer adds a stray `__` or "-" while the answer streams in. Turning your password
  into the workspace key takes about half the time, and every workspace opens as before (#1098).
- **On macOS and Linux the knowledge-pack tools now download from HilbertRaum's own release page on GitHub.** They are the
  same files as before, with the same checks.
- **The release page lists a few more files:** an AI-engine zip for Linux (for installs without internet), the list of the
  version's files (`hilbertraum-release-payload.json`) and the software bill of materials
  (`hilbertraum-release-sbom.cdx.json`). To install the app you still need only the one file for your computer.

### Fixed

- **When HilbertRaum can't start, it now says why and what to do**, in your language and with the error code: the drive is
  write-protected or full, for example. **Copy details for support** copies the details. If the window itself can't open, a
  message box says so, and the app no longer keeps running invisibly (#1024).
- **When a worn or failing USB stick can't read one of the AI engine's files any more, the app now says so.** The AI Model
  screen says that the engine's files are damaged and offers **Install the AI engine again**.
- **An engine update no longer stops your model while it unpacks, and never puts an incomplete engine in place.** The new
  engine is downloaded, checked and unpacked beside the old one; the models pause only for the few seconds of the swap. If
  an antivirus program took one of the new files, the update stops and keeps the engine you had (#998, #999, #1000).
- **On Windows, installing the AI engine or the voice engine on an exFAT drive no longer fails** with "could not be
  unpacked" (#1100). An installation right after the app checked the engine no longer fails now and then with "files in use"
  (#1033).
- **On a Mac and on Linux, installing the AI engine on a drive that can't store links, such as an exFAT drive, no longer
  fails** (#1045).
- **Three large AI models can be downloaded again:** Qwen3.8 27B UD-Q4_K_M, UD-Q5_K_M and UD-Q6_K. Their publisher had put
  new files under the old names, so each download ended after 16 to 22 GB with a failed check. Copies you already have still
  work. A download that 0.1.66 left half finished fails its check once more; the next try starts over and works (#1087).
- **On a Mac, `Start HilbertRaum.command` no longer keeps an app that was only partly unpacked**, for example because the
  drive was pulled out during the first start. Such a copy never opened on that Mac. The start file now checks the app file
  and the unpacked app before it uses them. A drive gets this only with the new start file: copy it from the `launchers`
  folder of the source code onto the drive (#1126).
- **A damaged text-recognition (OCR) language file on the drive no longer makes the app crash at start.** Text recognition
  shows as unavailable instead.
- **A password change that was cut short no longer leaves the app unusable when a file is in the way.** When another program
  holds a file, the lock screen says "try again" until it is free, then the change finishes. When a folder sits where a
  stored document belongs, only that document stays unreadable until you remove the folder (#1015).
- **A password change no longer undoes your later work when another program holds a file.** This concerned workspaces made
  by a very early test version, at their first password change (#1027).
- **A stray file in your workspace folder no longer replaces one of your stored documents or images** at the next start,
  when it carries the name the app gives a new copy during a password change. The app uses such a file only when it opens
  with your workspace's key, is as long as your document, and the document itself doesn't open with that key (#1001).
- **Leftover records of a password change no longer touch files outside your workspace, and shredding never reaches through
  a link.** The app acts only on files inside your workspace folder, and deletes a link itself, never the file behind it
  (#1014).
- **Deleting a file another program is reading no longer blocks the file that should take its place (Windows)**, and a file
  marked read-only can be deleted (#1112).
- **A Linux log-out with a larger workspace now ends with the workspace locked, and a cancelled Mac shutdown no longer
  leaves the app stuck** (#982, #1002).
- **Starting the Windows app a second time while the first start is still opening no longer hides the first window.** Each
  start now unpacks into a folder of its own in `%TEMP%` and removes it when you quit. A start that is killed leaves that
  folder behind, about 1.1 GB. Signing out or shutting Windows down with HilbertRaum open leaves about half a gigabyte each
  time, so quit HilbertRaum first. The name of such a folder starts with `ns` and ends with `.tmp`, and it holds
  `app\HilbertRaum.exe`; you can delete it while HilbertRaum is not running (#1043).
- **A question asked in German about an English document finds the right passage far more often.** HilbertRaum also searches
  with an English translation of the question, made by the loaded model. This adds up to a second on a graphics card and a
  few seconds on the processor, to these questions only (#1003).
- An answer about a document too long to read in full says in its first line that it covers only the beginning. A long
  answer that stopped in the middle of a sentence shows "Reply cut off" (#996).
- An answer about a whole document that starts repeating the same line over and over now stops at the repeat, with "Reply cut
  off" (#994).
- A plain question that only contains a word like "listed", "reviewer" or "preview" is answered from the few passages that
  match, instead of reading the whole document (#997).

### Security

- **Electron 43.8.7 → 43.10.1**, the browser engine the app runs on, with the Chromium security fixes released since and
  Node.js 24.24.0, which brings two Node.js security releases. A malicious or compromised download server can no longer make
  the app quit with a single reply, and downloads refuse certificates from the eMudhra intermediates that were revoked in
  November. The built-in database (SQLite) moves from 3.53.4 to 3.54.1. Workspaces open exactly as before, and the minimum
  operating systems are unchanged (#1038, #1097).
- **Before it starts the AI engine or the voice engine, HilbertRaum checks every file the engine was installed with, not only
  its program file.** If a file changed or is missing, the engine is not started, and the AI Model screen offers to install
  it again. If a file can't be read just then, a notice asks you to try again in a minute. The knowledge-pack tools are
  checked too, but can't be installed again from there. An intact engine is checked once per session: about a third of a
  second on a USB 3 stick, about three seconds on a USB 2 stick (#1012).
- **An engine whose install record on the drive is cut short or damaged is no longer started unchecked.** The AI Model screen
  offers to install it again. For the knowledge-pack tools, delete their folder on the drive, start the app again and
  install them from the Knowledge packs panel. A damaged record can come from an exFAT stick that was pulled out without
  ejecting right after the drive script ran, or from a record written by hand for a voice engine you built yourself. To keep
  such an engine without installing it again, delete the file `.hilbertraum-runtime.json` in its folder. A drive set up long
  ago with the bash script under Git Bash on Windows may be asked for this although nothing is wrong with its engine;
  **Install the AI engine again** settles it (#1028).
- **A crafted spreadsheet file (CSV) can no longer keep an import busy for hours** (#1037).
- **The formula library is updated** (KaTeX 0.16.47 → 0.19.1, GHSA-238p-pmpm-9mq7). The weakness needed other code that had
  already tampered with JavaScript's shared objects, and nothing in HilbertRaum does that. Formulas look exactly as before.

## [0.1.66] — 2026-11-21

### Added

- **The interface is now available in Spanish, French, Italian, Dutch, Polish, Turkish, Russian
  and Ukrainian.** Choose Español, Français, Italiano, Nederlands, Polski, Türkçe, Русский or
  Українська under Settings → General → Language. The translations were made by machine
  translation and checked by a second AI model; native speakers haven't reviewed them yet.
  *System* now also follows an operating system set to one of these languages: if your
  computer is set to French and you never picked a language, HilbertRaum shows French as soon as
  your workspace is open after the update, and the lock screen follows from then on. Evidence
  packs exported from these languages are written in English, and the export panel says so.
- **Qwen3.5 9B in a smaller file (UD-Q3_K_XL) can now be chosen on the AI Model screen.** It is the
  same model as the Qwen3.5 9B already in the list, in a file of about 5.1 GB instead of about 6.0 GB,
  so more of it fits on a small graphics card. On a laptop with a 6 GB card it put 25 of its 33 layers
  on the card instead of 20 and answered about 1.6 to 2 times as fast; on the processor alone it was a
  little faster too. In our 2026-11 answer-quality study it scored a little lower than the larger file
  (83.2 against 86.1). It needs 12 GB of RAM, like the larger file. The app does not recommend it by
  itself: choose it if you want it (#947).

### Changed

- **Closing the window while a scan is being read or a document is being translated now asks
  first.** On Windows and Linux, closing the window quits HilbertRaum, and that stopped text
  recognition (OCR) or a document translation without a word, and everything it had done so far
  was lost. Now, while one is running or waiting to start, closing the window asks first: Keep
  open (the default) lets it finish, Close anyway stops it, and it starts over from the beginning
  when you run it again. Until you answer, the app stays open and the workspace stays unlocked.
  Quitting with Ctrl+Q on Linux or ⌘Q on macOS and Lock now still stop it without asking. On
  macOS, closing the window leaves the app and the task running, as before (#935).
- **You now choose the interface language from a drop-down list.** Settings → General → Language used to
  show System, English and Deutsch as three buttons side by side; it is now a list, with room for
  more languages. The choices are unchanged. Your choice shows at once; the interface switches to
  it and the choice is saved about half a second after your last change, or at once when you leave
  the list (Tab, a click elsewhere, another tab or screen). Stepping quickly through the list with
  the arrow keys therefore switches and saves once, with one "Saved" message, in the new language.
- **The internet setting now names everything it allows.** In Settings, "Allow internet access for
  model downloads and updates" is now "Allow internet access for downloads and updates": the same
  switch also covers the AI engine, the knowledge-pack tools and the text-recognition (OCR) files.
  On Settings → Privacy & data, the line shown while internet access is allowed now lists the OCR
  files too, and the line shown while it is off no longer says the network is off "by default"
  (it is on by default); it says internet access is turned off in Settings (#805).
- **Clearer wording in a number of places.** The privacy statement says the AI model runs "on this
  computer", not "on your laptop". After a re-index in which some documents failed, the message
  points to "Needs attention" instead of a "Failed imports" tab that no longer exists. The note on
  find-and-replace edits says a Word document keeps its .docx format and other formats are saved
  as plain text. In the Activity log, the type label and the type filter no longer call a section
  or a project a "collection" (the entry's own stored message still does). The chat's scope names
  a project as Project “Tax 2026” instead of "Project: Tax 2026". The automatic-skill setting's
  hint and the note on an answer it applied say you can get an answer without the skill. The
  licence link reads "Read the license". These are fixed in English and German, and in the other
  languages wherever their text had the same slip (#805).
- **Copy reports for support now include an English copy.** In any interface language but English
  and German, the Copy buttons in Settings → Diagnostics (App & runtime, Hardware benchmark) and
  Copy report on the Performance screen copy the report in your language, then a line "--- English ---", then
  the same report in English, so the people helping you can read it. In English and German you
  get one report, as before (#812).
- **Ctrl+R no longer reloads the window, and the menu bar is gone on Windows and Linux.** Ctrl+R
  and Ctrl+Shift+R reloaded the window, which could lose a review change that was not saved yet,
  and Ctrl+Shift+I opened the developer tools. None of the three does anything in the released
  app now. On Windows and Linux the English menu bar (File, Edit, View, Window) no longer shows,
  which leaves a little more room in the window. Its shortcuts still work: zoom in (Ctrl+Plus),
  zoom out (Ctrl+Minus), actual size (Ctrl+0), full screen (F11), minimize (Ctrl+M) and close
  (Ctrl+W). Ctrl+= now zooms in too. To quit on Windows, close the window (the X or Alt+F4); on
  Linux, Ctrl+Q still quits (#912).
- **An encrypted workspace written by a newer HilbertRaum is left untouched.** If the workspace's
  own files (`config/workspace.json`, the encrypted data, an interrupted password change) are in a
  format a newer version of the app wrote, for example on a drive where only one computer's copy
  was updated, this version no longer reads them as its own: the unlock screen says "This
  workspace was written by a newer HilbertRaum — update the app to open it. Nothing was changed.",
  whatever password you type, and nothing of the workspace is changed. A password change no longer
  rewrites a newer version's `config/workspace.json` in the older format. And when your password is right
  but the encrypted data itself was damaged (its bytes changed, for example by a copy that was cut
  short), the unlock screen now says the data is damaged and to restore it from a backup, instead
  of "Could not open the workspace" (#845).
- **Installing, updating or reinstalling the AI engine now asks first.** Install AI engine,
  Install voice engine, Update and Install the AI engine again used to start the download on the
  click. Each now opens a confirmation, as model and OCR downloads do, that lists every file the
  action will fetch with its version, size, license and full download address, and nothing is
  downloaded until you confirm. The activity log (Settings → Diagnostics → Activity) now also
  records each AI engine and OCR-file install: when it started and whether it finished or failed,
  never a file path (#843).
- **Downloads trust the certificates installed on your computer.** Antivirus programs that check
  secure connections, such as Norton, and company proxies re-sign those connections with a
  certificate of their own, which they install on your computer. The downloads of models, the AI
  engine, the knowledge-pack tools and the text-recognition (OCR) files now trust those
  certificates, so they work behind such a program without any extra setting. The
  released app no longer reads the `NODE_EXTRA_CA_CERTS` environment variable: if your company's
  proxy certificate was set only there, downloads fail until it is installed on the computer,
  which your IT department can do. Every downloaded file is still checked against a fixed checksum
  before use (#564).
- **A log you copy or save for support hides your folders and your account name.** Copy and Save
  to file… in Settings → Diagnostics (advanced) → Recent logs handed out full paths, such as
  `C:\Users\<your name>\AppData\…`. Now the drive, your home folder and the app's data and
  temporary folders show as `<drive>`, `<home>`, `<app-data>` and `<temp>`, and this computer's
  account name shows as `<user>` wherever it appears, as do account names in the usual folder paths
  from another computer. The rest of each path stays, so support can still see which file failed.
  A name in an unusual place can remain, for example in a folder you named yourself, so read a log
  before you share it. The log on the drive keeps the full paths (#975).
- **Electron 43.8.6 → 43.8.7**, the browser engine the app runs on. It fixes a crash on Linux
  desktops that use Wayland when a dialog opens for a window that is not on screen; HilbertRaum
  brings its window up before it opens a dialog, so this is a safeguard. Chromium and Node.js are
  unchanged, workspaces open exactly as before, and the minimum operating systems are unchanged
  (#852).
- **The recommended chat model now follows our 2026-11 answer-quality study and measured speed, on a
  computer without a graphics card and on one with a card.** This changes the ★ on the AI Model screen
  and the recommendation on the Performance screen; the model you already use stays selected. Without
  a usable graphics card, 8 to 11 GB of RAM now gets Qwen3 4B Instruct 2507 (was Qwen3.5 4B), 12 to
  15 GB Gemma 4 E4B (was Gemma 4 E2B), and 24 GB or more Gemma 4 26B-A4B (was Qwen3.8 27B); 16 to
  23 GB keeps Qwen3.5 9B. With a usable graphics card, its free memory decides, judged by the memory
  the AI engine itself expects each model to need: a 6 GB card now gets Gemma 4 E4B and an 8 GB card
  Qwen3.5 9B (both were Qwen3.5 4B), a 12 or 16 GB card Gemma 4 12B (was Qwen3.5 9B), and a 24 GB card
  Gemma 4 31B (was Qwen3.8 27B UD-Q5_K_M); a 20 GB card keeps Qwen3.8 27B UD-Q4_K_M. With less than
  12 GB of RAM it is Qwen3 4B Instruct 2507 on every card. A benchmark under 5 tokens per second now
  steps the recommendation down one model at a time, toward Gemma 4 E2B, and a model the app has seen
  load only partly onto this card is not recommended for it again. Apple Silicon Macs keep their
  recommendations. The README lists every tier (#948, #950).

### Fixed

- **"When must they give notice?" now gets the date, not a long report.** With a skill such as Share-Safe
  Review or Contract Brief active and a document too long to read at once, a short question starting
  "When must …", "When should …", "When can …", "Who is the …" (or the German «Wann müssen …», «Wann endet …»,
  «Wer ist der …») was answered with the skill's whole report, which took 30 to 65 seconds. It is now
  answered like "When is the notice period?" already was: from the best-matching passages, in seconds. A
  question that asks for a list through the new forms ("When must each obligation be fulfilled?", "When must all invoices be
  paid?") keeps the whole read. Every question that was answered from the best-matching passages before is still answered
  that way (#981).
- **"Thanks for the summary" is answered with a short reply, not the summary again.** In a chat about
  documents, a thank-you or a compliment that names what it thanks you for ("Thanks for the summary",
  "Thanks for the help!", "Great job!", «Danke für die Hilfe», «Merci pour le résumé», «Gracias por el
  resumen», «Özet için teşekkürler») used to start a read of the whole document with your thank-you as the
  task. It now gets the same short reply as "Thanks!", in English, German, Spanish, French, Italian, Dutch,
  Polish, Turkish, Russian and Ukrainian. A thank-you followed by a request ("Thanks, now write the
  minutes") is still a request (#983).
- **"Review evidence" is offered only under answers that have sources to review.** In a chat about documents
  the button also showed under a short reply to "Thanks!", under "I couldn't find this in your documents"
  and under an answer that told you to pick a document, where a review has nothing to check. It now shows
  under an answer with sources or a coverage line, and under any answer you have already started a review
  for (that review keeps its "Continue review" button). The "list every …" answer that is computed without
  the model has no sources and no longer offers it (#976).
- **A failed AI engine update or reinstall no longer leaves the drive with no engine.** Installing,
  updating or reinstalling an engine deleted the engine on the drive first and then unpacked the new
  one in its place. If the drive filled up, an antivirus program held one of the new files, or the
  computer slept or the drive was unplugged during that step, there was no engine at all, and chat
  stopped until it was downloaded again. Now the new engine is unpacked and checked beside the old
  one, and only then swapped in, so a failure or a cancel leaves the old engine as it was and
  working. Before it touches anything, the app checks that the drive has room for the unpacked
  engine and says how much it needs if not. If a security program holds a file, the app waits a
  few seconds and tries again, and otherwise puts the old engine back and says so (if even that is
  refused, trying again finishes the swap once the other program lets go). If the app stopped in the middle of the swap, the next
  start finishes it or puts the old engine back.
  Cancel now stops an update until the swap begins, even after the files were unpacked (#986).
- **Creating a workspace no longer replaces a workspace's key file you put back.** If you copied a
  workspace's `config/workspace.json` back onto the drive while the lock screen asked you to create
  a password, creating the workspace replaced that file, and with it the only key that opens that
  workspace. Creating is now refused. A setup that failed partway also no longer leaves a file
  behind that the next start would write over a workspace you put back into the same folder (#954).
- **A workspace you put back after a setup that a crash cut short now opens.** When a crash or a
  power cut stopped the setup of a new workspace, it left a file behind in `workspace/`. If you then
  copied a workspace back into the same folder (its `config/workspace.json` and its encrypted file),
  the next start could replace that workspace with the leftover file, and every unlock said the
  workspace was damaged, for good. The next start now removes the leftover, and the unlock checks
  such a file against your workspace's key before it uses it (#973).
- **Knowledge packs are now listed in your interface language's alphabetical order.** The chat's
  source picker and the Packs panel put a pack whose title starts with an accented or non-Latin
  letter (for example Ärzteblatt, Çanta or Гора) after every plain A-to-Z title. They now follow the
  order your language uses, as the project list already does. Answers still search packs in the same
  order as before (#958).
- **The Performance screen now notices when a file check finds a model damaged.** If checking a model's
  files (Check all model files, Verify checksum, or the check before a model starts) changed the
  result, the screen kept showing the old one until you left it and came back. Its row now turns
  to "failed its file check" as soon as the check finishes (#959).
- **The lock screen says when the file with your workspace's key is missing.** If
  `config/workspace.json` was removed from the drive or damaged while the encrypted workspace was
  still there, every unlock said "Could not open the workspace." The lock screen now says that this
  file is missing or can't be read, that no password can open the workspace without it, and that you
  should put it back or restore it from a backup instead of creating a new workspace (#807).
- **Two workspace messages now follow your language.** Changing the password while documents are
  being imported or re-indexed said "Documents are still being imported or re-indexed …" in English
  whatever the interface language; it is now in your language. And when setting up the workspace
  failed because another program, such as antivirus, held one of its new files, the lock screen
  showed the system's own English error with the full path of the file on the drive; it now says
  "Could not create the workspace.", and the error's code goes to the diagnostics log (#807).
- **The lock screen says when the workspace's key file can't be read and the encrypted file is
  gone.** With `config/workspace.json` damaged and the encrypted workspace file not on the drive,
  every unlock said "Could not open the workspace." The lock screen now says so, also when you try to
  create a workspace then, and that you should not delete the key file but restore both files from a
  backup. And when creating a workspace finds
  one on the drive after all, the lock screen no longer asks you to restart: it switches to the
  unlock screen for that workspace at once (#955).
- **A key file saved with a byte-order mark opens.** If `config/workspace.json` was saved by a
  program that adds a byte-order mark in front of the text (Windows PowerShell 5.1, older versions
  of Notepad, some sync tools), the lock screen said the file can't be read, and no password could
  open the workspace. It now opens normally (#974).
- **A quit that waits to save no longer starts the next document task only to stop it.** When
  Ctrl+Q on Linux or ⌘Q on macOS waited to save review changes while text recognition (OCR) was
  running, the next document task in line started during that wait and was stopped a moment
  later. Now nothing new starts while the quit waits; if you pick Keep open, the next task starts
  as usual (#936).
- **On Windows, audio import and voice dictation work in folders with umlauts, accents or other
  alphabets.** When the drive or the app's data folder had such a character in its path (a user
  named Jürgen, a Kit folder named `Übungen`, a folder in Cyrillic or Japanese), the voice engine
  could not open its speech model: every recording failed to import and every dictation failed,
  and with an umlaut the voice engine crashed. A recording whose own name or folder used another
  alphabet could not be read either. The voice engine now gets every path in a form it can read;
  in an encrypted workspace, a recording it still cannot reach by name is copied into the
  workspace for the transcription and shredded right after. A speech model you added yourself
  whose folder or file name has such a character is refused with a message that says to move it
  to a plain path (#869).
- **The OCR files can be downloaded in the app on a drive set up with an older version.** If the
  drive's download list predated the files this version of HilbertRaum uses (a drive prepared with
  a version before 0.1.63 has no page-orientation file in it), the AI Model screen and the Documents rows
  offered no download, only the setup scripts. The app now takes each file from the drive's list
  when it names the right file, and from its own list otherwise (#841).
- **A lock that finds the workspace's working file removed or damaged now finishes, and says what
  was lost.** If something outside HilbertRaum deleted or overwrote the open working copy of an
  encrypted workspace, the lock was refused and the workspace stayed half open until you quit:
  every screen failed with "database is not open", Lock now kept failing with advice to free
  space, and the workspace key stayed in memory; on macOS and Linux, trying again or quitting
  could even save an empty workspace over your encrypted one (#853). Now the workspace locks as it was the last time
  it was locked or the app was closed, the lock screen says that the changes since then are lost,
  and you can unlock again right away (#855). The lock now also recognises a working copy that was
  overwritten but whose beginning still looked like a database: before, it could save that
  damaged copy over the last good one, and the workspace could no longer be opened (#876).
  When this happens as the app closes, the lock screen says so the next time you start
  HilbertRaum, and Settings → Diagnostics (advanced) → Activity records it when you unlock (#875).
  The lock screen now also says, in its own words, when HilbertRaum ended without locking the
  workspace: the drive pulled out, a power cut, the app stopped by force, or a quit on a drive too
  full to lock. The changes made after the last lock were lost then too, and until now the next
  start said nothing. When the drive is too full, the message asks you to free space first, so the
  next session doesn't end the same way (#892).
- **Error lines in the diagnostics log no longer contain your drive's or your user folder's paths.**
  When unlocking, changing the password, locking or quitting failed on a file, the line in the
  diagnostics log, which Copy and Save log hand out, carried the file's full path, which can include
  your user name. It now names the error's code, such as `ENOSPC`, and a lock that fails now says what
  caused it (#956).
- **A workspace whose encrypted file was removed from the drive is no longer lost.** If something
  outside HilbertRaum deleted the workspace's encrypted file (a sync or cleanup tool, a disk check)
  and the app then started, it also removed the unencrypted copy your last session left, and the
  lock screen answered every correct password with "Could not open the workspace." Now the app keeps
  that copy, the lock screen says the encrypted file was missing, and your password brings the
  workspace back as your last session left it, encrypted again. Until you unlock, that copy is not
  encrypted. When no copy was left, the lock screen now says so, and that you should not create a
  new workspace (#911).
- **A copy of your workspace that a later version left on the drive is kept.** If a later version
  of HilbertRaum could not lock the workspace when it closed (on a full drive, for example) and you
  then start this version on the same drive, this version could delete the readable copy that held
  the later version's last session, or the whole workspace when its encrypted file was missing
  too. It now keeps that copy as it is, and the unlock says the workspace was written by a newer
  HilbertRaum: start the newer version to open it (#985).
- **A workspace file you put back while the app is open keeps your newest changes.** Putting
  `config/workspace.json` back while the lock screen was open, as the lock screen advises when it is
  missing, and then unlocking could open the workspace at its last saved state and drop the newer
  changes the drive still held from a lock that had failed. The unlock now first runs the same
  checks a start runs (#955).
- **The AI engine update is offered however you start the app.** After a new version of
  HilbertRaum was copied onto a drive, starting it with the launcher compared the AI engine with the
  older engine list still on the drive, so the AI Model screen never offered the engine update;
  starting the app file directly did. Both now use the list built into the app, and Settings →
  Diagnostics compares the engine with the version this app is built for. The voice engine's
  install hint follows the same list. If you added engine entries to your drive's
  `model-manifests/runtime-sources.yaml` yourself, only the drive scripts use them now (#842).
- **`fetch-runtime` no longer replaces an AI engine that the app updated.** After the app updated
  an engine on a drive whose engine list was not refreshed, running `fetch-runtime` on that drive
  saw a version that differed from the drive's list and downloaded the older one over it. The
  script now keeps an engine that is newer than the drive's list and says so; pass
  `-AllowDowngrade` (`--allow-downgrade` in the `.sh` script) to replace it anyway. Building a
  Kit with `build-commercial-drive` still installs exactly the version the app ships with (#873).
- **The Kit builder no longer calls a drive sellable while it still holds files from a used
  workspace.** Its final check looked for five workspace files and a non-empty
  `workspace/documents/` only, so a drive wiped by hand could pass with a leftover such as the
  unencrypted working copy of the workspace, the copy a failed lock kept, a password change's
  journal, the image history, the logs or the note about a lost working copy. `build-commercial-drive`
  and its final check now require `workspace/` and `logs/` to hold nothing but empty folders, and
  `config/` to hold no `workspace.json` or `working-copy-lost.json` or a temporary copy of either.
  Each leftover is named, so you know what to delete; a Finder `.DS_Store` in those folders counts
  too. A folder the check cannot open, or a file in the place of one of these folders, is refused
  as well instead of passing as empty (#893).
- **A workspace that could not finish opening is no longer reported as damaged.** When unlocking
  failed after the password was accepted, for example because the drive was nearly full while
  the app updated the workspace after an update, the lock screen said the workspace data was
  damaged and should be restored from a backup. Nothing was damaged, and the failed open does not
  change the encrypted workspace on the drive. The lock screen now says so, and suggests freeing
  space and trying again, or starting the previous version of HilbertRaum after an update. The
  damaged message remains for data that really is damaged (#844).
- **On Windows, the AI engine installs from a folder whose name uses another alphabet.** When the
  drive or the app's data folder had a name in, for example, Cyrillic or Japanese on a Windows set
  up for a Western language (such as a user folder named in Cyrillic on an English Windows), the
  install from the AI Model screen downloaded and checked the engine, then stopped with "The AI
  engine downloaded but could not be unpacked" on every try. It now installs. German umlauts
  were not affected (#856).
- **On Linux, the AppImage started directly from a Kit opens the Kit's workspace.** Started without
  the drive's launcher, for example by a double-click in the file manager, the AppImage looked for
  the drive from the temporary folder it unpacks itself into, found nothing, and opened a new, empty
  workspace on the computer. It now looks from where the AppImage file really is. An empty
  `HILBERTRAUM_DRIVE_ROOT` setting is also ignored now instead of disabling that search (#858).
- **On a Mac, starting the app twice during its first unpack no longer risks a broken copy.** The
  first start from a Kit unpacks the app into a folder on the Mac, which takes about a minute. A
  second double-click on the launcher in that minute could delete the first start's unpack while
  it was still being written: either start could then stop with an error, or both could run an
  incomplete app, and every later start reused that copy. Each start now leaves an unpack that is
  still running alone and uses whichever copy was finished first. A leftover from an unpack that
  was stopped and cannot be removed no longer stops every start, and an unpacked app that lacks
  its program file is not kept: the launcher says so, and the next start unpacks it again instead
  of pointing you to the Gatekeeper advice each time. A full disk, or a cache folder this Mac
  will not let you write to, now gets its own message instead of the one about an earlier
  unpack (#887, #919).
- **An unlock request on a workspace that is already open no longer pretends to unlock it.** The
  lock screen never sends one, but if one arrived it answered "unlocked" whatever the password,
  wrote a "Workspace unlocked" entry to the activity log, repeated earlier lines in the
  diagnostics log, and ran the start-up steps for the model and the local API again. It now only
  reports that the workspace is open (#858).
- **The local API reports a stop as a stop.** A request still streaming when the endpoint stopped
  could end with `preempted_by_user` and a "retry shortly" hint instead of `server_stopped`: when
  a settings change was still being applied at the moment of the lock or quit, and always when the
  endpoint moved to another port. A request waiting in the queue got 429 `busy` with a
  `Retry-After`, and a new request arriving during the stop was told the workspace was locked, or
  was let in only to be cut off. All of these now get `server_stopped` (#859).
- **Unlock and setup errors now appear in the language the lock screen shows.** If the language
  you chose in Settings differs from your operating system's, the lock screen was already in your
  language, but a wrong password or a problem opening or creating the workspace was reported in
  the operating system's language. These messages now match the rest of the screen, and so do the
  two rare refusals when creating a workspace (one already exists on the drive, or a workspace
  without a password isn't allowed), which were always in English (#807).
- **Turkish dotted and dotless I now match in the text filters.** In the Documents name filter,
  the AI Model search and the review's evidence filter, typing "ısı" didn't find a name written
  "ISI", and "istanbul" didn't find "İSTANBUL". The Documents filter also compared names by the
  system's language rules, which under Turkish rules could make a typed "inv" miss "Invoice",
  whatever interface language you chose. All three filters now treat I, ı, İ and i as the same
  letter, in every interface language and on every system.
- **A computer with one processor core now reads "(1 core)".** The hardware details in Settings →
  Diagnostics and on the Performance screen, and the reports their Copy buttons make, said
  "(1 cores)" next to the processor on such a machine (German: "(1 Kerne)").
- **The processor's core count no longer breaks across two lines.** On the Performance screen,
  "(12 cores)" after the processor broke between the number and the word in a wide window,
  leaving "(12" at the end of a line. It now stays together, and the line breaks before it when
  it must. The same line in Settings → Diagnostics is kept together too. The reports the Copy
  buttons make are unchanged (#805).
- **The Performance screen no longer counts models that are not on the drive.** "Models on this
  computer" still lists a model for every task, so you can see what it would take before you
  download it. A model whose files are not on this drive now says "not on this drive" instead of
  "not loaded", and "Everything loaded at once" leaves it out: on a drive with only the chat model,
  it counted every other model too. The line is left out when it would read 0.0 GB, as on a
  drive whose models all run on the graphics card. A chat model the app has no size for no longer
  shows "0.0 GB", and with no chat model selected the graphics-card line no longer reads
  "chat  GB". On the AI Model screen, an installed image model no longer says Images always uses
  it (#914).
- **Sizes, percentages and labels now follow each language's typography.** In Spanish, French,
  Italian, Dutch, Polish, Turkish, Russian and Ukrainian a size such as "23 GB" no longer breaks
  across two lines between the figure and the unit. The chat's context meter and an audio file's
  transcribing badge write the percentage the language's way (Turkish "%15", French and Spanish
  "15 %"), and German now shows "15 %" there too. In French, Spanish and German the space before
  the sign is a no-break space, so the figure and the sign stay on one line; German now writes it
  before every percentage, in the download, check and install progress lines too. A label and its
  value are joined the way the language does it (French puts a space before the colon). The
  licence link in the model-download and knowledge-pack-tools dialogs now sits on its own line
  instead of after a dash. A model card's memory figures use the language's decimal separator.
  The tax rate in an invoice answer keeps its decimal point, like the amounts beside it, so a
  German answer reads "Steuer (5.5 %)". The Spanish review summary no longer shows two colons
  ("Revisado: respaldado: 0"): the decisions read "Revisado (respaldado)" (#804).
- **Counts of exactly 1 now read right in English and German.** Answers and coverage lines such as
  "I read 1 transactions", "Based on 1 of 1 sections" or "1 line(s) …" now put the count after a
  label: "I read the whole statement. Transactions: 1.", "Based on sections: 1 of 1". The two
  evidence-pack lines that count decided items and input coverage read the same way ("Required
  items decided: 0 of 2"). The other languages already wrote these counts this way. One English
  line is unchanged: the speed line under an answer still reads "1 tokens" after a one-token
  answer (#806).
- **A file that can't be read now says so in your language.** When importing, re-indexing or
  attaching a document fails with an error the app doesn't recognise, such as a file reader's own
  English message ("Invalid PDF structure."), a line in the interface language now stands above
  that message: "This file couldn't be processed." on the document's row on the Documents screen,
  and "Couldn't add report.pdf to this chat.", with the file's name, in the chat's banner for a
  failed attachment. Translating such a file on the Translate screen now shows the same line as its
  row. Messages the app recognises read as before. Other errors in a program's own words now come
  after a line in your language too: on a review, "Some changes could not be saved yet." before a
  message such as "database is locked", and "This review could not be opened." when it can't be
  opened; and for an evidence pack, "The evidence pack export did not finish." before the reason
  (#807).
- **Search now finds Turkish words with "İ" and "ı", and words typed with separate accent
  marks.** In conversation search and the keyword part of document search, a word typed with the
  capital "İ" was cut at that letter: "İstanbul" looked for "i" and "stanbul", found neither
  "İstanbul" nor "İSTANBUL", and could list unrelated text with a lone "I". It is now one word
  and finds the word in small letters and in capitals. A word typed with "ı" now also finds it
  in capitals ("ısı" finds "Isı" and "ISI"). A word typed with separate accent marks is searched
  like the same word typed as one character, instead of being cut at each mark, and an accent
  that has no one-character form, such as the stress mark Russian textbooks put on a vowel, no
  longer cuts a word either: the word is found as it is written without the mark. The Documents
  name filter, the AI Model search and the review's evidence filter now also find a name stored
  with separate accent marks, as macOS stores file names, by the letters you type. One case got
  worse: a word stored with a separate Cyrillic accent mark, which search found when you typed it
  the same way, is now found by neither spelling; typing the letter without its mark ("и" for
  "й") finds it. Search still doesn't add an "ı" you didn't type: "isi" doesn't find "ısı"
  (#818).
- **Projects are sorted the way your interface language sorts, wherever they are listed.** The
  conversation list's project sections followed the system's language instead, so in a Turkish
  interface on a German system "Çanta" came before "Cuma" (#818). The Documents list, the
  "Choose a project" window, the chat's source picker and the project tags on a document row
  sorted by character code, which puts accented and non-Latin names at the end; they now use the
  same order (#828).
- **The German chat header says "Demo-Modus".** It said "Demomodus" while the rest of the app
  wrote "Demo-Modus" (#829).
- **A thank-you or greeting in the new languages no longer starts a read of the whole
  document.** In a chat about one document, a short thank-you, greeting or goodbye in Spanish,
  French, Italian, Dutch, Polish, Turkish, Russian or Ukrainian ("Gracias", "Merci beaucoup",
  "Bedankt!", "Dziękuję!", "Teşekkürler!", "Спасибо!", "Дякую!") was taken for a question about
  the document. Such messages are now recognised in all ten languages. The other way round, a
  short question such as the Polish "A lot?" ("and the flight?") or the German "Passt alles?" is
  no longer taken for small talk (#809).
- **The document chat's example questions now work in every language.** In Spanish, French,
  Italian, Dutch, Polish, Turkish, Russian and Ukrainian, "Summarize this document", asked of a
  document too long to read whole, was answered from the most relevant passages even when the
  document had a deep index, and "Find every mention of …" never said that the answer may miss
  items. Both now work as they do in English and German, also when you put your own word in the
  quotes (#809).
- **With a whole-document skill selected, a single fact in a long document is looked up in more of
  it on a small model.** With What Changed?, Contract Brief, Meeting Minutes, Share-Safe Review or
  Deadline & Obligation Finder selected, a question such as "When is the notice deadline?" about a
  document too long to read whole was answered from a single passage on a model with a 4,096-token
  context, such as the 4B model, and the fact was often missed. The skill's instructions are already
  shortened for such a question; the room that frees now goes to the document, so the answer reads two
  passages instead of one, and a document that now fits is read whole. With a larger context nothing
  changes (#962).
- **A French question about a dispute is no longer read as a comparison.** With two documents in
  the chat, a question with "différend" (a dispute), "différé" (deferred) or "différer" (to
  defer), "différemment" or "différentiel" was answered as a request to compare the documents.
  Questions with "différence", "différent", "diffère" or "différencier" still compare them
  (#809).
- **With a whole-document skill selected, a question the skill isn't for gets a plain answer.** With
  What Changed? selected and one document in scope, or three or more, a question such as "Who is the
  tenant?" or "How do I change the rent?" was often answered in the skill's comparison layout, an
  executive summary and then the changes between versions, instead of with the fact you asked for.
  Contract Brief, Meeting Minutes, Share-Safe Review and Deadline & Obligation Finder did the same
  with their own reports for a question asked over several documents or a single fact looked up in a
  long document: "Who attended?" could get full meeting minutes. Such a question is
  now answered plainly from the documents, and the answer still shows that the skill was applied.
  Comparing two documents, and a skill's report on one document, work as before (#632, #831).
- **A short thank-you, greeting or goodbye in a chat about your documents gets a short reply.** "Danke!",
  "Thanks!", "Merci !" or "How are you?" in a chat with documents was answered with a summary of the
  documents, with sources and the coverage line under it, and with a skill selected, in that skill's
  layout. It now gets a short reply in the language you wrote in, without sources, and nothing is read
  for it: not the documents, not the knowledge packs in the chat. A short question about the last
  answer, such as "Sure?" or "Alles?", and a plain "ok" or "all" in answer to the assistant's question
  are still answered from the documents, and so is a thank-you that says more, such as "Thanks for the
  summary" (#963).
- **The "every mention" example question reads a long document whole in every language.** With a
  whole-document skill such as Contract Brief selected and one long document in scope, the German
  example «Finde jede Erwähnung von „Haftungsfreistellung“» was answered from a few matching
  passages and could miss mentions, while the English "Find every mention of 'indemnity'" read the
  whole document. Every language's example now reads the whole document, whatever word you put in
  its quotes (#834).
- **With a whole-document skill, a question about a long document is answered from notes taken for
  it.** A document too long to read at once is read in parts, and the answer is written from notes on
  each part. Those notes were taken for the skill's report only, so "Find every mention of 'indemnity'"
  under Contract Brief could miss mentions, or say there were none, and "Tell me about the parking
  rules" could say the document had nothing more on parking, while the answer said the whole document
  was read. Any question that doesn't ask for the skill's report, such as "List every deadline", the
  "every mention" example or "Tell me about the parking rules", now gets notes for what you asked as
  well as for the report. This holds for the bundled whole-document skills and for your own. A request
  for the report itself is read as before, even when it names a list ("Summarize all the decisions",
  "Write the minutes with every action item") (#939, #953).
- **A summary of a long document with no skill selected follows your request.** With the document's
  deep index built and no skill selected, a summary of a long document is written from notes on each
  part. Each note step was told to follow a task that wasn't given, so a focused summary such as
  "Summarize the rent and the notice deadline of each lease" could leave out what you asked for. The
  notes are now taken for your request (#952).
- **The Documents filter's search icon no longer covers the text.** The magnifier in the "Filter
  by name…" box sat over the start of the placeholder and of what you typed, at every window
  size and in every language. The text now starts after the icon (#803).
- **The chat fits a narrow window with the conversation list open.** In a window narrower than
  about 967 pixels, down to the smallest the app allows (880 × 600), opening the conversation
  list in document mode pushed the Ask button and the Memory meter past the right edge of the
  window. The chat now shrinks to fit. The controls under the message box move to a new row when
  they don't fit, instead of squeezing each other, so each stays on one line (only a "Suggested:
  …" hint naming a skill longer than a whole row would still wrap); the "Skill: …" control moves
  together with its ⓘ and ✕ buttons, and a skill name longer than a whole row ends in "…". At the
  smallest window the chat header shows the model's name on a second line. In French and
  Russian, the placeholder of the empty message box in document mode is shorter («Interrogez vos
  documents…», «Вопрос по документам…»), so it fits the narrower message box on one line
  (#803).
- **The navigation rail scrolls in a short window.** In a window less than about 670 pixels high
  (610 for a workspace without encryption, which has no Lock now button; about 15 more in
  Turkish, whose "AI Model" label takes two lines; 26 more where the menu bar shows), the foot of
  the rail, Lock now and the network indicator, sat below the window, and the whole window
  scrolled to reach it. The rail now scrolls on its own, with the mouse wheel or by moving to its
  buttons with the Tab key. It shows no scrollbar, so the labels keep their width, and its buttons
  keep their size (#803).
- **A change in an evidence review that could not be saved is no longer lost or hidden.** If
  saving a decision or a note failed, for example because the drive was full, opening another
  review dropped the change without a word, and opening the same review again showed the old
  value. Running a bulk action, such as Clear all decisions, hid the error, kept showing
  "Saving…", and saved the failed change after the bulk action, so a decision came back that
  the screen showed as cleared. Now the change stays on screen with "Some changes could not be
  saved yet." and Try again, and Bulk actions waits until it is saved. Opening another review
  instead says which review has unsaved changes and offers Try again, Discard changes and open,
  or Back to chat. Locking the workspace still drops a change that could not be saved. The
  saving status and the Outdated warning are now in place before their text appears, the way
  screen readers announce text most reliably (#837).
- **Mark review ready, Create evidence pack and Reopen review now wait until every change in
  the review is saved.** A change made while one of them was saving could be left out: Mark
  review ready decided without it and then could not save it, the evidence pack missed it, and
  a title or note typed meanwhile went back to its old text on screen. Removing a text selection
  you had just edited no longer shows "Some changes could not be saved yet." or blocks Mark
  review ready and Create evidence pack. Linking a source right after typing a note no longer
  blanks the note on screen, and a change typed while Try again reloads the review stays. While
  Mark review ready runs, the passages can briefly not be edited (#889, #901).
- **Closing or quitting HilbertRaum right after a review change no longer loses it.** Closing
  the window, Ctrl+Q on Linux or Cmd+Q on macOS now saves the review changes and a language just
  picked in Settings before the app closes. If a change cannot be saved, for example because the
  drive is full, the app asks first: Try again, Keep open, or Close anyway. Before, a change made
  in the last second, or one whose save had failed, was lost without a word. A Windows shutdown or
  log-off with the app open still cannot wait for this (#888).
- **Closing the window while a scan is being made searchable now quits HilbertRaum and locks
  the workspace.** On Windows and Linux, closing the window during text recognition (OCR) or a
  PDF export left the app running with no window and the workspace unlocked until the run ended,
  and the finished recognition was then thrown away. Closing the window now stops the run, the
  same as quitting, and the workspace locks; start it again the next time. (During text
  recognition, closing the window now asks first, #935.) On macOS, clicking the Dock icon during
  the run now opens the window again (#910).
- **On Linux, logging out or shutting down with HilbertRaum open should now lock the workspace.**
  A log-out ended the app without locking it, so every change since the last lock was lost. A
  shutdown, or stopping the app with `kill` or Ctrl+C in a terminal, could wait on a question about
  unsaved review changes or a running scan until the system ended the app, also without locking.
  A shutdown, a log-out or a `kill` should now lock the workspace before the app ends, without
  asking, as on Windows. This is checked with the signals that stop the app and with a lost
  session, not yet on a real desktop log-out. Quitting first is still the sure way: a change made
  in the last second is not kept (#964).
- **A failed skill export no longer destroys the file you chose to replace.** The transactions
  and invoice CSV, the invoice JSON and XML, and the redacted or edited text copy were written
  straight onto the chosen file: a full drive or another failure part-way through left a
  partial file, and an existing file you were replacing was lost, while the message said "The
  file could not be saved. Nothing was changed." They are now written to a temporary file
  first and put in place only when complete, like the other exports, so that message is true.
  When an export fails while writing, for example an evidence pack, the error shown now names
  the real cause, such as a full drive, instead of a later error from closing the file (#838).
- **A settings save from the app's window can change only the settings a screen offers.** It
  could also write records that only the app itself keeps: whether the workspace is encrypted,
  which models are active, the benchmark and graphics card results, and the list of model files
  already checked, which lets a file skip its next check. No screen did this, but a fault in the
  window could have. Such values are now ignored and the rest of the save goes through. The
  retrieval settings that no screen shows are kept within fixed limits as well: a negative or
  huge number of excerpts is brought into range, and NaN or infinity, which used to be stored as
  an empty value, is no longer stored (#868).
- **A built-in skill that needed a newer HilbertRaum switches itself on once you update.** The
  app kept such a skill off, as it should, but nothing turned it back on after the update, so it
  looked like a skill you had switched off yourself. The app now records why a skill is off. A
  built-in skill that was off only because the app was too old comes back on; a skill you switched
  off stays off, and so does one you imported (#846).
- **A model meant for a newer HilbertRaum is now listed on the AI Model screen instead of
  disappearing.** When the drive holds a model this version of the app can't use, for example
  after the app on another computer was updated, the model used to vanish from the list without a
  word, even when its files were on the drive. It now shows at the end of the list under "Needs a
  newer HilbertRaum", with a note to update the app on this computer. It can't be downloaded,
  started or checked from here. It also shows under "On this drive" when its files are there
  (#847).
- **"Check all model files" now keeps showing a damaged image or voice model.** These models
  have more than one file. When the check found the first file damaged, it stopped there, and the
  screen's refresh right after it showed the model as installed again; "Verify checksum" did the
  same. Images then went on using the damaged image model. The model now stays marked as damaged
  until you download it again (#913).
- **A model that a check found damaged is no longer started.** Only the chat model was checked
  when it started. The image, translation, voice and both document-search models started from
  whatever file was on the drive, even one that "Check all model files" had just found damaged.
  Now each of them refuses such a file, and Images and Translate say so and point to the AI Model
  screen, where you can download it again. The Performance screen agrees: such a model says
  "failed its file check" and "Everything loaded at once" no longer counts it, nor do the
  graphics-card lines (#933). The voice model and the document-search model that
  indexes your documents are also checked once before their first use in a workspace, which takes
  a few seconds, because a damaged one would put wrong results into the index. A model from your
  own manifest that has no real checksum now needs developer mode in every role, as the chat model
  already did; for the document-search model, imports fail without it. The AI Model screen now says
  "No checksum" for such a model and what it needs, instead of "Can't verify" with a Download that
  could not help (#913, #932).
- **Refusals to start a chat model are now in your language.** When "Use this model" or the
  Performance screen could not start a chat model (its file failed its check, it is not on the
  drive yet, it needs more memory than the computer has, or it is no longer in the drive's model
  list), the message was in English in every language, with English figures. It is now in the
  interface language and names the model (#930).
- **The document-search model no longer depends on the order a drive lists its files in.** On a
  drive formatted like most USB sticks, a second document-search model added to the drive could
  have taken over from the current one, depending only on which file was copied first. Every
  document would then have needed indexing again. The app now always uses the one marked as the
  default, and otherwise reads the model list in a fixed order on every computer (#848).
- **The suggested file name of an evidence pack no longer ends in a broken character.** A long
  review title was cut to 60 text units, which could split an emoji or a rare character in two
  and leave a space before the extension. It is now cut at 60 whole characters and trimmed (#839).
- **Suggested file names keep their accents and vowel signs.** When you saved a chat, a document,
  its original file, its summary or an evidence pack, the suggested name dropped the marks that
  many alphabets use for vowels and accents: Hindi "हिन्दी" became "हनद", and a Hindi translation
  of report.pdf was suggested as "report (हनद).md". A file name whose accents arrived as separate
  marks, as on a Mac, lost them too ("Prüfung" became "Prufung"). The name now keeps them. A long
  chat or document title is now cut between whole characters as well, so the name no longer ends in
  a broken character or a space, and a long translation's name keeps its whole language, so two
  translations of one document no longer get the same name. Words separated by a line break or a
  no-break space no longer run together. A title with no letter or number left gets the plain default name,
  and a name Windows keeps for itself, such as CON or NUL, gets an `_` added. A suggested name no
  longer starts or ends with `-`, or ends with `(` (#899).
- **A file whose name ends in a space or a dot after its extension now imports.** macOS and Linux
  allow names such as `notes.txt ` or `report.pdf.`, and so do some Windows tools. Picked or
  dropped, such a file was refused with "This file type isn't supported (.txt ). Try TXT, …", and a
  folder import skipped it without a word. It now imports under its name without the trailing
  spaces or dots, and Save original suggests that name with its extension. A name such as
  "Washington, D.C." or "v2.1" keeps its dots, and a file of a type that isn't supported is still
  refused, now naming its type without the trailing spaces or dots (#918).
- **On a Mac, stopping HilbertRaum with `kill`, `launchctl stop` or a forced restart now locks the
  workspace.** Such a stop, also from a script, a management tool or Ctrl+C in a terminal, reached
  the app as an ordinary quit: a question about unsaved review changes could hold it until the
  system ended the app, and then every change since the last lock was lost. The app now locks the
  workspace and closes at once, without asking, as it does on Linux. Quitting from the menu, the
  keyboard or the Dock, and logging out, work as before. This follows from how the app and
  Electron handle such a stop; it is not yet checked on a Mac. Quitting first is still the sure
  way: a change made in the last second is not kept (#977).
- **On Linux, a crash of the app no longer writes the key that opens your workspace into a crash
  file.** Many Linux systems save a crash file when an app crashes, and the app's could hold a
  full copy of the memory of its main process, including that key, on the computer's disk. That
  could happen, for example, when a log-out with a large workspace on a slow USB stick made the app
  crash while it locked. The main process now tells Linux to leave its memory out of such a file,
  and so do the helper programs it starts, such as the model engine. The file can still name the
  files the app had open. The parts of the app that draw its windows are not covered: their crash
  file can still hold the password typed on the lock screen, which opens your workspace, what they
  showed, and pages of your documents that the hidden windows for reading scans and printing
  evidence packs worked on (#982).
- **A failed unlock no longer leaves the key to your workspace in memory, or its decrypted copy on
  disk.** When the password was right but the unlock then failed (a damaged key file, encrypted data
  that failed its integrity check, a step that could not write to the drive, or an error after the
  workspace had opened), the key could stay in the app's memory; in the last case the decrypted working
  copy of the workspace also stayed on disk and open. Every failure after the password check now
  clears the keys, and once the workspace has been decrypted, the app also closes it and erases the
  working copy. The next unlock works as before (#858).
- **Settings no longer loses Change password on an encrypted workspace.** The app's record of
  whether the open workspace is encrypted could be changed from the app's window, for example by an
  older version of HilbertRaum started from the same drive, and Settings and Privacy then stopped
  offering Change password. The window can no longer change that record, only its two real values
  are kept, and every unlock sets it again, so a wrong value from before is put right at the next
  unlock (#858).

## [0.1.65] — 2026-11-11

### Fixed

- **Your own llama.cpp settings on a computer no longer change how HilbertRaum runs.** If you use
  llama.cpp yourself and keep a `config.ini` for it, or have set `LLAMA_ARG_…` environment
  variables, HilbertRaum's AI engines picked those up too. Such a setting could, for example, move
  the chat model off the graphics card, or tell the engine to reach other computers. The engines
  now start with HilbertRaum's own settings only. On Linux and macOS a system-wide
  `/etc/llama.cpp/config.ini` still applies (#730).
- **The offline safeguard now notices unencrypted connections too.** While HilbertRaum is offline,
  it records in your Activity log when the app's main process tries to reach another computer. It
  only ever saw encrypted (HTTPS) attempts, so an unencrypted one would have gone unrecorded. Nothing
  in the app makes such a connection while offline; this closes a gap in the safeguard itself (#751).
- **A download you accepted no longer shows up as "Network attempt noticed".** On an encrypted
  workspace the offline safeguard decided once, when the app started, that the app was offline,
  because the workspace was still locked. It then recorded every model, engine and text-recognition
  download you accepted as an attempt to go online. It now checks at each connection whether the app
  is offline at that moment, the way Settings → Privacy & data does. In turn, if you switch internet
  access off during a session, the safeguard watches from then on. A download you started that is
  still running when you lock the workspace is still recorded when it opens a new connection (#758).
- **Switching internet access off now stops a download that is running.** The setting says the app
  makes no internet calls while it is off, but a model, engine or text-recognition download you had
  already started kept going. A transfer now stops the moment you switch, and a notice says why. A
  file that has already arrived and is only being checked still finishes, so a model whose download
  is complete still installs; if more is left to fetch after it, the download stops there, and the
  notice appears then. A model download resumes where it stopped once you switch internet access
  back on (#782).
- **You can cancel a model download during its final check.** The Cancel button was greyed out for
  the whole check, which takes minutes on a slow drive. It now works and stops the check at once,
  and the file stays ready to pick up again. Starting a download in the moment after a cancel is
  refused rather than writing to the same file twice; try again a moment later (#752).
- **A failed model download says what really happened.** A problem on the drive now reads as one,
  with no file paths in the message, and the app only promises to resume when there is something to
  resume from. The Activity log records the kind of failure, not the file's path (#752).
- **An AI engine that fails to install no longer looks installed.** If an engine archive failed its
  safety check, could not be unpacked or was incomplete, its files stayed behind and the engine read
  as installed. They are now removed, and the app offers the download again (#752).
- **A model start no longer fails with "Hashing was cancelled".** Cancelling Check all model files
  just as a model started could fail that start (#752).
- **A model download that cannot fit on the drive is refused before it starts.** It used to start
  and then stop partway once the drive was full, which for a large model could be well into the
  download. The message now says how much the download needs and how much is free; a download you
  already started counts only what is left (#768).
- **Sizes on a drive are shown in the same units everywhere.** The download dialog showed a 14.4 GB
  model as "13 GB": it counted in a larger unit than the model card and rounded down. The dialog,
  the download progress, documents, saved images, knowledge packs and the text-recognition download
  now all count 1 GB as a billion bytes, with one decimal, as the model card already did (#768).
- **The notes on the three Qwen3.8 27B files that are no longer available name their replacement.**
  They said a successor was still being measured; it has been in the catalog since August (#768).
- **The memory meter is right when no model is running.** With no model loaded it measured the
  conversation against the app's default window instead of the one the chosen model starts with,
  usually a larger one, so the meter looked fuller than it was (#779).
- **No skill offer on a "couldn't find this in your documents" answer when the skill would only
  repeat it.** Accepting such an offer ran the same search again and gave the same answer (#779).
- **A list built from your documents now says that the knowledge packs you ticked were not
  searched.** So does a skill's answer built from a document's data. Before, such an answer showed
  nothing about the packs, which read as if they had found nothing (#734).
- **Knowledge packs no longer stay off for the session after a rare clash at start.** The program
  that serves your packs picks a free connection port as it starts. If another program took that
  port in the same moment, the app was meant to try once more on another one, but it did not
  recognise the program's message, so packs stayed unavailable until you added or removed one or
  restarted the app. It now tries again (#712).
- **The app's log no longer copies what the knowledge-pack program printed when it fails to
  start.** That message named the folder of your workspace, once for every question you asked
  while packs were unavailable. The log now records only the kind of failure, as it already did
  for every other knowledge-pack problem (#712).
- **On Windows, knowledge packs now work when your user name has an umlaut or an accent.** When
  the app ran from a folder such as `C:\Users\Jürgen\…` (a portable HilbertRaum outside a Kit keeps
  its data there), no pack could be added or served, and the message blamed an incomplete file.
  Packs in the app's own `zim` folder, and in other folders of that account such as your
  Downloads, now work. An archive whose file name has such a character, or that sits in such a
  folder elsewhere, still cannot be added; the panel now says so and how to fix it (#787).
- **The memory meter's colour matches the number it shows.** At 74.6 % it showed "75%" in the calm
  colour without the "will summarize" line, and at 89.6 % "90%" in amber. The colour and the line
  now follow the number on the meter (#742).
- **A file dragged onto a busy chat is refused instead of lost.** While an answer is being written,
  or a file is still being added, the pointer now shows that the chat cannot take a drop. Before,
  the file was dropped and thrown away without a word (#742).
- **"Send again" waits until the app knows the answer has stopped.** Back on an unanswered chat
  whose check kept failing, the button appeared beside an answer that might still be arriving. The
  message box unlocks as before, but the button now appears only once a check succeeds. A message
  that fails to send just as you press Stop now shows only its error, without a "Stopped" note as
  well (#742).
- **A summary of every section says when it could read only some of them.** Asked to summarise
  each section of a document while another document, a knowledge pack or a document being
  re-indexed was also in the chat, the app answered from a selection of passages without its usual
  note that some sections were left out. The note is back (#736).
- **No document-skill offer when there is no document to work on.** With documents switched off,
  or only documents that never finished indexing, the chat no longer offers a document skill (such
  as Meeting Minutes) under its fixed "nothing to search" reply (#733).
- **Keyword search in a very old workspace survives an interrupted first start.** A workspace from
  before keyword search existed builds its keyword index the first time a newer version opens it.
  If the app was closed during that build, keyword search could stay empty for good. The build is
  now one step, so an interrupted one is done again at the next start (#737).
- **The Performance screen clears the steps of a finished check.** After **Check again**, the steps
  of the check that had just ended, such as "Generation speed (no model running, skipped): in
  progress", stayed on the card (#746).
- **On a Mac with Apple Silicon, switching the graphics processor off shows as off.** With the GPU
  switched off, or turned off after a crash, the Performance screen and Diagnostics now say the next
  model start runs on the processor, instead of showing an earlier graphics measurement as current.
  Checked in our tests; not yet on a real Mac (#746).
- **The drive preparation scripts are more careful.** On Windows, `fetch-models` no longer lets a
  model past the licence check when one of its files is missing, and the scripts now work when the
  drive's path contains a `[`. `--only` with an id that names nothing stops with a message instead
  of doing nothing quietly. The Linux and macOS Kit builder now finishes on a drive that carries the
  text recognition files; it used to stop at its last step (#765, #767; drive builders only;
  nothing changes for an app already in use).

### Changed

- **The AI engine is updated to llama.cpp b12110 (the upstream v0.9.0 release).** It fixes an
  engine bug that, in some request patterns, made a Gemma 4 answer on a graphics card depend on an
  earlier, unrelated request to the same engine; HilbertRaum's own chat requests did not run into
  it in our tests (#729). In our document-question tests the built-in chat models answer as
  accurately as before, and documents you already added keep their search index: it does not need
  to be rebuilt. Since v0.8.0 llama.cpp also ships a program that can open the engine to other
  computers over the internet; HilbertRaum never installs it. On a graphics card the Gemma 4 E2B
  model reads a long question or document about 2.5 times faster in our tests. On a 24 GB graphics
  card the Qwen3.8 27B models, which draft ahead to answer faster, now write about 4 % slower than
  with the previous engine (their answers are the same; #800). A drive set up with the previous
  engine offers **Update the AI engine** on the AI Model screen.
- **Hand-written vision model manifests must give a download source for both files or neither.** A
  manifest with a source for only one of them never produced a working model, even after a clean
  download of several gigabytes. Such a manifest is now skipped, with a line in the log. The vision
  model that ships with the app is not affected (#752).
- **Electron 43.8.3 → 43.8.6**, the browser engine the app runs on, with the Chromium security
  fixes released since 43.8.3 and Node.js 24.22.1. A download server that sends a malformed reply
  can no longer make the app quit in the middle of a model, AI engine or text recognition download
  (GHSA-xjj6-f33q-929c). Workspaces open exactly as before, and the minimum operating systems are
  unchanged (#793).
- **The PDF reader is updated to pdf.js 6.5.** It guards against more kinds of damaged or crafted
  PDF, among them files that could make it hang or skip pages. On the 54 PDFs we compared it read
  the same text as before, except one page where a few extra spaces between words are gone, and our
  test scans were still recognised as before (#792).
- **A HilbertRaum AI Kit ships a starter set of models; the rest downloads in the app.** A Kit now
  comes with Qwen3 4B, the multilingual search model and Whisper small (3.2 GB) ready to use. Every
  other model of the catalog is listed on the AI Model screen and downloads when you choose it. The
  check that clears a Kit for sale now looks at the models it ships (#766).
- **The Windows drive scripts download with `curl.exe` only.** It ships with every Windows from
  Windows 10 version 1803 on. The scripts no longer fall back to a PowerShell download, a line a
  security product had quarantined (#769; drive builders only).

## [0.1.64] — 2026-10-28

### Changed

- **The chat model gets the graphics card first.** When you start or switch a chat model while
  translation is on the graphics card, translation moves to the processor first; a document being
  translated carries on there, redoing the passage that was in progress. Before, the chat model got
  whatever translation had left and stayed slow until you restarted it (#473).
- **Translation uses the graphics card only when it fits there completely.** Beside a chat model
  that leaves too little room, it now runs on the processor, and the Translate screen says why.
  Before, it squeezed onto the card and ran at about processor speed anyway (#473).
- **Answers look cleaner while they are being written.** Streamdown, which lays out the
  assistant's answers, moves to version 2.7.1. While an answer is still coming in, a `<` inside a
  formula no longer hides the rest of the answer, a name like `snake__case` no longer leaves stray
  underscores at the end, and code fenced with `~~~` or containing `$$` no longer shows stray
  symbols. A link written as `[guide][1]`, with its address on a line of its own, is a link while
  the answer is still coming in, not only once it is finished. Long answers also take less work to
  show as they stream, and lists on the Review screen and in translations are spaced as in chat
  (#685, #709).
- **The app carries its formula typesetter once.** KaTeX, which draws the formulas in answers, was
  included twice. Formulas look the same, and the app loads about half a megabyte less code when
  the first answer appears (#698).

### Fixed

- **A knowledge-pack article's title reads as the archive spells it.** Since chemical formulas in
  pack articles became readable (`H_2O`), an article whose title holds one was cited as
  `CO_2-Steuer`, and the article viewer and a saved copy showed it the same way. The title is
  `CO2-Steuer` again; the article's headings and text keep the readable form (#711).
- **A knowledge-pack file no longer waits in your workspace for the app to restart.** When the
  program that serves your knowledge packs, or the helper that reads a pack's details, did not stop
  within its time limit, the app kept the file it had been given: a plain-text list of your packs'
  titles and where they are stored. It stayed in the workspace, through locking and unlocking, until
  the app was next started. The app now removes it as soon as it sees that program end (#713).
- **Formulas written with `$$ … $$` show as formulas, while the answer is coming in and after.**
  While an answer was still being written, such a formula showed a red error box with its raw text
  until it was complete. In a finished answer, a formula spread over several lines with the `$$`
  on the same line as its first or last row (common for step-by-step derivations) stayed an error
  box for good, a formula written on a single line came out small inside the text instead of
  centred on its own line, and text on the same line as the opening `$$` could be dropped. A range
  like `[0, 1)` inside a formula, a line break with extra space (`\\[2pt]`) and a formula inside a
  list item no longer break the layout either (#701).
- **The Translate screen now says how much of translation really runs on the graphics card.** It
  said "runs on the graphics card" after every graphics-card start, even when the chat model had
  left no room and translation actually ran at processor speed. The Performance screen now also
  counts translation as being on the card when it is (#629).
- **Translation gets the graphics card's memory when it starts.** A reranker sitting on the graphics
  card now moves to the processor first, and returns to the card once translation is done. On a
  computer with both a built-in and a separate graphics card, the faster draft mode of the largest
  models is now judged by the separate card's free memory instead of the built-in one's (#473).
- **Figure captions in knowledge packs now read like the text around them.** A caption showed
  `H2O` and `m2` where the article text shows `H_2O` and `m^2`, and it kept citation numbers such
  as `[2]` that the rest of the article leaves out (#488).
- **Knowledge packs made from ordinary websites leave out the site's own footer and menu, and code
  keeps its indentation.** A page from such an archive used to end in the site's footer line ("by …
  | source | license" on every page of a Go tutorial), and a code example lost every leading space
  in the article viewer and in a saved copy (#627).
- **Wikipedia knowledge packs no longer treat the license line and navigation boxes as article
  text.** Every Wikipedia article ended in its Creative Commons notice, which was read and searched
  as part of the article's last section, and German articles carried their navigation boxes, long
  lists of related article titles, so a question about one Windows version also matched the articles
  about the others. The navigation boxes are left out now. The license line is shown below
  the article in the viewer, and a saved copy ends with it in a section of its own, *License* (#662).
- **Knowledge packs made from ordinary websites show quotation marks and arrows as characters.**
  Text like `we&rsquo;ll` or `&raquo;` appeared in answers, in the article viewer and in saved
  copies, and a search for "we'll" did not find it. Typographic quotes, dashes, arrows, accented
  letters and common symbols are now decoded (#663).
- **German Wikipedia knowledge packs leave out two more boxes and give authority data a section of
  its own.** The "Commons: … – Sammlung von Bildern, Videos und Audiodateien" links and the line
  "Bitte den Hinweis zu Rechtsthemen beachten!" were read as part of the article; they are left out
  now. The authority data (GND, LCCN and VIAF numbers) now has its own *Normdaten* section instead of
  trailing the references. The article viewer also no longer cuts the first word off a paragraph
  that starts with its section's name, such as "FAT16 ist ein Dateisystem" (#673).
- **Installing the AI engine again is no longer offered a second time when it did not help.** On a
  HilbertRaum AI Kit, when even the freshly installed engine would not start, the AI Model screen
  still offered **Install the AI engine again**, because the Kit's CPU fallback build was refused
  right after it. The banner now says, as intended, that the engine's files are probably not the
  cause, and on Windows it points to the Microsoft Visual C++ Redistributable (#670).
- **Installing the AI engine again also repairs a Kit's CPU fallback build.** On a HilbertRaum AI
  Kit, when only the CPU fallback build was refused, **Install the AI engine again** downloaded the
  main engine, left the fallback build as it was, and the same warning and offer came back after
  every reinstall. It now replaces whichever build the operating system refused. The reinstall is
  also no longer turned down with "can't be replaced while a model is running" just because
  document indexing was using the engine, and **Check again** no longer reports the engine as
  working for a moment before the warning returns (#678).
- **Imports work again as soon as the AI engine does.** When the AI engine had been unable to
  start and then started normally, the warning went away, but imports kept failing with "The AI
  engine can't run on this computer" and the reranker stayed off until the app was restarted. On a
  Kit, the warning, its simulated-replies note and the failing imports stayed even after the
  engine was fixed. Everything that uses the engine now starts again with it, and a chat model
  left giving simulated replies moves back to the real engine (#654, #655).
- **Dictation says so when Windows blocks the voice engine.** When Windows refused to start the
  voice engine outright, dictation said only that the recording could not be transcribed, and an
  audio import failed with a general error. Both now say that the voice engine can't run on this
  computer, and the AI Model screen says what to do (#658).
- **The Translate screen no longer says translation runs on the graphics card on a computer
  without one.** On a PC with no usable graphics card it said "runs on the graphics card (GPU,
  49/49 layers)" while translation actually ran on the processor. The Performance screen also no
  longer shows "49 of 49 layers on the card" for translation running on the processor, as it did
  whenever translation did not fit on the graphics card (#671).
- **A model on the graphics card is no longer shown as running on the processor.** When the check
  that lists the graphics cards crashed (a graphics-driver fault), the app took that as "no
  graphics card". For the rest of the session, the chat header, Diagnostics and the Performance
  screen then said the model ran on the processor although it ran on the card. If the model then
  crashed, it was restarted on the card and stopped at the next crash, instead of moving to
  compatibility mode. The app now reads where the model runs from the model's own start, so a
  computer without a graphics card whose check gives no answer is also no longer shown as using
  one (#653).
- **A chat model crash is reported once.** One crash could be reported twice, with two crash
  notices. With the model on the processor, the second report also stopped the model as if it had
  crashed again (#656).
- **Cancel on a Documents row stops that row's task.** When the row's task was waiting behind
  another one, such as the deep-index build of a document you had just imported or a file
  translation on the Translate screen, Cancel stopped that other task and the row's own task ran
  to the end. The chat's **Cancel document task** still stops whichever task is running (#689).
- **A Cancel on a Documents row is no longer undone.** A Cancel clicked while the screen was
  updating could be lost, so Cancel was offered again while the first one was still pending, and a
  task the app had stopped when the workspace locked could reappear after unlocking. A slow update
  could also leave a running task that the screen no longer followed. If a cancel fails, Cancel is
  now offered again instead of staying on "Stopping if possible…" (#680).
- **A running skill no longer gets stuck showing only Cancel.** When the app was slow to report on
  a skill run, the run's row could stop updating until you reloaded or locked the workspace. It now
  keeps updating until the run ends (#688).

### Security

- **Advisories cleared in the build and test tools.** Vitest moves to 4.1.12, which closes two
  advisories in its mocking module (GHSA-xp26-3454-mjgp, GHSA-qxg6-89mg-rqv8) (#710). `undici`
  moves to 6.29.1 and 7.30.1 (three advisories) and `fast-uri` to 3.1.9 (four advisories). None
  of these packages is part of the app you run, so nothing changes in use.
- **The PDF reader is updated.** PDF reading moves to pdf.js 6.4, which guards against more kinds
  of crafted PDF, among them files built to keep the app busy for a long time. On the 52 PDFs we
  compared, it read exactly the same text as before, and our test scans were still recognised word
  for word (#685).
- **Electron 43.7.7 → 43.8.3**, the browser engine the app runs on, with the Chromium security
  fixes released since 43.7.7 and Node.js 24.22.0. Downloads of models, the AI engine and text
  recognition now refuse certificates from the compromised eMudhra intermediates
  (GHSA-jr5w-w6x2-84p9), as browsers do. On Linux it also fixes crashes under GTK and Wayland.
  Workspaces open exactly as before, and the minimum operating systems are unchanged (#708).

## [0.1.63] — 2026-10-12

### Added

- **A question that got no answer can be sent again with one click.** When an answer fails because
  the AI model crashed, ran into an error, or was stopped before it wrote a word, the question now
  shows **Send again** underneath. It asks the same question again, in chats and in document chats,
  without adding it to the conversation a second time. Before, you had to type or paste the question
  again (#613).
- **Scanned pages inside an ordinary PDF can now be made searchable.** A typed letter with a
  scanned signature page, or a report with a scanned attachment, used to index its typed pages and
  leave the scanned ones silently out of search. The document's row now says how many pages are
  scanned without readable text yet, and **Make searchable (OCR)** in its **⋯** menu reads just
  those pages; the typed pages stay as they are, and answers cite the scanned pages by page. A PDF
  added before this update shows its scanned pages after one **Re-index** (#575).
- **Text recognition tells you when it was unsure.** When a scan or photo reads poorly (blurry,
  skewed or handwritten, or in a language other than German or English), the document's row says
  so quietly, and its preview names the likely causes next to a **Read again (OCR)** button (#538).
- **A damaged AI engine can be installed again from the AI Model screen.** When some of the
  engine's own files on the drive are missing or damaged, the banner now offers **Install the AI
  engine again** instead of a manual "delete the folder and start over". It downloads a fresh,
  checksum-verified copy, replaces the broken one and starts your model again; the voice engine's
  note offers the same. Like every download, it needs **Allow internet access…** and a drive that
  permits downloads. If even the fresh copy will not start, the banner says its files are probably
  not the cause (on Windows, usually an outdated Visual C++ Redistributable) (#532).
- **The app tells you when the drive's AI engine is out of date, and updates it.** A drive set up
  before an app update keeps its older AI engine (and voice engine). The **AI Model** screen now
  shows a quiet "An update for the AI engine is available" with an **Update** button, and
  **Settings → Diagnostics** lists the versions. The new version downloads and is checksum-verified
  while your model keeps answering; then the models pause for a few seconds while the files are
  replaced, and your model starts again. The CPU fallback build is updated in the same step. A newer
  engine than the app expects is never replaced with an older one (#516).
- **Installing the AI engine no longer asks you to stop a model in demo mode first.** A model
  answering with simulated replies does not use the engine, so the install goes ahead, and the
  model then starts on the real engine by itself (#532).

### Changed

- **Questions about a short document now read the whole document.** When a chat answers from one
  document that is short enough for the AI model to read at once (about 3 pages with the smallest
  models, about 7 with most, more if you raise the context size), the app now gives the model the
  whole document, in order, instead of the few passages that best match the question. Answers no
  longer miss part of a short letter, and the line under the answer says **Covers the whole
  document**. A chat with several documents, or with knowledge packs, works as before (#643).
- **Some display preferences are reset once after this update.** Because the app's screens moved
  to their own address, the browser engine treats them as new and forgets four display
  preferences once: the unlock screen appears in your computer's language until you unlock (it
  then follows your language setting again), and the chat list and the Documents side panels open
  in their default state. Your workspace, documents and settings are not affected (#560).

- **Help for Linux when the AppImage does not start.** The user guide and the README now give the
  exact commands to make a downloaded AppImage executable and run it, and Troubleshooting has a
  new entry, "Linux: the AppImage does not start". It covers the FUSE 2 library that newer
  distributions leave out (which package to install on Ubuntu, Debian, Linux Mint and Fedora, and
  how to start the app without it when you have no administrator rights), and why a prepared
  drive is started with its launcher rather than the AppImage itself.
- **The Linux and Windows requirements are written down.** Linux needs Ubuntu 22.04, Debian 12 or
  Fedora 36, or newer; Windows needs Microsoft's Visual C++ runtime, which most PCs already have.
  The README, the user guide, the drive's "READ ME FIRST" and a new Troubleshooting entry, "The AI
  engine can't run on this computer", give the exact package to install (#530).
- **The formatting of answers is updated.** Streamdown, which lays out the assistant's answers,
  moves to version 2.6. It no longer brings along the Mermaid diagram library, which HilbertRaum
  never used or shipped, so about 110 unused packages leave the project. While an answer is still
  being written, a few edge cases format better: a product like `2*3*4` no longer shows a stray
  asterisk after it. Answers otherwise look as before (#550).
- **The AI Model screen says where each automatic model is used.** The models that work on their
  own (document search, voice, translation and the vision model) have no **Use** button, and the
  one sentence that explained this was hidden under **Technical details**. It now shows on each
  model's card. The vision model's card says it is used on the **Images** screen and, once
  downloaded, has a **Go to Images** button (#539).

### Fixed

- **A "how much" question gets an answer, and a sum over a short document gets a total.** Once a
  document had a deep index, "How much is the monthly fee?" was answered at once with every amount in
  the document. "How much did I pay in fees?" got the same list, with no total. A question about one
  amount now gets a written answer. A question that adds amounts up, over one document short enough to
  read at once, is answered from the whole document with a total. That answer starts with a heads-up:
  the AI model works out totals itself and can miss or miscount items, so check the total against the
  sources. Over a longer document it still lists every amount, now with the note that the list cannot
  add them up. "Welche Fristen stehen auf der Liste?" and "Welche Kosten zählen zu den Nebenkosten?"
  get an answer instead of a list (#649).
- **A yes/no question about your documents gets an answer, not a list.** Once a document had a deep
  index, a question such as "Gilt die Frist für alle Mieter?" ("Does the deadline apply to all
  tenants?") was answered at once with every date in the document, because any "all", "every" or
  "each" counted as a request for a list. Without a deep index, the same question carried a heads-up
  recommending one. Such questions now get a written answer from the document, with no heads-up.
  "All" asks for the list when the request starts with it: "Alle Fristen?", "Kannst du mir alle
  Fristen nennen?", "What are all the deadlines?". "List every deadline" and "How many payments are
  there?" work as before. A list request about several kinds of things now lists the one it names
  first: "List all payments and their due dates" lists the payments. "Terms", "names" and "Daten"
  no longer pick a list ("List all the medical terms" gets a written answer) (#644).
- **"Summarize this document" uses the deep index.** With one long document in the chat and its
  deep index built, a summary question was still answered from a few matching passages. It now
  draws on the deep index's summaries of every section and says it covers the whole document (#642).
- **The source markers in an answer about a whole short document now match its sources.** When a
  skill such as Contract brief read a short document whole, the answer cited markers like **[S2]**,
  but its source cards showed none and an evidence review linked nothing to them. The cards now
  carry their markers and a review links the answer's markers to them. Answers written before this
  update keep their old display (#643).
- **A frozen AI model no longer shows as "Running" and healthy.** The app now re-checks the model when
  a screen asks for its state, and when an answer on it times out. The AI Model screen then says
  **Not responding** and offers a one-click **Restart**; Diagnostics says it is unhealthy. The app never
  restarts it on its own — a slow model looks the same from outside (#599).
- **When the AI model crashes on the processor, it comes back by itself.** Before, every screen kept
  saying it was running and each question failed until you stopped and started it by hand. Now the
  app restarts it once and says so; if the same model crashes again, it stays stopped and the app says
  that too (#599).
- **"The AI model is starting" instead of "No AI model is running".** A question or a document task
  asked while a model starts — including the file check before loading, which takes minutes on a
  freshly copied drive — now says the model is starting and to try again in a moment. Chat's waiting
  screen says the same, and its "No AI model is running" message disappears once the model is back
  (#599).
- **Stopping or switching the AI model while it is answering now keeps the answer so far.** Before,
  the chat showed "terminated" and everything written so far was lost. Now the answer ends cleanly,
  keeps its text, and is labelled **Reply stopped**. A question the model had not started answering
  says "Not answered — the AI model was stopped." If you pressed **Try again** and then stopped the
  model, the previous complete answer stays. While an answer is being written, the AI Model screen
  says that stopping or switching the model ends it (#600).
- **An answer you stopped, or one cut short by locking the workspace or closing the app, no longer
  looks finished afterwards.** Before, only the short "Stopped" note in that window said anything;
  after a reload, an unlock or a restart the half-written text read like a complete answer, and an
  evidence pack built on it said nothing had been cut. Now such an answer keeps the **Reply stopped**
  label, and pointing at it says why. A question that got no answer at all says "Not answered" with
  the reason. An evidence pack and its review state that the answer is incomplete and why. If you
  pressed **Try again** and then locked the workspace or closed the app, the previous complete answer
  stays (#612).
- **Locking, closing the app, or stopping or switching the AI model during a redaction or a document
  edit now stops it, and nothing is saved.** Before, a redaction fell back to the simple rule-based
  detection, dropped the names the model had already found, and asked where to save that copy. After
  **Lock now** the save dialog even opened over the lock screen. A document edit ended with "The
  edits could not be completed". Now both say **Stopped. Nothing was saved.** A save dialog that was
  already open stays open, and saving there still saves (#606).
- **Redaction now hides the names, addresses and organisations the AI model finds in the whole
  document, not only in its last part.** On documents with many people in them, the model's answer for
  each part of the document was cut off before it was complete, and the app then ignored that part
  entirely. The copy kept most names and addresses visible, while the run still reported the redaction
  as done: in a test with a 50-entry client register, 8 of 10 names stayed in the saved copy. Documents
  with long paragraphs did not get that far: on smaller AI models the redaction or edit failed every
  time with "too long". The app now gives each part of the document the room the model actually has,
  reads long paragraphs in smaller pieces, and asks again about any part whose answer was cut short.
  The same applies to document edits. On a computer without a graphics card, a long document can take
  several minutes (#622).
- **When the AI model crashes, freezes or fails during a redaction, nothing is saved, and the run says
  so.** Before, the redaction fell back to the simple rule-based detection and asked where to save
  that copy, a few seconds after the crash. The names and addresses the model had already found were
  dropped, and only after saving did the run say "no model running", while a model was running. The
  same happened every time when parts of a document were too long for a small model's context window.
  Now the run ends with "The AI model stopped before the redaction was finished. Nothing was saved."
  or says the document is too long for the current model's context window and what to change. Running
  a redaction or a document edit while a model is starting, for example right after a crash, now says
  the model is starting and to try again in a moment (#620).
- **When the AI model crashes in the middle of an answer, the chat says so in words.** It used to
  show "terminated" or "fetch failed". Now it says "The AI model stopped before the answer was
  finished" and what to do next (#600).
- **Asking a document question again could delete the previous answer.** Choosing "Answer without
  it" or "Run with" a skill, then pressing **Stop** while the documents were still being searched,
  removed the previous answer and left nothing in its place. The previous answer now comes back
  (#600).
- **Apps connected through the local API learn when you stop or switch the model.** A request that
  was running at that moment ends with "model_not_loaded" (stopped) or "model_starting" (another model
  is loading — retry shortly), no longer with the crash error 502 (#600).
- **A chat whose AI model never starts on the question now ends after three minutes with a clear
  message.** When the model's engine accepted a question and then went silent, the chat waited for
  five minutes and then showed only "fetch failed". Meanwhile the app counted the model as busy, so
  actions such as the engine update were refused. The chat now ends after three minutes with "The
  AI model stopped responding", and the model is free again. Apps connected through the local API
  get their documented `runtime_unresponsive` error at the same point. An answer that stops partway
  through ends after 30 seconds without new text. With the current AI engine, its keep-alive
  messages could postpone that (#594, #598).
- **A chat whose AI model gets stuck while it reads a long question now ends with a clear message.**
  The AI engine keeps signalling that it is alive while it works through a question, even when the
  model itself has stopped, so such a chat could wait forever. The app now watches the model's own
  progress through the question: when there is none for ten minutes, the chat ends with "The AI
  model stopped responding". If the engine goes completely silent instead, the chat ends after two
  minutes. A long question on a slow computer still gets the time it needs as long as the model keeps
  working through it (#598).
- **A search model that stops partway through its reply no longer holds things up for five minutes.**
  When the search model that prepares documents for questions started a reply and then went silent,
  the app waited about five minutes before giving up with "terminated". Until then the rest of an
  import waited behind it, a password change or an engine update was refused as busy, and Stop did
  not end a document question that was waiting for it. The app now gives up after two minutes, as it
  already did when the search model did not reply at all, and Stop ends the question at once (#607).
- **Stop and Cancel no longer wait for a model that is still loading.** When you stopped a document
  question, or cancelled an image analysis or a document translation, while the model it needed was
  still starting, the app waited until that model had loaded: up to three minutes if loading got
  stuck. Until then a new image analysis was refused as busy, and after a cancelled document
  translation the chat stayed blocked. Stop and Cancel now take effect at once. The model goes on
  loading so that your next question or job can use it; the image and translation models are
  unloaded again after two minutes if nothing uses them (#635, #637).
- **A translation whose model gets stuck now ends within minutes, and the next try starts on a fresh
  model.** When the translation model stopped working partway through a text, the app waited 45
  minutes or longer before giving up on that part. In a document translation every later part then
  waited the same way, so the job could hold up chat and other document tasks for hours. The app now
  watches the model's progress. It gives up on a part after two minutes without a new word, after
  ten minutes without progress while the model reads the part, or after two to three minutes of
  complete silence. It then restarts the translation model and tries that part once more. A slow
  computer still gets the time it needs as long as the model keeps working (#605).
- **Building a deep index no longer turns explanations into lists of unrelated items.** After "Build
  deep index", a question such as "Erkläre was in diesem Arztbrief steht inkl. aller Abkürzungen",
  "Liste alle Abkürzungen auf" or "How many pages does the letter have?" was answered at once with
  a list of things found in the document. It was not an explanation, and not a list of the
  abbreviations either. Questions that ask to explain or describe now get a written answer from
  the document, and so do list and count questions about things the deep index does not collect.
  List and count questions about dates, amounts, people and organisations, or obligations still
  use the deep index. The "Heads-up" that recommends building a deep index now appears only when
  the answer really left parts of your documents out. It also no longer promises "a complete
  answer": what the deep index adds is a list that covers every section. When a deep index would
  not help, a shorter heads-up only says that the answer may miss items (#641).
- **"Install voice engine" installs only the voice engine.** On a drive with an older AI engine, the
  button also tried to download the AI engine again, and while a model was running it then refused
  with "The AI engine can't be replaced while a model is running". It now installs only what is
  missing; updating the AI engine is the separate, explicit **Update** (#516).
- **A redaction or document edit no longer fails at the very end because of one long suggestion.**
  When the model suggested a passage longer than the tool accepts, the whole run stopped with "This
  tool was given input it cannot accept." after reading the entire document, and every other suggestion
  was lost. Such a passage is now skipped and the rest are applied (#583).
- **Redaction no longer leaves part of a name visible.** When the model suggested both a shorter and
  a longer form of the same name (for example "Jane" and "Jane Doe"), the redacted copy could hide
  only the first one it got and keep the surname. The same happened when a name and a company shared
  a word ("Anna Berg" and "Berg GmbH"). Now every part of the text that any confirmed suggestion
  covers is hidden, in the `.txt` and the Word copy alike, whatever order the suggestions came in.
  Redaction stays AI-assisted best-effort: review the copy before sharing it (#580).
- **The skill the chat suggests now keeps up with your documents.** After you deleted your newest
  document and added another, the suggestion could still go by the deleted document and miss the new
  one, until some later change to your documents. Archiving a document, or taking one out of a
  project and adding another, could leave it out of date the same way. It now follows every change.
  A suggestion is only ever an offer: nothing is applied until you pick it (#581).
- **Asking to "remove all personal data" now suggests Document Redaction.** The chat offered the
  skill for "remove personal data" but not for the same request with "all" in it, so a question
  like "Remove all personal data for GDPR compliance." got no suggestion (#583).
- **German questions about personal data are no longer handed to Document Redaction.** A question
  that mentioned "personenbezogene Daten", about the GDPR, a privacy notice or a clause in a contract,
  was offered Document Redaction. With automatic skills switched on and a PDF selected, it got a count
  of the e-mail addresses and phone numbers in the document instead of an answer. Such questions are
  now answered normally. Asking to remove the data offers the skill when it is phrased like "Bitte
  alle personenbezogenen Daten entfernen." or "Lösche die personenbezogenen Daten …", and with the
  skill selected, "lösche" now points to the **Redact personal data** button like "entferne" does.
  Other phrasings get no suggestion, including two that used to get one: "Bitte personenbezogene
  Daten löschen." and "eine Version ohne personenbezogene Daten". Pick the skill yourself there (#608).
- **Questions that mention sensitive data are no longer handed to Document Redaction.** A question
  that mentioned "sensitive data" or "sensible Daten", about the GDPR, a privacy policy or a contract,
  was offered Document Redaction. With automatic skills switched on and a PDF selected, it got a count
  of the e-mail addresses and phone numbers in the document instead of an answer. Such questions are
  now answered normally when no skill is selected, in English and German. "Remove the sensitive
  data" and "sensible Daten entfernen" still offer the skill. Other requests that name only
  sensitive data, such as "Please black out all sensitive data" or "bitte auf sensible Daten
  checken", no longer get a suggestion: pick Document Redaction or Share-Safe Review yourself there
  (#604).
- **What Changed? treats English and German compare requests the same way.** With the What Changed?
  skill selected and one document in scope (or three or more), "Fasse die Unterschiede zusammen" asked
  you to pick exactly two documents. "Summarize the differences" got an answer built from a few passages
  of the documents instead, which could describe a second version that was not there. Now both languages
  ask for exactly two documents. That covers requests with words such as "differences", "difference",
  "changes", "compare", "comparison", "vs" or "old/new version", and German ones such as "Was hat sich
  am Vertrag geändert?", "Was ist der Unterschied?" or "die beiden Verträge vergleichen". "Differences"
  also suggests the skill now, as "Unterschiede" already did (#582).
- **Word documents no longer leave some of their text out of search.** Text inside custom XML
  (used by some forms and templates) and text moved with Track Changes was skipped when a `.docx`
  was added, so questions about it found nothing. The updated Word reader (mammoth 1.13.0) reads
  both, and counts moved text once, at its new place. To pick it up in a document added before
  this update, use **Re-index** on it (#585).
- **Sideways and upside-down scans are read the right way up.** A page scanned the wrong way round
  came out as nonsense text, and the task still ended as done. Text recognition now notices a
  page it reads poorly, checks which way up the text is, and reads it again turned upright. This
  needs one more OCR file, the page-orientation data (about 4 MB, Apache-2.0): it comes with the
  OCR files from now on, and on a drive that already has the language files, the **AI Model**
  screen offers it. To fix a scan read before this update, use **Read again (OCR)** (#538).
- **Photos taken with the phone held sideways are read correctly.** Many phones record which way up
  a photo is in a form the text recognition ignored, so such a photo was read sideways. It is now
  turned upright first (#538).
- **A photo of a page now shows that its text came from text recognition.** Its preview says so
  like a scanned PDF's, it appears under the OCR view in Documents, and its **⋯** menu offers
  **Read again (OCR)** (#574).
- **The preview counts only the pages on which text was recognized.** A scan with blank pages said
  "10 pages" when text was found on 6; it now says "on 6 of 10 pages". Documents read before this
  update show the corrected count after the update (#576).
- **"Make searchable (OCR)" now reads black-and-white scans.** Most office scanners and fax
  machines save black-and-white pages in a compact format (CCITT fax or JBIG2), and some scans
  use JPEG 2000. The app showed such a page to the text recognition as an empty white page, so
  the scan stayed unsearchable with the message that no readable text was found. This has been the
  case since text recognition for scans was added. These scans are now recognised like any other.
  Run **Make searchable (OCR)** again on a scan that failed this way (#551).
- **Code in answers keeps its line breaks.** A code block showed all of its lines run together on
  one line, everywhere the app formats text: chat and image answers, translations, document
  summaries and the preview of Markdown files. Each line of code now starts on its own line, and
  blank lines between them stay.
- **The greyed-out microphone now says what is really missing, and its button goes there.**
  Voice dictation needs two things on the drive: the speech model and the voice engine that runs
  it. The note under the greyed-out mic used to blame the speech model every time. On Linux it
  kept doing so after the model was installed, when the real gap was the voice engine, which the
  app could not install there. The note now names the speech model, the voice engine or both.
  Its button says what it does (**Get the speech model**, **Get the voice engine** or **Set up
  voice dictation**) and opens the **AI Model** screen on the speech model itself, not on the
  list of installed models. Where the app cannot install the voice engine on this operating
  system, the note says that voice dictation is not available there yet and offers no button.
  The speech-model card on the AI Model screen says the same. An audio file import that fails
  for the same reason now names the missing piece too (#527).
- **No more "Open AI Model" buttons.** The English label read like the company name "OpenAI".
  On Home and in the chat's "no model is running" note the button now says **Go to AI Model**
  (#527).
- **Buttons about a missing vision or translation model open the AI Model screen on that model.**
  **Go to AI Model** on the Images and Translate screens, and **Get the translation model…** in a
  document's menu, opened the list of installed models, which cannot show a model that is not
  installed. They now open the list to download from, filtered to Images or Translation, as the
  speech-model button already does (#539).
- **A PDF dropped on the Images screen is named as one.** The Images screen reads one picture, and
  a PDF got the general "That file type isn't supported" message. It now says so, points a scanned
  PDF to **Make searchable (OCR)** under Documents, and offers **Go to Documents**. The pointer to
  Make searchable also stays under the drop area once the vision model is installed (#539).
- **A scanned PDF attached in a chat now says what to do.** The chat used to show only "This PDF
  looks like a scan" and drop the file. It now says to use **Make searchable (OCR)** in Documents,
  offers **Go to Documents**, and tells you the file then joins the chat by itself. A photo of a
  page attached while the drive has no OCR files gets the same kind of note. The note stays with
  the chat you attached the file in, even if you switched chats meanwhile (#570).
- **A chat whose attached file can't be read no longer answers from all your documents.** When
  the only file of a chat started by attaching it failed (a scan, a damaged file, an interrupted
  import), the chat answered from everything on the drive, including other chats' files. It now
  answers from no documents until the file can be read, and lists it as "not readable yet" (#571).
- **No more "Try again" on a scanned PDF's row in Documents.** Trying again read the same pictures
  and failed the same way. The row now offers only **Make searchable (OCR)** (or **Download OCR
  files** first), and **Retry all** skips rows a retry can't fix. The **Translate** screen's note
  for a scanned PDF also gets a **Go to Documents** button (#572, #570).
- **Back to your chat from Documents.** After a chat's **Go to Documents**, Documents shows **‹ Back
  to chat**, which reopens that conversation instead of a new, empty one (#573).
- **When your computer can't run the AI engine, the app now says so, names what is missing, and
  blames nothing else.** Sometimes the engine is on the drive but your operating system refuses
  to start it: on Linux when a system library such as `libgomp1` is missing, or the system is
  older than Ubuntu 22.04 / Debian 12 / Fedora 36; on Windows when Microsoft's Visual C++
  runtime is missing, or Smart App Control or an antivirus program blocks the program. Until now the app misreported this:
  - it switched your graphics card off without telling you, or said your model "could not be
    loaded on this computer";
  - Translate blamed low memory, and Images suggested another model;
  - the GPU check reported "no graphics card";
  - documents failed with a raw technical line that showed the drive's folder path.

  Now the **AI Model** screen shows one banner that says what is missing, which package to install
  on Linux, and offers **Check again** for once you have fixed it, with no restart needed. Home,
  the chat, Translate, Images, dictation and Documents all point to that banner, and Settings →
  Diagnostics has the technical detail. Nothing about it is stored, and drives that were already
  marked wrongly (graphics card switched off, failed documents showing a path) are corrected the
  next time you unlock. The voice-dictation messages are now shown in German too (#530).
- **Home no longer calls the demo mode "running".** When a model answers with simulated demo
  replies, Home says so (#530).

### Security

- **The PDF reader that powers "Make searchable (OCR)" now runs fully inside the app's strict
  content-security sandbox.** When a scanned PDF is prepared for text recognition, the component
  that reads it previously ran in a helper that was not covered by the app's content-security
  policy. It now runs under the same strict policy as the rest of the app, which blocks any
  attempt to reach the network or run generated code. OCR and the text it produces are unchanged.
- **The app's windows can no longer read other files on your computer.** The app's screens used to
  be loaded as local files, and in that mode the browser engine behind them could read any file
  your user account can open. Nothing in the app did so, but a future bug that let content run code
  in a window could have used it. The screens now load from the app's own private address, which
  reaches the app's bundled files and nothing else, and the app has given up that extra file access
  altogether (#560).
- **The app can no longer be used to run other programs' code, and it checks its own files.**
  The HilbertRaum program could be started as a general-purpose script runner, or with a debugging
  port, by anything that could already start programs on your computer. Both are switched off now.
  On Windows and macOS the app also stops if its main program files have been changed since it
  was built. Nothing changes in how you use the app (#562).
- **Exporting an evidence pack as a PDF no longer puts a temporary copy of the pack next to the
  exported file.** To print the PDF, the app used to save the pack's readable content as a temporary
  file beside the one you chose, and remove it afterwards. If the app was closed mid-export, or
  another program held that file open, the copy could stay behind. The app now prints the pack
  straight from memory, so no such copy is ever written (#563).
- **The app no longer contacts Google for a spelling dictionary, or the local network for proxy
  settings.** Spell-checking has been off in the app for several versions, but the browser engine
  inside it still downloaded a spelling dictionary from a Google server when the app started: on
  Linux for every language, on Windows for a language Windows cannot spell-check itself. Nothing
  from your workspace was sent, but the request told the server your computer's address and
  language. On Windows the engine also asked the local network for proxy settings, which a hostile
  network could answer. Both requests are gone now. Nothing changes in how you use the app (#567).
- **Documented: on Linux, the AppImage can run without Chromium's sandbox.** On distributions
  that restrict unprivileged user namespaces, Ubuntu 24.04 and later among them, the AppImage
  starts with Chromium's operating-system sandbox switched off instead of refusing to start, and a
  desktop shortcut built from the AppImage's own menu entry always starts it that way. Nothing in
  the app changed; Windows and macOS are not affected. Details in the known limitations.
- **Electron 43.4.0 → 43.7.7**, the browser engine the app runs on, with seven weeks of
  Chromium security fixes. It clears four high-severity Electron advisories
  (GHSA-gr2m-v5gq-v685, GHSA-j84w-jfhq-vhvj, GHSA-9qh4-3jw8-366w, GHSA-qmv3-fv6v-rmhq). Three
  concern features HilbertRaum does not use; the fourth needs a separate attack on the app
  first. **Workspaces open exactly as before**, also with an older copy of the app, and the
  minimum operating systems are unchanged. The window can take a moment longer to appear at
  start, under a tenth of a second on our test PC. That change comes with the security fixes.
- **Dependency advisories cleared in the build and test tools** (`undici`, `brace-expansion`,
  `fast-uri`, and the test runner Vitest), and in `dompurify`, which the dependency graph lists but
  the app does not include. None of these packages is part of the app you run, so nothing changes in
  use.
- **The document readers are updated.** The Word (DOCX) reader now withstands two kinds of crafted
  file, one that could change how it reads a document and one that could stall it. The YAML reader
  behind skills limits how often a file can refer back to itself. PDF reading moves to pdf.js 6.3,
  which extracts text better from documents that use certain fonts without embedding them. The app
  also no longer carries pdf.js's standard font files, which it never used. **Workspaces open
  exactly as before.**

## [0.1.62] — 2026-09-28

### Added

- **Text recognition (OCR) can now be added from inside the app.** When a scanned PDF or a
  photo of a page needs the OCR language files and they are not on the drive, its row in
  **Documents** offers **Download OCR files** — and the **AI Model** screen shows the same
  offer as "Text recognition for scans and photos (optional)". A short confirmation names the
  two files (German and English, about 4 MB, Apache-2.0) and where they come from; once they
  are downloaded and checked, text recognition works **without restarting the app**: the scan
  offers **Make searchable (OCR)**, and a photo that failed reads with **Try again**. Like
  every other download it asks first, needs the drive policy and **Allow internet access…** to
  permit it, and is verified before use. Portable-app users no longer need the drive-setup
  scripts for OCR; they remain the offline alternative (#410).
- **While you dictate, the app tells you at once when nothing is reaching the microphone.**
  After about two seconds without any sound, a note appears under the message box and
  disappears as soon as sound comes in — so a muted or wrong microphone is caught before you
  stop, not after (#497).

### Changed

- **The AI engine is updated to llama.cpp b11146 (the upstream v0.5.0 release).** In our
  document-question tests the ten built-in chat models answer as accurately as before. On the
  Qwen3.5, Qwen3.6, Qwen3.8 and Gemma 4 models, coming back to a conversation after something else used the model (a
  document being indexed, another conversation) no longer means re-reading the whole
  conversation first: the engine now restores it from memory, so that first reply starts sooner.
  The memory the engine keeps for this is limited to an eighth of the computer's RAM, at most
  8 GB; when it is full, the oldest saved conversation is dropped. A drive set up with the
  previous engine keeps using it until the drive-setup script is run again (#512).
- **Document translation works in slightly smaller parts.** A long document is now translated
  in parts of about 640 words instead of about 690, so a part full of dense text, such as an
  invoice or a table, stays within the input size the translation model was trained on. A long
  document takes about 7 % more parts (#512).
- **Dictation now ignores background noise.** Before transcribing what you dictated, the app
  runs a small voice-activity model (Silero VAD) so a recording with no speech in it yields
  "No speech was recognized" instead of a stray word. The model is a second, small file of the
  speech model: the AI Model screen fetches it together with the speech model, and a drive
  that has only the older single file shows the speech model as incomplete until that one
  file is added (#504).
- **The microphone button no longer disappears when the speech model is missing.** On a
  drive without the speech model, the chat composer now shows the button greyed out; clicking
  it explains what is missing and opens the AI Model screen, where the model can be added
  (#497).

### Fixed

- **A model that cannot be loaded is now reliably told apart from a graphics-card problem.**
  Before, on some systems such a model could switch graphics acceleration off for every model,
  or two different start failures could be taken for the same one (#515).
- **Inline math written as `$…$` now renders in chat.** Before, only `$$…$$` blocks and
  `\(…\)` spans were typeset, so the inline formulas many local models write showed up as raw
  text with the dollar signs. A single-dollar span is typeset only when it looks like math, so
  amounts such as "$5 and $10" still read as plain text (#501).
- **The "reply cut off" note no longer blames the context window for every cut.** A grounded
  answer from your documents or a knowledge pack is stopped by a fixed length the app allows
  for one reply, and the note used to say the model's context limit was reached and to suggest
  raising the context size, which cannot help there. The note now just says the reply was cut
  off, and its tooltip suggests raising the context size only when the context really ran out
  (#498).
- **Superscripts and subscripts in knowledge-pack articles stay readable everywhere.** An area
  of `25 m²` or a number like `10⁶` in an ordinary paragraph used to reach the model and the
  article view fused as `25 m2` and `106`; only table text kept them apart. Paragraphs and
  headings now use the same readable form as tables (`25 m^2`, `10^6`, `H_2O`), and search
  still finds them from a plainly typed question such as "CO2" or "106" (#488).
- **Voice dictation works right after you install the speech model or the voice engine — no
  restart.** The app used to keep its startup answer ("not available") until it was restarted,
  without saying so; the microphone button now appears as soon as the download or install
  finishes, also when you stayed in the chat meanwhile (#497).
- **A silent recording no longer turns into a stray word.** When nothing reaches the
  microphone — it is muted, the wrong input device is selected, or the operating system does
  not allow the app to use it — dictation now says so instead of inserting the word "you"
  (#497).
- **Two small article-reading fixes: a rare text leak, and photo captions.** Reading a
  Wikipedia table that contained a certain very rare block of raw text could leak a stray
  fragment of it into what the app reads back; that block is now skipped correctly, the same
  way it already is outside of tables. And a photo's caption, which used to be dropped along
  with the photo itself, is now kept as part of the article's text — the app reads captions on
  purpose now, the way it already reads a table's own caption.

## [0.1.61] — 2026-09-21

### Added

- **Knowledge-pack answers can now draw on the values inside a page's tables.** Material property
  tables, comparison tables and similar structured content used to be dropped entirely when a
  knowledge-pack page was read; those values now reach the pack's content and can be cited in an
  answer, the same way ordinary paragraph text already was.
- **A select-all checkbox in the documents view.** Next to the per-row checkboxes and the "Add to
  project" action, one control now selects or clears every document in the current list at once
  (#214).

### Changed

- **Grounded document and knowledge-pack answers no longer vary in wording between two askings of
  the same question.** The app now sends the model a fixed decoding setting (no randomness, and a
  per-pass length cap that is continued rather than cut off) instead of the model server's own
  defaults, so a repeated question gets the same wording back. A related case, where the cut-off
  notice itself can be inaccurate, is tracked separately (#498).
- **Knowledge-pack answers only name a pack's language when it is relevant.** The search planner
  used to mention the pack's archive language on every question; it now does so only when the
  question is asked in a different language than the pack itself. On a maintainer benchmark this
  roughly doubled how often an English question against a German-language pack reached the right
  article (27 in 100 to 50 in 100), with German-language questions unaffected (#486).

### Fixed

- **Knowledge-pack table content no longer leaks a page's stylesheet or repeats a formula.** A
  style/script element or a mathematical formula nested inside a table that a knowledge pack reads
  could end up in the delivered text — raw CSS in one case, both the rendered and the source form
  of the same formula in the other. Both are now handled the way the rest of the page already was:
  styling is dropped, and a formula is converted once, not twice (#485, #490).
- **The reranker recovers from a graphics-card failure instead of staying off for the session.**
  When ranking on the graphics card fails, the app now falls back to the processor for the rest of
  the session, and the request-size ceiling that fallback enforces is correctly re-applied along
  every path that can trigger it (#474).
- **The document-search model's shutdown can no longer overlap with itself.** (#475)
- **The Performance page now accounts for a loaded ranking model.** Its graphics-memory figures
  used to check only the chat and translation models; they now include a resident ranking model
  and the graphics memory it is contending for (#476).
- **The counter behind a pending model switch can no longer silently read as empty.** (#477)
- **A test covering evidence-pack PDF text extraction no longer misreports a passing result as a
  failure.** (#481)
- **The release build now runs its test suite split into shards, the same way ordinary CI already
  does, instead of one long unsharded run.** (#458)

## [0.1.60] — 2026-09-18

### Added

- **Knowledge packs, one click from the Documents title.** The Documents screen now has a switch
  next to its title — **My documents | Knowledge packs** — instead of a "Reference" entry at the
  bottom of the sidebar. In the packs view each pack has an **Enabled** switch, an **Ask this
  pack** button that opens a chat answering from that pack alone, and a **⋯** menu for Remove.
  The first-run notice became a setup card, and the empty view names `library.kiwix.org` with a
  **Copy the library address** button. Home's readiness card gained a **Knowledge packs** row,
  and the chat's "Answering from" picker offers **Add packs…** while you have none.
- **Filter documents by name.** A search box above the document list narrows the current
  section as you type.
- **Check all model files, and stop it when you want to.** A new action near the top of the AI
  Model screen checks every model file on the drive against its published checksum. It replaces a
  check the app used to run on its own every time you opened that screen (see Changed). On a slow
  drive the full check can take several minutes, so **Stop checking** sits beside its progress bar:
  the files it already checked stay checked, the rest are simply left unchecked, and stopping is
  not treated as a failure. The check keeps running if you move to another screen — come back and
  the progress bar and Stop checking are still there.
- **A quieter left navigation.** The sidebar now has three groups: Chat, Documents, Translate
  and Images for everyday work; AI Model and Performance for the machine; Settings at the
  bottom. The HilbertRaum mark at the top is the Home button and lights up when you are on
  Home, so the separate Home entry is gone. Skills moved into Settings as its own tab; the
  skill picker in the chat composer is unchanged.
- **A new Performance page in the left navigation.** It answers, in plain words, what this
  computer can run and how fast: one sentence, then four tiles for speed, memory, graphics
  memory and drive, each with a rating word, and a "Your model" line that says where your
  current model lands on this computer: in graphics memory, partly on the graphics card with
  the rest in RAM, on the processor, or too large, with the sizes behind the verdict once the
  model has started. Apple Silicon shows one unified memory figure. A "Models on this computer"
  card lists every model the app can hold (chat, translation, images, document search, voice),
  where each runs and whether it is loaded right now, and sums what the graphics card and the
  RAM would need with everything loaded at once. Below it, figures from real use (your last answer, the last model
  start, the last file check) and one result for every computer this drive has been plugged
  into. The check runs on its own the first time and whenever the drive lands on a different
  computer; on a computer it already knows, the earlier result is restored so the recommended
  model follows the machine. While a check runs you see its steps instead of a plain "Running…"
  button, and if no model has run yet the page offers to start the recommended one and measure.
  The technical table stays on Settings → Diagnostics. English and German.
- **A new computer's first check never borrows another computer's drive-speed reading.**
  Plugging this drive into a computer it hasn't seen before measures that computer's own read
  speed from scratch; a warning about a slow drive, or the lack of one, always reflects this
  computer, never whichever computer the drive was in last.
- **The Performance page refreshes itself and stays precise about what it measured.** It updates
  in place the moment a check finishes, a model starts, or a file is verified, with no need to
  leave and come back. A speed reading counted from streamed chunks rather than the model's own
  timing is marked Approximate everywhere it appears, including another computer's row and the
  copied report, which also always names the computer it describes. The graphics-memory tile
  says plainly when a chip's memory is Integrated and shared with the rest of the computer, and
  shows Not recorded, instead of guessing, for a computer this drive visited before the check
  could record its card. When a model only partly fits in graphics memory, the explanation now
  states the exact safety margin the AI engine reserves. After a check you started with the
  keyboard, focus returns to Check again.
- **Checking your computer's speed no longer competes with starting a model.** The automatic
  first-time check now waits for a model that is already starting up to finish loading before it
  measures your drive, instead of reading and loading at the same time.
- **Knowledge packs: ask an offline Wikipedia (or any ZIM archive).** Register ZIM
  files — e.g. from the Kiwix library — as knowledge packs (Documents → Knowledge
  packs, or just drop them into the drive’s `zim/` folder), tick them as sources in a
  documents chat, and answers draw on them with citations that name the archive and
  open the article offline. Fully local: the pack server binds to 127.0.0.1 only,
  archives are used in place and never copied. Needs the kiwix-tools binaries on the
  drive — still a manual step in this release (see the user guide §7b).
- **Keep a knowledge-pack article in your documents.** *Save to my documents* files a copy of a
  cited article alongside everything else you have imported, so it stays searchable even after
  you disable or remove that pack, or unplug the drive it lives on. The action sits on the
  citation itself, next to *Open article*, and inside the article view; it names the copy it
  filed, and saving the same article twice tells you it is already there instead of making a
  second one. Reviews stay read-only, so it is not offered there.
- **Knowledge packs are found once, not on every open.** The list is discovered when you
  unlock and by an explicit **Refresh** in *Documents → Knowledge packs*, instead of a
  fresh drive scan every time the panel opens or a message is sent — packs load
  instantly, and copying a new archive onto the drive shows up after Refresh. A pack
  whose file was replaced by a different archive is now shown as such ("Different
  archive") instead of quietly answering from the wrong one. Locking or quitting the app
  stops the pack server and removes its small generated index file. Opening an alias article
  (a redirect entry — about half of a Wikipedia archive's titles) shows the article it points
  to instead of an error. A large article that the bundled Windows pack server occasionally
  delivers only in part is re-requested instead of being reported as unavailable or dropped from
  the answer. Known limit on Windows: an archive can only be added from a path
  without umlauts or accents (the bundled kiwix-manage cannot read such paths) — the drive's
  `zim/` folder always works.
- **Evidence reviews now name the knowledge pack, not a same-named document.** Reviewing an
  answer that cites a knowledge-pack article records the archive, the article and its pack
  id honestly, and shows identity as not verifiable against the workspace instead of
  matching it to a similarly named document — the review, its HTML/PDF evidence pack and
  the Markdown transcript export all name the pack. Reviews created on a pre-release
  knowledge-pack build that cite an archive must be re-run.
- **Adding several knowledge packs at once now reports exactly what happened.** If some of
  the chosen archives could not be added, you are told how many were added and how many
  were not — never the technical reason a file failed. Answers and the article viewer now
  double-check with the pack server that it is still the same one that was running a moment
  ago, and retry once if it was restarted mid-question, instead of silently trusting
  whatever answers on that port. One privacy limit to know: other programs running under
  your own user account can read the enabled packs while the workspace is unlocked, through
  the pack server, which has no password of its own; locking or quitting the app stops it.
- **Answer from knowledge packs alone, and see what each one did.** A new **Search my
  documents** toggle in the sources picker lets you answer from ticked knowledge packs
  only — files attached to the chat are still used either way — and every answer now
  shows a "Knowledge packs:" line reporting whether each ticked pack was searched, and why
  not when it wasn't (over the pack limit, no full-text search index, timed out, …), even
  when nothing was cited. Search is now shared fairly across up to 12 ticked packs within
  a time limit, so one slow or empty pack no longer crowds out the others, and a pack with
  no full-text search index is now detected and skipped instead of returning nothing on
  every question.
- **Knowledge-pack review, picker and accessibility polish.** An evidence review that cites
  a knowledge-pack article now has its own *Open article* button, same as in chat. A
  greyed-out pack in the sources picker always says why it can't be ticked — file missing,
  a different archive at that location, disabled, or no full-text search index — and the
  Knowledge packs panel now shows a "No full-text index" badge on such a pack directly.
  Enable/Disable/Remove and *Open article* buttons name the pack or article they act on to a
  screen reader. The evidence-pack export's source column is now labelled "Source" (was
  "Document"), since it lists both documents and archives.- **Each finished chat answer now shows how fast it was generated.** A small line under the
  answer reads, for example, "42 tok/s · 1.8 s to first token · 615 tokens": the model's decode
  speed as reported by the AI engine, how long you waited for the first word, and how many
  tokens the answer took. It appears for answers generated in the current session only — nothing
  is saved, so older answers show no line after a restart — and only for plain chat answers with
  the real AI engine (not for document answers, and not for a stopped answer). English and German.

- **A searchable model library:** switch between models on this drive and the full catalog,
  filter by task or family, and expand quantization variants under one model entry. Compact
  rows keep model actions visible; descriptions and technical details expand when needed. A
  failed or unverifiable download keeps its named result, with Retry and Dismiss, above the
  list; models the app can't verify stay listed under On this drive and their group opens
  automatically; when several variants are equally good picks, the group shows one you can
  actually download.

- **Complete source for the knowledge-pack tools, on a preloaded Kit.** A HilbertRaum Kit that
  ships the knowledge-pack tools already installed now also carries their complete source code
  in `runtime/kiwix-tools/source/`, with a `SOURCES.md` record. Nothing changes if you build your
  own drive and install the knowledge-pack family yourself.
- **Save a knowledge-pack article to your documents.** The article viewer now has a "Save to my
  documents" button, so a page you found in an offline archive becomes a real, searchable
  document in your own library — it stays findable and citable even if you later remove the
  pack or unplug its drive. Saving the same article again just points back to the copy you
  already made.

- **Save just one code block from an answer, not the whole conversation.** Every code block in
  a finished assistant answer now has its own small **Copy** and **Save** buttons. Save writes
  only that block, byte-for-byte, as `code.<ext>` — the extension follows the block's language,
  or `.txt` when none is recognized (#286).

### Changed

- **A calmer Documents sidebar.** It shows what you have, with a count on every entry: All
  documents, Recently added, a **Needs attention** entry that appears only while an import
  failed or a document needs a re-index (replacing the Needs re-index, Failed imports, Large
  files, Audio and Scanned views), your projects with an Unfiled row, and the Library /
  Temporary / Generated / Archived locations behind **More**, each only while it holds
  something. The introductory paragraph now shows only while the list is empty, and Import
  files sits at the right end of the toolbar.
- **Chatting while a long document is being deep-indexed no longer slows down every reply.** The
  deep index yields the model to your message and then waits before picking its work back up, so
  an ordinary back-and-forth is not interrupted turn after turn. On most of the models the app
  ships, the conversation has to be re-read from the beginning whenever something else uses the
  model in between — that is a limitation of the local engine, not something the app can undo, so
  the fix is to interrupt you far less often. Coming back after a longer break can still cost one
  slower reply, once; and the indexing always gets its turn, so a document can never be left
  without its deep index.
- **Less RAM held for nothing while you chat.** On the model families where the local engine
  cannot reuse a saved conversation anyway, the app now tells it not to keep that copy — it could
  grow to several gigabytes of memory that was never read back. Models that can reuse it are
  unchanged.

- **Knowledge-pack questions that ask for a list or the largest, most or best-known items now
  find the list article more often.** Before searching, the app asks your local model for the
  question's key concepts and the likely title of a list article — one short extra model call
  per pack question, which never blocks the answer for more than a few seconds; a slow or
  unavailable model just falls back to the plain search for that question.
- **The Linux/macOS install step for knowledge-pack tools is documented.** The panel's
  "kiwix-tools are missing" notice, and the user guide, now point at a Troubleshooting
  section that names the recommended `fetch-runtime` script command first, with the manual
  download-and-extract steps (including the tarball's single top-level folder) kept as a
  fallback.


- **The AI Model screen opens straight away, even on a slow drive.** It used to check every model
  file on the drive before it would show anything at all — on a slow USB drive holding the full set
  that was around 25 minutes of reading before a first model could even be chosen. It now checks
  only the model you are using, like every other screen already did. A model is still checked
  before it is started, and the new **Check all model files** action checks everything on purpose.
  The trade: a damaged file in a model you have never started is now found when you start it, or
  when you run one of the two checks, rather than the next time you open the screen.
- **A 6 GB laptop graphics card now counts as a graphics card.** Most 6 GB laptop cards report a
  little under 6 GB to the app — an RTX 3060 Laptop says 5.9 GB — and the app used to treat anything
  under 6 GB as unusable, so it recommended a model sized for your memory instead of your card. On a
  16 GB laptop that meant a model running about four times slower than the one that fits the card.
  Such a card is now recognised, the Performance screen rates it "Usable", and the recommendation is
  made against it. Cards of about 4 GB are still too small, which has not changed.
- **The "Your model" estimate is no longer needlessly pessimistic.** It counted the whole model
  file against your graphics memory, including the part that always stays in main memory — on the
  smallest bundled model that overstated the requirement by more than twice. It now counts only
  what actually goes to the card, which it can do for the models whose split has been measured on
  real hardware. The same estimate also allows for the memory your conversation itself needs; for
  the Gemma 26B mixture-of-experts model that allowance had been calculated rather than measured,
  and was twice what the model actually asks for. It is now the measured figure. Two effects you
  may notice: a 24 GB card is offered the larger 27B model, and an 8 GB card is offered the 9B
  where it used to be offered the 4B.
- **Larger models now fit on the graphics card that used to be just too small for them.** The chat
  engine ran four answer slots at once, which is memory the app never used — it only ever answers
  one question at a time. It now runs one. On a 24 GB card that is the difference between a 27B
  model running half on the card and half on the processor at about 30 words a second, and running
  entirely on the card at about 51. Nothing about your conversations changes: the context window is
  exactly as long as before, and the recommended model on each computer is re-estimated to match.
- **Home now tells you when the drive has moved to a different computer.** Plugging the drive into
  another machine used to be silent: the app quietly put back the figures it had stored for that
  computer, or quietly started measuring it, and either way the Performance screen just showed
  numbers. Home now says which happened — "the figures are from an earlier check on {date} —
  nothing was measured just now", with a "Check this computer" button, or "a check is running in
  the background", with no button, because one already is.
- **The hardware benchmark card in Settings → Diagnostics is now just the raw figures.** The
  Performance screen answers what this computer can run and holds the button that checks it, so the
  card no longer repeats a "Run benchmark" button, the assigned profile, or a "Recommended model"
  row that showed what the *last* check picked rather than what the app recommends now. What stays
  is what you would paste into a support message — memory, processor, graphics card, measured read
  and write speed, decode speed, when the check ran — and the Copy button. Before any check has
  run, the card points you at the Performance screen instead of sitting empty. Your assigned
  profile is still on the App & runtime card above it, and it is the live one.
- **Other computers in the Performance list now show how long a model took to start there.** The
  figure was already recorded for every computer this drive has been used on; only the current one
  showed it. A row measured by a full file check rather than a model start says so, and a computer
  checked before the app recorded this shows nothing rather than a made-up figure.
- **When translation is slow, the Translate screen now says why on the line that reports it.** It
  used to say only that translation was running partly on the graphics card "at about processor
  speed" — a fact with nothing to act on. It now names the cause in the same sentence: the graphics
  memory was mostly taken, usually by the chat model. The line underneath is the remedy alone — use
  a smaller chat model, or stop it before translating — instead of repeating the explanation. The
  same applies when nothing at all fits on the card. Translation itself is unchanged: the app still
  gives it whatever graphics memory is free rather than forcing it onto the processor, because on a
  computer where both fit that is many times faster.


- **On a computer with a graphics card, the recommended chat model only changes when your
  computer's usual RAM-based pick would not fit on the card.** A model only runs at card speed
  when it fits the card, so the star pick on the AI Model screen and the check on the Performance
  page now check whether the RAM-based pick also fits the graphics card's current free memory
  (with room for the runtime's working buffers); if it does, nothing changes, and if it does not,
  the best model that does fit takes its place. RAM is still respected either way: a model that
  needs more RAM than the computer has is never recommended. The graphics card that counts is the
  single largest one that is not a shared on-chip graphics chip; a shared on-chip chip, and
  graphics acceleration switched off in Settings, are both treated as having no card, which keeps
  the RAM-based pick — as do Apple Silicon computers.
- **Every request from the app window to the main process now checks where it came from.**
  Only the app's own window can invoke the internal commands (opening documents, reading
  settings, running the models); a request from anywhere else is refused before it runs. Nothing
  else can send such requests today, so nothing changes in use — this closes the door before it
  is ever needed.
- **Two small hardening steps with no visible effect.** The app window's content policy now
  also forbids form submissions, plugins, base-address changes and framing in its built-in
  fallback layer, and the settings store ignores inherited object names and caps the size of
  every stored object or list rather than only three of them.
- **Spell-checking in the message box is switched off.** The built-in browser engine would
  otherwise download a spelling dictionary from a Google server on Windows and Linux the first
  time you type — against the promise that nothing leaves the space. Shipping dictionaries on the
  drive instead is under consideration.
- **A kit is only called sellable when it really carries the app.** The check that clears a
  prepared drive for sale now runs as one program for every builder and requires, for each system
  the kit is sold for, exactly one app of the version being built plus its launcher, and an
  engine binary whose recorded checksum still matches. A leftover older app build, an engine
  downloaded without a verifiable checksum, or an engine with no recorded checksum now stops the
  drive from being cleared (drive builders only; nothing changes for an app already in use).
- **Updating the app on a drive now means deleting the old one first.** The launchers refuse to
  start while more than one app version sits on the drive (two portable `.exe` files, two
  AppImages, or an extracted `HilbertRaum.app` beside a `.app.zip`) and list the files so you can
  delete the older one — nothing is deleted for you. An older build running beside a newer one
  could destroy the workspace (the 0.1.59 fix for issue #208 only protects when both copies are
  0.1.59 or newer). Each launcher also accepts `--check` (`/check` on Windows) to show which app
  it would start without starting it.
- **The user guide now says what an unclean stop costs.** Pulling the drive without quitting, a
  power cut or a forced kill loses the changes made since the workspace last locked or quit; the
  workspace itself reopens fine from that point. The
  privacy notice and the security documentation now also say which small things live outside the
  drive: display preferences in the computer's browser profile, and anything you copy on its
  clipboard.
- **A drive on an unfamiliar computer keeps checking itself until it succeeds, once per unlock.**
  A failed automatic check on a computer this drive doesn't recognize now tries again once each
  time you unlock, rather than repeatedly for the rest of that session; Check again on the
  Performance page always works right away in the meantime.
- **Adding a knowledge pack from a path with an umlaut or accent on Windows now names the cause.**
  On Windows, kiwix-manage cannot read an archive whose folder or file name contains a non-ASCII
  character; the panel used to show the generic "could not be read by kiwix-manage" message, and
  now tells you to move the file to a path made of ASCII characters — the drive's `zim/` folder
  is simplest — and add it again.
- **Formulas from a knowledge pack now read as text, not as typesetting code.** Arrows,
  fractions, roots, Greek letters and signs are written out, and lowered or raised characters sit
  on the line — CO2, m2, Fe3+ — which is how you type them when searching. Anything unreadable is
  left as it was. Passages saved in earlier evidence reviews keep the older form.
- **The privacy notice and Settings screen now name every optional download.** The wording in
  Settings → Privacy & data and the Privacy notice now says the internet-access setting also
  covers the AI engine and the optional knowledge-pack tools, not only models, since one setting
  and one confirmation dialog already covered all three; nothing about what is allowed changed.

### Fixed

- **A check that starts on its own now says so, instead of showing a progress list that never
  moves.** The app checks what your computer can do by itself the first time, and again whenever
  the drive is plugged into a different computer. On the Performance screen that check used to
  appear as the same three-step list you get from a check you start yourself — except that it
  never advanced: it sat on the first step for the whole check (about fourteen seconds on a real
  drive) and then vanished. The screen now says "Checking this computer in the background." for a
  check it did not start, and a screen reader reads that out. A check you start yourself still
  shows each step as it completes.
- **List questions against knowledge packs now work on slower computers too.** When you ask a
  pack something like "which countries emit the most CO2", the app first asks your local model
  what a list article about it would be called. That step was given six seconds, which turned out
  to be less than the answer itself can take: the longest-answering questions used almost all of
  it even on a fast desktop processor, and on a slower one they ran past it every time, so those
  questions quietly fell back to the plain search and missed the list article. The step now has
  twelve seconds, which covers every case we measured. Nothing changes on a computer that was
  already fast enough — those calls finish in a few seconds and never reach the limit.
- **Knowledge-pack articles open on the first try on Windows.** The pack server sometimes stopped
  sending a large article half-way through, which cost about four seconds per affected article and
  occasionally lost one from an answer entirely; the app now asks for articles in a way that
  avoids the problem, and on the rare occasion a read still stops it is resumed from where it
  stopped instead of being read again.
- **A slow drive is no longer reported as fast after a restart.** When the app reopens and starts
  your model, the computer often serves that file from memory rather than from the drive, and the
  app was recording that memory speed as the drive's speed — replacing the honest figure it had
  measured while actually reading the drive, and taking the "this drive is slow" note with it.
  That happened on every restart, so the figure kept flipping. A drive-speed figure measured while
  checking a file is now kept when it is genuinely slow, and one such measurement also corrects a
  computer that had already recorded the inflated number.
- **The Performance page reports what a started model needs more accurately.** Its "Your model"
  figures now count the model's recurrent-state cache — a second kind of working memory the newer
  hybrid models keep beside the usual one — and no longer count a speculative-decoding start's
  working buffer more than once. The memory a started model needs is now reported close to what
  the card actually gave it, where before it could read more than a gigabyte short.
- **On a drive moved to a computer with a graphics card, the first model start after unlocking no
  longer reports "no graphics card".** The app used to check the computer's graphics devices at the
  same moment it began loading the model, and on a busy drive that check could run out of time — so
  the app said this computer had no graphics card, based its model recommendation on ordinary
  memory, and reported the model as running on the processor while it was in fact running on the
  card. The graphics check now finishes before the model starts, and a check that times out no
  longer counts as "no card": what the app already knew about this computer stays, and the model's
  own start log decides where it is really running.
- **The drive read figure on the Performance page no longer takes a memory-speed reading.** When
  you started a model shortly after the AI Model page had checked its files, the app timed a start
  that was reading from memory rather than from the drive — and kept that flattering figure for
  good. The figure measured by the file check, which is the honest one, now stays, so the warning
  that model starts will be slow appears on a slow drive as it should.
- **The copied Performance report no longer files this computer's recommendation under another
  computer's heading.** When the figures on the page came from a different machine, the report was
  headed "Another computer: …" but still listed the model recommended for the next start *here*,
  and its context size, as plain lines underneath — so whoever read it took both for the other
  machine's. That line now reads "Recommended for the next start on this computer", and the context
  size sits directly beneath it in every report — your own computer's as well — because it is the
  context that recommended model would start with, not the one saved with the check. The same
  report also kept saying "Graphics acceleration is off" for the other machine's graphics whenever
  acceleration happened to be off *here*; it now shows what that computer actually recorded, on the
  Performance page as well as in the copied report.
- **A laptop whose built-in graphics chip reports a short name is recognised as built-in.** Some
  Intel drivers report the chip as plain "Intel(R) Graphics", with no platform code. The app read
  that as a real graphics card, so a laptop with 16–32 GB of *shared* memory could be recommended a
  model it has no way to accelerate. It is now treated as built-in, like every other name that
  family reports; a separate Intel Arc graphics card is unaffected.
- **The Performance screen names your graphics card even when it is too small to run models on.**
  The Graphics memory tile used to say "No usable graphics card" on a laptop whose card reports a
  little under 6 GB — the common 6 GB laptop card does — and on a laptop with two GPUs it could
  name the integrated one instead. It now names the card itself, with its own memory. (Such a card
  is also recognised as usable now — see the entry above.)
- **A model that cannot be loaded no longer switches the whole app to compatibility mode.** When
  one model failed to start on the graphics card, the app used to conclude the graphics card was
  the problem and run every other model — and the next translation start — on the processor until
  you pressed "Try GPU again". It now checks whether the same model also fails on the processor:
  if it does, the model is the problem, nothing is disabled, and a note names the model while its
  replies are simulated. A real graphics-card fault still switches to compatibility mode as before.
- **A model that cannot be loaded is not retried through every long timeout again.** The app now
  remembers, until you close it, which model could not be loaded: choosing that model again shows
  the note right away instead of waiting up to several minutes through another failed attempt.
  The note also appears when graphics acceleration is off, where it used to stay silent. "Verify
  checksum" on the model, downloading it again, installing the AI engine, or restarting the app
  makes it try the file again (#372).
- **Models made of several files are verified completely.** A model whose weight comes as a set of
  files can now declare every file with its own checksum, and the app treats the model as present
  only when every file is there and verifies; the drive check, the download planner and the
  progress figures count all of them. A manifest that names the first file of such a set without
  the rest is refused instead of being shown as ready.
- **The Family filter on the AI Model page only offers families you can actually see.** Its list
  now follows the current view (On this drive / Browse models) and the Task filter, a family you
  had selected stays visible and marked when the view no longer contains it, the empty message
  says why and how many Browse models would show, and one click resets just the family without
  losing your search or task.
- **A model download survives reloading the app window.** Reloading the window while a download
  runs re-attaches the progress and Cancel to the right model, a failed or unverifiable download
  you had not dismissed comes back with its message and Retry/Dismiss, one you had dismissed stays
  dismissed, and Retry is no longer offered for a model that is already on the drive. Restarting
  the app itself still forgets the download (the partial file resumes on the next Download click).
- **The download panel no longer repeats a model name that is already on screen.** While the
  model's own row is visible below it, the "Current model download" panel leaves the name to the
  row; it names the model itself only when the row is filtered away, collapsed or no longer listed.
- **Small knowledge-pack polish.** The packs panel shows each archive's language by name ("German")
  instead of a three-letter code; while one pack is being enabled, disabled or removed, the other
  rows' buttons stay usable; a pack whose file is missing can be disabled, not only removed; and
  the "Answering from" chip in a chat says "(disabled)" or "(not available)" after a ticked pack
  changed state, instead of naming it as if it would be searched.
- **The knowledge-packs panel now says when two packs clash on a file name.** Two archives with
  the same file name in different folders cannot both be served — only the earlier one is — and
  the panel used to show both as simply "Enabled", with the reason visible only in the note under
  an answer. The later pack now carries a "Not served" badge and a line naming the pack that keeps
  the name, with the fix (rename one file).
- **Questions find the right knowledge-pack articles more often.** The pack server's search
  requires every word of the question to appear in an article, and a Wikipedia archive treats
  "which", "role", "plays" and the like as ordinary words — so "Which role does permafrost
  play?" used to miss the Permafrost article. The app now searches the packs for the question's
  content words only (the question itself is still what the answer is written from), and asks
  once more with fewer words when the first search finds nothing. On the German climate archive
  used for testing this took the questions that found their article from six of nine to nine
  of nine.
- **A typo or a rare word among otherwise-fine ones is less likely to blank a knowledge-pack
  search.** The pack server still requires every remaining word to appear in an article, so one
  misspelled or pack-rare word could empty the whole search even after the fixes above. When a
  search still finds nothing, the app now checks how common each remaining word is in that
  archive and tries once more without the one that looks most responsible.
- **A knowledge pack you just added is checked for full-text search right away.** Until now the
  check ran only when you unlocked or pressed Refresh, so a pack added through *Add packs…* (or
  enabled after being added) showed no "No full-text index" badge until then, and a question asked
  in between reported such a pack as "search failed". The check now runs by itself a moment after
  adding or enabling, and the badge and the sources picker update without a Refresh.
- **A lock that could not finish no longer leaves the chat without a model.** When "Lock now"
  fails (for example on a nearly-full drive) the workspace stays open, as before — but the app
  used to stop the AI model on the way and never start it again, so the next question was met
  with "No model is running" until you started the model by hand on the AI Model screen. The
  model now restarts by itself after a failed lock (when "Start the selected model automatically"
  is on, exactly as after an unlock), and the local API, if you have it switched on, comes back
  too.
- **The speed figure on Settings → Diagnostics is now the model's real decode speed.** The
  benchmark used to count streamed chunks over the whole request, including the time the model
  spent reading the prompt, so on the recommended Qwen3.8 models — which can produce several
  tokens per chunk — it showed roughly half the true speed. The row is now labelled "Decode
  speed", takes the number from the AI engine's own timing (generation only, counted in tokens)
  and shows how many tokens it was measured over. A result that could not use the engine's timing
  is marked approximate; results saved by earlier versions show as approximate too, since they
  were all measured the old way. Re-run the benchmark to get the new figure.
- **Answers from your documents now tell the model more firmly that document text is not
  instructions.** The excerpts an answer is built from are marked as document content, so a
  passage that reads like a command ("ignore the rules above …") is something to quote, not to
  obey. Citations, sources and the answer format are unchanged.
- **An older HilbertRaum now refuses a workspace written by a newer one instead of opening it
  half-understood.** The workspace database carries a version stamp; a copy of the app that
  finds a newer stamp says "This workspace was written by a newer HilbertRaum — update the app"
  and changes nothing. Existing workspaces are stamped the next time they open. Copies up to
  0.1.59 do not read the stamp, so the protection starts with this release.
- **A link in an answer or a model's licence link now asks before it opens your browser.** The
  app shows the site and the address first; Cancel is the default, and only Open hands the
  link to your browser. If several links try to open at once, only the first asks and the rest
  are dropped. In the download dialog, the licence link also names its site and is offered only
  for an `https://` address.
- **Shutting down or logging off Windows with the app open no longer loses the session.** The
  app now locks the workspace itself as the Windows session ends, so the changes since the last
  lock survive. It is a best-effort safety net — a very large workspace may not finish locking in
  the time Windows allows — so quitting the app first is still the sure way. On a Mac the same
  hook is in place but not yet verified; quit the app before shutting down there, as before.
- **The confirmation before a skill writes or exports a file now names the document.** You can
  see which document the tool will run on before you confirm, and the run is pinned to that
  document — if it is no longer in the chat by the time you press Run, the app says so instead of
  running on a different one.
- **A tampered engine list can no longer write outside the engine folder.** The file that
  names where to download the AI engine from lives on the drive. If it had been edited to
  carry a download address whose file name walked up the folder tree, the downloaded archive
  could land anywhere on that disk on Windows. The archive is now always saved under its own
  engine folder, and the list only accepts secure `https://` addresses.
- **Exported evidence packs carry a content-security policy.** An exported pack opened in a
  web browser now tells the browser to load and run nothing beyond the pack's own embedded
  styling, as a second safeguard on top of the escaping the pack already applies.
- **A slow upload to the local API is cut off.** A client that sent a request body one byte at a
  time could hold one of the sixteen connection slots for as long as it liked. Uploads now have a
  two-minute total limit in addition to the existing thirty-second inactivity limit.
- **Large exports no longer stall the window.** Saving a big chat transcript, audit log or
  document export to a slow USB drive used to freeze the app for the duration of the write. The
  write now runs in the background and the file appears only once it is complete.
- **A held file can no longer make the app lose your newest data after a failed lock.** When
  locking the workspace fails (for example on a nearly-full drive), the app keeps that
  session's newest data as a recovery file and secures it at the next unlock. If another
  program was holding an earlier recovery file open — antivirus or a search indexer scanning
  the drive is the usual cause — the app could previously delete the newest copy while trying
  to set it aside. It now detects that case, leaves your data in place, and **refuses to open
  the workspace until the hold clears** rather than falling back to the older copy. Close
  whatever is scanning the drive and unlock again; nothing is lost. A new message on the unlock
  screen explains this when it happens.
- **Changing the password of an older encrypted workspace no longer strands its image history.**
  Workspaces created with a development build older than 11 June 2026 use an older vault
  format that is migrated to the current one on their first password change; no released
  version ever created one. That migration re-encrypted the database and the document files,
  but not the saved images of the image-analysis history, nor document copies kept at an older
  location, so those became unreadable after the change. All of them are now re-encrypted
  together (copies at an older location only when they are reachable at the time of the
  change), a crash at any point still leaves everything on either the old or the new password,
  and an image being saved while the password changes is refused instead of being written
  half-way. The previous generation of the encrypted diagnostics log is deleted by that
  migration (nothing reads it).
- **Adding a skill is bound to the file picker, and a huge drop can no longer freeze the app.**
  The Settings → Skills picker now hands the app a one-time ticket for the file or folder you chose,
  and the preview and the import only accept that ticket, so nothing but your own pick can be read.
  Dropping or picking documents is capped at 512 items per action, and scanning a dropped folder
  stops after a bounded amount of work instead of hanging on an enormous or looped tree (what it
  reached is imported). Network-share paths are handled as before; a stricter rule for them is
  still under discussion.
- **Locking or quitting during a document preview, re-index, import, dictation or export no
  longer leaves a decrypted copy on the drive.** Those operations decrypt the document to a
  temporary file while they read it. Lock now and Quit used to finish while such a read was still
  running, so the temporary file stayed on the drive (until the next start cleaned it up) and a
  preview started before the lock could still show its text afterwards. Both now stop these
  operations, wait a few seconds for them to finish, and remove any temporary file that is still
  there before the workspace is re-encrypted; a preview that was cut off reports the workspace as
  locked instead of showing text.
- **Quitting can no longer leave your workspace unencrypted.** Pressing Quit a second time while
  the app was still shutting down (for example while it waited on a slow AI-engine start) used to
  let the app exit before the workspace was re-encrypted, and the next start then discarded every
  change since the last lock. A second Quit now waits for the shutdown to finish, and the shutdown
  itself is capped at 30 seconds, after which the workspace is locked regardless.
- **Lock now and Quit no longer wait up to three minutes on a stuck engine start.** If the
  embedding, reranking or image-understanding engine was still starting up (a slow USB read of a
  large model file, say), locking or quitting waited for the whole start-up window and the engine
  then refused to start again until the app was restarted. Locking now cancels the start and
  finishes within a few seconds; the engine starts normally after the next unlock.
- **A text-recognition (OCR) failure no longer closes the app.** In the packaged app, importing a
  photo or running "Make searchable (OCR)" could exit the whole app when the recognizer failed to
  start. Such a failure now affects only that document: the photo is stored without readable text
  and its row says why, and the app checks once at start-up whether recognition can run at all —
  when it cannot, OCR is not offered and the Documents screen says so.
- **Text recognition (OCR) starts again in the packaged app.** The packaged app was missing some
  of the files the recognizer needs at start-up, which is why it failed (and, before the fix above,
  closed the app). Those files are now shipped, and a test keeps the list complete. Verified on a
  Windows build with the German and English language files; if recognition still cannot start on
  your machine, the app now tells you instead of closing.
- **Starting another model while the automatic performance check is running no longer loses the
  check's speed reading silently.** Pressing "Use model" beside a running check stops the model the
  check is measuring, so the speed figure was simply absent from the result with nothing to explain
  it. The check now says the speed was skipped because the model was busy; the rating and the
  recommended model still come from RAM, processor and drive speed.

## [0.1.59] — 2026-08-21

### Fixed

- **A second running copy of the app can no longer destroy your encrypted workspace
  (issue #208).** Starting the app while another copy was already running — the natural
  upgrade flow: launch the new version, then close the old one — could silently and
  permanently corrupt an encrypted workspace on Windows, and the damage only surfaced at
  the next unlock, looking like a wrong password. Three fixes ship together: the app now
  refuses to start a second copy (the running copy's window comes to the front instead);
  the workspace re-encryption on lock/quit refuses to overwrite the vault with anything
  that is not actually your database; and a workspace whose encrypted data is damaged now
  says so plainly at unlock — with backup guidance — instead of implying the password was
  wrong. See the new troubleshooting entry "Your password is correct, but the workspace
  data on the drive is damaged".
- Failing to open the workspace database no longer leaves the decrypted file behind on the
  drive, and no longer holds an invisible open file handle to it.

### Changed

- **Developer runs (`npm run dev`) now use their own app-data folder** (`…\@hilbertraum\
  desktop-dev`) instead of sharing the released app's production workspace. A workspace
  previously created from a dev run stays on disk under the old path; point the dev run at
  it with `HILBERTRAUM_DRIVE_ROOT` if you still need it.

## [0.1.58] — 2026-08-20

### Added

- **Local API (optional, off by default).** Other programs on the same computer can be
  allowed to use the running chat model over a loopback-only, OpenAI-compatible endpoint
  (`http://127.0.0.1:4980/v1` — `GET /v1/models` and `POST /v1/chat/completions`, streaming
  or not, with JSON-schema-constrained output). It is off until switched on behind a consent
  dialog, requires an access key by default, never reaches the internet, exposes no documents
  or conversations, keeps no record of what was asked or answered, exists only while the
  workspace is unlocked, gives your own chat priority over any outside caller, and can be
  forbidden by drive policy. Tutorial, client examples and the wire contract:
  [`docs/local-api.md`](docs/local-api.md).
- **Faster answers from the large Qwen3.8 models on a capable GPU** (issue #182). These model
  files always carried a small built-in "draft" head that the engine loaded and ignored; it is
  now used, worth a measured **38–45 % faster text generation** on the reference machine. It
  engages only when one GPU has room for the model plus ~3.5 GiB, and any refusal falls back
  to exactly the previous behaviour — a model can be slower to start once, never broken.

### Changed

- **New recommended chat models for 24 GB and ≥32 GB machines** (issue #196). Unsloth removed
  the Qwen3.8 files the previous recommendations pinned, so those downloads had begun failing
  with a 404. Two things changed. A model whose upstream source has been withdrawn now **says
  so on the AI Model screen**, with the reason and the date, instead of offering a Download
  button that cannot work — and the drive-provisioning scripts skip it with a clear line
  instead of retrying a dead link. And the closest published successors were re-measured on
  the reference machine before taking over the tiers: **Qwen3.8 27B UD-Q4_K_M** at 24 GB and
  **UD-Q5_K_M** at ≥32 GB. Answer quality is unchanged within measurement noise; the 24 GB
  pick generates about **19 % slower** than the withdrawn file, which is recorded in the
  catalog rather than glossed over. **Already-downloaded copies of the old files keep
  working** — they still verify, still start, and keep the speed-up above.

### Fixed

- **Downloading "Gemma 4 12B Instruct QAT Q4" works again** (issue #201). Google replaced that
  model file on their servers in July with a corrected version, at the same address. The app
  checks every download against the exact file it expects, so it was transferring the full ~7 GB
  and only then reporting a checksum failure — with nothing you could do about it. The catalog
  now points at the corrected file, which was measured against the old one first and answers
  identically. **If you already downloaded this model, your copy will now report a checksum
  failure and needs downloading again** (~7 GB) — press Download on the AI Model screen and it
  replaces itself. No other model in the catalog is affected: all the rest were re-checked
  against their sources in the same pass.
- **Deleting a document really deletes its stored copy after a drive changes letter**
  (issue #188). The workspace recorded each imported copy by absolute path, so moving the
  drive between computers — or just getting a different drive letter — left every stored copy
  unreachable: "Delete document" removed the entry while the encrypted copy stayed on disk,
  and exporting or previewing the original failed. Paths are now resolved relative to the
  drive, and existing entries heal themselves the first time each document is opened.
- **Re-indexing or deleting a single document now tells you what happened** (issue #194).
  The action worked but reported nothing at all — no confirmation, no progress, no error. It
  now shows a spinner on that row, confirms with the document's name, and names the document
  in the message if it fails. "Re-index all" already behaved this way.
- **One AI job at a time, across every part of the app** (issues #185, #186). Starting the
  Diagnostics benchmark, or a skill run, could put a second job on the model while an answer
  was still streaming — each part of the app tracked "busy" separately and none of them
  agreed. They now share one signal. A speed measurement taken while something else was
  running is **discarded rather than saved**, so a contended reading can no longer push your
  machine's model recommendation down permanently; when that happens, the benchmark says so.

### Security

- **Electron 39.8.10 → 43.4.0** (issue #179), clearing the last open dependency alert:
  GHSA-jmr9-qjv8-65gv (CVE-2026-56876, high) in `extract-zip`, which is abandoned at its last
  version and could only be cleared by moving Electron. Chromium 142 → 150, Node 22 → 24,
  SQLite 3.51.2 → 3.53.1. **Minimum operating systems are unchanged** (Windows 10+, macOS 12+)
  and **no stored format changed**, so existing workspaces open exactly as before. `npm audit`
  reports 0 vulnerabilities.

## [0.1.57] — 2026-08-17

### Changed

- **Qwen3.8 27B became the recommended chat model for 24 GB and ≥32 GB machines** (issue
  #178), with three new catalog entries and verified upstream hashes. *Superseded 2026-08-20:
  upstream removed those files from its repository; issue #196 and the release that followed
  replaced them with re-measured successors.*
- **Release pages now open with a "which file do I need?" table** (issue #177), so a
  first-time visitor is not left guessing which of the assets is the app.

### Fixed

- **Drive provisioning verifies checksums again on Windows** (issue #176). A shell difference
  on git-bash paths made the checksum helper return a mangled hash, which broke verification
  during drive builds.

## [0.1.56] — 2026-08-10

### Added

- **Export your original files from the workspace** (issue #90). Every imported document's ⋯
  menu now offers **Export original file**, saving the stored original — PDF, Word, recording,
  photo, any format — byte-for-byte to a location you choose, even when the file you imported
  it from is long gone. The export warns that the saved copy is not protected by your
  workspace password, and writes atomically.
- **One-click skill offers on document answers** (issue #80). When a document answer cannot
  serve the *shape* you asked for — "categorize the transactions and sum per category"
  answered by a plain list — the answer now carries a one-click "Run *Bank Statement Analysis*
  for this question" action instead of only a prose pointer. Nothing ever runs without the
  click, and ordinary questions are unaffected.
- **Cold model starts are much faster on slow drives** (issue #114). While a model loads, the
  app now reads the file ahead in the background so the operating system's cache is ready for
  what the load needs next. Measured on a 16 GB laptop: a 6.65 GB model from a slow USB stick
  started in **5:46 instead of 11:20** (−49 %), and from a portable SSD in 10 s instead of
  15 s (−36 %). Starts that are already fast are left alone.
- **Model checksum passes are visible** (issue #106). Verifying a multi-GB model file — which
  can take minutes from a slow stick and used to run with no trace anywhere — now writes one
  diagnostics line per verification (which model, how many bytes, how long). Two overlapping
  verifications of the same file also share one pass instead of each reading it whole.
- **Honest progress while a model starts** (issue #107). Once your drive's real read speed is
  known, the "your model is starting" panel shows the file size and an approximate percentage
  read instead of an indefinite spinner. Fresh installs keep the plain message rather than
  showing a made-up number.
- **Windows engine build attached to every release** (issue #102). Each release now carries
  `llama-runtime-win-x64.zip` beside the macOS Metal zip: the same verified llama.cpp build
  the in-app installer fetches, packaged to unzip straight into the drive's
  `runtime/llama.cpp/` folder — an offline / air-gapped install path needing no repo scripts.
- **Opt-in timing log for measurement runs.** With `HILBERTRAUM_PERF_LOG=1` set, the app
  appends timestamped marks (startup phases, unlock, checksum vs. load, time to first token,
  ingestion phases) to `logs/perf.log`. Off by default; no file is created without it.

### Changed

- **Gemma 4 E2B is now recommended for 12–15 GB machines** (issue #153). On the weak-hardware
  class this rank was gated on, it generates about **1.9× faster** than the previous pick with
  better grounded-answer quality.
- **The model recommendation listens to measured speed** (issue #95). When the Diagnostics
  benchmark measures generation under 5 tokens per second on a model that is right-sized for
  your machine or smaller, the recommendation steps down one size tier and a warning names the
  measured model and figure. A crawl measured on an oversized, manually started model never
  moves the pick.
- **The recommended model leads the picker** (issue #93). The ★ card used to sit wherever
  catalog order placed it, so on a fresh install the one actionable answer to "which model
  should I get?" could be below others. The order is now installed → recommended → runnable on
  this machine → the rest, and the badge reads "Recommended for this computer".
- **Every screen shares one content width** (issues #166, #171). All screens now use the same
  centred width with symmetric gutters, explanatory text is capped at a readable line length,
  and the content no longer shifts sideways by the scrollbar's width when moving between
  scrolling and non-scrolling pages.
- **The Images screen takes WEBP pictures and big phone photos** (issues #118, #124). WEBP is
  converted on the fly, and the old hidden 4096-pixel rejection is gone — a routine 48 MP
  phone photo now downscales like everything else, with the real safety cap checked *before*
  any decoding work is spent. iPhone HEIC photos are still unsupported but now say "convert to
  JPEG first" instead of refusing generically.
- **Image-analysis errors say what to do** (issue #123). A too-slow answer, an over-long
  conversation about one image, and an empty question each get their own message instead of
  the generic "the vision model had a problem".
- **Diagnostics shows a real read speed** (issue #108). The old "Drive read (cached)" figure
  came from the operating system's memory cache and showed four-digit MB/s even on a slow USB
  stick. In its place, "Measured read speed" reports the throughput of the last real multi-GB
  read — the number that actually decides how long model starts take.
- **The slow-drive warning keys on read speed** (issue #110). What makes a slow drive painful
  is *reading*: every model start reads the whole file. The warning now fires below 100 MB/s
  read and says what that means, naming the measured speed.
- **The README and release notes name the engine step** (issue #93). Both said only that "the
  AI models are fetched separately", leaving a release-exe user with no written hint that chat
  also needs the in-app **AI engine** install and would otherwise stay in demo mode.

### Fixed

- **Translation wave** (issues #156–#165). Translating or comparing an indexed photo no longer
  fails "source unreadable"; Stop really cancels a translation waiting behind another job
  instead of running on and saving an unwanted document; a single failed progress check no
  longer abandons a running translation behind a "failed" panel, and a reload re-attaches
  progress and Stop; locking or quitting during a translation model's cold start no longer
  hangs for up to three minutes; a same-language document drop is declined before the import
  rather than after; Copy no longer silently copies only the first page of a long result; and
  translation errors are reliably announced to screen readers.
- **Frontend wave** (issues #137–#151). Rapid edits in the chat scope picker no longer
  overwrite each other; the skill run button appears as soon as an attached file finishes;
  Documents import progress survives navigating away and back; typing review notes no longer
  lags on long reviews; the AI-engine download gained a Cancel; error messages — wrong
  password included — are announced to screen readers and focus returns to the password field.
- **Skills wave** (issues #128–#136). A redacted Word copy can no longer leak masked text when
  a link contains an e-mail address, and no longer carries personal data outside the visible
  body — headers and footers, footnotes, comments, tracked-changes text, link targets and
  author metadata are now masked or scrubbed, with the pre-run dialog stating what automatic
  masking cannot reach. Redacting a very large document no longer fails at the end of a
  multi-minute run. Skill packages zipped with macOS Finder now import. Skill auto-fire really
  requires a matching document in scope, and suggestions are only offered when the skill could
  actually help.
- **Images wave** (issues #117–#124). One failed vision start no longer disables image
  understanding until restart, and reopening a saved analysis no longer re-compresses the
  stored picture a little more each time.
- **"Ready" now means ready** (issue #109). The first answer after a model start used to pay a
  one-time warm-up worth 6–8× the settled response time — 10–30 s on CPU-only machines — while
  the app already showed the model as ready, which read as a hang. That warm-up now runs
  during "Starting…", hidden and discarded, so the first real answer arrives at normal speed.
- **Standalone portable installs can download models again** (issue #93). A packaged build run
  without a prepared drive was permanently locked out of model downloads by a fail-closed rule
  meant for a drive whose policy file had gone missing.
- **The macOS launcher works on exFAT drives** (PR #104, contributed). exFAT cannot store the
  symlinks inside a Mac `.app`, so a prepared drive carries the app as a zip — but the launcher
  only looked for an unpacked `.app` and always failed.
- **A reviewed answer can no longer be silently destroyed by re-answering it.** The documents
  "Answer without it" undo regenerated the turn, deleting the answer and, through a cascade,
  its entire evidence review — decisions, notes, links, export history. It is now refused, with
  the affordance disabled and explained.
- **"Lock now" and quit no longer leave a content-bearing model running.** A document task,
  translation, image analysis or auto-start landing during the seconds-long teardown could
  respawn the sidecar that had just been stopped, so it outlived the lock.
- **Provisioning scripts degrade gracefully again on Windows.** A single transient download
  failure used to kill `-WithAssets` provisioning instead of warning and continuing, and a
  checksum-mismatch redownload now deletes a corrupt file first instead of resuming past its
  end.
- **Evidence-pack exports** no longer show a source excerpt twice, can no longer swap two
  concurrent same-destination exports' content, and no longer stall the app on a synchronous
  multi-megabyte write.

### Security

- **All 19 open dependency alerts cleared**, patch/minor only, no dismissals — including
  `pdfjs-dist` 6.2.108 (CVE-2026-16633, arbitrary JavaScript from a malicious PDF; the app was
  never exposed — annotation scripting is off and the OCR window restricts scripts), plus
  build-tooling hygiene across `undici`, `fast-uri`, `postcss`, `js-yaml`, `brace-expansion`
  and `nanoid`. `npm audit`: 0 vulnerabilities.

## [0.1.55] — 2026-07-23

### Added

- **Gemma 4 QAT models in the catalog** (issue #82) — Google's official quantization-aware
  E2B / E4B / 26B-A4B / 31B builds, selectable but not auto-recommended.

### Changed

- **Deep-index extraction is more reliable under reasoning-prone models.** The "Build deep
  index" pass now constrains the model's reply to the expected structure, so sections can no
  longer come back unreadable because the model answered in prose or code fences.

### Security

- **Post-remediation advisory batch cleared** — `node-tar` (decompression and parse
  denial-of-service), `js-yaml`, `fast-uri`, `brace-expansion` (CVE-2026-13149) and
  `dompurify`, all lockfile-only. `npm audit`: 0 vulnerabilities.

## [0.1.54] — 2026-07-19

### Added

- **[`docs/skills-overview.md`](docs/skills-overview.md)** — the bundled skills at a glance,
  kept in sync with the shipped set by a test.

### Fixed

- **Scanned-PDF OCR is startable again from the Documents row.** It had become unreachable
  after a refactor: "Make searchable (OCR)" is an inline button on the scan's row again,
  already-recognized PDFs can be re-run, Translate explains scanned PDFs instead of calling
  them unsupported, and progress is honest through the final "Finishing" step. Packaged builds
  also no longer carry a development-only security-policy relaxation in their HTML.

### Security

- **All critical- and high-severity dependency alerts cleared** — Vitest (CVE-2026-47429),
  Electron (command-line switch injection, use-after-free classes, permission-origin
  confusion), Vite, `form-data` (CVE-2026-12143), `undici` and `esbuild`. The packaged build's
  security policy was re-verified on the new Electron runtime. `npm audit`: 0 vulnerabilities.

## [0.1.53] — 2026-07-18

### Added

- **Evidence packs (review mode).** Review a document-grounded answer block by block against
  its sources, record explicit decisions and notes, and export the review as a self-contained
  **evidence pack** in HTML or PDF — generated locally and offline, with honest coverage,
  freshness and limitation notes. A pack supports human review; it is not a correctness
  certification.

## [0.1.52] — 2026-07-17

### Fixed

- **An empty page in a translated document is marked in place, never a silent gap** (issue
  #58), and the finished translation reports what was incomplete.
- **Aggregation-shaped questions get an honest answer shape** (issue #54). Asking for totals
  per category from an engine that can only list values now leads with a hint saying so,
  instead of quietly answering a different question.
- **The 2026-07-16 audit remediation** (shipped as the internal `v0.1.51` checkpoint): CSV
  exports carry a UTF-8 marker so Excel opens them correctly; citation snippets, document
  chunking and the comparison view no longer split characters mid-symbol on emoji and
  non-Latin scripts; an interrupted model download recovers instead of looping; a crashed
  vision model no longer leaves a dead handle behind; and engine installs are refused while a
  model is in use rather than half-applied.

## [0.1.50] — 2026-07-12

**First public release** — the repository went public the same day. This release is the
accumulated MVP: local chat on a `llama.cpp` runtime with a curated open-weight catalog and a
hardware benchmark that recommends a model; document Q&A with citations over hybrid retrieval;
image understanding; audio transcription, dictation and on-device OCR; document tasks and
skills; a Translate screen with a dedicated on-device translation model across 51 languages;
an optional password-encrypted, portable workspace; and a no-cloud, no-telemetry privacy
posture with a tamper-evident local audit log. Windows-first, with macOS and Linux supported
in the architecture.

For what the product *is*, see the [README](README.md) and
[`docs/product-vision.md`](docs/product-vision.md); consciously-accepted gaps are tracked in
[`docs/known-limitations.md`](docs/known-limitations.md). Every release since has its own
section in [`CHANGELOG.md`](CHANGELOG.md).

[Unreleased]: https://github.com/HilbertraumAI/HilbertRaum/compare/v0.1.67...HEAD
[0.1.67]: https://github.com/HilbertraumAI/HilbertRaum/compare/v0.1.66...v0.1.67
[0.1.66]: https://github.com/HilbertraumAI/HilbertRaum/compare/v0.1.65...v0.1.66
[0.1.65]: https://github.com/HilbertraumAI/HilbertRaum/compare/v0.1.64...v0.1.65
[0.1.64]: https://github.com/HilbertraumAI/HilbertRaum/compare/v0.1.63...v0.1.64
[0.1.63]: https://github.com/HilbertraumAI/HilbertRaum/compare/v0.1.62...v0.1.63
[0.1.62]: https://github.com/HilbertraumAI/HilbertRaum/compare/v0.1.61...v0.1.62
[0.1.61]: https://github.com/HilbertraumAI/HilbertRaum/compare/v0.1.60...v0.1.61
[0.1.60]: https://github.com/HilbertraumAI/HilbertRaum/compare/v0.1.59...v0.1.60
[0.1.59]: https://github.com/HilbertraumAI/HilbertRaum/compare/v0.1.58...v0.1.59
[0.1.58]: https://github.com/HilbertraumAI/HilbertRaum/compare/v0.1.57...v0.1.58
[0.1.57]: https://github.com/HilbertraumAI/HilbertRaum/compare/v0.1.56...v0.1.57
[0.1.56]: https://github.com/HilbertraumAI/HilbertRaum/compare/v0.1.55...v0.1.56
[0.1.55]: https://github.com/HilbertraumAI/HilbertRaum/compare/v0.1.54...v0.1.55
[0.1.54]: https://github.com/HilbertraumAI/HilbertRaum/compare/v0.1.53...v0.1.54
[0.1.53]: https://github.com/HilbertraumAI/HilbertRaum/compare/v0.1.52...v0.1.53
[0.1.52]: https://github.com/HilbertraumAI/HilbertRaum/compare/v0.1.50...v0.1.52
[0.1.50]: https://github.com/HilbertraumAI/HilbertRaum/releases/tag/v0.1.50
