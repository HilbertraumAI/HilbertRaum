# HilbertRaum — Troubleshooting

Quick answers to common situations. Everything here is local, and almost every step works
offline: the few that need the internet say so (downloading an AI model, an AI engine or an update
file).

Most entries are written for a prepared drive. When HilbertRaum keeps your data on the computer
(**Settings → Privacy & data** says which), the same messages say "on this computer" instead of "on
this drive"; the steps are the same, in the folder shown there as **Data folder**.

---

## Starting the app

Open the drive and **double-click the launcher** at the top level:

- **Windows:** `Start HilbertRaum`
- **macOS:** `Start HilbertRaum.command`
- **Linux:** `start-hilbertraum.sh`. If a double-click only opens it in a text editor, see
  [the Linux section below](#linux-the-appimage-does-not-start). Where a message or this guide says
  **Start HilbertRaum** on the drive, this is the file on Linux.

You do **not** need to install anything. The launcher finds the drive automatically, wherever it is
plugged in, so the same drive works on any computer.

---

## "Windows protected your PC" / "macOS cannot open the app"

The first time you run an app from a USB drive, your computer might show a security warning. **This is
normal for any new app** and does not mean anything is wrong — it appears because the app is new to
*this* computer, not because it is unsafe.

**Windows (SmartScreen) — blue window "Windows protected your PC":**
1. Click **More info** (small link in the dialog).
2. Click **Run anyway**.

**macOS (Gatekeeper) — "cannot be opened because it is from an unidentified developer":**
1. **Right-click** (or Control-click) the launcher / app, then choose **Open**.
2. Click **Open** again in the dialog.
3. **On newer macOS (Sequoia / macOS 15 and later)** the right-click → Open bypass no longer works:
   open the app once (it will be blocked), then go to **System Settings → Privacy & Security**,
   find the "HilbertRaum was blocked" entry, and click **"Open Anyway"**.

You usually only have to do this **once** per computer. On a signed commercial drive these dialogs
should not appear at all.

> For a drive builder: signed (Windows) + signed & notarized (macOS) builds avoid these dialogs
> entirely — see the signing section of [`packaging.md`](packaging.md). The steps above are the
> fallback for an **unsigned** (DIY or GitHub-release) build.

---

## Linux: the AppImage does not start

**On a prepared drive, start the launcher.** `start-hilbertraum.sh` makes the AppImage executable
for you and points the app at the drive's workspace. An AppImage started on its own from the drive
finds the drive's workspace too (before #858 it opened a separate, empty workspace in your home
folder; the data on the drive was untouched). If double-clicking the launcher only opens it in a text
editor (Ubuntu's file manager does this), right-click it and choose **Run as a Program** (German:
**Als Anwendung ausführen**). A Terminal window opens as well: leave it open while HilbertRaum runs,
because HilbertRaum closes with it. If your file manager has no such entry, or nothing
happens, open a terminal in the drive's top folder and run `bash start-hilbertraum.sh`. The terminal
also shows any error message that a double-click hides.

**A downloaded AppImage does nothing on double-click.** A downloaded file is not executable yet,
and a double-click hides any error message. Make it executable once, then start it from a
terminal:

```bash
chmod +x HilbertRaum-<version>.AppImage
./HilbertRaum-<version>.AppImage
```

**"Error: $FUSERMOUNT_PROG not set" (exit code 127): the computer needs FUSE 3.** The AppImage
mounts itself through FUSE 3, with the `fusermount3` program (or `fusermount`). Without that program
it stops at once with this message. Install the package once:

- Ubuntu, Debian, Linux Mint: `sudo apt install fuse3`
- Fedora: `sudo dnf install fuse3`

FUSE also needs the device `/dev/fuse`; without it the AppImage cannot mount itself either (what it
prints then has not been checked). Start it without FUSE, as below.

No administrator rights on this computer, or no `/dev/fuse`? Start the app without FUSE instead, with
a temporary folder only you can write into (a folder under your home folder, made once):

```bash
mkdir -p "$HOME/.cache/hilbertraum-tmp" && chmod 700 "$HOME/.cache/hilbertraum-tmp"
TMPDIR="$HOME/.cache/hilbertraum-tmp" APPIMAGE_EXTRACT_AND_RUN=1 ./start-hilbertraum.sh            # prepared drive
TMPDIR="$HOME/.cache/hilbertraum-tmp" APPIMAGE_EXTRACT_AND_RUN=1 ./HilbertRaum-<version>.AppImage   # downloaded AppImage
```

The AppImage then unpacks itself into a folder named `appimage_extracted_…` in that temporary folder,
about 460 MB, so the first start takes longer. The folder is kept and reused at the next start of the
same version, each version gets its own, and HilbertRaum never removes them, so delete old ones yourself
when you need the space. Use a private folder like this one every time: the AppImage uses a folder of
that name that is already there without checking who made it, so in a temporary folder other people
can write into (such as `/tmp`) someone else could put one there first.

**"fopen error: Permission denied" and "Failed to extract AppImage" (exit code 127) on a start without
FUSE.** A folder of the unpacked folder's name already stands in the temporary folder and belongs to
someone else. Start the app with your own temporary folder, as shown above.

**Exit code 126 ("Permission denied") on a drive mounted `noexec`.** No AppImage can start from a
drive that the system mounted with the `noexec` option, with FUSE or without it. Mount the drive
again without `noexec` (`mount` lists each mount's options).

**HilbertRaum 0.1.66 or older: "dlopen(): error loading libfuse.so.2" / "AppImages require FUSE to
run".** The AppImages of those versions use the older FUSE 2 library, which newer distributions no
longer install by default; later versions do not need it. Update the app, or install the library
once:

- Ubuntu 24.04 and later: `sudo apt install libfuse2t64`
- Ubuntu 22.04, Debian, Linux Mint: `sudo apt install libfuse2`
- Fedora: `sudo dnf install fuse-libs`

`APPIMAGE_EXTRACT_AND_RUN=1` starts those versions without FUSE too; they unpack into a temporary
folder at every start and remove it again when the app quits.

**You do not need `--no-sandbox`.** Advice for other Electron apps often says to add it when an
AppImage aborts with a `chrome-sandbox` or "SUID sandbox helper" error. HilbertRaum's AppImage
checks for that situation itself (it arises on Ubuntu 24.04 and later, for example) and starts
without the sandbox instead of aborting. What that means for security is described in
[`known-limitations.md`](known-limitations.md) under "Security & privacy".

**The app starts, but the AI engine does not.** See the next entry.

---

## "The AI engine can't run on this computer"

The AI engine is on your drive, but your operating system refused to start it. This happens
before the engine can do anything, so it is not a problem with a model or with your graphics card.
Until it is fixed, models answer in **demo mode** with visibly simulated replies. Your documents,
chats and settings are not affected.

The **AI Model** screen shows a banner that says which of the cases below applies. **Settings →
Diagnostics** shows the technical detail: the library's name and the exit code. Once you have
fixed the cause, choose **Check again** in that banner, or restart the app. The app stores nothing
about this, so there is nothing to reset.

**Linux: "A system library it needs is missing: libgomp.so.1".** The engine uses GCC's OpenMP
library. Desktop installations of Ubuntu, Debian, Linux Mint and Fedora normally include it; it
can be missing on minimal or server installations. Install it once:

- Ubuntu, Debian, Linux Mint: `sudo apt install libgomp1`
- Fedora: `sudo dnf install libgomp`

The voice engine (dictation and audio import) the app installs on Linux does not need it: it is
built without OpenMP (see "Voice dictation and audio import on a Mac or Linux computer" below); a
copy someone compiled by hand may. If the banner names another library, install the package that
provides it with your software manager.

**Linux: "It needs a newer Linux".** The engine is built for 2022-era systems and newer. It needs
glibc 2.34, the C++ library of GCC 12 (`GLIBCXX_3.4.30`) and OpenSSL 3. That means **Ubuntu 22.04,
Debian 12 or Fedora 36, or newer**; Linux Mint 21 and newer are based on Ubuntu 22.04. On an older
system, such as Ubuntu 20.04 or Debian 11, no package fixes this: the system itself needs an
upgrade. A missing `libvulkan1` is *not* this problem: without it the engine simply runs on the
processor.

**Windows: "Windows is missing the Microsoft Visual C++ Redistributable".** The engines use
Microsoft's C++ runtime (`msvcp140.dll`, `vcruntime140.dll`, `vcruntime140_1.dll`). Many PCs
already have it because other programs installed it, but it is not part of Windows itself.
Install the **Microsoft Visual C++ Redistributable for Visual Studio 2015–2022, x64 version**,
from Microsoft. The download needs an internet connection; if this computer stays offline, fetch
the installer on another computer and copy it over. Then choose Check again.

**Windows: "Windows security blocked it".** Smart App Control, or an antivirus program, refused to
start the engine. The engine programs are not signed by a publisher Smart App Control knows, and its
block does not happen every time: on the project's own test machine it came and went from one day
to the next. Choose Check again later. An antivirus program may have put the engine in quarantine;
its own window says so and lets you allow it. Whether to change these settings (Windows Security →
App & browser control → Smart App Control, or your antivirus program's settings) is your decision;
the app cannot override them.

**"Some of its files on this drive are missing or damaged".** A library that the engine keeps next
to its program could not be loaded, which usually means an interrupted copy. The same message comes when
the engine's install record (`.hilbertraum-runtime.json` in the engine folder) is cut short or damaged:
without it the app cannot check the engine's files, so it does not start them. Choose **Install the
AI engine again** in the banner (for the voice engine: **Install the voice engine again**, under
the speech model). It downloads a fresh copy, checks it against its pinned checksum, unpacks and
checks it beside the engine folder, swaps it in and starts your model again. On a Kit it replaces
the part that could not start: the main engine, its `cpu/` safety net, or both. If the download
fails, you cancel it, or the new copy cannot be unpacked or swapped in, the copy on the drive stays
as it was (#986). Like every download, it needs **Allow internet access…** in Settings; if the
button is greyed out, the line under it says why.

If the drive does not allow downloads (an offline Kit), or this computer has no internet:
- On a drive someone prepared for you, ask them to copy the engine folder again.
- Otherwise do it by hand: quit the app, delete the engine folder on the drive
  (`runtime/llama.cpp/win`, `…/mac` or `…/linux`; for the voice engine `runtime/whisper.cpp/…`),
  start the app again on a computer with internet, and install the engine from the AI Model screen.
- After an update of HilbertRaum, the engine it runs may be the new one, in a folder named after its
  version (`runtime/llama.cpp/win@…`, `…/mac@…`, `…/linux@…`); for that folder, see "The new AI
  engine's files are damaged" below, whose repair also works from files without internet.
- Whoever prepares drives with the scripts can run `fetch-runtime` again: it fetches an engine whose
  install record is damaged again. Should it report the engine already installed while the app still
  refuses it, delete the engine folder first, then run it.

**"It was just installed and still can't start".** The banner says this when a freshly installed,
checksum-verified copy is refused as damaged too, so its files are probably not the cause, and it
offers no second reinstall. On Windows this usually means an outdated Visual C++ Redistributable
whose files are present: install the current one (above), then choose Check again. An antivirus
program that removed one of the engine's files is the other common cause; its own window says
so and lets you restore the file. If you cannot tell which of the two it is, choose **Check
again**: HilbertRaum then checks the engine's files anew, and if one is gone it says so and offers to
install the engine again. On Linux and macOS, check that the drive's file system kept the
engine's files intact (copy it to an internal disk and try from there).

**"It was just installed, and one of its files is already missing or damaged".** The new copy was
complete when it was installed, and a file of it has gone or changed since. Most often an antivirus
program took it.
1. Open your antivirus program and look at its history or quarantine. If it lists a file from the
   `runtime/` folder on the drive, allow the file there and restore it. Then choose **Check again**.
2. If there is nothing to restore, or the message stays, allow the engine's files in that program first
   and then choose **Install the AI engine again** (for the voice engine: **Install the voice engine
   again**).
3. If the message comes back after that, the program took the file again. HilbertRaum unpacks a new copy
   in a folder of its own beside the engine (`win.new`, `mac.new` or `linux.new`), so allowing one file
   by its place on the drive does not cover the next copy. Allow the whole `runtime/` folder on the
   drive, then install the engine again. On a computer that others manage, ask them to do it.

Without such a program, a drive that is failing or was pulled out too early is the likelier cause: copy
your workspace to another disk before you go on.

**macOS: "It needs a newer version of macOS".** Update macOS, then choose Check again.

**What the other screens say meanwhile.** Each says the same thing in one sentence and points to
the AI Model screen:
- documents that failed to import (choose **Try again** once the engine runs);
- **Translate** and **Images**;
- voice dictation;
- the notice in the chat.

---

## Voice dictation and audio import on a Mac or Linux computer

The voice engine (the program that turns speech into text) exists for Windows on x64, for Macs with
Apple Silicon and for Linux on x64. HilbertRaum builds the Mac and Linux versions itself, from the
same whisper.cpp source as the Windows one. On a Kit it is already on the drive; on another drive
the AI Model screen offers **Install voice engine** ("Add voice dictation"). What it needs:

- **Mac:** Apple Silicon and macOS 13 or newer.
- **Linux:** glibc 2.34 or newer, as for the AI engine (Ubuntu 22.04, Debian 12 or Fedora 36, or
  newer), and a processor with AVX2. It needs no other system library.

On an older Linux or a processor without AVX2 the voice engine cannot run, and the app says so once
the first recording has failed. The AI Model screen then says what is missing. A processor without
AVX2 cannot be helped: nothing you install changes it, so the app offers no **Check again** there. On
an Intel Mac or a Linux computer with an ARM processor there is no voice engine to install: the dictation
hint says that voice dictation is not available on this computer yet, the speech-model card that
the app cannot install the voice engine on this computer, and an audio import fails with "not
available on this operating system yet". Everything else works.

---

## "An update for the AI engine is available"

The drive carries an older version of the AI engine (or the voice engine) than this app was built
and tested with. It still works; the update brings it to the version the app expects.
**Settings → Diagnostics** shows both versions under *Engine versions*.

Right after an update of HilbertRaum itself, this notice offers **Download AI engine** and **Install
AI engine from a file…** instead of **Update**: see "The AI engine after an update of HilbertRaum"
below.

- **To update:** choose **Update** in the notice on the **AI Model** screen. The new version
  downloads, is checked against its pinned checksum and is unpacked beside the old one while your
  model keeps answering. Then the models pause for a few seconds while the new version is swapped
  in, and the selected model starts again. If the download fails, you cancel it before the swap, or
  the new version cannot be unpacked or swapped in, the engine on the drive stays as it was and keeps
  working (#986); a download or unpack that fails or that you cancel never stops your model (#1000).
- **"The AI engine downloaded but could not be unpacked":** a file the new version's archive holds
  was missing once it was unpacked, often because an antivirus program took it as soon as it was
  written. The app checks every file against the archive's own list before it swaps anything, so the
  engine on the drive is unchanged (#998). Try again; if it keeps happening, see whether your
  antivirus program reports the engine's files. The same check runs for an install or a reinstall.
- **"There is not enough free space on this drive: the engine needs … once unpacked":** the app
  checks this before it touches anything, so the engine on the drive is unchanged. Free up at least
  the space it names (the old version is removed only after the new one is in place, so both fit at
  once for a moment), then choose Update again. The same check runs before an install or a reinstall.
- **"The engine could not be replaced because another program is using one of its files":** often
  an antivirus program scanning the new files. The app waited and tried again, then put the old
  engine back. Rarely even that is refused: the AI Model screen then says the engine is missing, and
  both copies wait on the drive. Wait a minute and try again (in that case with **Install the AI
  engine**): the app first puts the new copy in place, so nothing is lost; restarting the app does
  the same. If the other program still holds the folder, the app says so again and changes nothing;
  wait a little longer, or restart the computer. If it keeps happening, see whether your antivirus program reports the engine's files.
- **No AI engine after an update was cut short, on a drive that cannot be written:** when an update
  of the engine was interrupted (the app closed or the drive was pulled) and the drive is now
  write-protected, or another program holds the engine's folder at that moment, the app cannot finish
  the swap at its start and that session has no AI engine. Make the drive writable (some USB sticks and
  SD cards have a lock switch), close the other program, then start again: the next start finishes the
  swap.
- **"The AI engine is in use right now":** an answer, an import, a translation or a document task is
  running. Wait until it has finished, then choose Update again.
- **The button is greyed out:** like every download, the update needs **Allow internet access…** in
  Settings and a drive that permits downloads. On a drive whose policy forbids downloads (an
  offline Kit), whoever prepared the drive updates it with the scripts: `prepare-drive` on the
  drive, then `fetch-runtime` (`packaging.md`). After an update of HilbertRaum itself, **Install AI
  engine from a file…** needs no internet (the next section).
- **A drive used with a newer app** may carry a newer engine than this app expects. The app never
  replaces it with an older one; Diagnostics says "newer than this app expects".

---

## The AI engine after an update of HilbertRaum

An update file brings HilbertRaum itself, not the AI engine (the program that runs the models). When
the new version is built for a newer AI engine or voice engine than the one on your drive, the first
run after the update says so on the "After the update" card, on the Home screen and at the top of the
**AI Model** screen: "This update also brings a new AI engine." and "HilbertRaum can download it once,
which needs internet access, or you can install it from a file. Until then, HilbertRaum keeps working
with the current engine." When the card is not shown, the **AI Model** screen says the same in its
notice "An update for the AI engine is available" (or the voice engine, or both). The offer stays
until the new engine is installed. The knowledge-pack tools are never offered an update.

The new engine goes into a folder of its own on the drive, beside the current one, named after its
version (for example `runtime/llama.cpp/win@b12110`; on a Mac `mac@…`, on Linux `linux@…`; the voice
engine under `runtime/whisper.cpp/`). The current engine stays where it is, so the previous version
still finds its own engine after **Go back to version {version}**, and so does a computer that has not
been updated yet. Both need room on the drive; after a later update, HilbertRaum removes the folders
of older engines it no longer needs.

- **Download AI engine** asks first and shows each file with its size and the address it comes from.
  Like every download, it needs **Allow internet access…** in Settings and a drive that permits
  downloads; if the button is greyed out, the line under it says why.
- **Install AI engine from a file…** needs no internet: see "Installing the AI engine offline" below.
- Either way, your model keeps answering while the new engine is installed, and pauses for a few
  seconds only when HilbertRaum switches to it. On the card, "Installing the new AI engine… You can
  keep working." stands while it runs. When it is done, the offer goes away and HilbertRaum reports
  "The AI engine was updated." (or the voice engine, or both).
- **The engine is installed for the system of this computer only.** A drive that also carries
  HilbertRaum for another system (Windows, Mac, Linux) is offered that system's engine when you use
  it on such a computer.
- **"The AI engine is in use right now (an answer, an import, a translation or a document task is
  running).":** HilbertRaum could not switch to the new engine while the engine was busy. Wait until
  that has finished, then try again.

### Installing the AI engine offline

**Install AI engine from a file…** installs the new engine from files you fetched on another
computer. It needs no internet access and works on a drive whose policy forbids downloads.

1. Choose **Install AI engine from a file…**. The dialog lists every file the engine needs (for the AI
   engine on Windows and Linux two files: the engine and its processor-only fallback; with the voice
   engine one more), each with its size and the address it comes from, and says: "On another computer,
   download the files listed here from the addresses shown, and bring them to this computer as they
   are. Then choose all of them at once in the window that opens next."
2. On a computer with internet access, download each file from its address. Don't unpack, rename into
   something else or change them; HilbertRaum recognises each file by its size and checksum, not by its
   name. Bring them over on a USB stick or a network folder, but not inside the engine's own folders on
   the HilbertRaum drive (a file chosen from the drive's `runtime/…@….download` folder is removed
   before it is read).
3. Back in HilbertRaum, choose **Install AI engine from a file…** again, confirm, and in the window
   "Install AI engine from a file" choose all of the files at once.

HilbertRaum copies each file onto the drive ("Copying the AI engine files onto the drive… {pct}%"),
checks the copy against its expected checksum, then unpacks and installs it as a download would be.
Your own files are only read: they are never changed, moved or deleted. What the messages mean:

| Message | What it means | What to do |
|---|---|---|
| "{file} is not one of the AI engine files this version of HilbertRaum needs, so nothing was installed." | A chosen file has the size of a file the engine needs, but not its content: a file for another version of HilbertRaum or for another system, or one that was changed or damaged on the way. Nothing was installed and nothing kept. | Download the files again from the addresses HilbertRaum lists, don't change or unpack them, and choose all of them at once again. |
| "The AI engine wasn’t installed, because these files were missing from your choice: {files}" | Not every file the engine needs was among the files you chose. Nothing was kept from this try. | Choose all of the files listed for the AI engine at once, in the same window. |
| "These files were not used, because they are not among the AI engine files this version of HilbertRaum needs: {files}." | A chosen file fits none of the files the engine needs (by its size), so it was not read. It does not stop the others; a second copy of a file already used is skipped without a line. | Nothing, when the engine was installed. Otherwise see the line above it. |
| "This version of HilbertRaum has no checksum for the AI engine files, …" | This copy of HilbertRaum (a developer build, for example) has no checksum to check a file against. | Use **Download AI engine**, or a released version of HilbertRaum. |
| "A file you chose couldn’t be read or couldn’t be copied onto the drive, …" | Reading a chosen file or writing its copy failed. | Check that the files can be opened, and that the drive is still connected and isn't write-protected, then try again. |
| "A copied AI engine file was no longer on the drive when HilbertRaum went to check it, …" | The copy was removed between copying and checking, often by a security program. | Check that the drive is still connected and try again; if it keeps happening, see whether your antivirus program reports the file. |
| "The AI engine files were checked, but the engine couldn’t be unpacked from them, …" | The files were right, but unpacking them failed (an antivirus program that took an unpacked file, for example). | Try again; if it keeps happening, see whether your antivirus program reports the engine's files. |
| "There is not enough free space on this drive: the engine needs …" | The unpacked engine would not fit beside the current one. | Free up at least the space it names, then try again. |
| "The AI engine couldn’t be installed, because files on this drive couldn’t be changed." | A folder on the drive could not be written or removed. | Check that the drive is still connected and isn't write-protected, then try again. |
| "The engine could not be replaced because another program is using one of its files …" | Another program (an antivirus scan, for example) held one of the engine's files while the new engine was being put in place. What was left is removed at the next start. | Wait a minute and try again. |
| "The AI engine wasn’t installed, because the workspace was locked." | The workspace was locked before or while the files were copied. | Unlock it and try again. |
| "The AI engine is already being installed." | Another engine install is running. | Wait until it has finished. |
| "There is no AI engine to install right now, so nothing was changed." | The new engine is already installed, or this drive needs none now. | Nothing. |
| "Something went wrong while the AI engine was being installed, …" | An unexpected failure. | Try again. |

### An engine install that didn't finish

When the app closed or the drive was pulled while the new engine was being installed, the next start
removes the unfinished copy and says: "Installing the new AI engine wasn’t finished last time.
HilbertRaum removed the unfinished copy and keeps working with the current engine. You can start the
installation again." Choose **Download AI engine** or **Install AI engine from a file…** again. If it
keeps failing, the message under the buttons says why: often not enough free space, or a security
program that removes or holds the new files.

### "The new AI engine's files are damaged"

The new engine's folder lost one of its files, or its install record (`.hilbertraum-runtime.json`) is
damaged, after it was installed. The notice says "Some of its files on this drive are missing or
damaged. Install it again to replace them." and "Until then, HilbertRaum keeps working with the
current engine.": your models keep running on the engine the drive had before. (For the voice engine
the title is "The new voice engine's files are damaged.") To repair it:

- **Install the AI engine again** downloads a fresh, checked copy into the new engine's folder (it needs
  internet access, as above);
- **Install AI engine from a file…** installs it from files, as in "Installing the AI engine offline";
- **Check again** checks the new engine's folder again, for example after you restored a file that an
  antivirus program had put in quarantine.

If neither works, delete the new engine's folder by hand as a last resort: quit HilbertRaum, delete
the folder named after the new version (for example `runtime/llama.cpp/win@b12110`; never the folder
without `@`), and start HilbertRaum again. It then keeps using the engine the drive had before and
offers the new one again.

A file of the new engine that was **changed** rather than removed is a different case: the folder still
looks whole, so HilbertRaum chooses it, its check before the start refuses it, and the AI Model screen
says "The AI engine can't run on this computer" and that some of its files are missing or damaged
("The AI engine can't run on this computer" above); the engine the drive had before is not used
instead. **Install the AI engine again** repairs it; without internet, delete the new engine's
folder by hand as above.

### An engine folder you placed yourself is not used

HilbertRaum chooses the engine at each start: the new engine's folder when it is complete, else the
folder without `@`. So, on a drive with a new engine's folder:

- an engine you copy by hand (or with `fetch-runtime`) into the folder without `@` is not used by this
  version while the new engine's folder is complete; the previous version uses it after **Go back**;
- a folder you make yourself under the new engine's name is not used (HilbertRaum uses one only when
  its own install record says it holds exactly that version), and the next install of the new engine
  replaces it;
- a folder you rename to another engine version is removed after a later update when that version is
  older than the running one;
- a file you choose from inside an engine's `….download` folder is removed before it is read: keep
  downloaded files elsewhere.

### The drive's engine list and notices after an engine install

After the new engine is installed, HilbertRaum also brings the drive's list of engine files
(`model-manifests/runtime-sources.yaml`) and the drive's notices (`DRIVE-NOTICES.md`) up to date; a copy
you changed stays as it is. When the app closed or the drive was pulled right then, or the files could
not be written, they stay as they were until a later engine install on that drive (the first install
on another system, a repair of a damaged new engine, or a later version's engine). On a drive formatted
as exFAT, a pull at that moment can leave one of the two missing, with a `….tmp` file beside it, until
then. HilbertRaum itself does not need either file: it uses its own copy. Whoever prepares drives with
the scripts can run `prepare-drive` on the drive (without `--force`), from the release the drive runs,
to bring both up to date.

---

## I downloaded the app from GitHub — where are the models?

A release download is **the app only**. It starts in **demo mode** (simulated placeholder answers)
until **both** the AI engine and a model are on your drive. Two ways to get them:

- **In the app:** open **AI Model**. First install the **AI engine** (the `llama.cpp` runtime)
  from the banner at the top of the screen — until it is installed, started models keep running
  in demo mode. Then download a chat model (each download asks first and is SHA-256-verified).
  The embeddings model for document Q&A downloads the same way.
- **Scripted:** run `prepare-drive --with-assets` from the repo (README step 2) to lay out a drive
  with the default model set + the `llama.cpp` engine in one command.

On **macOS**, keep the `.app` **zipped** when copying it onto an exFAT (USB) drive and extract it
on the computer you run it from — exFAT cannot hold the symlinks inside a `.app` bundle.

---

## My data is on the computer, not on my stick

**How to tell:** open **Settings → Privacy & data**. The card "Where your data lives" says "Your
data is on this computer, in your user account" or "Your data is on the drive HilbertRaum runs from",
and shows the folder. The lock screen says it too when HilbertRaum was started from another drive and
can tell so for certain.

**Why:** HilbertRaum keeps your data on a drive only when that drive was set up for it: a Kit, or a
drive prepared with the `prepare-drive` script, or one you had HilbertRaum set up at its first start. Otherwise
an app file on a stick keeps your data in your user account on each computer you use it on, and the stick
holds only the app. Chats and documents from one computer are then not there on the next.

**If you haven't created a workspace on this computer yet**, you don't need the steps below. On Windows,
HilbertRaum asks at its first start from a stick where to keep your data: choose **Next to the app, on this drive**, quit
and start it again the same way. It doesn't ask when a workspace is already on the computer, on Linux, on a Mac,
and where it can't tell for certain that the app lies on another drive (a network folder, for example).

**If the question shows, but not that button**, HilbertRaum can't set up this folder: it says which name the
app file needs, and asks for a new, empty folder on the drive. The usual reasons: the browser named the download
"… (1).exe", a second version of HilbertRaum lies beside it, or the folder already has a folder of yours
called `models`, `docs` or `config`, for example. Put the app file alone into a new folder and start it there.

**If it says that HilbertRaum can't write to the drive**, look for a lock switch on the stick, and whether you
can make a folder there yourself. A security program can refuse it too (on Windows for example **Controlled
folder access**): allow HilbertRaum there and try again. Until the drive is set up, nothing but a `config`
folder and small files of HilbertRaum's own is left on it, and trying again is safe. If it keeps failing,
**Copy details for support** has the step and the error code.

**To move your data to the stick**, once, by hand:

1. Lock the workspace and quit HilbertRaum.
2. Set the stick up with the `prepare-drive` script (README step 2). It has to be able to hold large
   files: format it as exFAT if it isn't yet (formatting erases what is on it). Then put the app file at the
   top of the stick, and beside it the start file for your system from the repository's `launchers` folder.
   On a Mac the app stays zipped on the stick, and `Start HilbertRaum.command` unpacks it on the Mac.
3. On the computer, open the folder that **Settings → Privacy & data** showed as **Data folder**. On
   Windows it is `%APPDATA%\@hilbertraum\desktop`, on Linux `~/.config/@hilbertraum/desktop`, on a Mac
   `~/Library/Application Support/@hilbertraum/desktop`.
4. Copy its `workspace` folder to the top of the stick, **and** its file `config/workspace.json` into the
   stick's `config` folder. The two belong together: `config/workspace.json` holds the key, and without it
   no password opens the workspace. Do this only when the stick holds no workspace of its own yet; if it
   does, don't replace it, because its chats and documents would be lost. Then copy what else you use:
   `user-skills` if you added skills of your own, `zim` if you keep knowledge packs there, and `models` if
   you don't want to download the models again. What you leave out stays on the computer. From the stick,
   HilbertRaum then shows "Files missing" for a skill, and "File missing" for a knowledge pack as soon as you
   use the stick on another computer.
5. Start HilbertRaum from the stick with that start file and unlock with the same password. Check that your
   chats and documents are there, **and** that **Settings → Privacy & data** now says "Your data is on the
   drive HilbertRaum runs from". If it says "on this computer", HilbertRaum opened the old copy: quit it and
   start it from the stick again. The AI engine and the files for reading scans are not part of the move; if a
   screen says that they are missing, install them there.
6. The copy on the computer is still there, locked with the same password. While it is, the lock screen
   says "This computer also holds a HilbertRaum workspace of its own" (not on a Mac). Remove it only when
   you are sure that you don't need it any more: delete `workspace` and `config/workspace.json` in the
   folder from step 3.

HilbertRaum has no button that moves a workspace.

---

## "Downloads are disabled by this drive's policy" on a GitHub-release install

On releases **up to 0.1.55**, running the portable app standalone (no prepared drive) blocked the
in-app model downloader with this message no matter what the Settings toggle said — the packaged
build treated its fresh app-data folder like a prepared drive whose `config/policy.json` had gone
missing and failed closed (issue #93). **Fixed since:** a standalone install (no `policy.json`, no
`drive.json`) now permits model downloads out of the box; the Settings toggle and the per-download
confirmation remain the gates, and downloads stay SHA-256-verified.

If you are still on an affected release and cannot update, create the file
`config/policy.json` under the app-data folder — on Windows that folder is
`%APPDATA%\@hilbertraum\desktop` (the `@`-name comes from the app's package name; it is the
expected location, not an installation error) — with:

```json
{ "network": { "allow_model_downloads": true, "allow_update_checks": false, "allow_telemetry": false } }
```

and restart the app. On a **prepared drive** this message is genuine drive policy: the drive's
`config/policy.json` sets `allow_model_downloads: false`, and the app honors it.

---

## Downloads fail on a company network or behind antivirus

Since #564 the in-app downloads trust the certificates installed on the computer (the operating
system's store, usable roots only) as well as the app's own. A released build no longer reads
`NODE_EXTRA_CA_CERTS`. A proxy or an antivirus product that inspects encrypted connections works
when it also put its root certificate in the operating system's store, which most do. If it only
set the variable, every download fails.

Install the proxy's or the antivirus product's root certificate in the operating system's store
(your IT department usually does this). A download is still checked against its SHA-256, so
nothing unverified installs. See [`known-limitations.md`](known-limitations.md) for the details.

---

## "Offline Mode is ON — is something wrong?"

**No. That is the intended state.** HilbertRaum runs the AI model on this computer and
keeps your data local. The core app — chat, documents, search — never goes online; the only
optional network feature, model/engine downloads, is permitted even on a prepared commercial
drive but never runs by itself — every download asks for your explicit confirmation first.
You can confirm the current state in **Settings → Privacy & data**.

---

## The answers look like placeholders / "echo" replies

The app is running its built-in **demo mode** — started via **Try in demo mode** on the
AI Model screen, or used as a first-run fallback on a **developer** build when no model weight is
installed yet. (On a prepared drive without developer mode, a missing weight shows an error rather
than falling back to demo mode.) Demo mode lets you explore the interface, but it does not produce
real AI answers.

**Fix:** add a real model file:
1. On the **AI Model** screen, note the model marked *Recommended*.
2. Put the matching `.gguf` weight file into `models/chat/` on the drive (and the embeddings
   model into `models/embeddings/`). File names come from the model's manifest (`local_path`,
   plus any additional files its `files:` list declares — #310).
3. Put the `llama-server` program for your system into `runtime/llama.cpp/win` (Windows),
   `runtime/llama.cpp/mac` (macOS), or `runtime/llama.cpp/linux` (Linux). (After an update of
   HilbertRaum, a complete new engine in a folder named like `win@…` is used instead: "An engine folder
   you placed yourself is not used" above.)
4. Restart the app and press **Use this model** again.

If you have the repo, a drive builder can do steps 2–3 with the prepare-drive + verify-models
scripts (see [`packaging.md`](packaging.md)).

If the model and the engine are both on the drive and the AI Model screen says **"The AI engine
can't run on this computer"**, a file is not missing — see the entry of that name above.

---

## "… can't be started: its model file isn't on this drive yet."

The model's weight file is missing from the `models/` folder (the AI Model screen shows it as
**Not downloaded**). Add the file (above), or choose a model already shown as **Installed**. The app
only downloads a model when you explicitly ask it to on the AI Model screen. The message is in your
interface language.

---

## A model shows "Can't verify"

A required file on the drive doesn't match the expected fingerprint in its manifest. Starting it
says it "failed its file check". For a model whose weight is more than one file (#310),
`verify-models` names the specific offending file (with a `(mmproj)` or `(file N/M)` label) rather
than just the model. The file may be incomplete or corrupted. Re-copy the named weight file, then
run the verifier:

```powershell
.\scripts\verify-models.ps1 -Target E:\         # Windows
```
```bash
scripts/verify-models.sh --target /Volumes/HILBERTRAUM   # macOS/Linux
```

On a developer drive, unverified models are allowed; a commercial drive requires a matching
checksum.

**If the verifier prints `SKIP   <id>: needs a newer HilbertRaum (…)`**, that model's manifest is for
a newer version than the app in your copy of the scripts (an unknown `role`, a `min_app_version`
above it, or a `min_app_version` that is no plain version, which is skipped the same way; the bracket
says which, and for a `min_app_version` also the version it compared with). The app lists such a model under
"Needs a newer HilbertRaum" and never runs it, so the verifier checks none of its files and leaves it
out of `config/checksums.json`; its summary says how many it skipped. With `--kit` (`-Kit`) any skip
fails the check: a Kit ships only manifests its own app can use. `fetch-models` skips the same
manifests, counts them in its summary line (`| for a newer HilbertRaum <n>`), and stops with "needs a
newer HilbertRaum: nothing to fetch" when `--only` names a model only such a manifest carries.

**If the card says "No checksum" instead**, nothing is wrong with the file: the model's manifest
has a placeholder in place of a real checksum, as a model you add yourself does until you capture
its hash. There is no Download button, because a new copy cannot give the manifest a checksum. To
use the model, either write its real `sha256` into the manifest with `scripts/verify-models.sh
--generate` (or the `.ps1`), or turn on Developer mode on a drive whose policy allows unverified
models. The Performance screen says "no checksum on record" for the same model. The Images and
Translate screens, and the app's log when it refuses to start such a chat model on its own, still
say it failed its file check (see [`known-limitations.md`](known-limitations.md)).

**If an in-app download stalls near the end (~95%) and then shows "Can't verify" after Resume**, the
manifest's fingerprint or `size_bytes` doesn't match the real upstream file — re-copying won't help
(BUG dl-size-cap-2026-07-03). This affected the manually-selectable **Qwen3.5 27B / 35B-A3B** entries,
whose hashes were wrong and whose `size_bytes` were understated by ~5–8%, so the (then-exact) download
cap truncated the transfer near completion. **Fixed 2026-07-03:** the cap is now drift-tolerant and the
27B/35B manifests carry the real `sha256` + exact `size_bytes` captured from HuggingFace (the 9B was
already correct), so these models now download and verify normally. If you ever hit this on another
model, run `scripts/verify-models.sh --generate` (or the `.ps1`) against the actual weight on a machine
with internet to write the true `sha256` + `size_bytes` back into the manifest.

---

## I forgot my workspace password

Encrypted workspaces are protected by your password, which is **never stored**. If you forget
it, the data **cannot be recovered** — this is by design.

Before you do anything: read the message on the unlock screen carefully. "That password didn't
unlock your workspace" means the password was wrong. If it says anything else, your password may
well be right, and starting over is the wrong move: see the sections below for "the workspace
data on the drive is damaged", "could not finish opening", "the encrypted workspace file is
missing" and "the file that holds your workspace's key".

HilbertRaum has no reset, and it never creates a new workspace over an existing one: while a
workspace is on the drive, the lock screen only asks for its password. To start over, you set the
old workspace aside by hand (issue #931):

1. **Quit HilbertRaum.**
2. **On the drive, move `config/workspace.json` and the whole `workspace/` folder, together, off
   the drive**: for example into a folder `old-workspace/` on your computer, as
   `old-workspace/config/workspace.json` and `old-workspace/workspace/`. If you run HilbertRaum
   without a Kit (a release download started on its own), the two are in the app's data folder
   instead (on Windows `%APPDATA%\@hilbertraum\desktop`; see "How the app finds its data" in
   [`drive-layout.md`](drive-layout.md), the app-data fallback): move them out of that folder.
   - **Move both.** With only one of them moved, the app still shows the unlock screen, and the
     right password then reads as a missing file.
   - **Move, don't delete.** Together, and only together, they still open with the old password
     if you remember it later.
   - **Leave the rest of `config/` where it is.** `drive.json`, `policy.json` and
     `checksums.json` belong to the drive, not to the workspace. A `config/working-copy-lost.json`
     can be there too: leaving it is harmless, since creating the new workspace removes it.
3. **Start HilbertRaum.** The lock screen now offers to create a workspace: create the new one
   with a new password.

What stays on the drive and works as before: your AI models, the AI engine, the knowledge packs in
the drive's `zim/` folder, the OCR files and your skills (skills you added yourself come back
switched off; switch them on in Settings → Skills). A knowledge pack you added from a place
outside the drive's `zim/` folder was recorded in the old workspace only: add it again. The
first start of each model checks its file again, and the speed measurement runs again, as on a
new drive.

What stays behind in the moved folder, readable only with the old password: the old chats,
documents and their stored copies, images, reviews, projects, settings and activity. The old
workspace's diagnostics log is in `logs/`, encrypted under the old key: the new workspace starts
a new log in its place, so move `logs/` along too if you want to keep the old one. Everything you
moved is encrypted, except a `workspace/hilbertraum.sqlite.recovery` if there is one, which holds
the old workspace in readable form (see "The encrypted workspace file was missing from the drive"
below): moving it to a computer copies that readable file there. A `workspace/zim-transient/`
folder is not encrypted either while it holds anything, but it lists only the titles and file
paths of your knowledge packs, none of your content.

To go back to the old workspace (you remember its password): quit HilbertRaum, move the new
workspace's `config/workspace.json` and `workspace/` away the same way, put the old pair back in
their places, start the app and unlock with the old password. (If you put the pair back while
HilbertRaum is still open, it is not overwritten: **Create workspace** is refused, and the lock
screen switches to the unlock screen, #954.) **Never combine one workspace's
`config/workspace.json` with another workspace's `workspace/` folder**: neither password opens
that pair, and with the new password the lock screen says the workspace data is damaged.

---

## "Your password is correct, but the workspace data on the drive is damaged"

This message (issue #208) means the app verified your password, but the encrypted workspace
file failed its integrity check (its bytes changed after it was written, for example a copy
that was cut short), or it decrypted to something that is not a readable database — the
encrypted file itself was damaged at some earlier point. Retyping the password cannot help,
and this is deliberately **not** worded as a password problem.

What to do:

- **Do not create a new workspace** and do not delete anything — that overwrites the evidence
  and any recovery option.
- Quit the app and copy the whole `workspace/` and `config/` folders somewhere safe.
- Restore `workspace/hilbertraum.sqlite.enc` (and the rest of the `workspace/` folder) from a
  backup, then unlock normally with your usual password.
- If you have no backup, keep the copied files and report the issue — the damaged file still
  proves what happened, and your imported documents' encrypted copies under
  `workspace/documents/` may be individually recoverable.

Never run two copies of the app at the same time against the same drive. Versions 0.1.59 and
newer refuse a second instance on their own — but an older copy takes no such lock, so that
protection only holds when **both** copies are 0.1.59 or newer. To update a drive set up for
HilbertRaum, install the update from inside HilbertRaum: **Install update from a file…** (in
**Settings → Updates**, or on the unlock screen under **Updates and help…**), then **Restart and
update**. HilbertRaum then closes, replaces its app on the drive itself and opens again, so the two
versions never stand side by side. If you replace the app by hand instead, quit the old version,
delete its app file from the drive, and only then start the new one (see "Two app versions on the
drive" below). If the app says **"This workspace was last used with a newer version
of HilbertRaum, so this version can’t open it. Your workspace is unchanged. …"**, you started an
older copy on a workspace a newer copy has already opened: nothing was changed. If the message
names **Install update from a file…**, choose it, pick the newer version's update file, then choose
**Restart and update**. Once HilbertRaum has opened again with the newer version, unlock as usual
and the workspace opens normally. If it doesn't name that button, this copy can't install an update
here: start the newer copy instead (put its app back on the drive in place of this one). Copies up to 0.1.59 cannot give that message; they open the workspace anyway. The
same message also covers the encrypted workspace's own files (issue #845): its
`config/workspace.json` or its encrypted data in a format a newer copy wrote. The unlock screen
shows it whatever password you type, because the older copy cannot check a password in a format
it does not know; your password is not the problem, and nothing was changed. Copies up to 0.1.65
cannot give it for those files. It also covers a readable copy of the workspace that a newer copy
left on the drive (issue #985): `workspace/hilbertraum.sqlite.recovery`, after a lock that failed,
for example on a full drive. The older copy keeps that file as it is and does not open it, so the
newer copy's last session is not lost: start the newer copy and unlock, and it encrypts the file
again. Here the message comes after the password is checked. If no newer copy ever ran on this
drive, that file may be damaged instead: to open the workspace at its last lock with this copy,
quit HilbertRaum, move `workspace/hilbertraum.sqlite.recovery` off the drive, and unlock again.
Keep that file somewhere safe: it is your workspace's data, not encrypted. Copies up to 0.1.65 can
delete such a file when they cannot read it. Creating a new workspace is refused with the same
message while such a file is on the drive. When that file is older than the encrypted workspace
file (the newer copy already opened and locked the workspace since), the older copy opens the
workspace without the message, leaves the file as it is and notes it in the diagnostics log. It is
still your workspace's data, not encrypted: the newer copy removes it at its next unlock, and this
copy replaces it if a later lock fails.

---

## The unlock screen says this version can't read the workspace

The message starts **"Your password is correct, but this version of HilbertRaum can’t read the
workspace."** The password is right. This version could not read the layout of the workspace's
database, which is what happens when a newer version of HilbertRaum last used it and changed that
layout: this version is older than the workspace. Nothing was changed: the encrypted workspace and its
key file are as they were.

What to do:

- **A newer version was used on this drive** (another computer's copy, or a newer version this drive
  ran before): open the workspace with that newer version. If the message names **Install update from a
  file…**, choose it, pick the newer version's update file, then choose **Restart and update**;
  HilbertRaum opens again with the newer version, which opens the workspace normally. If it doesn't
  name that button, put that version's app back on the drive in place of this one (never both side
  by side, see "Two app versions on the drive" below).
- **No newer version was ever used on this drive:** the workspace's database may be damaged instead.
  Do not create a new workspace and do not delete anything: **keep the files as they are**. Quit the
  app, copy the whole `workspace/` and `config/` folders somewhere safe, then restore the workspace
  from a backup, as for "the workspace data on the drive is damaged" above.

This message is shown only on the unlock screen, never when you create a workspace.

---

## "Your password is correct, but HilbertRaum could not finish opening the workspace"

This message (issue #844) means the password was right and the workspace decrypted to a
readable database, but opening it could not finish. Each version of the app may update the
workspace's internal layout when it first opens it, and that step needs some free space on
the drive. Typical causes: a nearly full drive, a USB connection that dropped, or a fault in a
new version's update step. Nothing is damaged: the failed open does not change the encrypted
workspace on the drive.

What to do:

- Free some space on the drive, then unlock again.
- If the drive was unplugged or is flaky, reconnect it and try again.
- If this started right after an update, the previous release can still open the workspace,
  because the failed open did not convert it. After an update installed from inside HilbertRaum,
  do not move apps on the drive by hand: report the issue, with the text that **Copy update details
  for support** copies (on the unlock screen under **Updates and help…**). If you replaced the app by
  hand, you can put the previous release back **in place of** the new one (never both side by side,
  see "Two app versions on the drive" below), and report the issue.

Before #844 this case showed the "damaged … restore from a backup" message above, although
nothing was damaged.

---

## "Could not lock the workspace"

Locking re-encrypts your workspace on the drive, and that briefly needs **free space about the
size of your workspace database**. On a nearly-full drive the re-encrypt can fail — the app
then keeps the workspace **open and usable**, and nothing is lost.

What to do: free some space on the drive (delete files you no longer need, or move a large
model off the drive via the AI Model screen), then press **Lock now** again. Quitting the app
retries the lock too, but **free space before you quit**: whether a quit on a full drive keeps the
session depends on where the lock stopped. If only the re-encrypt failed, the app closes the
workspace's database cleanly, and your newest data is secured at the next unlock. If the drive is
so full that the session's last changes could not even be written into the database file, the
quit cannot lock the workspace or close it cleanly either: the next start opens it as it was the
last time it was locked, those changes are lost, and the unlock screen says so (see "HilbertRaum
didn't lock your workspace the last time it closed" below).

The lock stops the AI model (and every other engine) before it re-encrypts, so after a failed
lock the model comes back the same way it does after an unlock: automatically in the
background when **Start the selected model automatically** is on (Chat shows "Starting…" for a
moment and then the composer again), or by hand on the AI Model screen when that setting is off.
The local API, if you have it switched on, comes back as well. Everything else — document
search, the reranker, translation, voice input, OCR, knowledge packs — restarts on its next use.

---

## "The workspace's working file on the drive was removed or damaged"

You see this on the unlock screen right after a lock, or the next time you start HilbertRaum when
it happened as the app closed (**Settings → Diagnostics (advanced) → Activity** then records it
when you unlock, as "Recent changes lost"). While the workspace was open, something
outside HilbertRaum deleted or overwrote its working file on the drive: a cleanup tool, a second
copy of the app started from another place, a failing drive. Nothing newer than the last secured
copy was left, so the app locked the workspace as it was the last time it was locked or the app
was closed. The changes made since then are lost; everything before is intact.

What to do: if another copy of HilbertRaum is open on this drive (started from another folder
or another computer), close it first. Then unlock as usual and carry on. If it happens again,
find what else touches the drive's `workspace` folder, and check the drive for errors.

---

## "HilbertRaum didn't lock your workspace the last time it closed"

You see this on the unlock screen when HilbertRaum ended while the workspace was open, without
locking it: the drive was pulled out, the computer lost power, or the app was stopped by force
(Task Manager, a kill). The session's working copy was left on the drive unencrypted, so this
start removed it securely, as it always does in that case, and opened the workspace as it was the
last time it was locked. Any changes made after that are lost; everything before is intact.
**Settings → Diagnostics (advanced) → Activity** records it when you unlock, as "Recent changes
lost".

If the message says HilbertRaum **couldn't lock your workspace because the drive was full**, the
drive had less free space than a lock of that session needs (room for the session's working
files), measured at this start, before the working copy was removed. That is how a quit on a full drive ends (see "Could not lock the workspace" above). Make
sure the drive has free space before you continue (delete files you no longer need, or move a large
model off the drive via the AI Model screen), or the next session ends the same way. The message
stays until you unlock, even if you have already freed space. The app can't see why the last
session ended, only how much room is left: if the drive was also pulled out or the power was lost,
the message still names the full drive.

What to do: unlock as usual and redo what you changed after the last lock. Next time, quit
HilbertRaum, or press **Lock now**, and wait for the window to close before you remove the drive.

---

## "The encrypted workspace file was missing from the drive"

You see this on the unlock screen when HilbertRaum started and found the workspace's encrypted
file, `workspace/hilbertraum.sqlite.enc`, gone from the drive, while the copy your last session
worked on was still there. Something outside HilbertRaum removed the encrypted file: a sync or
backup tool, a cleanup tool, a person tidying the drive, or a disk check that moved it into a
`FOUND.000` folder. HilbertRaum never deletes it on its own.

That working copy is now the only copy of your workspace, so the app kept it, as
`workspace/hilbertraum.sqlite.recovery`, instead of removing it (issue #911). While it waits there
it is **not encrypted**.

What to do:

- Unlock with your usual password. The app encrypts the copy again as the workspace's encrypted
  file and opens the workspace as your last session left it. In rare cases the last changes of that
  session are missing, or a damaged copy is not kept (see `docs/known-limitations.md`).
- Unlock first. Don't put an older copy of the encrypted file back before you unlock: if that copy
  carries a newer file date than the kept one, the app takes it for the newest, and the changes of
  your last session are lost.
- Then find out what removed the file, so it does not happen again: for example a sync tool that
  mirrors the drive, or a cleanup tool that removes large files.
- If you can't unlock it any more (you forgot the password), the kept copy is your workspace in
  readable form, and the app no longer removes it at the next start. Delete
  `workspace/hilbertraum.sqlite.recovery` yourself if you don't want it on the drive.

---

## "Your password is correct, but the encrypted workspace file is missing from the drive"

This message (issue #911) means the app checked your password, and it is right, but the
workspace's encrypted file, `workspace/hilbertraum.sqlite.enc`, is not on the drive, and no copy
was left to restore it from. Something outside HilbertRaum removed it (see the section above).
Retyping the password cannot help.

What to do:

- **Do not create a new workspace**, and do not delete anything: a new workspace cannot read the
  documents you imported, and it replaces what a recovery needs.
- Look for the file first: in the recycle bin or trash, in a sync tool's deleted or conflict
  files, or in a `FOUND.000` folder at the drive's root after a disk check (its files are named
  like `FILE0000.CHK`; the workspace is usually the largest). Put it back as
  `workspace/hilbertraum.sqlite.enc` and unlock again.
- Otherwise restore the `workspace/` folder from a backup and unlock with your current password.
  Leave `config/` as it is: it holds the wrapped key that opens the workspace, and it follows your
  password. Only a backup made before the first password change on a workspace that an older
  version created needs its own `config/` folder too; then unlock with that backup's password.

You can also see this message when an older version of HilbertRaum (0.1.65 or earlier) started on
the drive after the encrypted file went missing: those versions removed the copy the last session
left. Before #911 this case only ever said "Could not open the workspace."

---

## "The file that holds your workspace's key (config/workspace.json) is missing from the drive or can't be read"

You see this on the unlock screen, whatever password you type, when the workspace's encrypted file,
`workspace/hilbertraum.sqlite.enc`, is on the drive, but `config/workspace.json` is not, or it is
there and damaged (for example a copy that was cut short). That small file holds what your password
unlocks: the key the workspace is encrypted with, itself encrypted under your password. Without it
no password can open the workspace, and the app cannot even check whether the password is right.
Something outside HilbertRaum removed or changed it: a sync or cleanup tool, a person tidying the
drive, or a fresh start by hand that moved `workspace/` but not `config/workspace.json` (see "I
forgot my workspace password" above). Before #807 this case only said "Could not open the
workspace."

What to do:

- **Do not create a new workspace**, and do not delete anything: a new workspace gets a new key,
  and the documents and data you have can then never be opened.
- Look for the file: in the recycle bin or trash, in a sync tool's deleted or conflict files, or in
  the folder you moved an old workspace into. Put it back as `config/workspace.json` and unlock
  again.
- Otherwise restore `config/workspace.json` from a backup of this same workspace, and unlock with
  the password the workspace had when that backup was made. A `workspace.json` from another
  workspace opens nothing: the lock screen then reads it as a wrong password or as damaged data.
  One exception: a backup made before the first password change on a workspace that an older
  version created belongs only with the `workspace/` folder of that same backup.

---

## "The file that holds your workspace's key (config/workspace.json) can't be read, and the encrypted workspace file isn't on the drive"

You see this on the unlock screen, whatever password you type, when `config/workspace.json` is on
the drive but can't be read, and the workspace's encrypted file, `workspace/hilbertraum.sqlite.enc`,
is not there. The create step shows it too when such a file appears on the drive while it is open.
No password can open anything then: the key file holds the key, and the encrypted
file holds the data. The lock screen does not offer a new workspace either, because other parts of
the old one may still be on the drive: a `workspace/hilbertraum.sqlite.recovery` (the readable copy
a session left, see "The encrypted workspace file was missing from the drive" above), a
`workspace/hilbertraum.sqlite.enc.new`, or your stored documents in `workspace/documents/`. Before
#955 this case only said "Could not open the workspace."

What to do:

- **Don't delete the key file**, and keep a copy of it. It can be damaged in a way that can be
  repaired: a key file that was edited by hand or by a tool (a bracket removed, text a sync tool
  added) can often be put right. (A UTF-8 byte-order mark that an editor such as Windows PowerShell
  5.1 or an older Notepad adds no longer makes the file unreadable, issue #974. A file saved as
  UTF-16, the default of PowerShell 5.1's `>` and `Out-File`, still does.)
- Look for the encrypted file first, as "Your password is correct, but the encrypted workspace file
  is missing from the drive" above describes: the recycle bin or trash, a sync tool's deleted or
  conflict files, a `FOUND.000` folder. Put it back as `workspace/hilbertraum.sqlite.enc`.
- Otherwise restore both, `config/workspace.json` and the `workspace/` folder, from a backup of this
  workspace, and unlock with the password it had when the backup was made.
- To start over instead, set the old workspace aside as "I forgot my workspace password" above
  describes: quit HilbertRaum and move **both** `config/workspace.json` and the whole `workspace/`
  folder off the drive, together. With only the key file moved, the rest of the old workspace stays
  in `workspace/`, and the new workspace would remove parts of it as leftovers.

---

## "Could not create the workspace."

You see this on the lock screen's "Create your password" step when the new workspace could not be
written to the drive: the drive is full or write-protected, or another program, often an antivirus
program, held one of the new files.

What to do:

- Free some space or close that program, then press **Create workspace** again.
- If the lock screen then says "A workspace already exists on this drive, so no new one was created"
  and shows **Unlock your workspace**, the first try got far enough to save the workspace's key file:
  unlock with the password you chose the first time (a different one typed on the retry does not
  open it). Restarting HilbertRaum shows the same unlock screen.
- If it keeps failing, check that the drive is writable on this computer (not locked, not mounted
  read-only) and has free space.

If the lock screen switched to **Unlock your workspace** because a `config/workspace.json` was put on
the drive by mistake while the create step was open, and you removed that file again, restart
HilbertRaum to get the create step back: until then every unlock says "Could not open the workspace."

---

## Files named `….quarantine` in the workspace folder

`workspace/hilbertraum.sqlite.quarantine` (with `-wal`, `-shm` or `-journal` files of the same name
beside it), or
`hilbertraum.sqlite.recovery.quarantine`, or the same names ending `-1`, `-2` and so on, were set aside
when a workspace was created on this drive. There was no workspace yet, but a database file from an
earlier one (or one a person or another program left there) was in the workspace folder, and the app
creates a new workspace only from scratch: it moved those files aside instead of using them, and never
writes over one it set aside before.

**Keep them unless you are sure you don't need them.** They may be the only copy of an earlier
workspace on this drive: its chats, documents and settings. They do no harm where they are: your
current workspace does not use them, and nothing in HilbertRaum reads or removes them.

**These files are not encrypted**, so anyone with the drive can read them. To keep the data safe,
copy them all together somewhere you trust (an SQLite tool opens the `.quarantine` file, with the
`-wal`, `-shm` and `-journal` files beside it). Only if you are sure you will never need that data, quit HilbertRaum and delete them from
the `workspace/` folder. Deleting is permanent: the app keeps no other copy.

---

## "Could not open the workspace yet: another program is holding a recovery file"

You see this on the unlock screen when a previous session's lock did not finish (see "Could
not lock the workspace" above) and the app kept your newest data as a recovery file to secure
at the next unlock — but another program on your computer is holding that file open, so the app
cannot move it into place. Opening the workspace anyway would fall back to the older,
already-secured copy and lose the newest changes, so the app **refuses to open until the hold
clears**. Your data is safe; nothing is deleted.

This is almost always antivirus or a search indexer scanning the drive, or a file-manager
window left open on the `workspace` folder — most common on Windows.

What to do:

- Close anything that might be scanning or reading the drive: antivirus, the search indexer,
  and any Explorer / Finder window showing the `workspace` folder.
- Wait a few seconds and press **Unlock** again with your usual password. Each unlock retries
  the recovery, so once the hold is gone it succeeds and your newest data is restored.
- If it keeps happening, quit the app, safely eject and re-attach the drive (which releases any
  lingering handle), then start the app and unlock.

The same message also appears when the workspace's encrypted file is missing and the app cannot
yet set aside the copy your last session left (see "The encrypted workspace file was missing from
the drive" above), usually because the drive is full or another program is reading the workspace:
free some space or close that program, then unlock again.

**If it comes back at every unlock, however long you wait,** and your `workspace` folder is a link
(a junction or a symbolic link) to a folder somewhere else, no program is holding anything. With
the encrypted file missing and a last session that ended without a lock, the app first has to fold
that session's last changes (the `hilbertraum.sqlite-wal` file) into the copy it keeps, and it
never writes through a link before you have typed your password. It keeps all your files as they
are and refuses to open, at every start and every unlock, until `workspace` is a real folder again
(see `docs/known-limitations.md`). Your data is safe. To get out of it without changing any file:

1. Quit HilbertRaum.
2. Copy the folder the link leads to, whole and as it is, to a new folder at the drive's root, for
   example `workspace-copy`: every file in it (`hilbertraum.sqlite`, `hilbertraum.sqlite-wal`,
   `hilbertraum.sqlite-shm` and the rest) and its `documents` and `images` folders. Don't open or
   change any of the files. The drive needs room for the copy.
3. Remove only the link itself, never the folder it leads to. On Windows, `rmdir workspace` in a
   Command Prompt at the drive's root removes a junction or a folder link and leaves the folder it
   leads to alone. On macOS and Linux, `rm workspace` (no slash at the end, no `-r`) removes a
   symbolic link.
4. Rename `workspace-copy` to `workspace`, start HilbertRaum and unlock with your usual password.
   The app keeps the copy and encrypts it again, as "The encrypted workspace file was missing from
   the drive" above describes.
5. Leave the folder the link led to as it is until the workspace has opened and you have locked it
   once. After that it holds an old state of the workspace, **not encrypted**: delete it once you
   no longer need it.

---

## "The model is busy" — one job at a time

HilbertRaum runs **one** local model, and it does **one job at a time**. When you start something
that would need the model while it is already working, the app says so and does nothing, rather
than running both at half speed. You will see one of these:

- **"An answer is being written right now."** — a chat answer is streaming. Wait for it, or press
  **Stop** in the chat.
- **"A document task is using the model."** — a summary, comparison, translation or deep-index
  build is running or queued. Wait for it, or cancel it from the document.
- **"A skill is working on a document."** — a skill run (for example *Redact document* or an edit)
  is in flight. Wait for it, or press **Cancel** in the run bar at the bottom of the chat.
- **"A hardware benchmark is measuring this computer right now."** — a benchmark is running. It is
  short; try again in a moment.

Nothing is lost when you see one of these: the thing you started simply did not start. Try it
again once the other job finishes.

Two deliberate exceptions:

- **Chatting is never blocked by the benchmark.** The benchmark gives way instead — if you send a
  message while it is running, it finishes without its speed reading and says so on the Diagnostics
  card ("Text-generation speed was not measured this time…"). Run it again when nothing else is
  using the model if you want the full reading; the RAM, CPU and drive figures are unaffected.
- **Chatting while a deep index is building** is allowed. That build pauses itself for your
  question and resumes afterwards.

---

## The app feels slow

- **Slow drive:** running from a slow USB stick makes model loading and indexing sluggish. Use
  a fast USB 3 / SSD drive, or copy the drive's contents to your computer. **Settings →
  Diagnostics (advanced)** shows the drive's **measured read speed** (taken from real model
  loads — the number that decides how long model starts take) and its write speed, and warns
  when the measured read speed means model starts will be slow.
- **Heavy model for your laptop:** pick the **Recommended** model on the AI Model screen. The
  benchmark suggests a model that suits your RAM/CPU. Larger models are more capable but slower.
- **First start of a model** is always slower (it loads into memory); later prompts are faster.
- **Graphics acceleration:** on most computers with a graphics card, responses are
  automatically accelerated — nothing to configure. The **Settings → Diagnostics (advanced)**
  *Acceleration* line shows whether your graphics card is being used. Quicker check: the small
  grey note in the Chat screen's header says the same — `model · GPU (…)` or `model · CPU`.
  If it reads **CPU (compatibility mode)**, see the next section.

---

## "Switched to compatibility mode" — what does that mean?

Nothing is broken. The app tried to use your graphics card to speed up responses, hit a
stability issue (often an outdated graphics driver), and automatically switched to
**compatibility mode** — responses now run on your processor, which works on every machine.
Everything keeps working; responses may just be a bit slower.

- You don't have to do anything. The app remembers this choice so it doesn't retry on every
  start. The Chat screen's header note reads **CPU (compatibility mode)** while the choice is
  in effect, so you can always tell — even days later, when the one-line note is long gone.
- If you update your graphics driver later, open **Settings → Diagnostics (advanced) → Try GPU
  again** to let the app use the graphics card again.
- The choice is kept together with the build of the AI engine that was running when it was made.
  When the drive's AI engine is another build the next time the workspace is opened (after an
  engine update, or when the drive moves between a Mac and a Windows or Linux computer, which run
  different builds), the app tries the graphics card once more on its own. If the trouble comes
  back, it switches to compatibility mode again by itself, as the first time. A drive used on both a
  Mac and a Windows computer whose card fails can therefore show the compatibility-mode note once
  after each visit to the other computer.
- You can also turn acceleration off yourself under **Settings → Use GPU acceleration**
  (it is on by default).

---

## An answer says "Reply stopped", or a question says "Not answered"

That answer ended before it was finished: you pressed **Stop**, stopped or switched the AI model,
locked the workspace, or closed the app while it was being written. Point at the label to see which.
The app ends the answer cleanly, so nothing is wrong with the model:

- **"Reply stopped"** under an answer: the text so far is kept, and the label says it is not the
  whole answer. Ask again if you need the rest. For a bank statement or an invoice, the figures the
  app read from the document still follow the stopped text; they are complete and checked.
- **"Not answered — …"** under a question: no word of the answer had been written yet (on a computer
  without a graphics card, reading a long question can take minutes). The note says why: you stopped
  it, the AI model was stopped, or the workspace was locked or the app closed. Send the question again
  (start a model first if none is running).
- If you pressed **Try again** and then stopped or switched the model, locked the workspace or closed
  the app, the previous complete answer stays — the half-written new one is dropped. If you pressed
  **Stop** on the new answer yourself, the half-written one stays instead.

While an answer is being written, the AI Model screen says so on the running model's card before
you stop or switch it.

---

## "The AI model stopped before the answer was finished"

The AI model's program closed while it was answering — it crashed, or something on the computer
ended it (Task Manager, an antivirus tool, too little free memory). The unfinished answer is not
kept.

- Send your message again. The app restarts the model by itself: on the graphics card in
  compatibility mode (see above), on the processor once per session (see the next section).
- If it keeps happening, a smaller model is the next step — see
  [The app feels slow](#the-app-feels-slow) for what fits your computer.

---

## "The AI model stopped unexpectedly and is starting again"

The model's program crashed while it ran on the processor, or something on the computer ended it.
The app starts it again by itself, once per model each time you open the app. Wait until the AI
Model screen says **Running**, then send your message again.

If the same model stops a second time, the app leaves it stopped and says **"The AI model stopped
unexpectedly again, so it was not restarted."** Starting it over and over would not help. Open the
**AI Model** screen and choose **Use this model** when you are ready. If it keeps crashing, close
other programs to free memory, or pick a smaller model.

---

## "The AI engine could not read one of its files just now"

Before it starts the AI engine (or the voice engine, or the knowledge-pack tools), HilbertRaum checks
every file the engine was installed with. This message means one of them could not be read at that
moment. Most often another program is holding it, such as an antivirus scan that is checking the
file. Nothing is blamed and nothing is remembered: the graphics card and the model are not marked as
faulty.

**Fix:**
1. Wait a minute.
2. Start the model again. Sending the question again is not enough: the answers stay simulated until the
   model starts again. On the **AI Model** screen (the notice's button opens it), choose **Stop
   runtime**, then **Use this model**. Locking and unlocking the workspace works too.

A translation, an audio import, a dictation or an image question can simply be tried again.

If the message keeps coming back, the file is not just busy:
- Something keeps refusing it, such as a security product that blocks the file without removing it, or
  a changed file permission. Allow the engine folder (`runtime/` on the drive) in that program, or
  restore the file's permission.
- The app cannot repair this on its own: the engine's files are not damaged, only refused.

If a file is missing instead, the AI Model screen offers **Install again** — see "The AI engine can't run
on this computer" above. The same happens when the drive itself fails to read one of the engine's
files or its install record (a worn or failing USB stick, for example): that counts as damaged, not
as busy, so this message does not come back at every start; the AI Model screen says the engine's
files are damaged and offers **Install again**, which puts a fresh copy on the drive. If the drive
keeps failing, it may be wearing out: copy what you need off it while it still reads (see also the
section on Windows asking to scan and fix the drive, below). On Windows a failing drive can also
report an error the app does not recognise; that still shows this message.

---

## The AI Model screen says "Not responding"

The model is running but has stopped answering: it failed a quick check, or an answer on it waited
too long for the model. Choose **Restart** on its card. An answer being written at that moment ends,
and its text so far is kept.

The app never restarts it on its own, because a model that is just slow — a long document on a
computer without a graphics card — can look the same from outside. If **Not responding** comes back
often, close other programs, or pick a smaller model.

---

## "The AI model is starting. Try again in a moment."

A model start is under way. Before loading, the app checks the model's files — on a drive just
copied to another computer that can take a few minutes. Questions and document tasks wait for it:
send again once Chat shows the message box. Nothing needs to be started by hand.

---

## Importing a PDF didn't extract any text

Some PDFs are scanned images with no embedded text. The app detects this and marks the file
*"This PDF looks like a scan"* — use the row's **Make searchable (OCR)** action to read the
text locally (German + English; needs the drive's `ocr/` language files; runs a couple of
seconds per page). A PDF that mixes real text pages with scanned pages indexes its text pages
right away, and its row says how many pages are scanned without readable text yet; **Make
searchable (OCR)** in the row's **⋯** menu reads just those pages. A PDF added before the app
could do this shows its scanned pages after one **Re-index**.

A scan attached in a **chat** fails the same way, and the chat offers **Go to Documents**: run
**Make searchable (OCR)** on its row there, and the file joins that chat by itself — no need to
attach it again. **Back to chat** at the top of Documents returns you to the conversation. Such
a row has no **Try again**: it would read the same pictures and fail again.

If the row says *"…needs the OCR files, which are not on this drive"*, the drive has no OCR
language files yet (commercially-built drives already include them). Use the row's **Download
OCR files** button (or *"Text recognition for scans and photos (optional)"* on the **AI Model**
screen): confirm the files (German, English and the page-orientation data, about 8.6 MB), and once they are downloaded and
checked, text recognition starts **without a restart** — the row then offers **Make searchable
(OCR)**. A photo that failed for the same reason reads with **Try again** afterwards. The download
follows the usual gates: if the button is greyed out, the drive policy or **Settings → Allow
internet access for downloads and updates** is blocking downloads, and the row says which.

Without internet (or on a drive you set up yourself), add the files instead by re-running
`prepare-drive --with-assets`, or fetch only the OCR family with `fetch-runtime --family ocr`
(`.ps1 -Family ocr` on Windows) — see [`packaging.md`](packaging.md). **Files added this way
while the app is running are noticed at the next start** — restart the app after adding them.
A drive set up with an older version of the app is fine: when the drive's OCR download list
(`model-manifests/runtime-sources.yaml`) lacks a file this version uses, or names another
version of it, the app takes that file from its own list (it checks every file against checksums
built into it). If the row still names only this setup route and offers no download button,
neither list carries the right files, which points to a damaged app folder. Copy this version of
HilbertRaum onto the drive again, or refresh the drive's list with `prepare-drive` from the
matching release and then use the script route (the script reads the drive's list, so on its own
it fetches only what that older list names).

---

## "Text recognition (OCR) could not start"

**Documents** says this when the text-recognition files are installed but text recognition could not
start. Until it is fixed, photos are stored without readable text and scans can't be made searchable.

- **Download OCR files stands under the message:** the German or the English file on the drive is damaged,
  for example by a copy that was cut short. Both languages are off until it is replaced. Choose the button
  and confirm the files; text recognition then starts **without a restart**. The same download is on the
  **AI Model** screen, and both need the internet once. Afterwards, use **Re-index** on photos you added
  meanwhile. On a drive you set up yourself, running `fetch-runtime --family ocr` again also works: it
  replaces a file that does not match its checksum. Restart the app after it.
- **There is no button:** restart the app first. Another program, such as an antivirus scan, may have held
  a file while the app started, and the app tries again only at its next start. If the message comes back,
  copy this version of HilbertRaum onto the drive again: a file of the app itself may be missing.
- **You added a file for another language to `ocr/` yourself:** one that holds no usable data is left out,
  and text recognition goes on with the rest; the log names it ("OCR language files left out"). A file the
  recognizer cannot run, such as one from `tessdata_best`, still stops text recognition. Remove it or
  replace it, then restart the app.

---

## OCR text is nonsense, or the row says "Text recognition was unsure"

Text recognition reports how sure it was of each page. When it was unsure of some, the
document's row says so and its **Preview** names the usual causes:

- **The page is sideways or upside down.** The app turns such pages upright by itself when the
  drive has the page-orientation data (`ocr/osd.traineddata.gz`). On a drive with only the
  German and English files, the **AI Model** screen offers it as *"Turning sideways scans upright
  needs one more OCR file"*; download it, then use **Read again (OCR)**. For a very faint or nearly
  empty page the check cannot decide; turn the page in a PDF viewer until the text reads normally,
  save, add the saved copy, and run **Make searchable (OCR)** on it.
- **The original is blurry, skewed or handwritten.** Scan it again at a higher resolution (300
  DPI is a good default) and add the new scan; handwriting is read poorly in general.
- **The text is in another language.** Only German and English are included; other languages,
  and especially other scripts, read poorly or not at all.

**Read again (OCR)** reads the pages again with what is on the drive now; it helps after you added
the orientation data, not on an unchanged blurry scan.

---

## A document failed to import

Open **Documents** to see the per-file error. Common causes: an unsupported file type, a
corrupted file, or a password-protected document. Supported types: txt, md, pdf, docx,
csv/tsv, audio recordings (wav, mp3, flac, ogg — needs the speech model), and photos of
pages (png, jpg, jpeg — needs the OCR files). Other files in the same import still succeed.

### "On Windows, the voice engine cannot open the transcription model because a folder or file name in the model’s path contains …"

A folder or the file name in the path of the speech model or its voice-activity model (its
`local_path` below `models/`) has an umlaut, an accent or another non-ASCII character, which the
pinned voice engine cannot read on Windows (#869). The models that come with the app are stored
under plain ASCII paths, so this only happens with a model you added through your own manifest.
Move the model file to a path of plain letters, digits, `-`, `_` and `.` below `models/`, change
its `local_path` in the manifest to match, then re-index the recording (or dictate again). The app's own folders may have any name (for example app data under
`C:\Users\Jürgen\AppData\Roaming\HilbertRaum`), and so may your recordings: a recording whose
name the voice engine cannot read is copied into the workspace for the transcription and shredded
right after.

---

## "The app could not start"

HilbertRaum shows this when it could not finish starting (#1024). Nothing can be opened in this run,
so the screen has no password field. Under the title it says what went wrong and what helps:

- **"HilbertRaum can’t write to this drive"**: at the top of the drive the app needs its folders
  `workspace`, `models`, `logs` and `config`, and the drive refused to create one. Check that the
  drive isn’t write-protected: some USB sticks and SD cards have a small lock switch on the side. On
  Windows, check that your account may create folders there (right-click the drive or the folder →
  **Properties → Security**: "Create folders / append data" must not be denied). On Linux or macOS,
  check that the drive isn’t mounted read-only and that you can write to it. Then start the app
  again.
- **"The drive is full"**: free some space on the drive, then start the app again.
- **"Something stopped HilbertRaum while it was starting"**: check that the drive is still
  connected and that it can be written to, then start the app again.

When HilbertRaum keeps your data on the computer, the same three say "its data folder on this computer",
"This computer has no free storage space left" and "Check that this computer has free storage space".
The folder is then in your user account (on Windows `%APPDATA%\@hilbertraum\desktop`), and the table
below is about that folder instead of a drive.

The **error code** under the text says more:

| Code | What it means |
|---|---|
| `EPERM`, `EACCES`, `EROFS` | The drive refused the write: a lock switch, an access rule, a read-only mount. `EPERM` and `EACCES` can also come from a security program that guards folders (for example Windows **Controlled folder access**, or an antivirus): allow HilbertRaum there, or start it from a drive the program does not guard. |
| `ENOSPC` | The drive is full. |
| `ENOENT` | The drive, or the folder the app was started for, is not there any more (a stick pulled out while the app started, a drive letter that no longer exists). |
| `EEXIST`, `ENOTDIR` | A file sits where one of the app’s folders (`workspace`, `models`, `logs`, `config`) should be. Rename or move that file. |
| `SQLITE_…` | A developer workspace that is not encrypted could not be opened. |
| Anything else, or no code | Most likely a fault in this version of the app. Start it again; if it keeps happening, report it with **Copy details for support**. |

**Copy details for support** copies this run’s log lines, the same lines **Settings → Diagnostics
(advanced) → Recent logs → Copy** hands out, with your drive and home folder shown as `<drive>` and
`<home>` (see "Where are my data and logs?" below). Paste them into your support request. On an
encrypted workspace these lines exist only while the app is open: nothing is written to `logs/`
before an unlock, so copy them before you close the app.

---

## The app won't start from the drive

- Use the **launcher** at the drive root (`Start HilbertRaum`) rather than opening the
  `.exe`/`.app` directly — the launcher points the app at the drive's workspace.
- If you saw a security warning, follow **"Windows protected your PC" / "macOS cannot open the app"**
  above.
- On Linux, see **"Linux: the AppImage does not start"** above.
- On Windows, the portable `.exe` may take a few seconds on first launch — wait for the window.
- On macOS, the launcher unpacks the app once from the drive's `.app.zip` into
  `~/Library/Caches/HilbertRaum/` on this Mac (a folder named after the zip) and starts it from
  there; your workspace stays on the drive. If it says **"found no .app inside it"** or that the
  app inside it **"lacks its program file"**, the zip on the drive is damaged: copy it to the drive
  again. If it says **"Could not unpack all of …"**, the drive was removed while the app was being
  unpacked, or the zip on the drive is damaged: check that the drive is connected and start again, and
  if the message comes back, copy the zip to the drive again. If it says the app unpacked earlier
  **"is incomplete"**, delete the folder it names (in
  Finder: **Go → Go to Folder…**, paste the path); the next start unpacks a fresh copy. If it
  says **"An earlier unpack at … could not be removed"**, delete the folder it names the same way
  (macOS asks for an administrator password when a start with `sudo` made it), then start again.
  If it says **"Could not create …"**, free space on this Mac's disk, or check that you can write
  to `~/Library/Caches/HilbertRaum/` (or the folder that holds it), then start again.
  A launcher that stops with **"Could not unpack …"** and speaks of free space, after a long wait,
  has often run out of disk space too: free space first.
  Double-clicked the launcher again while it was unpacking?
  Both windows unpack, and the app opens once. An older launcher could keep an incomplete copy when
  that happened, and up to version 0.1.66 also when the drive was removed during the first start or
  the zip on the drive was damaged. If the app quits right away every time on this Mac, or macOS says
  that HilbertRaum "cannot be opened because of a problem", delete the folder named after the zip in
  `~/Library/Caches/HilbertRaum/` the same way; the next start unpacks a fresh copy.
- On macOS, HilbertRaum opens with **"Start HilbertRaum on the drive"** instead of the unlock screen
  (or the first-run setup): this copy was opened from its folder on this Mac (for example from the
  Dock), not through the launcher, so it can't open the workspace on your drive. Choose **Quit
  HilbertRaum**, then double-click `Start HilbertRaum` on the drive. **Use a workspace on this
  computer instead** opens a separate workspace on this Mac and changes nothing on the drive.
- Check that the drive has free space and is writable. The app shows a friendly note on the Home
  screen if the drive is read-only, low on space, or slow (none of these block you, except a drive
  the app cannot create its folders on: see **"The app could not start"** above).
- If the drive was just prepared, confirm `config/drive.json` exists at the drive root.
- Right after **Go back to version {version}**, the previous version doesn't start: see "The previous
  version doesn't start after Go back" under "Going back to the previous version" below.

---

## Two app versions on the drive

The launcher stopped with **"More than one HilbertRaum app was found on this drive"** and a
list of files. An update left the previous app beside the new one — two
`HilbertRaum-<version>-portable.exe` files, two `.AppImage` files, or an extracted
`HilbertRaum.app` next to a `.app.zip`. The launcher refuses to start **either**: an older
build running beside a newer one can destroy the workspace (see "Your password is correct, but
the workspace data on the drive is damaged" above). It never deletes anything for you.

What to do: keep only the newest version and delete every other HilbertRaum app file at the
drive root — on macOS also the extracted `HilbertRaum.app` when a `.app.zip` is present (the
launcher runs the zip's copy from its local cache, unpacking it first if needed) — then
double-click the launcher again.

The refusal ends with two more lines: "If this appeared after an update, do not delete anything
yet. See READ ME FIRST.txt on the drive." After copying a new version onto the drive by hand
([`drive-layout.md`](drive-layout.md), "Updating a drive"), do as described above.

**After an update.** An update installed from inside HilbertRaum moves the previous app into
`updates/previous/` and the new one to the drive's top level, and the next start finishes an update
that was cut short. Two versions can be left side by side only in a rare case: the launcher was
started several times within a split second while the update was moving the apps. Then do not delete
anything yet:

1. Run the launcher with `/check` (Windows) or `--check` (Mac, Linux) as below, copy what it prints,
   and ask for support; attach the file `updates/update.log` from the drive. Keep `updates/` on the
   drive as it is: support needs it.
2. If you cannot reach support, keep the newest version (the higher version number in the file name)
   and delete the older app file at the drive's top level, as described above, then start again. Your
   workspace is not changed by this.

To see which app the launcher would start **without** starting it, run it with `/check` on
Windows (`"Start HilbertRaum.cmd" /check` in a Command Prompt opened at the drive root) or
`--check` on macOS/Linux (`./"Start HilbertRaum.command" --check`, `./start-hilbertraum.sh
--check`). It prints the drive root, the drive's folder of model descriptions (`model-manifests`; the
app reads its own descriptions first), the app it resolved and the drive's support log
(`updates/update.log`, or "none on this drive"), then "Nothing was started". It moves, writes and
starts nothing, so it names the app at the drive's top level, and that is not always the one a
start would start: while an update is in progress (`updates/applying/` exists) a start resumes the
update instead; the third start of a newly installed version that has not yet opened can go back to
the previous version kept in `updates/previous/`; and when the top level holds no app but
`updates/previous/` does, a start brings that one back, where the check says it found no app.

---

## The launcher says an update could not continue, or a version did not open

After an update installed from inside the app (**Restart and update**), the launcher at the drive's
top level can print one of three messages before it starts the app. Each ends with "Your workspace is
unchanged. See READ ME FIRST.txt on the drive." The drive's support log usually says which case it was
(on a write-protected drive the launcher cannot add its line): run the launcher with `--check`
(`/check` on Windows, see "Two app versions on the drive" above) and copy what it prints for a support
request; the code after each heading below is the one the log names. The launcher counts a new
version's starts on the drive, whichever computer they were made on, until the version first opens.

**"The update in progress could not continue from here."** (`UPD-LAUNCH-FALLTHROUGH`) An update was cut
short, for example by switching the computer off or pulling the drive while it ran. The launcher
normally finishes it at the next start; this time it could not, because the update's script for this
kind of computer is no longer on the drive (a security program may have removed it, or the update's
last step was held up on a Windows, Mac or Linux computer of another kind), because the drive cannot
be written (a USB stick or SD card with its lock switch on), or because it has already tried three
times. It then starts the app it finds on the drive, as it is. What
to do: if HilbertRaum then offers **Continue the update**, choose it: HilbertRaum closes, finishes the
update from this computer and opens again. If the update was started on another kind of computer,
you can also start the drive there once so the update finishes; if the drive is write-protected, make
it writable and start again (below); otherwise keep the drive as it is and ask for support with the
log.

**"HilbertRaum did not open properly after three tries, and no earlier version on this drive can be
started instead."** (`UPD-LAUNCH-NOTHING-TO-RESTORE`) A newly installed version was started from the
drive twice without opening, and this is the third such start or a later one. The launcher would then go back to the
version before it, but the drive holds none it can use. It starts the new version again (on Windows after you press a key), and shows
the message at each start until that version opens. What to do: look for what stops it on this
computer: a security warning or block ("Windows protected your PC" / "macOS cannot open the app"
above), an antivirus that quarantined it, or on Linux the cases under "Linux: the AppImage does not
start".

**"This version of HilbertRaum did not open properly after three tries, but it has opened before. Use
the computer where it opened."** (`UPD-LAUNCH-CANT-START`) The newly installed version did not open in
three starts from the drive, but it has opened since the update, usually on another computer (the
launcher cannot tell which). So it does not go back to the earlier version; it starts the new one
again (on Windows after you press a key). What to do: use the drive on a computer where it opened; on
this computer, look for what stops it, as for the message above.

**An update on a drive that cannot be written.** An update in progress cannot go on while the drive is
write-protected: a USB stick or SD card with its lock switch on, a computer whose rules make USB drives
read-only, or a drive that is only open for reading. The launcher then prints the first message above
and starts the app as it is. HilbertRaum opens, but it cannot save anything to the drive, and **Continue
the update** refuses with a message that HilbertRaum can't write to the drive (`UPD-DRIVE-READ-ONLY`
or `UPD-CANT-WRITE-DRIVE`). An update message you close can come back at the next start, because HilbertRaum cannot note on the
drive that you closed it. What to do: make the drive writable (switch the lock off, use a computer
that allows writing to USB drives, or ask your IT administrator), then start HilbertRaum from the drive
again: the update goes on by itself.

---

## Update messages and their reference codes

An update message in the app shows a reference code as the last line of its **Details for support**
part: **Reference: UPD-…**. **What you can do** under the message says, in the app's language, what to
do. The tables below repeat that for every code, so the answer is on the drive even when the internet
or the update page cannot be reached. The three questions HilbertRaum may ask before an update
(`UPD-RESTART`, `UPD-RESTART-TASK-RUNNING`, `UPD-RESTART-UNSAVED`) show no reference; their codes
appear only in a support conversation. Messages that carry **Copy update details for
support** put plain text about the drive's update state on the clipboard for a support request
([`PRIVACY.md`](../PRIVACY.md), on a drive in its `docs` folder, says what it holds); the same button
stands in **Settings → Updates** and on the unlock screen under **Updates and help…**. "Your workspace
is unchanged" in a message means just that: the update did not change the workspace (the new version
changes it only when it first opens it).

### Installing an update from a file

| Reference | What it means | What to do |
|---|---|---|
| `UPD-NOT-AVAILABLE` | This copy of HilbertRaum can’t install update files (a copy built without the project's update keys). | Download the new version from where you got this copy and use it in place of this one. |
| `UPD-NOT-A-DRIVE` | This copy isn't running from a drive set up for HilbertRaum. | Quit it and double-click **Start HilbertRaum** on the drive, then install the update there; without such a drive, download the new version and use it in place of this copy. |
| `UPD-MAC-CACHE-COPY` | On a Mac, this copy was started from this computer (for example from the Dock), not from the drive, so it can't open the workspace on the drive. | **Quit HilbertRaum**, then double-click **Start HilbertRaum** on the drive. See "The app won't start from the drive" above. |
| `UPD-POLICY-MANAGED` | The drive's policy blocks updates: your organization manages them. | Ask your IT administrator. |
| `UPD-POLICY-INVALID` | The drive's policy has an invalid value for updates. | Ask your IT administrator; if you manage the drive yourself, correct the `updates` entry in `config/policy.json` ([`user-guide.md`](user-guide.md) §14). |
| `UPD-ABOVE-MAX-VERSION` | Your organization allows updates on this drive only up to a version below this file's. | Ask your IT administrator, or install an update up to the version the message names. |
| `UPD-IN-PROGRESS` | An update of this drive was started and isn't finished; it has to be finished first. | Choose **Continue the update**, or quit HilbertRaum and double-click **Start HilbertRaum** on the drive. |
| `UPD-OLDER-THAN-DRIVE` | This drive already has a newer version of HilbertRaum than the copy you are using. | Quit HilbertRaum, then double-click **Start HilbertRaum** on the drive. |
| `UPD-SYNCED-FOLDER` | The HilbertRaum folder is kept in sync with an online storage service (OneDrive, iCloud or Dropbox, for example). Nothing was installed. | Quit HilbertRaum, move the whole HilbertRaum folder to a USB drive or to a folder that isn't synced, start it from there and try again. |
| `UPD-PATH-TOO-LONG` | On Windows, the HilbertRaum folder is too deep inside other folders for the update. | Quit HilbertRaum, move the whole HilbertRaum folder closer to the top of the drive, start it from there and try again. |
| `UPD-DRIVE-READ-ONLY` | HilbertRaum can't write to this drive. | Check the drive's lock switch and that you may create folders on it; on a computer that doesn't allow writing to USB drives, use another computer or ask your IT administrator. |
| `UPD-DRIVE-FULL` | There isn't enough free space on the drive for the update (the message names both sizes). | Free up space on the drive, then try again. Don't delete the `workspace` folder. |
| `UPD-CANT-WRITE-DRIVE` | HilbertRaum couldn't make changes in the drive's `updates` folder. | Check that the drive is connected and writable, then try again; if it keeps happening, a security program may be blocking changes: try another computer or ask your IT administrator. When the message says the `updates` folder is not a normal folder (it is a link or a file), rename it in your file manager. |
| `UPD-CANT-READ-FILE` | The update file couldn't be read. | Check that the stick or network folder it is on is still connected, close programs that may use it, or copy the file to this computer first; then try again. |
| `UPD-NOT-AN-UPDATE` | The file you picked is not a HilbertRaum update file. | Pick the update file: its name normally starts with `HilbertRaum_Update`. |
| `UPD-DOWNLOAD-INCOMPLETE` | The update file is incomplete: the download or the copy stopped before the end. | Download or copy it again, completely, then try again. |
| `UPD-FILE-DAMAGED` | The update file is damaged or wasn't downloaded completely. | Download or copy it again, then try again. |
| `UPD-FILE-TOO-BIG-FOR-DRIVE` | The drive is formatted as FAT32, which can't hold a file of 4 GB or more. | HilbertRaum would have to be set up on a drive formatted as exFAT. Don't reformat this drive without a copy of everything on it: formatting erases the drive. |
| `UPD-NOT-GENUINE` | The file's signature is not valid: HilbertRaum can't confirm it is a genuine update. Nothing was installed. | Delete the file and download the update file again from the update page. |
| `UPD-UNKNOWN-SIGNER` | This version doesn't recognize the file's signature; it may be made for a newer version. | Install the in-between update first (the update page for your version names it). If you don't know where the file came from, don't use it. |
| `UPD-TOO-NEW` | The update file is too new to be installed directly on this version. | Install an in-between update first (the update page for your version names it). |
| `UPD-NEEDS-IN-BETWEEN` | This update needs a newer version than this one first. | Install the in-between update first, then this one. |
| `UPD-FOR-NEWER-HILBERTRAUM` | A HilbertRaum file this version can't use; a newer version may. | Look for the right update file for your version on the update page. |
| `UPD-WRONG-CHANNEL` | Not one of the regular updates (it may be a test version). | Download the regular update file and install that one. |
| `UPD-SAME-OR-OLDER` | The file holds the version this drive already has, or an older one. | Nothing to install. For a newer version, see the update page. |
| `UPD-NO-HELPER` | The file lacks what is needed to install it on this computer's system: it may be the file for another system. | Download the update file for all systems and pick that one. |
| `UPD-OS-TOO-OLD` | This computer's system is older than the update needs. | Keep using this version here; update the computer's system first to install the update. |
| `UPD-CANT-CHECK-LINUX-FLOOR` | HilbertRaum couldn't check what the update needs on Linux. Nothing was installed. | Start HilbertRaum again and try once more; if that doesn't help, look for the right update file on the update page. |
| `UPD-OTHER-SYSTEM-FLOOR` | A warning, not a refusal: after the update, the drive's HilbertRaum needs at least the systems the message names. | If you also use the drive on a computer with an older system, update that computer first, or don't install this update. |
| `UPD-ISSUED-IN-FUTURE` | A warning: by this computer's date, the update file is dated in the future. | Check the computer's date and time. The update isn't refused because of this. |
| `UPD-OLD-FILE` | A question: by this computer's date, the file is more than a year old, so a newer update may exist. | Look for a newer update file first; to use this one, choose **Use this file anyway**. If the computer's date is wrong, correct it. |

"The update page" is the address the message names under **What you can do** (often with
`/from/<your version>` at its end), also shown in **Settings → Updates** under **How you get
updates**; if it can't be reached, new versions are also listed at
`github.com/HilbertraumAI/HilbertRaum/releases`.

### Installing a prepared update: Restart and update

An imported update is first **prepared** on the drive. It is installed only when you choose **Restart
and update** (or **Continue the update** for one that was started and not finished). Before anything is
installed, HilbertRaum checks the prepared update again on this computer.

| Reference | What it means | What to do |
|---|---|---|
| `UPD-READY` | An update is prepared on this drive. | Choose **Restart and update** to install it, or **Don’t install this update** to remove it from the drive (your update file isn't changed). |
| `UPD-CONTINUE` | An update of this drive was started and isn't finished. | Choose **Continue the update**: HilbertRaum closes, finishes it and opens again. Double-clicking **Start HilbertRaum** on the drive continues it too. |
| `UPD-RESTART` | The question **Restart HilbertRaum now?** HilbertRaum closes, installs the update and opens again by itself; this can take a few minutes, with no HilbertRaum window meanwhile. On a Mac, a Terminal window opens the first time the new version starts and unpacks it. | Confirm with **Restart and update** (or **Continue the update**), and don't unplug the drive until HilbertRaum is open again; leave a Mac's Terminal window open. If HilbertRaum hasn't opened again after that time, double-click **Start HilbertRaum** on the drive. **Not now** changes nothing. |
| `UPD-RESTART-TASK-RUNNING` | The question "A document task is not finished yet.": a document task (reading a scan, a translation) is running or waiting; updating now stops it, and its work so far is lost. | **Let it finish first** keeps that work and changes nothing; start the update again when the task is done. **Update anyway** stops it and goes on. |
| `UPD-RESTART-UNSAVED` | The question "Some review changes could not be saved.": updating now would lose them. | Check that the drive is connected and has free space, then choose **Try again**. **Cancel the update** keeps HilbertRaum open with nothing changed; you can start the update again later. **Update anyway** goes on, and those changes are lost. |
| `UPD-FILE-DAMAGED-ON-DRIVE` | The prepared update is damaged or incomplete on the drive, so it was removed. | Install the update from its update file once more (download it again if you no longer have it). If it keeps happening, a security program may be changing files on the drive: try another computer or ask your IT administrator. |
| `UPD-NOT-DRIVE-APP` | This copy of HilbertRaum isn't the one **Start HilbertRaum** on this drive opens, so it can't install the update. Nothing was changed. | Quit this copy, double-click **Start HilbertRaum** on the drive, and install the update there. |
| `UPD-HELPER-BLOCKED` | The update couldn't start on this computer: a security program (an antivirus program, for example) may be blocking it. Your workspace is unchanged. | **Try again on this computer** (up to three times in all); then restart the computer and start HilbertRaum from the drive to try once more. If it still can't start, finish the update on another computer (start HilbertRaum from the drive there), or ask your IT administrator to allow HilbertRaum to install its updates. |

When the check before **Restart and update** finds that the prepared update doesn't fit this computer
now, the message starts with "The prepared update can’t be installed on this computer right now. It
stays prepared on this drive." and goes on with one of these import codes from the first table:
`UPD-OS-TOO-OLD`, `UPD-CANT-CHECK-LINUX-FLOOR`, `UPD-ABOVE-MAX-VERSION`, `UPD-SAME-OR-OLDER`,
`UPD-UNKNOWN-SIGNER`, `UPD-NEEDS-IN-BETWEEN`, `UPD-TOO-NEW`, `UPD-FOR-NEWER-HILBERTRAUM`,
`UPD-WRONG-CHANNEL` or `UPD-NO-HELPER`. These codes from the first table can also refuse **Restart and
update** or **Continue the update** themselves, with the same meaning and the same advice:
`UPD-NOT-A-DRIVE`, `UPD-NOT-AVAILABLE`, `UPD-IN-PROGRESS`, `UPD-SYNCED-FOLDER`, `UPD-CANT-WRITE-DRIVE`,
`UPD-DRIVE-READ-ONLY`, `UPD-DRIVE-FULL`, `UPD-POLICY-MANAGED`, `UPD-POLICY-INVALID` and
`UPD-OLDER-THAN-DRIVE`. The drive's policy is read again at **Restart and update**, but not at
**Continue the update**: an update that was started is finished whatever the policy says.

### After an update

After an update, HilbertRaum shows one of these at its next start: `UPD-UPDATED` when the update
was installed, another one when it did not end as planned. **Settings → Updates** and the unlock
screen's **Updates and help…** also show the **Last update attempt**.

| Reference | What it means | What to do |
|---|---|---|
| `UPD-UPDATED` | HilbertRaum was updated to the version the message names, for every system on the drive. | Nothing. The first start on each computer can take a little longer. |
| `UPD-FALLBACK` | The new version didn't start properly, so HilbertRaum is back on the previous version on this kind of computer. On a drive that carries the app for several systems (Windows, Mac, Linux), the apps for the other systems stay on the new version. Your workspace is unchanged. | Choose **Try again** and pick the update file once more. If the new version doesn't start then either, the computer's security settings may be stopping it: try another computer or ask your IT administrator. |
| `UPD-FALLBACK-AGAIN` | Once more, the new version didn't start properly. | Ask your IT administrator to allow HilbertRaum on the computer, or install the update on another computer. After the update, the drive starts only on computers that allow the new version. |
| `UPD-BLOCKED` | The computer's security settings stopped the new version from starting. | As for `UPD-FALLBACK-AGAIN`. |
| `UPD-TIMEOUT` | The update isn't finished, because HilbertRaum didn't close in time. | Choose **Continue the update** (close the message first if you can't see the button). If that doesn't help, restart the computer, then double-click **Start HilbertRaum** on the drive. |
| `UPD-IO-ERROR` | Files on the drive couldn't be changed during the update; the drive is back on the previous version. | Check that the drive is connected, writable and has free space; then install the update from its update file once more. If it keeps happening, a security program may be blocking changes: try another computer or ask your IT administrator. |
| `UPD-INCOMPLETE` | The prepared update didn't hold HilbertRaum for every system on the drive (Windows, Mac, Linux), or one of its files was missing or damaged. Nothing was installed. | Install the update once more from the update file for all systems. |
| `UPD-RESTORED` | The new version's files were missing from the drive, so the previous version was started (a security program may have removed them). | Install the update from its update file once more. |
| `UPD-WENT-BACK` | HilbertRaum is back on this version, as you chose. | Nothing. To install the newer version again later, use its update file. |
| `UPD-SYNCED-FOLDER` | The update stopped because the HilbertRaum folder is kept in sync with an online storage service. Nothing was installed. | As in the first table. |
| `UPD-UNKNOWN-RESULT` | The last update attempt ended in a way this version doesn't know (its code is in the message), probably written by a newer version. | To install a newer version, use its update file. |
| `UPD-HELPER-BLOCKED` | The update couldn't start on this computer (the table above). | As above. |
| `UPD-APP-DAMAGED` | "HilbertRaum for {systems} on this drive is damaged or incomplete.": after the update, HilbertRaum compared its apps on the drive with the update they came from, and the app for the systems named (Windows, Mac, Linux) doesn't match, or something other than a file (a folder or a link) stands where that system's start file belongs. | Two steps: first go back to the previous version in **Settings → Updates** (**Go back to version {version}**, below), then install the new version again from its update file; if you no longer have that file, download it from the update page. When **Go back to version {version}** isn't offered, HilbertRaum can't repair this from here: a security program on this computer (an antivirus program, for example) may be changing files on the drive, so try another computer or ask your IT administrator. |

**The "After the update" card.** In the first run after an update, the message "HilbertRaum was
updated to version {version}." stands on the Home screen and at the top of the AI Model screen as one
card. When the new version brings models you can download, or changes something about the models on
your drive, the card also lists them under **{count} new models are available** and **Changes to
your models**; on the Home screen, **Go to AI Model** opens the AI Model screen (at **Browse models**
when new models are listed). Downloading a model needs internet access. The card's lines about models
stay at later starts until you close the card with **Dismiss** (x) on this computer. What its lines
mean:

- "… must be downloaded again after the update": the new version needs other files for that model
  than the ones on the drive; the model can't be used until they are downloaded, at the model under
  **On this drive** on the AI Model screen (or under **Browse models**).
- "… is no longer available for download. The copy on this drive keeps working.": nothing to do.
- "HilbertRaum now includes a model with the same ID as your own model definition {id}, and uses its
  own.": you once added a model definition of your own, as a file of its own in the drive's
  `model-manifests` folder, under an ID that HilbertRaum now ships itself. HilbertRaum uses its own. To
  keep using yours, save your file under a different ID (its `id:` line). A change you made inside one
  of HilbertRaum's own model definitions, or a copy of one under the same ID, gets no line: HilbertRaum
  uses its own definition.
- "This update also brings a new AI engine.": the new version is built for a newer AI engine (or voice
  engine) than the one on the drive, and offers **Download AI engine** and **Install AI engine from a
  file…**; until then it keeps working with the current engine. See "The AI engine after an update of
  HilbertRaum" above.

**The new version also updates its own files on the drive** (the guides in `docs`, the list of models
in `model-manifests` and the license files) after its first start. A file you changed is kept as it is.
A file you put back by hand to an older version that HilbertRaum once shipped counts as HilbertRaum's
own, unchanged file and is replaced by the new version's. The start files (**Start HilbertRaum**) are
different: the update itself replaces them, also one you changed (a copy of your changed file is kept
in the drive's `updates/previous` folder), and going back doesn't bring your changes back.

### Going back to the previous version

After an update, **Go back to version {version}** (under **Previous version**) stands in **Settings →
Updates**, on the unlock screen under **Updates and help…**, and on the card shown when HilbertRaum
could not start. It is offered once the new version has started properly on any computer, while the
version before the update is still on the drive (until the next update replaces it), on a drive set up
for HilbertRaum. After a normal start it can take a moment to appear, while HilbertRaum finishes its
work on the drive after the update; on the card shown when HilbertRaum could not start it doesn't wait
for that work. Going back changes the whole drive: every system on it (Windows, Mac, Linux) then has
the previous version, and HilbertRaum's own files on the drive go back with it, except the start files
and a file you changed. Your workspace, your models and the AI engine stay as they are: the previous
version starts the engine it had, and a new engine installed after the update stays on the drive in its
own folder. The result is
`UPD-WENT-BACK` (the table above) when it worked.

When going back can't be done right now, the message starts with "HilbertRaum can’t go back to
version {version} right now. You keep using version {runningVersion}." (when HilbertRaum knows the
version it would go back to) and goes on with one of the codes of the first two tables, with the same
advice (for example `UPD-SYNCED-FOLDER`, `UPD-CANT-WRITE-DRIVE`, `UPD-DRIVE-READ-ONLY`,
`UPD-DRIVE-FULL`, `UPD-POLICY-MANAGED` or `UPD-POLICY-INVALID`). The drive's policy counts here as it
does for an update: a drive whose policy blocks updates, or holds an invalid value for them, can't go
back either; a policy file that is missing or can't be read doesn't stop it. `UPD-IN-PROGRESS` reads
differently when the unfinished change is itself a going back: "Going back to the previous version was
started on this drive and isn’t finished yet. It has to be finished first.", with the advice to choose
**Continue going back to version {version}** (below). The codes of going back itself:

| Reference | What it means | What to do |
|---|---|---|
| `UPD-GO-BACK-NOT-DRIVE-APP` | This copy of HilbertRaum isn't the one **Start HilbertRaum** on this drive opens, so it can't go back. Nothing was changed. | Quit this copy, double-click **Start HilbertRaum** on the drive, and go back to the previous version from there. |
| `UPD-GO-BACK-BLOCKED` | Going back couldn't start on this computer: a security program (an antivirus program, for example) may be blocking it. Your workspace is unchanged. When this happens after HilbertRaum's window has closed (HilbertRaum is still running then), a box says "Going back couldn’t start." and HilbertRaum closes; the next start from the drive shows this message. | **Try again on this computer** (up to three times in all); then restart the computer and start HilbertRaum from the drive to try once more. If it still can't start, use the drive on another computer and go back there, or ask your IT administrator. |
| `UPD-GO-BACK-IO-ERROR` | Going back couldn't be finished, because files on the drive couldn't be changed. You are still on the newer version. Your workspace is unchanged. | Check that the drive is connected, isn't write-protected and has free space; then go back once more in **Settings → Updates** (or, before you unlock, under **Updates and help…**). If it keeps happening, a security program may be blocking changes: try another computer or ask your IT administrator. |
| `UPD-GO-BACK-TIMEOUT` | Going back isn't finished yet, because HilbertRaum didn't close in time. Your workspace is unchanged. | Choose **Continue going back to version {version}** (close the message first if you can't see the button). If that doesn't help, restart the computer, then double-click **Start HilbertRaum** on the drive: that continues it too. |
| `UPD-GO-BACK-SYNCED` | The HilbertRaum folder is kept in sync with an online storage service, so HilbertRaum can't go back there. You are still on the newer version. | Quit HilbertRaum, move the whole HilbertRaum folder to a USB drive or a folder that isn't synced, start it from there and try again. |

A going back that was started and isn't finished shows **Continue going back to version {version}**
(under the code `UPD-CONTINUE`); double-clicking **Start HilbertRaum** on the drive continues it too. While it
stands, a new going back or update answers `UPD-IN-PROGRESS`. After a going back that left the apps
on the newer version (`UPD-GO-BACK-BLOCKED` and `UPD-GO-BACK-SYNCED` stop before the apps are moved;
`UPD-GO-BACK-IO-ERROR` puts back what it had moved), the next start of the newer version sets its own
files on the drive right again, and **Go back to version {version}** is offered again.

**The previous version doesn't start after Go back.** HilbertRaum doesn't check the previous version's
app again before it goes back to it. If that app was damaged while it lay on the drive, it doesn't
start. To get the newer version back on this kind of computer: delete the previous version's app file
for this system at the drive's top level (on Windows `HilbertRaum-<version>-portable.exe`, on a Mac
`HilbertRaum-<version>-mac-arm64.app.zip`, on Linux the `.AppImage`), leave everything in `updates`
as it is, and double-click **Start HilbertRaum**: with no app at the top level for this system, it
brings back the one kept in `updates/previous` (the version you went back from). The other systems'
apps on the drive stay as they are. If you are unsure, run the launcher with `/check` or `--check`
first ("Two app versions on the drive" above) and ask for support.

**The drive record is never written.** After an update, the new version notes on the drive, in
`config/drive-release.json`, that its work on the drive is done. When it can't write that file for a
lasting reason, it does that work again at every start, which checks every app (and, when it gets as
far as building the record, every app again, the start files and the whole `runtime` folder too) and
makes each start slower. **Copy update details
for support** then shows a line
`release-written … result=not-written` with a reason: `not-a-file` (something other than a file, for
example a folder, stands at `config/drive-release.json`: move it away), `not-a-folder` (`config` on the
drive is not a plain folder: ask for support) or `too-large` (the record would be larger than 1 MiB:
ask for support). A drive that can't be written at all is described under "An update on a drive that
cannot be written" above.

**On a Mac, an older HilbertRaum drive unpacks again after a newer one was used.** A Mac keeps the unpacked copies of
HilbertRaum in one folder per Mac account (`~/Library/Caches/HilbertRaum/`). After an update, each
start of the new version removes the unpacked copies of older versions there, except the version
that **Go back to version {version}** would return to. If you use two HilbertRaum drives of different versions under the same
Mac account, the newer one's start therefore removes the older one's copy, and the older drive's next
start unpacks it again (a Terminal window, and a longer start). This costs time only; nothing is lost.
Support may see a line `cache-pruned caches=<n> partials=<n> kept=<n>` in the drive's support log:
`kept` counts copies HilbertRaum could not remove this time; it tries again at the next start.

### Reminders and the drive's policy file

| Reference | What it means | What to do |
|---|---|---|
| `UPD-AGE-REMINDER` | By this computer's date, this version is six months old or more. | Look at the update page for a newer version; if there is one, follow the steps there. If the computer's date is wrong, correct it. |
| `UPD-SUPPORT-ENDED` | By this computer's date, the support period stated at purchase has ended. HilbertRaum keeps working as it is. | Look at the update page for a newer version; if there is one, download its update file and choose **Install update from a file…**. If the computer's date is wrong, correct it. |
| `UPD-SUPPORT-ENDED-LONG-AGO` | As `UPD-SUPPORT-ENDED`, when more than three years have passed since the support period ended (or since this version was built, if that was later); the message names this computer's date. | As for `UPD-SUPPORT-ENDED`. |
| `UPD-POLICY-UNREADABLE` | The drive's policy file (`config/policy.json`) is missing or can't be read. Updates can still be installed. | If your organization manages the drive, tell your IT administrator: a rule that limits updates may no longer apply. Otherwise you can keep using the drive as it is. |

**Hide for 6 months** hides a reminder for six months.

### Messages of the launcher

`UPD-LAUNCH-FALLTHROUGH`, `UPD-LAUNCH-NOTHING-TO-RESTORE` and `UPD-LAUNCH-CANT-START` are the
launcher's three messages, printed in English in its window and named in the drive's support log: see
"The launcher says an update could not continue, or a version did not open" above.

---

## A skill I dropped into the drive isn't doing anything

A skill you add yourself — by copying a folder into the drive's `user-skills/` — **installs switched
off** on purpose, so nothing a file added can run without your say-so. Open **Skills** in the sidebar,
find it in the list, and turn it **on**. (Built-in skills are on already.) If it isn't listed at all,
check that the folder contains a `SKILL.md` file at its top level, then close HilbertRaum and start it
again. The app looks for new skill folders only once each time it starts (soon after you unlock), so
a folder you copy in after that shows up only after a restart.

Put your own skills only in `user-skills/`. HilbertRaum reads its built-in skills from inside the app
itself, not from the drive's `app-skills/` folder, so a skill folder added there is not read. If a newer
version of HilbertRaum brings a built-in skill with the same ID as one of yours, the built-in one is
used and yours is switched off; to keep using yours, give it a different ID.

---

## "Import" rejected my skill package

The app validates a skill package **before** it installs anything, and tells you the reason rather
than installing something unsafe — nothing is written when an import is refused. Common reasons:

- **"A skill must be a .skill.zip file or a folder containing SKILL.md."** — you picked something that
  isn't a skill. Choose a `.skill.zip` file, or a **folder** that has a `SKILL.md` at its top level.
- **"The package does not contain a SKILL.md file."** — the zip/folder is missing the one required
  file. Every skill needs a `SKILL.md`. (A zip made with macOS Finder's "Compress" used to trip this
  wrongly — its hidden `__MACOSX`/`.DS_Store` entries confused the folder detection; fixed in #131,
  Finder zips now import normally.)
- **"The skill manifest is invalid."** / **"The skill id is not a valid name."** — the `SKILL.md`
  header is malformed or the skill's id has unexpected characters. Fix the header and re-import.
- **The package "could not be read as a valid zip…"**, "uses an unsupported … zip format", "contains
  a file whose path escapes the package folder", "a symbolic link", "an embedded archive", or is
  larger / deeper / has more files than allowed — these are the app's **safety checks** on an
  untrusted package. A trustworthy skill won't trip them; re-export it from a reliable source.
- **"A newer version of this skill is already installed…"** — you're importing an **older** version
  over a newer one. The app refuses a downgrade unless **developer mode** is on (Settings).
- **"App-provided skills cannot be changed or deleted."** — the built-in skills are read-only; you can
  turn them off, but not import over or delete them.

---

## A skill shows "Needs newer app"

That skill was built for a **newer version of HilbertRaum** than the one you're running, so its toggle
is greyed out — it stays listed but can't be switched on, suggested, or run. **Update the app** to the
version the skill needs and it becomes available. This is a courtesy check, not an error: nothing is
broken, and your other skills are unaffected.

---

## The skill tool found nothing in my document

A tool like *Bank statement* or *Invoice* reads only what it can **confidently** recognise, and it
**won't invent figures** — if a document doesn't look like the kind it expects, it honestly reports
nothing rather than guessing. A few things to check:

- **Run the reading step first.** Validate / categorise / export work on what was **read** from the
  statement or invoice — if you haven't run the read step yet, the tool will ask you to. Read it
  first, then run the others.
- **The document needs real text.** A scanned PDF (an image) has no text to read — use the document's
  **Make searchable (OCR)** action first (see *Importing a PDF didn't extract any text* above).
- **Unusual layouts read conservatively.** Bank/invoice formats vary a lot; the tools quote only the
  rows and totals they can parse cleanly and skip the rest. That's deliberate honesty, not a failure —
  a partial result is better than a wrong one.
- **A garbled-text invoice is refused, not guessed.** If an invoice's text comes through as jumbled
  glyphs — usually a scanned or oddly-encoded PDF — the *Invoice* tool automatically tries a second,
  layout-aware reading pass; if that still can't be read cleanly it tells you the layout couldn't be
  read rather than quoting figures it may have misread. Use the document's **Make searchable (OCR)**
  action, or re-import the original (a text-based PDF or the source file). Running OCR re-reads the
  document from scratch, so the next question you ask re-extracts from the corrected text — you don't
  need to delete and start over.

---

## Redaction left a name in, or an edit changed nothing

**Redaction** and **Document edit** are **AI-assisted best-effort**, never a guarantee — always review
the saved copy before you share it. If something you expected wasn't handled:

- **A name or address is still there.** Redaction always hides the clearly-shaped data (e-mails, phone
  numbers, IBANs, card numbers, dates, links) with the built-in rules; it only hides **names, addresses,
  and organisation names** when a **chat model is running**. If no model is running, the run tells you so
  ("offline rule-based detection only") and those are left in — start a model on **AI Model** and run it
  again. Even with a model it can miss an unusual spelling; check the copy and, if needed, use **Document
  edit** to remove what's left.
- **The redaction stopped and saved nothing.** If the AI model stops while it checks the document (it
  crashed, stopped responding, or ran into an error), the run says "The AI model stopped before the
  redaction was finished. Nothing was saved." Run it again; if the model is still restarting, the app
  says "The AI model is starting" until it is back. If it keeps happening, restart the model on **AI
  Model**. "Parts of this document are too long for the current model's context window" is rare: the app
  already reads long paragraphs in smaller pieces, and this means even a piece did not fit. Choose a
  larger **context size** on **AI Model**, restart the model, and run the redaction again.
- **A redaction or an edit of a long document takes a while.** The model reads the document in windows
  sized to its context and answers each one in full; on a computer without a graphics card, a long
  document of dense paragraphs can take several minutes. The run bar counts the windows as it goes.
- **"Keep the city" (or similar) wasn't respected.** Say the scope in your own words when you ask
  ("remove names and street addresses, keep the city"). The app never guesses intent — it only hides what
  the model proposes within that scope, then hides each confirmed value **everywhere** it appears.
- **An edit reports text was skipped, or nothing changed.** The edit only changes text it finds
  **exactly** as written — if your wording doesn't match the document verbatim, that change is left alone
  and reported as skipped (nothing else is ever touched). Re-read the passage, copy the exact wording
  (including endings and punctuation), and ask again. A **running model is required** for edits — with no
  model the run asks you to start one rather than doing nothing silently.
- **The saved copy lost its formatting.** A **Word `.docx`** saves as a `.docx` with styles/tables/layout
  intact. **PDFs and other formats save as a `.txt`** (writing back into a PDF isn't supported), and a
  **scanned PDF** only exposes the text the app recognised from the image — redact/edit that from the
  `.txt` output.

---

## The Images screen says it needs a vision model

The **Images** screen ("ask about an image") uses a separate **vision model** that may not be on
your drive. If the screen shows a calm *"Image understanding needs a local vision model on this
drive"* card, choose **Go to AI Model**: it opens the AI Model screen on the vision model. Download
it there — it's an optional download, like the larger chat models, so internet access must be
enabled in Settings (see the User Guide §5). There is nothing to start afterwards: the vision model
has no **Use** button, and its row says the Images screen picks its vision model automatically.
This is **not** OCR: for a scanned PDF or a document you want to search, use the document's
**Make searchable (OCR)** action instead (above).

If you drop a PDF on the Images screen, it says *"This screen reads one picture, not a PDF"* and
offers **Go to Documents**. Add the PDF there; if it is a scan, use **Make searchable (OCR)** on
its row.

---

## Asking about an image is slow / "Starting the vision model…"

That's expected the first time, and on the first question about a large picture:

- **The first question** loads the vision model into memory (a few seconds) and then reads the whole
  picture — reading a full-resolution image is real work for a laptop processor. **Follow-up**
  questions about the *same* image are quicker.
- **A graphics card speeds it up** where available; otherwise it runs on the processor.
- **Memory matters.** The vision model needs about **4–5 GB** on its own, on top of your chat model.
  On a machine with limited RAM, close other heavy apps, or use a smaller chat model while you work
  with images. If your laptop is tight on memory, the AI Model screen won't offer a vision model it
  can't run.
- **One image, one question at a time.** You can only ask one question at a time — wait for the
  current answer (or press **Stop**) before asking the next; a question asked while one is still
  running is declined, not queued. The picture and answers are **never uploaded**; they are saved
  to your image history (under `workspace/images/`, encrypted at rest on an encrypted workspace) so
  you can revisit them, and you can delete any saved analysis at any time from the Images screen.

---

## Windows asks to "scan and fix" the drive

Plugging the drive into a Windows machine sometimes shows *"There's a problem with this drive.
Scan the drive now and fix it?"* This almost always means the drive was **unplugged without a
safe eject** last time — not that the drive is broken.

Why it happens: the drive uses the exFAT filesystem (the one Windows, macOS, and Linux can all
write). exFAT keeps a "cleanly ejected" marker; pulling the drive while anything on it is still
open — including HilbertRaum, which keeps its database on the drive while it runs — leaves the
marker set, and Windows offers a check on the next plug-in.

What to do:

- Letting Windows **scan the drive is safe**. Your workspace database and models are ordinary
  files; the check either finds nothing or repairs filesystem bookkeeping.
- To avoid the prompt — and the small risk a hard unplug always carries on exFAT — make it a
  habit: **quit the app, wait for its window to close, then eject the drive safely** ("Safely
  Remove Hardware" on Windows, Eject in the Finder / your file manager). The app finishes its
  writes and closes its database cleanly when it quits; the safe eject flushes everything else.
- If the scan reports repaired files, or a `FOUND.000` folder appears on the drive, an earlier
  hard unplug interrupted a write. Start the app and check your documents are present. Model
  weight files can always be re-downloaded or re-provisioned if one was damaged; your workspace
  data cannot — which is exactly why the quit-then-eject habit is worth it.
- exFAT has a narrow durability limit that makes the habit matter: a hard power cut immediately
  after the app saves can, on rare occasions, roll that one save back to the previous one. The
  app is built so the **last cleanly locked version of your workspace always survives** such a
  rollback (you never get a corrupt mix), so at worst you lose the changes since that lock —
  the same window a mid-session crash carries. See [`drive-layout.md`](drive-layout.md) under
  **Filesystem** for the detail.

---

## Connecting another app to HilbertRaum (local API)

These cover the optional **Settings → Privacy & data → Local API** feature. If you have not turned
it on, none of them apply. Setup instructions, client examples, and the full HTTP contract are in
[`local-api.md`](local-api.md).

### The app I connected says "connection refused"

Work through these in order:

1. **Is the switch actually on, and did the endpoint start?** The card says *Listening on port …*
   when it is running. If it names a port conflict instead, see below.
2. **Is your workspace unlocked?** The endpoint exists only while it is. Lock or quit stops it.
3. **Are you using `localhost` instead of the address the card shows?** This is the most common
   cause on Windows 11: `localhost` resolves to the IPv6 address `::1` first, and some clients try
   only one of the two. HilbertRaum listens on **both** loopback addresses, but if a machine has
   IPv6 disabled the IPv6 listener cannot be created — a client that only tries `::1` then fails
   while `curl` works. **Paste the exact `http://127.0.0.1:<port>/v1` string from the card** rather
   than typing `localhost`.
4. **Did you change the port and forget to update the app?** The server address changes with it.

### "Another program on this computer is already using this number"

Something else holds the port. The switch stays on — only the bind failed — so just type a
different number in the card (4981, for example) and press **Apply**; the endpoint starts on the
new port straight away. Then paste the new server address into any app you had already connected.

If you were not expecting a conflict, take it seriously before you continue: a program squatting on
the port could be posing as HilbertRaum to collect the access key you are about to paste somewhere.
Find out what is listening first — `netstat -ano | findstr :4980` on Windows, `lsof -i :4980` on
macOS/Linux — and do not distribute your access key until you know.

### Will Windows Firewall / my antivirus complain?

**Windows Firewall does not prompt for this.** It filters traffic crossing the network stack, and a
loopback listener never does — nothing leaves the machine. If you *are* seeing a firewall prompt
naming HilbertRaum, something else is going on and it is worth investigating.

Endpoint-protection (EDR) products are a different matter: some flag any process that opens a
listening socket, whatever the address. That would show up as a "process listening on port 4980"
alert, not a network-traffic one, and it is an accurate description of what the app is doing. If
your organization's tooling objects, the honest answer is to leave the feature off — it is off by
default and nothing else in the app depends on it. A managed drive can also forbid it outright via
the drive policy.

### What the error numbers from my client mean

A connected app usually surfaces an HTTP status. Translated:

| Number | What happened | What to do |
|---|---|---|
| **400** | The request asked for something this endpoint cannot do — tool/function calling, images, more than one answer at a time — or the text did not fit the model's context window. | The message names the field. Turn off tools/function calling in the client; send less text if it is a length problem. |
| **401** | The access key is missing or wrong. | Copy the key again from the card. If you regenerated it, paste the new one into the app. |
| **403** | The request looked like it came from a web page, or was addressed to a hostname the app does not serve. | Use the exact server address from the card. Browser JavaScript cannot use this endpoint by design. |
| **404** | The app asked for a feature this endpoint does not provide. | Only chat completions and a model listing exist. Documents, embeddings, and image features are not exposed. |
| **413** | The request was too large. | Send less text at once. |
| **415** | The app did not send JSON. | Almost always a misconfigured client — check that you selected an OpenAI-compatible mode. |
| **429** | HilbertRaum was busy with another answer, or your own chat interrupted this one. | Wait a moment and try again; the response says how long. |
| **503 "model_not_loaded"** | No model is running — also the answer when you stop the model in HilbertRaum while the app is waiting. | Open HilbertRaum and start a model on the **AI Model** screen. |
| **503 "model_starting"** | A model is loading right now, or HilbertRaum is still checking its files before loading — also the answer when you switch models in HilbertRaum while the app is waiting. | Wait and retry; the response says roughly how long. |
| **502** | The model did not answer. | Check the app — the model may have crashed; the Diagnostics tab has details. |

### An app's request stopped halfway

If you used HilbertRaum yourself while an outside app was generating, that is expected: your own
turn always wins, and the app's request is cut short with a "retry" answer. The card tells you it
just happened. The app can simply ask again.

The same happens when you stop or switch the AI model in HilbertRaum while an outside app is
generating: its answer ends with "model_not_loaded" (stopped) or "model_starting" (a new model is
loading — retry shortly).

---

## Knowledge packs (ZIM archives)

### The panel says kiwix-tools are missing

Knowledge packs are served by two small programs from the Kiwix project, kiwix-serve and
kiwix-manage. The Knowledge packs panel (and a mirror row on the AI Model screen) offers to
install them for you: a dialog states the download size, the GPL-3.0-or-later license and the
source (on Windows `download.kiwix.org`, on macOS and Linux the project's files-only release
`engines-1` on GitHub), and asks you to accept the license before it fetches and
SHA-256-verifies the pinned kiwix-tools 3.8.1 release for your platform. That install needs
**Settings → Allow internet access for downloads and updates** to be on (it is on by
default) and a drive policy that permits downloads.

**Without the in-app path (a scripted or Linux/macOS drive): run the fetch script.** From the
repository, against the drive:

- Windows: `scripts\fetch-runtime.ps1 -Target <drive-root> -Family kiwix_tools`
- macOS/Linux: `scripts/fetch-runtime.sh --target <drive-root> --family kiwix_tools`

The script downloads the pinned release, verifies it against the pinned SHA-256, extracts
the whole bundle into `runtime/kiwix-tools/<os>/` and sets executable permissions on
mac/linux. It writes a `.hilbertraum-runtime.json` install marker, so a later drive check
recognizes the install (a hand-placed bundle has no marker — see
[`known-limitations.md`](known-limitations.md) "Knowledge packs — ZIM archives").

**Fallback: download and extract by hand.** Get the pinned kiwix-tools 3.8.1 release for
your platform:

- Windows: `https://download.kiwix.org/release/kiwix-tools/kiwix-tools_win-x86_64-3.8.1.zip`
- macOS (Apple Silicon): `https://download.kiwix.org/release/kiwix-tools/kiwix-tools_macos-arm64-3.8.1.tar.gz`
- macOS (Intel): `https://download.kiwix.org/release/kiwix-tools/kiwix-tools_macos-x86_64-3.8.1.tar.gz`
- Linux: `https://download.kiwix.org/release/kiwix-tools/kiwix-tools_linux-x86_64-3.8.1.tar.gz`

The server publishes MD5 sidecars only (`<file>.md5`, no `.sha256`/`.sig`); the pinned
SHA-256 for each build is recorded in [`model-policy.md`](model-policy.md) "Sidecar
binaries — kiwix-tools" — check the download against it. The distro package (e.g. `apt
install kiwix-tools` on Ubuntu, which installs 3.2.0) is **not** the pinned version and is
not supported.

On Windows, unzip the **whole** bundle under `runtime/kiwix-tools/win`. The five ICU DLLs
(`icudt74.dll`, `icuin74.dll`, `icuio74.dll`, `icutu74.dll`, `icuuc74.dll`) must sit right
beside `kiwix-serve.exe` and `kiwix-manage.exe` — kiwix-serve won't start without them.

On macOS/Linux the `.tar.gz` extracts into a single top-level folder (for example
`kiwix-tools_linux-x86_64-3.8.1/`) holding the three binaries and nothing else. Strip that
folder on extraction so the binaries land directly under `runtime/kiwix-tools/<os>/` — for
example: `tar -xzf kiwix-tools_linux-x86_64-3.8.1.tar.gz --strip-components=1 -C
runtime/kiwix-tools/linux` (or extract normally and move the contents up a level) — then
`chmod +x` the three binaries. `runtime/kiwix-tools/linux/kiwix-serve` must resolve
directly; a bundle left one directory too deep is not picked up.

The version is pinned; a different kiwix-tools release is not supported. Either way, the app
picks the files up on **Refresh** under *Documents → Knowledge packs* — no restart needed.
After an update of HilbertRaum, the in-app install may put the tools into a folder of their own,
named after their version (for example `runtime/kiwix-tools/win@3.8.1`); while that folder is
complete, the app uses it and not `runtime/kiwix-tools/<os>/`.

### Knowledge packs stop answering, or adding one says "The archive could not be read by kiwix-manage"

Before it starts kiwix-serve or kiwix-manage, the app checks every file the tools were installed with,
against the install record in `runtime/kiwix-tools/<os>/.hilbertraum-runtime.json`. If one of their
program files or libraries is missing, or that record itself is cut short or damaged (an interrupted copy
of the drive is the usual cause), the tools are not started: the app cannot tell that nothing they need is
missing. Unlike the AI engine, the app cannot install the tools again on its own while they are on the
drive:
1. Quit the app and delete the folder `runtime/kiwix-tools/<os>/` on the drive (`win`, `mac` or `linux`;
   when the tools were installed after an update of HilbertRaum, the folder named like `win@…` instead).
2. Start the app, press **Refresh** under *Documents → Knowledge packs*, and install the tools from the
   panel's "kiwix-tools are missing" notice (see above), or run `fetch-runtime` with `-Family kiwix_tools`
   (`--family kiwix_tools`). The script also fetches a copy with a damaged record again without step 1,
   but with the folder deleted it cannot report the tools "already installed".
3. If you ran the script while the app was open, restart the app: once the tools were refused, the app does
   not try them again until the list of packs changes or the app starts again.

### "kiwix-manage cannot read this archive because its file name or folder contains …"

On Windows the pinned kiwix-manage cannot open an archive whose file name contains an umlaut, an
accent or any other non-ASCII character (for example `Wiki für Kinder.zim`), nor one in such a
folder outside the app's own (for example `C:\Users\Jörg\Downloads` when the app runs from a Kit
on `D:\`). Copy the file into the drive's own `zim/` folder under a name without such characters,
and add it again (or press **Refresh**). The drive's own folders are fine whatever their name (for
example app data under `C:\Users\Jürgen\AppData\Roaming\HilbertRaum`), and so are other folders of
that same account. Once registered, the pack works normally; only the add step is affected.

### A pack shows "File missing" or "Different archive"

Press **Refresh** under *Documents → Knowledge packs* first — the app only checks the drive
at unlock and on Refresh, not continuously. "File missing" means neither the drive's `zim/`
folder nor the file's last known location has a matching file right now — common after
moving a file registered from outside the drive, or after the drive's letter changed on
Windows. "Different archive" means a file exists at that location, but its own header names
a different archive than the one you registered — the app checks the file's built-in
identity, never just its name or path, so it will not silently serve the wrong content under
an old title.

### An answer says a pack was "not searched: name collision with another pack"

Two packs whose **file names** are the same (in different folders) would ask the pack server for
the same address, so only one of them can be served — the app keeps one and leaves the other out
rather than answering from the wrong archive. Rename one of the two `.zim` files so their names
differ, then press **Refresh** under *Documents → Knowledge packs*.

### "No full-text index" vs. zero hits vs. "search failed" / "server restarted"

These look similar but mean different things:

- **"No full-text index"** — this archive was not built with a search index. Its articles
  are still readable one at a time (use *Open article* on a citation), but the app can't
  search inside it, so it's skipped when answering.
- **Zero hits** — the pack was searched successfully and nothing matched your question. This
  is a normal, successful search, not a problem with the pack.
- **"Search failed" / "the pack server restarted"** — something interrupted the request (the
  pack server had to restart mid-question, or ran out of time). The answer still uses
  whatever the other sources found; ask again if you want that pack included.

### "Could not lock the workspace" while a knowledge pack was in use

If a knowledge-pack server was running when you locked or quit, the app stops it and removes
its generated index as part of locking. If that cleanup itself hits trouble, the app reports
it honestly rather than claiming success — nothing of yours is lost, and the next session
starts clean and works normally.

### "Open article" says the article is not available, but the pack is enabled

Try again — it usually opens on the second attempt. The bundled Windows pack server occasionally
cuts a read of a large article short — the last part never arrives (a known defect of
kiwix-tools 3.8.1, see
[`known-limitations.md`](known-limitations.md) "Knowledge packs"); the app already retries such a
read a few times on its own, so this should be rare. If it keeps happening for one article, the
pack's file may be damaged: run *Refresh* under *Documents → Knowledge packs* and, if the pack
shows "Different archive" or "File missing", copy the archive again.

### Can another program on my computer read my packs?

While the workspace is unlocked and a knowledge pack has been used in a chat, other programs
running under your own user account on this computer can read the enabled packs through the
pack server, which has no password of its own; locking or quitting stops it.

---

## Where are my data and logs?

**Settings → Privacy & data** shows the folder. With a prepared drive everything is on the drive. When
HilbertRaum keeps your data on the computer, the same folders are in its folder in your user account (on
Windows `%APPDATA%\@hilbertraum\desktop`); see "My data is on the computer, not on my stick" above.

In that folder, or at the top of the drive:
- `workspace/` — your encrypted/plaintext database (chats, documents, embeddings).
- `logs/app.log` (`app.log.enc` on an encrypted workspace — the diagnostics log is encrypted at
  rest, same as your data) — local logs only; never uploaded. When you copy or save the log for
  support (**Settings → Diagnostics (advanced) → Recent logs**, **Copy** or **Save to file…**),
  the drive and your home folder show as `<drive>` and `<home>`, this computer's account name as
  `<user>` wherever it appears, and account names in the usual folder paths from another computer
  as `<user>` too. The rest of each path stays, so support can still see which file failed
  (`<drive>\runtime\llama.cpp\win\llama-server.exe`). A name in an unusual place can remain, for
  example in a folder you named yourself, so read a log before you share it. The log on the drive
  keeps the full paths. On an encrypted workspace, the lines from before you unlock are kept in
  memory only and are gone when the app closes without an unlock: this log never reaches the drive
  before you have typed your password.
- `updates/update.log` — the drive's support log, in plain text: one short line per start, per start
  that failed and per unlock attempt (wrong passwords included), and per step of an update (an update
  file imported or refused, the hand-off to the update scripts, the scripts' own steps, the first start
  of a new version), each with its time, and a line from the launcher when it refuses two apps or acts
  on an update (the launcher's `--check` prints the log). It holds
  versions, fixed words and error codes only, never a file name, a path or your text, so it is
  written before you unlock and anyone holding the drive can read it (`PRIVACY.md`, "Encryption").
- `models/` — model weights. `config/` — drive settings/policy, `drive-release.json` (which app
  version and files the drive was built with; Diagnostics shows it as "Version recorded on the
  drive"), on a Kit `kit-support.txt` (the month its support ends), and `workspace.json`, which holds
  your encrypted workspace's key (encrypted under your password): it belongs with `workspace/`.

See [`drive-layout.md`](drive-layout.md) for the full layout.
