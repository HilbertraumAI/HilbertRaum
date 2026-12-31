# Privacy Notice — HilbertRaum

HilbertRaum runs AI models **locally** on your computer. This document explains, in plain
language, what the app does and does not do with your data.

## The short version

> Offline Mode is on. HilbertRaum runs the AI model on this computer.
> Your prompts, documents, embeddings, and chat history stay local.

This app does not send your data to cloud AI providers. One optional feature lets other programs
*on your own computer* use your model — it is off by default, never touches the internet, and is
described under "Letting other apps on this computer use your model" below.

## No telemetry, no cloud

- **No telemetry.** We do not collect usage statistics.
- **No analytics.** No tracking of any kind.
- **No remote crash reporting.** Crashes are logged locally only.
- **No prompt upload.** What you type is processed locally.
- **No document upload.** Imported files are processed locally.
- **No audio upload.** Imported recordings are transcribed **on this device** by a local
  speech-recognition model (whisper.cpp) — no cloud speech service is ever involved.
- **No microphone data leaves this device, and none is kept.** Voice dictation (the mic in the
  chat message box) records only while you ask it to, turns the speech into text with the same
  local model, puts the text in the message box for you to review, and securely deletes the
  recording. Dictations are not saved, not logged, and never sent anywhere — the message itself
  is only sent to the local model when you press Send.
- **No scan or photo upload.** Reading scanned PDFs and photos of pages (OCR) happens **on this device** with a local recognition engine and language files stored on the drive — no cloud OCR service is ever involved. The recognizer never fetches anything itself; the language files are either already on the drive or downloaded once, after you confirm it (see below).
- **No image upload.** When you ask questions about a picture (the **Images** screen), the image is
  analyzed **on this device** by a local vision model — the bytes are never sent off-device, and no
  cloud image service is ever involved.
- **No translation upload.** When you translate text or a whole document (the **Translate** screen),
  the translation is produced **on this device** by a local translation model — your text and
  documents are never sent off-device, and no cloud translation service is ever involved.
- **No embedding upload.** Vector indexes stay local.
- **No automatic downloads.** Models, the AI engine, the optional knowledge-pack tools and the
  optional text-recognition (OCR) files are only ever fetched after you explicitly opt in.

## What data is stored, and where

All of the following are stored **locally**, inside your workspace. It is on the drive HilbertRaum
runs from when that drive was set up for it, and otherwise on the computer, in the app's folder in your
user account (the app-data folder). **Settings → Privacy & data** shows which, and the folder. On Windows,
HilbertRaum asks you at its first start from a USB stick or another drive which of the two it should be, when
this computer holds no workspace yet:

- Imported documents (a full copy of each imported file is stored in your workspace —
  including audio recordings)
- Extracted text and document chunks (for recordings: the locally produced transcript; for scans/photos: the locally recognized text)
- Embeddings / the local vector index
- Chat history (conversations and messages)
- Image-analysis history (each picture you analyze on the **Images** screen, plus its questions and
  answers, is saved so you can revisit it — stored in `workspace/images/`; deletable at any time)
- Translated documents (a document you translate on the **Translate** screen is saved into your
  workspace like any other document, in `workspace/documents/`)
- Generated outputs
- Local debug/audit logs
- App settings
- Hardware check history (up to eight records of the computers this drive has been checked on —
  processor, memory, graphics card, the model that was recommended, and when — plus the
  graphics-card probe and where each model last landed; no computer names, user names or serial
  numbers; nothing is sent anywhere)
- Knowledge packs (offline ZIM archives, e.g. an offline Wikipedia) are used in place —
  never copied, and never encrypted by the workspace vault. The original file stays on disk
  after you lock the workspace and after you remove a pack's registration from the app
  (removing a pack only forgets it — the file itself is untouched). Each pack's title,
  language and file location are stored as workspace metadata, inside the encrypted
  database in encrypted mode, like the rest of your settings. The kiwix-tools programs that
  read and serve packs (`kiwix-serve`, `kiwix-manage`) are a separate, optional download
  (GPL-3.0-or-later; on Windows from `download.kiwix.org`, on macOS and Linux from the project's
  files-only release `engines-1` on GitHub) — offered from the **Knowledge packs** panel's
  tools-missing notice or a mirror on the **AI Model** screen the first time you need them, and
  SHA-256-verified like every other download; or you can place the binaries on the drive
  yourself. While unlocked, the app also
  keeps a small generated index file naming your enabled packs' titles and file locations,
  in plain text, under `workspace/zim-transient/`; it is removed when you lock, quit, or
  start the app, though a crash can leave it behind until the next successful
  start/lock/quit cleanup. The pack server that reads it is local — it listens on 127.0.0.1
  only, and no question you ask is ever uploaded anywhere. While the workspace is unlocked
  and a knowledge pack has been used in a chat, other programs running under your own user
  account on this computer can read the enabled packs through the pack server, which has
  no password of its own; locking or quitting stops it.
Two small things live outside the workspace: the app remembers display preferences (such as your
chosen language) in the app-data folder that the built-in browser engine keeps on this computer,
and anything you copy with a **Copy** button is placed on this computer's clipboard, just like
copying text anywhere else.

Every computer you use HilbertRaum on keeps that app-data folder in your user account. When your data is
on a drive, the folder holds no chats and no documents, unless you also used HilbertRaum on that computer
without the drive. When your data is on the computer, it is the folder that holds your workspace. If your
company uses roaming profiles, Windows copies the folder to your company's server; HilbertRaum itself sends
nothing. When it starts from a drive on Windows or Linux, HilbertRaum looks whether that folder holds a
workspace of its own, so that the lock screen can say so. It looks only for the names of three files, opens
none of them, and stores nothing about it.

To decide whether it can ask where to keep your data, HilbertRaum looks on this computer where your Desktop,
Documents and Downloads folders are and which folders OneDrive and Dropbox keep in sync, whether the drive you
started it from is Google Drive's, and at the names in the folder you started it from. It stores none of this and
sends nothing. If you choose the drive, or close the window at that question, it removes the empty folders it had
made in the app-data folder when you quit.

## Offline mode

The app's **core path — chat, documents, indexing, search — always stays local** and makes no
network calls. A visible indicator (in the chat header; clicking it opens
Settings → **Privacy & data**) tells you the current state honestly: **Local · Offline** when
no network is permitted, or "Downloads allowed — chats and documents stay local" when it is.
The only things the app ever downloads are AI models, the AI engine, the optional
knowledge-pack tools and the optional text-recognition (OCR) files — each one only after you
confirm it, each one verified before use. That
setting is now **on by default** so a fresh install can fetch models out of the box — but it
stays bounded: every download is explicit and confirmed, and you can turn it off in Settings:

```
[x] Allow internet access for downloads and updates
```

Switching it off also stops a download or install that is running, and a notice says so. A
model download resumes where it stopped once the setting is back on.

Even with that setting on, network access is only used if a drive **policy** permits it. A
`config/policy.json` can disable network entirely — it can only restrict, never expand, what the
toggle allows. The effective state is `policy AND your setting`. Telemetry is **always off** and has
no toggle. A startup self-check logs the offline posture and flags (logs, never sends) any attempt
to reach a remote host while offline; local-only connections (`127.0.0.1`/`localhost`) are exempt.
The built-in browser engine's own background requests are switched off as well. Its spell checker
is disabled, so it does not download a spelling dictionary from a Google-operated server, and it
does not ask the local network for proxy settings ("WPAD"). Versions up to 0.1.62 still did both
when the app started: the dictionary on Linux, and on Windows for a language Windows cannot
spell-check itself; the proxy lookup on Windows (#567).

## Model, engine, knowledge-pack-tool and OCR-file downloads — the app's only use of the internet

The **only** thing the app can use the internet for is fetching a model file, the AI engine, the
optional knowledge-pack tools, or the optional text-recognition (OCR) language files — from the
**AI Model** screen, or, for the knowledge-pack tools, also from the **Knowledge packs** panel's
tools-missing notice, and, for the OCR files, also from a scanned PDF or photo in **Documents**
that needs them. Three things must all be true before a single byte moves:

1. The drive's policy permits these downloads (drives — including prepared commercial drives —
   ship with this **permitted** so you can add models, the engine, the knowledge-pack tools or the
   OCR files; a drive `policy` can turn it off entirely).
2. You left the Settings checkbox above on (it is **on** by default for a fresh install, unless the
   drive's policy disables it) — or turned it back on if you had switched it off.
3. You confirmed that specific download in a dialog showing its size, license, and source address —
   including explicitly accepting the license when it hasn't been pre-reviewed. The knowledge-pack
   tools are GPL-3.0-or-later and always show that license for you to accept. The OCR files (three
   files — German, English and the page-orientation data — about 8.6 MB together, Apache-2.0, from
   `cdn.jsdelivr.net`) show the files, size, license and source host; their license is pre-reviewed, so there
   is nothing extra to accept. Installing, updating or reinstalling the AI engine (the chat engine
   llama.cpp and the voice engine whisper.cpp, from `github.com`) shows each archive it will fetch
   with its version, size, license (MIT; on Windows the archives also carry a library under
   Apache-2.0 WITH LLVM-exception or zlib, named in the dialog) and full download address; that
   license is pre-reviewed too, so there is nothing extra to accept.

The request goes only to the address printed in the model's local manifest — the AI engine, the
knowledge-pack tools and the OCR files instead ride the pinned `runtime-sources.yaml`, not a model
manifest (for the AI engine and the knowledge-pack tools, the copy built into the app, not the
drive's), but the same address-only, no-telemetry rule applies. For the OCR files the app itself fixes which
files it accepts (their checksums and sizes are built into the app) and where they go (the drive's
`ocr/` folder); the drive's list, or the app's own copy when the drive's has no matching entry,
supplies only the download address. Nothing about you, your prompts, or your documents is
ever sent. There are **no update checks, no model catalog, and no background downloads** — with
the checkbox off (or no internet at all) the app is fully usable and makes no internet calls.
Every downloaded file is checked against its expected checksum before the app will use it.
Each install of a model, the AI engine, the knowledge-pack tools or the OCR files is recorded in
your local activity log (Settings → Diagnostics (advanced) → Activity), which stays in your
workspace: what was installed and when, and for the AI engine, the knowledge-pack tools and the
OCR files also whether it finished, failed or was stopped — never a file path, and never anything
about you or your documents.

## Letting other apps on this computer use your model (local API)

There is one more optional feature that involves a connection — but not an internet one. If you
switch on **Settings → Privacy & data → Local API**, other programs *on the same computer* can send
text to the model you have running and read its answers. It is **off until you turn it on**, and
turning it on asks you to confirm what it means.

- **It never reaches the internet.** The endpoint listens only on this computer's loopback address
  (`127.0.0.1` / `::1`, port 4980 by default). It cannot be reached from your network, and the app
  has no mode, setting, or policy that would let it be. Web pages are structurally locked out
  (browser requests are refused and no CORS headers are ever sent).
- **It is answers only.** Connected apps can ask the model for text. They cannot read your
  documents, your conversations, your search index, or anything else in your workspace — the
  endpoint has no route to any of it.
- **Requests are answered and forgotten.** What a connected app asks and what the model answers are
  held in memory for the length of the request and then dropped. They are **never** written to your
  chat history, your documents, or the logs. The app keeps counts only — how many requests were
  answered or refused — so you can see the feature is being used without a record of what was said.
- **Only the switch itself is recorded.** Turning the feature on or off writes a single entry to
  your local activity log saying which way you set it (`{ enabled: true }` / `{ enabled: false }`)
  and nothing else — no port, no caller, no content. That is the same treatment every other
  privacy-relevant setting gets, and the record never leaves your drive.
- **It answers with the model you already started.** A connected app cannot start, stop, or switch
  a model, and it gets no access to embeddings, image analysis, transcription, or translation —
  only chat completions.
- **It only exists while your workspace is unlocked**, and it stops the moment you lock or quit.
- **An access key is required by default**, so another program has to be given the key before it can
  use your model. You can switch that off; the app tells you what that means when you do.
- **A drive policy can forbid it entirely** — on a managed or commercial drive the card says so
  instead of disappearing.

### Your responsibility

Once a connected app has an answer, that answer is in that app's hands. HilbertRaum cannot control
what it does next: an editor plugin or note app may store the text in its own files, index it, or
sync it to its own cloud service as part of its normal behaviour. That would be **that app**
sending your data somewhere — not HilbertRaum — but the effect on your privacy is the same. Before
you point a program at your model, check its own logging and sync behaviour, exactly as you would
before pasting confidential text into it.

The complete description — how to turn it on, what a connected app can and cannot ask for, and
every control that bounds it — is in [`docs/local-api.md`](docs/local-api.md).

## Deleting your data

Your data lives in your workspace directory. **In-app deletion** is available for individual items:
you can delete documents, conversations, and image analyses from within the app — on an encrypted
workspace this **shreds** the stored encrypted copy. You can also **export** outputs (document
summaries/translations, chat transcripts, a code block from an assistant answer) through an
explicit save dialog. To delete **everything** at once, delete the `workspace/` folder (and, if you want, the `models/` and `logs/` folders) on
your drive or app-data location.

## Encryption

An encrypted workspace option protects your data at rest with a password you choose. The password is
**never stored**. The unencrypted vault descriptor (`config/workspace.json`) holds only: a random
salt, the key-derivation parameters, an authenticated verifier (a small known value sealed under the
derived key, used to check your password before the database is touched), and a copy of the random
data key sealed under your password. None of these reveal your password or your plaintext data.

**What is encrypted** (encrypted workspace mode): the workspace database — chat history, extracted
text, chunks, embeddings, settings — the **stored copies of your imported documents**
(`workspace/documents/`), the **analyzed-image history** (`workspace/images/`), and the **local
diagnostics log** (`logs/app.log.enc`) — all encrypted with the same vault key. The log never contains document contents or chat text, but may contain
file names or paths, which is why it is encrypted too. (Lines of this diagnostics log written
*before* you unlock are kept in memory only and never reach disk. The drive's support log below is
the exception: it is written before you unlock, which is why it holds no file names, paths or text.)
What you copy or save from Settings → Diagnostics shows the
drive and your home folder as `<drive>` and `<home>`, this computer's account name as `<user>`
wherever it appears, and account names in the usual folder paths from another computer as `<user>`
too; the log on the drive keeps the full paths. A name in an unusual place can remain, for example
in a folder you named yourself, so read a log before you share it.

**What is not encrypted:** the AI model files (public weights, not your data), the app itself, the
vault descriptor `config/workspace.json` (the salt, KDF parameters, verifier, and password-wrapped
data key — it must be readable before you unlock, and holds no password or plaintext data), and the
drive's support log `updates/update.log`. On a drive set up for HilbertRaum (a Kit, or a drive
prepared with the drive scripts) the app adds one short line to that log at each start (the app
version, the AI engine versions this app version installs, the app version and format the drive
records, and the database engine's version), one when a start fails (why, as a fixed word, and, when
known, the error code and the name of the system call that failed), and one after each attempt to
unlock the workspace, wrong passwords included (the outcome as a fixed word, the workspace's format
number and the app version that last opened it, and, when an error stopped the attempt, the error
code and the name of the system call that failed), and one when an update file is imported (prepared,
refused or cancelled), when a prepared update is removed and when a start tidies away an unfinished
or damaged one (the outcome and the reference code as fixed words, the versions and counts, and, when an error
stopped it, the error code and the name of the system call that failed), one at each step of handing
an update over to the scripts that install it (refused, cancelled, started, or why it could not
start, with the time the start took) and when it removes the folder of a finished or stuck update,
one when a newly installed version first opens on a system (or finds that record stale or damaged),
one for each step of the work HilbertRaum does on its own files after an update, after a new AI engine
is installed and when you go back to the previous version (versions, counts and fixed words, and, when
an error stopped it, the error code and the name of the system call that failed),
and one when an update message is first shown (its reference code). Each of these lines carries
its time, to the second. The start files on the drive (`Start HilbertRaum` and its Mac and Linux
twins) and the scripts that install an update add short lines of their own: what they did at a start
or during an update (for example that they counted a start of a newly installed version, brought
back the previous version, or refused to start because two app versions are on the drive), with the
versions, counts and steps involved as numbers or fixed words. Their time: on a Mac and on Linux the
computer's clock in UTC, to the second; on Windows the date and time as the command prompt reports
them (normally in your region's format), except that the Windows start file's lines carry the value
of a `DATE` or `TIME` environment variable instead, if one has been set on that computer. Apart from
such a variable's value, no line holds a file name, a path, your text, a password or a free-form
error message, but anyone who holds the drive can read the log without your password,
including when the app was started and when someone tried to unlock it. It stays on the drive, and
nothing in HilbertRaum sends it anywhere.

The other small files HilbertRaum keeps in the drive's `updates` folder about an update are not
encrypted either. For example, `updates/last-result.txt` holds how each update ended, as a fixed word,
with the version and a random number, and, when an update or a going back could not start, which system
it was (Windows, Mac or Linux) and the time the computer was last started.
`updates/applying/handoff.txt`, which is there while an update or a going back is being installed,
holds versions, numbers and fixed words, which system it was (Windows, Mac or Linux) and the time the
computer was last started. Neither holds the computer's name, a file name, a path, your text or a
password.

**Copy update details for support** (in Settings → Updates, on the unlock screen and in the update
messages) puts plain English text on your clipboard, for you to paste into a message to support;
nothing in HilbertRaum sends it. It holds the reference of the message you copied it from, the
versions of HilbertRaum and of this computer's system, the HilbertRaum versions on the drive and the
state of its start files, the drive's support period and update policy, whether an update is prepared
or unfinished and how the last update attempts ended, the drive's free space and whether it can be
written to, and the last lines of the support log above. What this version of HilbertRaum itself
writes, there and in the rest of the text, holds no file path, no user or computer name and none of
your documents, chats or passwords. The log lines and the update results come from files on the
drive that another program or a person may also have written to: HilbertRaum removes this
computer's user names and the folders it knows from those lines as well as it can, but some things
can remain, for example the rest of a path or a file name, this computer's own name, a network
server's or share's name in some forms (a share named after your user name keeps its server's
name), a user name inside a longer word, one shorter than three letters or a common word such as
"admin", a later word of a user, folder or drive name made of several words, and names with letters
outside the English alphabet. Read the text before you share it.

While the workspace is **unlocked**, a decrypted working copy of the
database exists on disk (and a transient decrypted copy of a document or image exists briefly during
re-indexing, when you open an image-analysis entry, or while a document is being translated); these
are shredded on lock/quit, and any
crash leftovers under `workspace/documents/` and `workspace/images/` are shredded at next startup.
One exception: if the encrypted database file is missing at startup, the app keeps the unencrypted
working copy, the only copy left of the workspace, as `hilbertraum.sqlite.recovery` until the next
unlock encrypts it again.
Documents imported **before** encryption support existed (or into a plaintext workspace) remain
plaintext until re-indexed. See [`docs/security-model.md`](docs/security-model.md).
