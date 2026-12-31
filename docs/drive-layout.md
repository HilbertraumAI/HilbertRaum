# Drive & Workspace Layout

## How the app finds its data

At startup (`main/index.ts` → `initBackend()`), the app picks a **root path** with
`services/workspace.ts` → `locateDriveRoot()` and derives the paths from it with `resolvePaths()`, in
this priority:

1. **`HILBERTRAUM_DRIVE_ROOT` environment variable** — explicit override (the drive launchers set it;
   also used for testing). If the root contains `config/drive.json`, it is treated as a **prepared
   drive**. An empty or blank value counts as unset (#858).
2. **The drive the app runs from** — `findPreparedDriveRoot` walks up, at most six folders, from
   where the app really is: the Windows portable exe's folder (`PORTABLE_EXECUTABLE_DIR`), a Linux
   AppImage's file (`APPIMAGE`; the executable itself runs from a temporary mount), or the
   executable's folder. So an app started directly on a Kit, without the launcher, still opens the
   drive's workspace. A macOS app that Gatekeeper translocates runs from elsewhere and is not found
   this way; the drive's launcher covers it.
3. **App-data fallback** — `app.getPath('userData')` for a normal install / dev run. On Windows a
   downloaded app that was started from another drive asks first where to keep the data ("A drive the app
   sets up itself" below, #1146).

On macOS the drive's launcher unpacks the app into `~/Library/Caches/HilbertRaum/` (a folder named after
the drive's `.app.zip`) and starts it from there with `HILBERTRAUM_DRIVE_ROOT` set. A copy started from
that cache folder in another way, from the Dock for example, has no drive root and would land on the
app-data fallback: so it shows **"Start HilbertRaum on the drive"** in place of the unlock or the create
screen, with **Quit HilbertRaum** and **Use a workspace on this computer instead**, which goes on with the
fallback (app-update F-21, [`app-updates.md`](app-updates.md) §3.6 "The macOS notice's values"). The
choice is kept for that run only; nothing is written for it. A translocated copy runs from elsewhere, is
not recognized and starts as before.

That cache is shared by every start and every version on the Mac account: each version unpacks into its
own folder (the zip's name without `.zip`, e.g. `HilbertRaum-<version>-mac-arm64.app/`), and a start's
unpack in progress is a `<that name>.partial.<pid>` folder. The launcher removes only the dead partial
folders of the zip it starts. Since app-update P8 (PR-8a) the app removes the older copies itself:
after a confirmed start of an update on a Mac it removes the folders of versions older than the running
one, except the version "Go back" would return to, and the dead partial folders of those versions; a
partial folder whose process still runs is never touched (the contract:
[`packaging.md`](packaging.md) "The Mac unpack cache is shared by every start and every version"; the
rules: [`app-updates.md`](app-updates.md) §6.9 "The macOS cache prune"). With two Kits of different
versions used under one Mac account, the newer one's start therefore removes the older one's copy, which
unpacks again at its next start (time only; [`troubleshooting.md`](troubleshooting.md)).

From the root, these paths are derived and created (idempotently) on first run:

```
<root>/
├── workspace/
│   ├── hilbertraum.sqlite        # all app data (spec §8 tables) — hilbertraum.sqlite.enc at rest in
│   │                      # encrypted mode (decrypted to hilbertraum.sqlite only while unlocked)
│   │                      # while the app runs, SQLite keeps -wal/-shm sidecars next to it (WAL
│   │                      # mode); a clean quit checkpoints + removes them in BOTH modes (#51) —
│   │                      # sidecars present at rest mean the last session ended uncleanly
│   │                      # hilbertraum.sqlite.recovery: a copy a start set aside for the next unlock to roll
│   │                      # forward (a failed lock's session, CODE-1b; or the only copy of the workspace when
│   │                      # .enc was missing, #911); plaintext until that unlock
│   ├── documents/         # stored copies of imported files (<id><ext>.enc in encrypted mode)
│   ├── images/            # saved image-analysis history copies (<id><ext>.enc in encrypted mode)
│   └── zim-transient/     # generated library XML for the knowledge-pack server (plaintext while
│                          #   present; removed at lock/quit/session start — #301 P3b)
├── app-skills/            # app-shipped Skills (read-only, PLAIN folders — NOT encrypted; Skills S3/S9)
│   └── <id>/SKILL.md      #   non-secret product content, provisioned like model-manifests
├── user-skills/           # user-installed/dropped-in Skills (read-write, PLAIN folders — NOT encrypted; S3)
│   └── <id>/SKILL.md      #   non-secret task knowledge (DS20); a drop-in installs DISABLED until enabled
├── models/                # GGUF weights (git-ignored, never committed); per role: chat/ embeddings/
│                          #   reranker/ transcriber/ vision/ translation/ (vision = the GGUF + its mmproj
│                          #   projector; translation = the TranslateGemma GGUF, its own sidecar)
├── logs/
│   └── app.log[.enc]      # local rotating logs (never uploaded; .enc on an encrypted workspace)
├── updates/               # on a prepared drive only (config/drive.json there), made by the first line
│   │                      #   (or by an update import that finds it missing):
│   ├── update.log         #   the plaintext, content-free support log, readable before unlock: one line
│   │                      #   per start, failed start and unlock attempt, per update import and
│   │                      #   start-up sweep, per step of a hand-off, per first start of a new version
│   │                      #   and per update notice first shown (app-updates.md §8.2, §4.5, §5.4, §5.7);
│   │                      #   over 64 KiB the app keeps the
│   │                      #   newest 32 KiB through update.log.tmp + a rename. Since P7 the start files
│   │                      #   (`r1-launcher`) and the update scripts (`apply-<version>` or `apply`) append
│   │                      #   their own lines (app-updates.md §5.5, §5.6); a start file's --check prints it
│   ├── applying/          # an update in progress (app-updates.md §5.2, §5.4, §5.5): made by the app's
│   │                      #   hand-off ("Restart and update"; "Continue the update" rewrites handoff.txt)
│   │                      #   with handoff.txt, finish-1..3 and the update scripts apply.cmd and apply.sh
│   │                      #   copied from the staged update. The script adds
│   │                      #   started (its first action), its lock (apply.lock, held open by cmd;
│   │                      #   apply.lock.d/ with owner, bash), journal.txt (journal.tmp while written),
│   │                      #   step-saved, step-launchers, step-result and, last, done; launch-1..3 (one
│   │                      #   per resume a start file began) and finish-1..3 (one per hand-off) are
│   │                      #   deleted by the script that takes the lock. The script removes the folder
│   │                      #   at its end; while it exists a start file resumes it (rule 1)
│   ├── previous/          #   what an update replaced: at most one app per system, the replaced start
│   │                      #   files; a start file brings an app back from here (rule 2, the counter),
│   │                      #   and "Go back to version {n}" returns to these apps (app-updates.md §6.10)
│   │   └── content/       #   the drive files the new version's first start replaced or added (P8):
│   │                      #   saved.txt (`version <v>`), files/<path> (the old bytes) and added.txt;
│   │                      #   "Go back" puts them back (app-updates.md §6.10)
│   ├── after-update.txt   #   the "After the update" card's facts for the version that wrote it: new
│   │                      #   models and changed model definitions (P8; app-updates.md §6.9)
│   ├── applied/           #   <v>.json and <v>.dsse.json: a forward update's record and its envelope
│   ├── unconfirmed.txt    #   `<version> <token>`: the version an update installed (the script writes it
│   │                      #   through unconfirmed.tmp), until that version opens
│   ├── launch-count.txt   #   `<count> <version>`: the start files' launch counter for that version
│   ├── confirmed/         #   <v>_<os>, empty: version <v> opened on system <os> (the app writes it when
│   │                      #   its first window shows; the start files and the update scripts read it)
│   ├── staging/           # an imported update file, staged (app-updates.md §4.2, §4.5; made by an
│   │   │                  #   import's data pass, never earlier; "Restart and update" installs it)
│   │   ├── <v>/           #   the staged update of version <v>, at most one: files/ (its members, each
│   │   │                  #   under its member name), then hilbertraum-release.dsse.json (the verified
│   │   │                  #   envelope), staged.txt (the member list the apply reads) and, last,
│   │   │                  #   staged.json (the commit marker); each written as <name>.tmp + a rename
│   │   └── .incoming-<v>/ #   the members of <v> while they are written and hashed; removed by the
│   │                      #   commit, a refusal, a cancel or the next start's sweep
│   ├── .write-probe       #   transient: the write check of an import or of "Copy update details for
│   │                      #   support" writes one byte here and deletes it again (a file another
│   │                      #   program holds may stay until the next check)
│   ├── last-result.seen   #   one line: the outcome line whose notice the app showed and the user
│   │                      #   closed; a newer line in last-result.txt shows its notice (§5.3, §5.7)
│   └── last-result.txt    #   the update attempts' outcome lines, append-only: the update scripts write
│                          #   applied, went-back, fallback, incomplete, timeout, io-error or
│                          #   synced-folder, a start file's launch counter fallback, and the app
│                          #   helper-blocked when a hand-off could not start the script; an import's
│                          #   commit appends `cleared <v> <token>` when
│                          #   the file still marks <v> (app-updates.md §4.5, §5.3, §5.8)
└── config/                # drive.json / policy.json / checksums.json / workspace.json (vault descriptor)
                           #   drive-release.json: what the drive was built with (apps, start files,
                           #   engines; written by the drive scripts, and since P8 by the app after an
                           #   update and by "Go back", app-updates.md §8.5)
                           #   kit-support.txt: a Kit's support end, one line YYYY-MM, written once by
                           #   the Kit builder, never by the app (app-updates.md §8.4)
                           #   working-copy-lost.json: only after a lock that kept the last saved state
                           #   because the working file was gone or damaged (#875), or a start that
                           #   shredded the session an unclean end left (#892); content-free, bound
                           #   to that .enc snapshot, removed by the next unlock
```

> **Skills live OUTSIDE `workspace/`, in the clear (Skills plan §0/§7, revised 2026-06-17).** A skill
> package is **non-secret task knowledge, not user content** (DS20), so both `app-skills/` (read-only)
> and `user-skills/` (read-write) are plain folders, not part of the encrypted vault — keeping
> `workspace/` as the single encrypted zone. **Disk is the source of truth:** the `skills` table is a
> derived index re-built from these folders on every reconcile, so a DB rebuild loses no skill. A
> folder a power user drops into `user-skills/` is discovered but installs **disabled** (DS19); a
> deliberate zip-import via Settings → Skills installs enabled-with-warning (DS7). Because
> `user-skills/` is a top-level dir (not inside `workspace/`), a **workspace backup must include it**
> (DS20). Since app-update P8 (PR-8a, [`app-updates.md`](app-updates.md) §6.2) the app reads its
> **own bundled** app skills (`<resources>/app-skills`, `resolveAppSkillsDir`), never the drive's
> `app-skills/`, which `prepare-drive` still fills as the Kit's copy (only the sell gate and older
> builds read it); a packaged build without bundled skills lists none, and a **dev build** reads the
> committed repo `app-skills/` source dir. `user-skills/` is read from the drive as before (_Was:_ "the
> app reads the drive's `app-skills/`, empty on a normal install until `prepare-drive` populates it").

`buildDriveStatus()` reports root/workspace/models/logs paths, prepared-drive flag, writability,
free space, the size of `workspace/images/` (`0` when empty, unknown when unreadable), and OS/arch —
surfaced on the **Diagnostics** screen.

## Prepared external drive (commercial layout, spec §6)

A prepared drive uses the fuller layout below. The app detects it via the `config/drive.json`
marker and uses the drive's `models/` and `workspace/` directly, so the same workspace moves between
laptops (spec success criterion #10).

```
HILBERTRAUM/
├── Start HilbertRaum.cmd                  # Windows launcher ── DOUBLE-CLICK THIS
├── Start HilbertRaum.command              # macOS launcher
├── start-hilbertraum.sh                   # Linux launcher
├── READ ME FIRST.txt                           # friendly first-run + SmartScreen note
├── LICENSE                                     # the app's own GPL-3.0-or-later text (LIC-1)
├── THIRD-PARTY-NOTICES.md                      # bundled npm-package notices (also ships inside the packaged app)
├── DRIVE-NOTICES.md                            # GENERATED drive-wide notices: runtime binaries + model weights + GPL source statement (scripts/generate-drive-notices.mjs)
├── HilbertRaum-<version>-portable.exe   # the portable build — signed for commercial
├── runtime/llama.cpp/{win,mac,linux}/          # default sidecar build (Vulkan on win/linux)
│   ├── .hilbertraum-runtime.json                       # install marker: { version, backend, os, arch }
│   └── cpu/                                     # pure-CPU safety-net build + its own marker (win/linux only)
├── runtime/<family>/<os>.new/, <os>.old/       # TRANSIENT (#986): an in-app install's staged copy and the copy
│                                                #   it replaces, beside the install (and <os>/cpu.new/, cpu.old/);
│                                                #   gone after the job, finished or rolled back at the next start
├── runtime/<family>/<os>@<pin>/                # PIN FOLDER (app-update P8, PR-8b): an engine the app installs after
│                                                #   an update, beside release 1's <os>/ (which stays), with its own
│                                                #   marker and, for llama.cpp on win/linux, its cpu/ net. The lookup
│                                                #   starts it once complete; never written by the scripts, refused
│                                                #   by the sell gate. Older pins' folders are pruned after an update.
├── runtime/<family>/<os>@<pin>.download/, .new/ # TRANSIENT work folders of a pin-folder install (the archives; the
│                                                #   unpacked copy before its rename); removed at the job's end and
│                                                #   at every start
├── runtime/whisper.cpp/{win,mac,linux}/        # SECOND sidecar family: the whisper-cli transcriber
│   └── .hilbertraum-runtime.json                       # same marker scheme; win = upstream prebuilt, mac/linux = source-build (see below)
├── models/{chat,embeddings,reranker,transcriber,vision,translation}/ # weights (git-ignored; transcriber/ = whisper GGML .bin + the Silero VAD .bin its manifest requires since #504; vision/ = the GGUF + its mmproj projector, image understanding V1–V5; translation/ = TranslateGemma GGUF, TG wave)
├── runtime/kiwix-tools/{win,mac,linux}/        # THIRD sidecar family: kiwix-serve + kiwix-manage + kiwix-search
│   ├── .hilbertraum-runtime.json                       #   (knowledge packs; OPTIONAL — never a readiness prerequisite). Install
│   │                                            #   marker: a hash per executable + per ICU DLL (win only). An in-app
│   │                                            #   install writes it (#339 P8-1/P8-2, the Knowledge-packs-panel /
│   │                                            #   AI-Model-screen consent dialog); `fetch-runtime --family kiwix_tools`
│   │                                            #   is the scripted DIY path (P8-3); a hand-placed bundle still works as a
│   │                                            #   last-resort fallback but carries no marker (rag-design §17 D-Z17)
│   └── source/                                  # complete corresponding source for the five copyleft components
│       └── SOURCES.md                           #   (kiwix-tools/libkiwix/libzim/xapian-core/libmicrohttpd tarballs + a
│                                                #   generated record) — ONE dir per drive, OS-independent. A preloaded Kit
│                                                #   carrying kiwix_tools binaries carries this too, installed + verified by
│                                                #   `build-commercial-drive --kiwix-source-dir <archive dir>` via
│                                                #   `scripts/install-kiwix-source-bundle.mjs` (#339 P8-4); the sell gate's
│                                                #   `checkSourceBundle` fails a drive that ships the binaries without a
│                                                #   complete, hash-matching bundle. A DIY drive built with `fetch-runtime`
│                                                #   alone has no `source/` — that is fine until binaries actually ship.
├── ocr/                                        # OCR data: {deu,eng,osd}.traineddata.gz — plain sha256-verified, git-ignored
├── zim/                                        # Knowledge packs: ZIM archives (offline Wikipedia etc.) — PLAIN read-only
│                                                #   files, never copied into the encrypted workspace (not the document
│                                                #   store); discovered at session start (after unlock/create/plaintext
│                                                #   start) and on Refresh, never continuously; ships EMPTY (rag-design
│                                                #   §17; git-ignored). Resolved first at `<drive>/zim/<leaf>`, then at
│                                                #   the recorded path (an external file, or the same leaf after a
│                                                #   drive-letter change) — both checked against the archive's header UUID.
│   └── NOTICES/<uuid>.md                        #   generated per-archive licence notice (title, UUID, language, tags,
│                                                #   a "Content licence" section stating plainly what is NOT knowable
│                                                #   offline) written by `scripts/generate-zim-notices.mjs`, a MANUAL
│                                                #   build-time step run once the kiwix-tools binaries and the packs are
│                                                #   on the drive (#339 P8-4); neither builder script runs it. Invisible
│                                                #   to the app (only `*.zim` is enumerated); absent until someone runs it.
├── model-manifests/{chat,embeddings,reranker,transcriber,vision,translation}/ # committed YAML (the only model metadata in git)
│   └── runtime-sources.yaml                     # sidecar download manifest (llama_cpp + whisper_cpp + kiwix_tools + ocr blocks)
├── app-skills/                                 # app-shipped Skills (read-only PLAIN folders; provisioned + asserted, S3/S9)
├── user-skills/                                # user Skills (read-write PLAIN folders) — EMPTY on a sold drive
├── workspace/                                  # hilbertraum.sqlite (encrypted or plaintext) — EMPTY on a sold drive:
│                                                #   the sell gate refuses any file or link in it and any
│                                                #   non-empty folder; empty documents/, images/ and
│                                                #   zim-transient/ are fine (#893)
├── logs/                                       # app.log.enc (app.log in plaintext dev mode) — EMPTY on a sold
│                                                #   drive, by the same sell-gate rule (#893)
├── updates/                                    # update.log (a line per start, failed start and unlock attempt on a
│                                                #   prepared drive, and per update import and start-up sweep;
│                                                #   update.log.tmp only during a trim, or left by a failed one;
│                                                #   app-updates.md §8.2); staging/ (an imported update: <v>/ with
│                                                #   files/, hilbertraum-release.dsse.json, staged.txt and, last,
│                                                #   staged.json, at most one; .incoming-<v>/ while its members are
│                                                #   written and hashed; app-updates.md §4.2, §4.5); .write-probe (the
│                                                #   one-byte write check of an import or of "Copy update details for
│                                                #   support", deleted again unless another program holds it);
│                                                #   last-result.txt (the update scripts', the start
│                                                #   files' and the app's outcome lines; an import's commit
│                                                #   appends its `cleared` line); since P7 also the update's
│                                                #   own entries, as in the layout above: applying/ (an update
│                                                #   in progress), previous/, applied/, unconfirmed.txt,
│                                                #   launch-count.txt and confirmed/ (app-updates.md §5.2) — none on a sold drive: the sell
│                                                #   gate refuses any entry in it, an empty folder included (a Kit
│                                                #   that was started; app-update W-33, T3.8); an empty updates/
│                                                #   itself passes
├── docs/                                       # user guide, privacy, troubleshooting
└── config/{drive.json,policy.json,checksums.json}  # + drive-release.json (the record of the apps, start
                                                #   files and engines, the build's last write; on a DIY
                                                #   drive when node was on PATH), kit-support.txt on a Kit
                                                #   only (its support end, YYYY-MM, written once; the sell
                                                #   gate requires both: the record naming the version the
                                                #   root's apps carry and holding no highest_version_seen,
                                                #   the stamp in the builder's 8 bytes, T3.8),
                                                #   workspace.json once a workspace exists, and
                                                #   working-copy-lost.json only after a lock kept the last
                                                #   saved state (#875) or a start shredded the session an
                                                #   unclean end left (#892); a workspace created here removes a
                                                #   leftover one. The sell gate refuses both, and either
                                                #   one's temporary copy (`<name>.*`, #893)
```

> **Skills on a commercial drive (S3 lays the dirs; S9 provisions + asserts).** `app-skills/` carries
> the bundled product skills (nine today: `bank-statement`, `invoice`, `document-redaction`,
> `document-edit` — all Tier-2 `kind:'tool'` — plus the Tier-1 instruction skills `meeting-protocol` (Meeting Minutes),
> `contract-brief`, `deadline-obligation-finder`, `what-changed`, and `share-safe-review`), **copied wholesale from
> the committed repo `app-skills/` tree by `prepare-drive`**, the same copy step as `model-manifests/`
> (DS17 — text-only, never network-fetched); `user-skills/` is created empty. The S9 commercial-drive
> gate (`assertCommercialDrive` + the build scripts) **requires the drive's `app-skills/` to hold
> exactly the release's app skills, by path and bytes, and `model-manifests/` exactly the release's
> manifests** (the copies the gate tool carries from the checkout of the release tag; app-update P8,
> T8.9, [`app-updates.md`](app-updates.md) §9.5; _Was:_ "verifies at least one app skill is present (a
> folder with a `SKILL.md`)"), **and asserts `user-skills/` is empty** on a sold drive — the "no user
> data" invariant, extended to the plaintext skills area. Since P8 the app itself reads its bundled
> skills, never this copy (the note above). Both dirs are plain (unencrypted) by design:
> a skill is non-secret task knowledge (DS20).
>
> **Integrity residual (accepted, §22-M2).** On a removable drive `app-skills/` is writable, so a
> shipped skill's `trusted_level: app` is assigned by **location**, not a signature — "verified" means
> build-time provisioning, not a runtime hash. A hash manifest on the same writable drive would be
> unanchored; real integrity needs off-drive signing (a Tier-3 prerequisite). This is the same
> accepted residual as the engine binary — see `security-model.md` / `known-limitations.md`. Since
> app-update P8 the app reads the skills bundled inside the app itself, so an edit to the drive's
> `app-skills/` no longer reaches it; the residual stays as it was in kind, since the app's own files
> on the drive are just as writable.

> **Launchers.** The `Start HilbertRaum.*` files sit at the drive root beside the
> portable app and set `HILBERTRAUM_DRIVE_ROOT` from **their own location** every launch — never a hardcoded
> drive letter — so the same drive continues the same encrypted workspace on any laptop (success
> criterion #10). `tests/integration/launcher-execution.test.ts` runs each launcher in a scratch root.
> Since P7's first half they also carry the first sold version's update rules, frozen with it
> ([`app-updates.md`](app-updates.md) §5.6, table B.6): before the start, in this order, an update in
> progress under `updates/applying/` is resumed (three times at most, then a message), three starts of a
> version `updates/unconfirmed.txt` names that never opened restore the one in `updates/previous/`
> where they can (else a message), and
> a top level with no app gets one back from `updates/previous/`. `--check` (`/check`) skips all three
> and moves, writes and starts nothing. The update scripts they resume live in `launchers/apply/` and
> reach a drive only inside an update file (§5.5).
> A **commercial (sellable) drive** ships `policy.json` in the commercial posture (encryption required,
> plaintext off, models must verify, no phone-home — model downloads are a permitted user action;
> `network.allow_update_checks` is `false` and there is no telemetry) plus the Kit's reserved
> `"updates": {"allow_online_check": true}` (a name this version never reads, so it checks for no
> update; below) and no `updates.max_version` below its own version, and contains **no user data** and no
> `updates/` entry (it was never started) — built + asserted
> by `scripts/build-commercial-drive.{ps1,sh}` (canonical: `services/commercial-drive.ts`). Its root
> carries the macOS app as its zip, never an extracted `.app`, and no app there is read-only (release
> 1's Windows start file would read a read-only app as running at every start). See
> [`packaging.md`](packaging.md).

> **Portability is a whole-stack property, not just the launcher (issue #188).** The launcher
> deriving the root from its own location is necessary but was not sufficient: until wave 188,
> `documents.stored_path` recorded each stored copy as an **absolute** path, so a drive that came
> back under a different letter still resolved its ROOT correctly while every stored document
> looked missing — and "Delete document" silently stopped shredding. **Nothing on this drive may
> persist an absolute path.** The portable spellings, all of which resolve against a dir computed
> at runtime: `documents.stored_name` and `image_sessions.stored_name` (leaf under
> `workspace/documents` / `workspace/images`), `skills.path` (folder basename), the checksum cache
> (`driveRelKey`), the runtime install marker (`markerBinaryKey`, posix separators), and the
> `local_path` fields in `config/*.json`. The one deliberate exception is
> `documents.original_path`, which names a file on the **user's own machine** and is therefore
> expected not to survive a move — it is a last-resort fallback, never the source of truth. See
> architecture.md "Portable stored copies — design record".

> **Naming reconciliation.** This layout reflects what the **code actually reads**,
> which is the source of truth:
> - Sidecar OS sub-dirs are **`win` / `mac` / `linux`** (resolved by `services/runtime/sidecar.ts`
>   `llamaOsDir`), **not** the spec's prose `windows/macos/linux`.
> - Model manifests live in a **top-level `model-manifests/`** dir, **not** `models/manifests/`. Since
>   app-update P8 (PR-8a) the drive's copy is the **overlay**: the app reads its own bundled manifests
>   first and the drive's folder for the ids the bundle lacks (`services/models.ts`
>   `discoverModelManifests`, `resolveManifestSources`; [`app-updates.md`](app-updates.md) §6.2; _Was:_
>   "discovered by `services/models.ts` `resolveManifestsDir`").
> - The spec §6 sketch also shows `updates/{incoming,applied}/`, `workspace/{encrypted,
>   plaintext-dev,backups}/`, and `runtime/embeddings/`. Of the two update folders, `updates/applied/`
>   exists since app-update P7's first half: a forward update's script writes `<v>.json` there (one
>   line: the version it installed and, per system, the version it replaced, `none` or `unknown`) and
>   `<v>.dsse.json` (a copy of the update's signed envelope), for the new version to read; release 1
>   reads only `<its own version>.dsse.json`, for the "Start files" line of "Copy update details for
>   support", and for `UPD-UPDATED`'s summary at the first start of `<v>`, and never reads `<v>.json`
>   (`app-updates.md` §5.5 "J5's records", §5.7 "`UPD-UPDATED`", §5.9 `Start files`). Since app-update
>   P7's second half the app hands an update to the scripts ("Restart and update", see *Updating a
>   drive* below). `incoming/` is not part of the update design and was never
>   built: an import stages under `updates/staging/` (`app-updates.md` §4.2). The rest are **not shipped**: the workspace is a single flat dir whose DB is
>   `hilbertraum.sqlite` or `hilbertraum.sqlite.enc` (mode is an attribute, not a directory), and the embeddings
>   sidecar reuses the same `runtime/llama.cpp/<os>/` binary.
>
> The `apps/desktop/src/main/services/drive.ts` module (`DRIVE_LAYOUT_DIRS`) is the canonical,
> unit-tested list of these directories; the `prepare-drive` scripts create exactly that set.

## Updating a drive (manual — spec §12.3)

This version can import a signed update file offline (**Settings → Updates**, or **Updates and help…**
on the unlock screen) and **prepare** the update on the drive, under `updates/staging/`; **Restart and
update** then installs it: the app closes, and the update scripts it hands the update to (`updates/applying/`)
replace the apps and the start files at the drive's top level and start the new version (design record:
[`app-updates.md`](app-updates.md) §5; the user's steps: [`user-guide.md`](user-guide.md) §14). A copy built
without the project's update keys (a developer build, or the pre-release 0.1.67) offers no import: the
button's place shows "This copy of HilbertRaum can’t install update files."; no version published so far
carries the keys. For a drive whose app offers no import, the manual update below is the way.
Updating a prepared drive by hand is the same flow as building it, run again from a machine with the
repo:

1. `prepare-drive --target <drive>` refreshes `model-manifests/` + the bundled skills, docs and
   notices (the workspace and weights are untouched). Run it **without** `--force`: an existing
   `config/drive.json` and `config/policy.json` are kept, and `--force` would rewrite both to the
   defaults, resetting a drive owner's policy (`docs/packaging.md`, "To move a drive to the repo's pin").
   `config/drive-release.json` is different: it is derived from what the drive holds, so every run
   (with node on `PATH`) writes it again, keeping the fields it does not know. Run `prepare-drive`
   again after the new build is copied in (step 3), so the record names it. `config/kit-support.txt`
   is never touched.
2. `fetch-models` / `fetch-runtime` download anything new (present + verified files are skipped).
   An engine that the app updated past the drive's pin is kept as it is (#873); `--allow-downgrade`
   replaces it with the drive's pin. `fetch-runtime` writes `<os>/` only, never a pin folder
   (`<os>@<pin>/`, "Pin folders" below): on a drive that holds a complete pin folder of the running
   version the app keeps starting that one, and a newer pin fetched into `<os>/` from a refreshed
   drive yaml is what release 1 then finds after **Go back** (it starts it as `newer`).
   On a Kit, `fetch-models --bundled`: plain `fetch-models` would preload the whole catalog (#766).
   A manifest the checkout's app cannot use (a `role` it does not know, or a `min_app_version` above
   the version in `apps/desktop/package.json`) is skipped with one line,
   `SKIP   <id>: needs a newer HilbertRaum (<why>)`, and counted in the summary line
   (`| for a newer HilbertRaum <n>`); `--only` naming a model only such a manifest carries exits 2
   (app-update W-62 (b), [`app-updates.md`](app-updates.md) §6.11).
3. **Delete every prior app artifact** at the drive root — `HilbertRaum-<old>-portable.exe`,
   `HilbertRaum-<old>.AppImage`, `HilbertRaum-<old>-mac-arm64.app.zip` — and any extracted
   `HilbertRaum.app`, and only then copy the new build (and launchers) in. Two app versions on
   one drive must never run: an older build beside a newer one can destroy the workspace, so the
   launchers refuse to start while more than one is present and name what to delete (#235).
   Start the app and verify the version shown under Settings → Diagnostics ("App version").
4. `verify-models --target <drive> --strict` confirms every weight still verifies; on a Kit,
   `--kit` checks what it ships and leaves the in-app catalog alone (#766). A manifest for a newer
   HilbertRaum is skipped the same way (no file of it is judged, so `--strict` ignores its weight),
   and `--kit` fails on any such skip: a Kit ships only manifests its own app can use.
   `--strict` is for a drive that holds the whole catalog: on a DIY drive that holds only some of the
   models, run `verify-models` without `--strict` and expect `MISSING` for the ones it does not hold
   (with `--strict` it exits 1 there, with one line per missing weight and the verdict "drive is not sellable").

An update does not edit your `workspace/` files itself. The first time a newer version opens the
workspace it may upgrade the database inside it (new columns, indexes and search tables) and
records the schema version it wrote. Versions 0.1.60 and later refuse to open a workspace whose
schema version is newer than their own, so after an update that raises it, an older version can no
longer open that workspace; 0.1.59 and older do not check. No release so far has raised it: it has
been 1 since 0.1.60. From the first release sold on a Kit on, every open also writes which version
opened the workspace last (`last_writer` in the database's `schema_meta` table, a hint for support
and for later versions, `app-updates.md` §7.4), and a version that finds a workspace's vault files in
a newer version's format, or a database it cannot read the layout of, refuses it and leaves the
workspace's own files as they are (for a database it cannot read, after the steps that settle an
interrupted password change, which run first; the copy it decrypted to try is removed again:
`app-updates.md` §7.2, §7.6).

## Preparing a drive (scripts)

The `scripts/` directory lays out and verifies a drive. The scripts are **self-contained**
(no Node/npm needed to prepare a drive; with node 22.18 or later on `PATH`, `prepare-drive` also
writes the release record, below); their logic mirrors the unit-tested
`services/drive.ts`. See [`packaging.md`](packaging.md) for the full flow.

```powershell
# Windows
.\scripts\prepare-drive.ps1 -Target E:\ -DryRun                 # print the plan, create nothing
.\scripts\prepare-drive.ps1 -Target E:\                         # create dirs + manifests + config
.\scripts\prepare-drive.ps1 -Target E:\ -WithAssets -AcceptLicense  # + download & verify assets
.\scripts\verify-models.ps1  -Target E:\ -Generate              # checksum + write config/checksums.json
```
```bash
# macOS / Linux
scripts/prepare-drive.sh --target /Volumes/HILBERTRAUM --dry-run
scripts/prepare-drive.sh --target /Volumes/HILBERTRAUM
scripts/prepare-drive.sh --target /Volumes/HILBERTRAUM --with-assets --accept-license
scripts/verify-models.sh  --target /Volumes/HILBERTRAUM --generate
```

`--generate` writes `config/checksums.json` for the manifests the checkout's app can use: a manifest
for a newer HilbertRaum (above) is skipped with its `SKIP` line and listed nowhere in it.

`prepare-drive` creates the directory tree, copies the committed manifests + user docs onto the
drive, copies the three **root license/attribution notices** (`LICENSE`, `THIRD-PARTY-NOTICES.md`,
`DRIVE-NOTICES.md` — LIC-1, full-audit 2026-07-12b; unconditional, dev drives get them too), and
generates `config/drive.json` (the prepared-drive marker) + `config/policy.json`
(no-phone-home posture — model downloads permitted, update-checks + telemetry denied; `--dev`/`-Dev`
for a plaintext developer drive; `--kit`/`-Kit`, which only `build-commercial-drive` passes, adds the
reserved `updates` block below). `DRIVE-NOTICES.md` is a committed, GENERATED file
(`node scripts/generate-drive-notices.mjs` — derived from `model-manifests/**` + the pinned texts
under `licenses/`); the commercial sell gate fails a drive where any of the three is missing or
empty (see [`packaging.md`](packaging.md) + [`model-policy.md`](model-policy.md)).

**The `updates` block of `config/policy.json`** (app-update F-8, frozen: release 1 and every later
version read these names this way; [`app-updates.md`](app-updates.md) §8.1). A DIY or developer
drive has no `updates` key, its `policy.json` byte for byte what it was before the block existed; a
Kit's has `"updates": {"allow_online_check": true}`. The update policy has its own reader
(`readUpdatePolicy`, `services/policy.ts`), read from disk at each call: by the update import (every
import, and the update status the screens show), by **Restart and update** and **Go back to version
{version}** (never by **Continue the update**: once `updates/applying/` exists the policy no longer
stops an update) and by the sell gate.

| Key | Written by | Meaning |
|---|---|---|
| `updates.allow_online_check` | the Kit builder only, `true` (`prepare-drive --kit`) | a reserved name: this version reads no value of it, junk included, and never adds it to the network ceiling or the status line; `network.allow_update_checks` stays `false` |
| `updates.allow_user_install` | an administrator, by hand | absent or `true`: installing a signed update is allowed; `false`: every install is blocked ("managed"), whatever `max_version` says; any other value, `null` included: blocked as an invalid value |
| `updates.max_version` | an administrator, by hand | absent: no cap; a strict SemVer 2.0.0 version (at most 256 characters, ASCII, no `v`, no spaces, no leading zeros): updates up to and including it, in SemVer order; any other value: blocked as invalid. The sell gate refuses a Kit whose cap is junk or below the Kit's own version (either would block every update for good) |

A present `updates` that is not an object blocks as invalid; `"updates": {}` means every key absent;
unknown keys inside are ignored, and key names are exact (a typo blocks nothing). A **missing
`policy.json` on a prepared drive, or a damaged one** (empty, not JSON, not an object, a folder, a read
error, over 1 MiB, saved as UTF-16), **leaves installing allowed** and is reported as "unreadable", while a
junk *value* blocks: a blocked update is a management control, and a damaged policy must never block
the signed repair ([`security-model.md`](security-model.md) "Policy precedence"). A later writer
never widens the `max_version` grammar and never changes the types of `allow_user_install` or of
`updates`: release 1 would read the new form as invalid and block every install. How an administrator
blocks or limits updates with these keys, what a user then sees, and the update files' names:
[`user-guide.md`](user-guide.md) §14 "Managing updates (for administrators)".

At its end `prepare-drive` writes **`config/drive-release.json`**, the record of what the drive was
built with: the version of the apps at the root (only when exactly one app per system is there and all
carry one version, or an existing value a root app still carries), the systems they are for, and the
path and SHA-256 of each root app, start file and file under `runtime/` (app-update W-20,
[`app-updates.md`](app-updates.md) §8.5). One node helper writes it,
`scripts/lib/write-drive-release.mjs`, the same one the Kit builder runs as its last write, so it
needs node 22.18 or later on `PATH`; without node the script says so in one line and goes on (an
absent record means no constraint), and a helper that fails is a note, never the script's exit code.
The record is rewritten on every run, `--force` or not, and keeps any field it does not know. With
`--kit` (only `build-commercial-drive` passes it) the record is left to the builder, which writes it
after the apps, start files and engines are on the drive. `prepare-drive` never writes
`config/kit-support.txt`: a Kit's support end is written once, by `build-commercial-drive`
(`--support-end`, [`packaging.md`](packaging.md)), and a DIY drive has none.

By default it does **not** download artifacts. `--with-assets`/`-WithAssets`
then runs `fetch-models` (weights) + `fetch-runtime` (the `llama-server` sidecar) — each download is
**resumable** and **SHA-256-verified before it counts as installed** (mismatch → delete partial +
exit 1; placeholder hash → *UNVERIFIED*). For a fast setup `--with-assets` fetches a small **default
set** — the default chat model (Ministral 3 8B) + the embeddings model + the reranker + the Whisper
transcriber model + the vision model — plus **both sidecar runtimes** (`llama.cpp` + `whisper.cpp`, the latter
listed for Windows x64, macOS arm64 and Linux x64, like the former; on any other computer, an Intel Mac or Linux arm64, the run stops at the llama.cpp step with "fetch-runtime (llama.cpp) failed."); the user pulls any other models (larger chat models) from the app's AI
Model screen on demand. Add `--all-models`/`-AllModels` to provision every model up front (runtimes
either way). You can still drop artifacts in by hand (R5). `verify-models`
SHA-256s each present weight against its manifest hash, and `--generate` captures real hashes into
`config/checksums.json`. The asset **download/verify/plan** logic mirrors the unit-tested
`services/assets.ts`, but the **default-set model-id list** lives only in the two `prepare-drive`
shells (`$DefaultModelIds` in `.ps1`, `DEFAULT_MODEL_IDS` in `.sh`), kept in sync with each other and
with `model-manifests/` — *not* in `assets.ts`. The sidecar
build comes from `model-manifests/runtime-sources.yaml`. See
[`packaging.md`](packaging.md) + [`model-policy.md`](model-policy.md) for the full flow + license gate.

### Sidecar builds: Vulkan default + CPU safety net

`runtime-sources.yaml` (see the [`architecture.md`](architecture.md) GPU record §6) is
**vulkan-first** on Windows/Linux:

- **`runtime/llama.cpp/<os>/`** holds the **Vulkan full build** — it ships every CPU backend
  variant alongside the Vulkan one (dynamic backend loading), so on a machine with no usable GPU
  it *is* the CPU build. This is the binary `services/runtime/sidecar.ts` resolves, unchanged
  (after an app update, a complete pin folder `<os>@<pin>/` comes first: "Pin folders" below).
- **`runtime/llama.cpp/<os>/cpu/`** (win/linux only) holds the **pure-CPU safety net** — used only
  if the default binary itself cannot start (the app's fallback ladder rung 3). Fetch it with
  `fetch-runtime --backend cpu`.
- **mac is unchanged**: the arm64 Metal build, no `cpu/` subdir.
- Each extraction dir carries a **`.hilbertraum-runtime.json` install marker**
  (`{ version, backend, os, arch, binaries }`), written by `fetch-runtime` after a verified extraction
  (and by the app's in-app install). `binaries` holds the SHA-256 of every file of that copy, keyed by
  its path relative to the dir with `/` (since #998 every file the archive put there, not only the
  programs; a nested `cpu/`, `cpu.new` or `cpu.old` has its own marker and is never in it), so the app,
  the start's recovery and the sell gate judge each copy by its own list. A marker that is there but is
  no marker (cut short, garbled; the rules are in [`data-contracts.md`](data-contracts.md), #1028) makes
  its copy damaged: the app does not start it and offers to install it again, and `fetch-runtime` fetches
  it again (both twins read the marker as the app does). Should a script still report the engine already
  installed, delete the engine folder and run it again.
  Re-runs skip only when the marker matches the pinned version + backend and every file it records is
  there — so bumping the pin or switching a CPU-era drive to the Vulkan default actually re-fetches (mere
  binary presence is not trusted). Canonical logic: `services/assets.ts` (`runtimeInstallCurrent`,
  `readRuntimeMarker`, `engineFolderComplete`).

Existing DIY drives keep working untouched: their flat `<os>/` dir holds a CPU build that resolves
exactly as before (it just re-fetches as the Vulkan default on the next `fetch-runtime` run).

**Transient swap folders (#986).** An in-app install, update or reinstall never deletes the engine
first. It builds the new copy in **`<os>.new/`** beside the install folder (the `cpu/` net in
**`<os>/cpu.new/`**), marks it, then moves the install to **`<os>.old/`** (`cpu.old/`) and the new
copy in, and deletes `.old` after the job. No resolver ever reads these names. A kill, an unplug or a
crash between the steps can leave them; the app's next start on that OS finishes or rolls back the
swap before anything starts an engine (`recoverEngineSwaps`, `architecture.md` "In-app engine
updates" §6), and so does the next engine job, before it downloads. Only these exact names are touched: any other folder beside the install (an
app-update pin folder `<os>@<pin>/`, below) is left alone. A Kit must not ship one: the sell gate and the Kit gate scripts
refuse a leftover beside a pinned build. Since app-update P8 (T8.9, [`app-updates.md`](app-updates.md)
§9.5) the sell gate refuses by name every entry of a family's folder whose name, its letters folded,
starts with `win@`, `mac@` or `linux@` (a pin folder, its `.new` and `.download` work folders, or
anything else at such a name), and `build-commercial-drive`'s pre-flight refuses the two work folders.

**Pin folders: the engine after an app update (app-update P8, PR-8b; [`app-updates.md`](app-updates.md)
§6.5 to §6.7, F-31).** After an update to a version whose engine pin is newer than the copy on the drive,
the app offers that engine (by download, or from files fetched elsewhere) and installs it into a folder
of its own, **`runtime/<family>/<os>@<pin>/`** (for example `runtime/llama.cpp/win@b12110/`, the `cpu/`
net inside it), never over `<os>/`: release 1's `<os>/` stays for the drive's life, so release 1 still
finds its engine after **Go back** or on a computer that has not taken the update. The install
downloads into **`<os>@<pin>.download/`**, unpacks and checks into **`<os>@<pin>.new/`**, and renames
that to the pin folder once it is whole and marked; every start removes the running pin's two work
folders. Every engine program the app starts (the chat engine and its helpers, the voice engine) is
looked up at each start: the running pin's folder when it is complete (a real folder whose marker
records `<pin>` and every file it lists is there), else `<os>/`. A job writes the pin folder whenever
`updates/previous/` holds an app (or cannot be read) or an entry already stands at that name; otherwise
it replaces `<os>/` as #986 does. After an update the app's post-update work prunes this system's
folders of older pins, never `<os>/`, the running pin's or the pin "Go back" would return to. After an
engine job that wrote a pin folder and ended done, a packaged app on a prepared drive also refreshes the
drive's **`model-manifests/runtime-sources.yaml`** and **`DRIVE-NOTICES.md`** from its own bundle (each
written when absent, replaced when it is still a file the app shipped, kept when changed; through
`<path>.tmp` and a rename), since the sell gate, `fetch-runtime` and the notices read the drive's copy.
The scripts know `<os>/` only: `fetch-runtime` and `prepare-drive` never write a pin folder, and a
build copied into `<os>/` by hand once a complete pin folder exists is not started by that version.

### Second sidecar family: the whisper.cpp transcriber

Audio transcription uses a separate, pinned **whisper.cpp** CLI under
`runtime/whisper.cpp/<os>/` (resolved by `services/transcriber/cli.ts`
`resolveWhisperCliPath`; `HILBERTRAUM_WHISPER_BIN` overrides for dev). It rides the SAME
distribution machinery as the llama family:

- The pin lives in `runtime-sources.yaml` under the additive **`whisper_cpp:`** block
  (same `{ version, builds[] }` shape, own tag — currently `v1.8.6`). A pre-Phase-36
  app ignores the block entirely (verified forward-compatibility).
- Fetch with **`fetch-runtime --family whisper_cpp`** (`-Family whisper_cpp` on
  PowerShell) — same verify-before-trust + `.hilbertraum-runtime.json` marker idempotency.
- **CPU-only by design** (the E5/reranker precedent: transcription is a batch job).
- **Upstream ships prebuilt binaries for WINDOWS ONLY** (R-W1, 2026-06-11). Since
  app-update T5.14 the pin also lists the project's own **macOS arm64 and Linux x64** builds
  of the same tag (files-only release `engines-1`; `model-policy.md` "The whisper.cpp
  transcriber family"), fetched, verified and marked like every engine, and every Kit carries
  all three. A DIY drive for another computer (an Intel Mac, Linux arm64) can still compile
  the pinned tag (`cmake -B build && cmake --build build -j --config Release`, then copy
  `build/bin/whisper-cli` + libs into `runtime/whisper.cpp/<os>/`). Such a copy has no
  install marker unless one is written by hand: without one the app starts it unchecked and
  reports its version as unknown, and the sell gate refuses a Kit that carries it in place of
  the listed build. The gate trusts a marker, so it does not catch a hand-written one, and a
  Kit is built into a fresh target (`app-updates.md` §9.5). A drive without a
  whisper binary still works fully — audio imports fail per-file with friendly copy
  pointing at the AI Model screen.
- Weights are a NORMAL model manifest (`model-manifests/transcriber/`,
  `role: transcriber`) → `fetch-models` and the Phase-18 in-app downloader cover them
  with zero new code; they land in `models/transcriber/`.

### OCR language files

Local OCR ("Make searchable (OCR)" for scanned PDFs; photo imports) uses
**tesseract.js**, which ships INSIDE the app as pinned npm dependencies — the drive
carries ONLY the language data under `ocr/`:

- The pin lives in `runtime-sources.yaml` under the additive **`ocr:`** block — a NEW
  asset class (D32): plain files `{ lang, url, sha256, dest }`, no extraction, no
  install marker. Idempotency IS the hash: present + matching sha256 ⇒ skip.
- **In the app** (#410): a failed scan or photo row in **Documents**, or the quiet *"Text
  recognition for scans and photos (optional)"* row on the **AI Model** screen, offers
  **Download OCR files** — a facts-only confirmation, then the pinned `deu` + `eng` files (and `osd`, #538) land in
  `ocr/`. The app pins their sha256 + exact size in code (`services/ocr-install.ts`,
  drift-tested against the yaml); from the yaml it takes only the URL, never the `dest`. Each file
  comes from the drive's yaml when its entry carries the pinned hash, else from the app's own copy
  (#841); a file neither list pins that way is refused.
- **Offline / DIY:** fetch with **`fetch-runtime --family ocr`** (`-Family ocr` on PowerShell) —
  one run covers every OS (the data is platform-independent).
- Shipped files: `deu.traineddata.gz` (1.27 MB) + `eng.traineddata.gz` (2.82 MB), the
  tessdata_best-integerized variant (R-O3), and `osd.traineddata.gz` (4.12 MB, #538) — the
  orientation data that turns sideways pages upright, never a recognition language — exactly as
  tesseract.js reads them (`langPath` + gzip — never decompressed on the drive). A drive with only
  `deu` + `eng` reads pages as they come; the in-app download fetches just `osd` there, and it is
  used at once (the engine looks for it at each orientation check), also when it replaces a damaged one.
- A drive WITHOUT the `ocr/` files still works fully: detected scans show the friendly
  notice without the OCR offer, and photo imports fail per-file with friendly copy.
  `assertCommercialDrive` + both build-commercial-drive script gates verify the files
  on a SOLD drive.
- Activation: the in-app download activates OCR **without a restart** — once every file is
  in place the app re-reads `ocr/` and fills an empty OCR slot (a packaged build proves the
  recognizer starts first). A running recognizer is never replaced mid-session, so files that
  GROW its language set (e.g. `eng` added to a `deu`-only drive) take effect after a restart,
  and files **copied onto the drive by hand** while the app runs are not noticed until the next
  start.

## A drive the app sets up itself — design record (#1146, §1–§8)

A person who copies the downloaded app file to a USB stick and starts it there mostly wants the data on
the stick. Until #1146 the data went to the computer without a word. Now the first start from such a drive
asks. The rule and the drive answer are `services/place-question.ts` and `services/prepare-drive-here.ts`,
the card is `renderer/screens/PlaceQuestionCard.tsx`.

### §1 Decisions

1. **One question, once.** "Where should HilbertRaum keep your data?" stands in place of the first run's
   welcome step. Its two answers are "Next to the app, on this drive" and "In my user account on this
   computer". Nobody who has a workspace on the computer is ever asked.
2. **A fact that isn't known means: not asked.** The data then goes to the computer, as before. The app
   offers no folder it is not sure of.
3. **One switch per system** (`SWITCHED_ON`): Windows on, Linux off, macOS off. The rule and the drive
   answer are built and tested for Linux; it stays off until its runs on real desktops have passed. macOS may
   run a downloaded app from a place of its own, so the app doesn't know the folder it was started from.
4. **The drive answer makes an ordinary prepared drive**: the two config files `prepare-drive` writes, then
   the drive's own files (§4). Not a second kind of drive.
5. **Nothing of the user's is overwritten, removed or moved**, and nothing is written outside the folder the
   card names. A folder that holds something else under one of HilbertRaum's names is not offered.
6. **The app doesn't restart itself.** The drive's rules, root and paths are read at the start, so the choice
   takes effect at the next one. The card says so and has one button, which quits. A restart by the app has
   not been measured on real sticks with a security program.
7. **No way to change the choice in the app, and no move.** The card says it. The move by hand is in
   [`troubleshooting.md`](troubleshooting.md) "My data is on the computer, not on my stick".

### §2 When the question comes up

All of this has to hold:

| Condition | Read |
|---|---|
| a packaged app, on a system that is switched on | at the start |
| no start file and no prepared drive decided the root (above, 1 and 2) | at the start |
| the app file lies on another drive than the user's account, the system and the app-data folder, for certain (`services/data-place.ts`) | at the start |
| the system names the app file, in that folder (`PORTABLE_EXECUTABLE_FILE`, `APPIMAGE`) | at the start |
| no workspace on the computer (the state `uninitialized`) | when the window asks for the state |
| the folder is not in the home folder, Desktop, Documents, Downloads, the temp folder or a synced folder, neither as written nor by its real path | when the window asks for the state |

The last row is not read at the start, because it can block: a Documents folder can lie on a company server
that doesn't answer. Its reads of the disk wait in the background and get 5 seconds together; no answer in time
means not asked. A folder without a drive letter (Windows) isn't read at all: the app file has a letter, so it
can't lie there. One question can't wait in the background: Windows says where Desktop, Documents and Downloads
are (`app.getPath`) while the app stands still, and no time limit covers that. So it is asked once in a run, and
its answer or its failure is kept.

The synced folders are the ones the update knows (`services/updates/synced-folder.ts`), and Google Drive's drive
letter: at its top lies an entry named `.shortcut-targets-by-id` (seen on Windows 11, which reports the letter as a
fixed FAT32 disk). The app looks for that one name and doesn't list the drive. Other cloud drives aren't recognized.

### §3 When the drive answer can be given

The card always offers the computer. In place of the drive answer it shows a sentence when the folder can't
become a sound drive:

- **The folder** (the sentence asks for a new, empty folder and names the app file it needs): the app file
  doesn't have the name the start files look for (a browser's "… (1).exe"); a second app file of the same system
  lies beside it; one of the folder names HilbertRaum uses (`DRIVE_LAYOUT_DIRS` and `updates`, in any case of
  letters) is taken by a file, a link or a folder with something else in it; `config` is not a real folder;
  `config/policy.json` isn't the app's own; or an entry is named like a file of §4's step 5 at the top of the drive,
  with `.tmp` behind it (`LICENSE.tmp`): the reconcile would take it for its own work file and remove it.
- **The space**: less than 2,000,000,000 bytes free. A floor for the workspace and the engine, not for models. A
  folder that already holds a workspace needs none.

Other files in the folder are no obstacle. Empty folders with HilbertRaum's names aren't taken, and neither are the
folders beside a HilbertRaum workspace: the card then says that this workspace opens. A workspace is the encrypted
database, or an unencrypted one with its key file (`config/workspace.json`). An unencrypted database alone, a
development build's, is not: a packaged app doesn't open it and sets it aside when a workspace is created there, so
the drive answer is off beside it.

### §4 What the drive answer does

`workspace:setUpDrive` takes no argument: main sets up the folder it was started from, whatever the window
says. It reads §2 and §3 again first. Then, in this order:

1. a small file is written into the folder, flushed and removed again;
2. `config/` is made, or found to be a real folder. A link is refused;
3. `config/policy.json` (`buildPolicyJson()`), read back;
4. `config/drive.json` (`buildDriveJson()`), read back. **Its rename is the commit point**. If it can't be read back,
   this run's marker is taken away again: the card then says "try again, or choose this computer", and with the marker
   left there the next start would use the drive and not open a workspace made on the computer;
5. the drive's own files from the app's bundle, by the update's reconcile (`reconcileDrive`): the start files,
   `READ ME FIRST.txt`, `docs/`, the licence texts, the model list. A missing file is added, an older one of
   HilbertRaum's replaced, everything else left. One that can't be written is counted and undoes nothing. The
   count line (`reconciled …`) is the first line of the new drive's `updates/update.log`.

Both config files are written under a name of their own, flushed and renamed. An existing one stays when it
says what the app's own says. It is replaced only when it is what a broken write of ours leaves: empty, zeros,
or the beginning of our bytes; the details for support then name it. Anything else ends the call before the
first write. Reading back and taking away are tried for about a second, because a virus scanner may hold a new file.

| It stops | The drive then | The next start | The next press |
|---|---|---|---|
| before step 4's rename | has perhaps `config/`, `policy.json`, a small `….tmp` file | asks again | goes on with what is there |
| after it, the marker can't be read back | is as before the rename | asks again | goes on with what is there |
| the same, and it can't be taken away either (the stick is gone) | is a prepared drive without step 5's files, although the card says it was not set up | uses the drive | does step 5 |
| in step 5 | is a prepared drive, perhaps without some of these files | uses the drive | (the app was ended) |

A press ends in one of four ways: set up; "can't write to {folder}"; "could not be set up"; or the card as the
folder is now, when that explains it. A second press while one runs gets the first one's answer. "Copy details
for support" copies the version, the system, the step and the system's error code, never a path.

### §5 The folders on the computer

Every start makes `workspace/`, `workspace/documents/`, `models/`, `logs/` and `config/` in the app-data folder
before a window shows. When the question was shown and no workspace was made there, the app takes them away again as it
ends. Only the ones this start made, each only when it is empty, by a call that refuses a folder with content. An app that is killed, or ended by Windows' own shutdown,
leaves them.

### §6 What such a drive lacks, compared with `prepare-drive`

| `prepare-drive` gives | Here |
|---|---|
| the folder tree | made when it is needed, at the next start |
| `config/drive-release.json` | written by the first update. Until then an older app beside it isn't recognized ("older than the drive", [`app-updates.md`](app-updates.md) §5.7) |
| `app-skills/` | not there: the app reads its own bundled copy |
| `DRIVE-NOTICES.md`, `model-manifests/runtime-sources.yaml` | come with the first engine the app installs |
| models and the AI engine, with `--with-assets` | downloaded in the app, onto the drive. Models already on the computer are not copied |
| the app files of the other systems | put there by hand. Until then the drive works on the system of its app file, and the card names it |

### §7 The facts it rests on

- **The policy goes first.** With the marker and without a readable policy a packaged app takes
  `STRICT_POLICY`, which refuses every model download ([`security-model.md`](security-model.md) "Policy
  precedence"). So no stop may leave the marker without its policy.
- The next start needs only the marker: the portable exe hands over its folder, and the search upwards finds
  `config/drive.json` at its first step, under every drive letter. Nothing on a drive holds an absolute path.
- `script-drift.test.ts` holds the two files the app writes to the ones the scripts write.
- The reconcile needs the root, the system, the version and the bundle, and no update.
- The start is synchronous and the synced-folder check isn't, so the window's first question for the state is
  the first place that can wait.
- Without a prepared drive no log file is written before an unlock, so the card keeps a failure on screen.

### §8 What it doesn't do

[`known-limitations.md`](known-limitations.md) "The question where to keep the data, at the first start" lists
the limits: the systems it is off for, removable disks and FAT32, cloud drives, folders below the top
of a drive, and what stays on the computer.

## Portability notes
- No hardcoded absolute paths; everything derives from the resolved root (spec rule).
- Path separators handled via `node:path`; works on Windows/macOS/Linux.
- A plaintext (developer) workspace is self-contained: moving the `workspace/` folder moves all its
  data. **An encrypted workspace is two places, always moved together:** `workspace/` holds the
  encrypted data, and `config/workspace.json` holds the key it is encrypted with (wrapped by the
  password-derived key, with the salt and the password verifier). No password opens `workspace/`
  without its `config/workspace.json` (the lock screen says the key file is missing or can't be
  read, #807), and `config/workspace.json` alone opens nothing (the lock screen says the encrypted
  workspace file is missing, #911). The rest of `config/`
  (`drive.json`, `policy.json`, `checksums.json`, `drive-release.json`, a Kit's `kit-support.txt`)
  belongs to the drive and stays (troubleshooting,
  "I forgot my workspace password", #931).

### Filesystem
For a kit that must be read and written on Windows, macOS **and** Linux, format the drive as
**exFAT** — it is the one filesystem all three write natively. (A single-OS drive can use that
OS's native filesystem — NTFS, APFS, ext4 — which the app also supports.)

exFAT carries one durability caveat worth stating where the format is chosen. The app commits
every durability-critical write by fsyncing the file and then renaming it into place, so the
data inside a file is flushed before the rename. It does **not** flush the containing
directory afterwards: there is no directory-flush primitive exposed through Node on Windows,
and the write-through rename primitive (`MoveFileEx` with `MOVEFILE_WRITE_THROUGH`) is not
reachable from the runtime. On exFAT/FAT32 that leaves a narrow window in which a **hard power
cut or unplug** immediately after a rename can roll the new name back to the old one. The
design is old-or-new by construction — the **last successfully locked snapshot always
survives** a rollback; you never get a torn mix — so the exposure is the changes since that
lock, the same window a mid-session crash already carries (see
[`security-model.md`](security-model.md) "Lock failure & durability"). The practical
mitigation is the ordinary one: quit the app and eject the drive safely before unplugging
(see [`troubleshooting.md`](troubleshooting.md) "Windows asks to scan and fix the drive"), and never
unplug during an update. An update cut short is built to be finished, or undone to the previous
version, at the next start from the drive ([`app-updates.md`](app-updates.md) §5.5); its manual
crash-cut on exFAT is [`packaging.md`](packaging.md) "Manual pre-ship checklist" item 18.
Owner decision #223 (2026-09-03) ruled this caveat **documented, not engineered around** — no
directory flush or write-through is added — with **one manual crash-cut on an exFAT kit before
the first kit ships** (a hard unplug during a lock on a scratch kit; after re-plug the
workspace must open cleanly — either at the last locked snapshot or, when the cut landed in
the encrypt phase, with the session rolled forward through `.recovery`; machine, OS, date and
outcome recorded): [`packaging.md`](packaging.md) "Manual pre-ship checklist" item 9 (#243).
Repeating it once per shipping platform is recommended, not part of the ruling.

## First real-drive bring-up — durable lessons (design record, 2026-06-10)

_Moved here from `BUILD_STATE.md` §9 on 2026-08-20 (doc-lifecycle rule: durable
provisioning/path/manifest facts belong in the topic doc, not the handoff file). A
`BUILD_STATE §9` stub keeps the existing citations resolvable; this is the text they name._

The first real-drive provisioning + RAG run surfaced a cluster of provisioning, path,
manifest-source and embedding bugs — all fixed same-day (the full narrative is in git
history). What still matters:

- **PowerShell arg forwarding = hashtable splatting, never array splatting.**
  `@('-Target', $t, '-AcceptLicense')` binds positionally (the `-`-prefixed string is NOT a
  parameter name), which broke `prepare-drive -WithAssets`. Convention recorded in §3;
  both call sites use hashtables now.
- **Bare-drive-root containment false positive:** `resolve('D:\')` keeps the trailing
  separator, so the `base + sep` prefix check doubled it (`D:\\`) and rejected every
  legitimate weight — latent because only a real drive-root launch hits it.
  `weightPath`/`resolveWithinRoot` normalize (`prefix = base.endsWith(sep) ? base : base + sep`);
  regression-tested with a real root (`parse(process.cwd()).root`).
- **Hash promotion is durable only in the REPO manifests:** `verify-models --generate` writes
  `config/checksums.json` (never for a manifest it skips as needing a newer HilbertRaum), never the
  manifest `sha256`, and any `prepare-drive` re-run
  overwrites drive-local manifest edits. Promote real hashes into the repo manifest, then
  re-sync to the drive.
- **Broken upstream sources found by the fetch:** `qwen3-1.7b-instruct-q4` → 404 (the official
  repo ships no Q4_K_M) — manifest **dropped**; the 4B took over TINY/UNKNOWN
  (`recommended_profiles`). `multilingual-e5-small` quant repo went 401 — switched to the
  `cstr/` mirror, provenance recorded in the manifest license note.
- **The E5 embedder GGUF must be F16 on b9585** (the failure mode
  `tests/manual/rerank-smoke.test.ts` guards against): q8_0 builds either lack
  `token_type_count` (BERT/XLM-R metadata) or crash warmup
  (`binary_op: unsupported types: dst f32, src1 q8_0`). Shipped
  `keisuke-miyako/multilingual-e5-small-gguf-f16` (242 MB, 384-dim, VERIFIED); the `-q8`
  manifest id is kept as the opaque vector tag.
- **The first real-drive hallucination was the plain-Chat tab, not the RAG engine** — the
  question never reached retrieval (the grounded path has a hard empty-corpus guard). This
  finding motivated Phase 17 (rag-design.md §10). Related: a document ingested under the
  mock embedder is invisible to E5 retrieval (vectors are scoped by `embedder.id`) —
  re-upload/re-index after an embedder change.

