# App updates — design record

_The planned design of HilbertRaum's in-app update: a signed update file that the user imports
offline, staged on the drive, applied after a clean quit, confirmed at the new version's first start,
with an automatic fallback. **This is an open design record on the integration branch
`feat/app-updates`: each phase of the update wave fills in its sections, and the wave's closing phase
removes this sentence before the record reaches `master`.** The section numbers §1–§12 are stable:
code comments cite them as `app-updates.md §N` (or `§N.M` for a numbered subsection), and §12 says how
to read every plan id the code and the other docs cite._

**Status words.** _Planned (Pn)_ = the decided contract; phase Pn builds it and rewrites the section
as built. _As built on master_ = merged code that release 1 freezes as it is. _Values approved_ = the
exact values of the protocol tables (§4, §5), approved by the owner on 2026-11-24 before the first pull
request; a row there marked pending waits for its named measurement. A section whose phase has not run
states the decided contract only; details the plan leaves to a later phase are not written here.

**Words used here.**
- _Release 1_: the first release that carries the updater, and so the oldest version ever sold on a
  Kit. Whatever it runs during an update can never be fixed in the field.
- _The new version_: the version an update installs. _The old version_: the one on the drive before.
- _Kit_: the HilbertRaum AI Kit, the sold product. _Drive_: the storage medium, a Kit or a drive
  someone prepared themselves (a DIY drive).
- _Update file_: the signed file a user downloads and imports (extension `.hrupdate`).
- _Start files_: `Start HilbertRaum.cmd`, `Start HilbertRaum.command` and `start-hilbertraum.sh` at
  the drive root (the other docs and the code call them launchers). The user is told to
  "start HilbertRaum on the drive".
- _System_: Windows, macOS (Apple Silicon) or Linux.
- _Frozen_: it runs in release 1 and can never change on a sold Kit. _Replaceable_: every later
  update can replace it.
- _R1_ and _vB_ (in the protocol tables, §4 and §5): release 1 and the new version.

---

## 1. Scope, decisions, what release 1 freezes

### 1.1 The design in one paragraph

An update reaches a drive as one signed update file. The user picks it with "Install update from a
file…" in Settings → Updates, on the unlock screen, or in a failure message an update can fix. The
app checks the signature (Ed25519 over a DSSE envelope, §2) before it reads anything else, checks
the version and the drive's policy, and copies the listed files into `updates/` on the drive, each
one hashed while it is written (§4). "Restart and update" locks the workspace, quits cleanly and
hands over to an apply script that ships inside the update file and runs after the app has exited
(§5). The script replaces every app already on the drive in one step. The new version confirms its
own start; if it never starts properly, the start files bring the old version back by themselves,
and the old version says what happened. The new version then brings its drive content (model
definitions, skills, docs) with it and gets its AI engine afterwards, by download or from a file
(§6). Nothing is checked online in release 1: every update of a release-1 Kit is installed from a
file (§3).

### 1.2 Release 1 is the oldest sold version

There is a deploy stop: no app release and no sale until the updater is ready (one exception: a
files-only release whose tag does not start with `v`, §9.1, §9.7). So the next
release is release 1, tagged on `master` after the integration branch merged (§9), and it carries
everything this wave builds: what the oldest Kit needs to take an update (the plan's tier M1), the
drive content and engine handling (M2) and the migration framework (M3). The online check is not part
of it (§3.1). Every Kit carries all three systems.

### 1.3 Owner decisions

Answered by the owner on 2026-11-17 (K2) and 2026-11-23 (the rest); U7's reading of "Go back" was
corrected on 2026-11-24 (§6.10). The owner's calls on the protocol tables are in §5.12, the other calls
of P1 in §11.2. §12 defines the ids.

| Call | Decision, in plain words | § |
|---|---|---|
| U1 | A later version may offer an update check the user clicks (the internet switch on, a click, a consent), never one at start. Release 1 has no check. The Kit builders write `updates.allow_online_check: true` | §3.1, §8.1 |
| U2 | No background or startup check | §11.4 |
| U3 | One update replaces every app already on the drive in one step; the AI engines are not part of that step | §5, §6.5 |
| U4 | Windows stays one portable `.exe` | §11.4 |
| U5 | The address a future online check uses is decided with that check, after release 1 | §11.2 |
| U6 | One release covers the app and the drive content under one signature and names the AI engine version; the engine follows separately on each system, unless a release deliberately carries it | §6.5 |
| U7 | An update that never starts properly falls back by itself. "Go back to version {n}" is offered within stated limits (§6.10) and never moves an engine | §5, §6.10 |
| U8 | Kits receive only releases published as stable ("Latest"), plus security fixes on their own line | §2.6, §9.6 |
| U9, U10, U11 | How buyers learn of updates, the support period, the risk assessment under the EU Cyber Resilience Act (CRA): answered after counsel | §11.1 |
| K1 | Each key is held by the owner, offline. The succession key's sealed file is held by a second custodian, its password elsewhere. Any one of the three keys signs alone, and no key can be withdrawn from a sold Kit | §2.1, §2.2 |
| K2 | Three keys: active, standby and succession | §2.1 |
| K3 | The rotation and compromise runbook is written before the key ceremony | §2.2 |
| K4 | Free builds carry the project's keys; a fork replaces them | §2.9 |
| K5 | A DSSE envelope with an Ed25519 signature, verified with the app's built-in crypto | §2.3 |
| M-D1 | v0.1.50, the first public release, is the oldest workspace a new version must upgrade | §7.5 |
| M-D2 | The workspace database's version number means "the oldest app that may open this" | §7.5 |
| M-D3, M-D4 | Snapshot retention and long migrations: asked in P10 | §7.8 |

### 1.4 Plan gates, decided

| Gate | Decision, in plain words | § |
|---|---|---|
| G-1, G-8 | This document is the design record, with legends for every plan id (§12) | §12 |
| G-2 | The whole wave lives on one integration branch, `feat/app-updates`, merged into `master` once | §9.1 |
| G-3 | App-owned model definitions and skills come from the app itself; the drive's copy is a mirror plus the user's own entries | §6.2 |
| G-4 | Tests trust a test-signed update only through throw-away builds with a one-time key; the product has no test entrance | §2.7, §10.4 |
| G-5 | The update file is a strict tar (ustar) subset that the app reads and writes itself, never the OS `tar` | §4.3 |
| G-6 | Linux is a full system: in-app update with the same protocol, the static AppImage runtime (`toolsets.appimage: "1.0.3"`, no libfuse2; it needs fuse3) | §3.6, §10.6 |
| G-7 | Superseded by G-2: `master` never holds a half-merged updater | §9.1 |
| G-9 | Release 1 writes a last-writer stamp into the workspace database | §7.4 |
| G-12 | How the wave assigns its agents and models (process only) | — |
| G-13 | The support end date is written per Kit, once, into `config/kit-support.txt` | §8.4 |
| G-14 | The update policy keys, built the simple way: the Kit builders write the online-check key; a damaged `policy.json` never blocks the signed import | §8.1 |
| G-15 | Every Kit is sold for Windows, Apple Silicon macOS and Linux; the first sale waits for all three systems' hardware tests | §9.2 |
| G-16 | Security fixes for sold Kits come from a fix line per Kit release, `kit/<version>` | §9.6 |
| G-17 | The update address in frozen copy: a short project page first, the GitHub releases page second; the exact path is open | §3.3 |
| G-18 | Every frozen string is checked by machine back-translation in the eight languages the owner does not read; native readers are an open call | §11.1 |
| G-19 | The version rule: newer than the running version, and not below the drive's version | §2.5 |
| G-20 | Never asked (moot without an online check in release 1) | — |
| G-21 | No online check in release 1 and not in this wave; it is built for the first update after release 1 | §3.1 |
| G-22 | Release 1 accepts the channel `stable` only; only Kit releases are signed for now | §2.6 |
| G-23 | Release 1 carries everything the plan lists; nothing is cut | §1.2 |
| G-24 | An update can carry a minimum OS version per system, Linux included as a glibc floor; release 1 refuses below it before staging, and also when a `linux` floor can't be read, or when the update names a `linux` floor and this computer's glibc can't be read (fail closed, 2026-11-24; the condition owner 2026-11-26); a release that raises a floor is not offered to the Kit channel while a supported Kit stated a lower one at sale | §2.4, §9.3 |
| G-26 | The system requirements printed with a Kit: Windows 11, or a Mac with Apple Silicon on a macOS version Apple still supports, at least 8 GB of memory, and Linux with the distribution floors of `READ ME FIRST.txt`; no Windows 10 | §11.5 |
| G-27 | Update files stay under GitHub's 2 GiB asset limit; a larger one is hosted on the mirror | §9.4 |
| G-28 | Code signing of the AI engines: decided by the owner 2026-11-27, (a) refined (the Windows files signed inside project-hosted archives, T5.14b; the macOS and Linux kiwix archives re-hosted byte for byte, T5.14; the macOS and Linux llama.cpp archives re-made without `llama-connect`, T5.14b) | §6.8, §9.7 |
| G-29 | The age reminder shows 6 months after the build date; a dismissal hides it for 6 months; on Home and in Settings → Updates | §8.4 |
| G-30 | New models reach a Kit with each content-changing app release; release 1 gives any other signed HilbertRaum file a typed "for a newer HilbertRaum" answer | §2.4, §6.4 |
| G-31 | AI engines are not in the update file: the new version downloads its engine, or installs it from a file, after the update; one release may still carry engines (the escape hatch) | §6.5 |
| G-32 | The new engine goes into a folder of its own beside release 1's, which is never moved while "Go back" is offered | §6.6 |
| G-33 | The Kit carries both small chat models, so an offline first screen recommends a model on the drive (a manifest change outside this wave) | §11.5 |
| G-34 | Release 1 never redoes a newer extractor's rows; it serves them as they are with a one-line note | §7.6 |
| G-35 | A release offered to release-1 Kits never requires an engine newer than the oldest pin such a Kit may run | §6.6 |
| G-36 | Kit buyers are offered one update file, for all systems; the apply installs only the systems already on the drive | §9.4 |
| G-37 | Each update notice is one in-context banner at a time, with its help text in the app and a muted reference code | §5.7, §5.8 |
| G-38 | Five buyers try the update path in moderated sessions before the copy freezes | §10.5 |
| G-39 | The restart dialog states a duration measured on the Kit's media before the copy freezes; without the measurement it says "This can take a few minutes" | §5.8, §10.5 |
| G-40 | Release 1 is tagged on `master` after the final merge of the integration branch | §9.2 |
| G-41 | Green CI is required on the integration branch and, later, on `kit/*`, by the existing ruleset | §9.1 |
| G-42 | `master`'s `BUILD_STATE.md` points at the integration branch until the final merge | §9.1 |
| G-43 | Two vault start-path fixes before release 1 (a start whose swap fails still serves the update path; the rekey journal acts only inside the workspace) and one documented residual | §7.3 |
| G-44 | The pre-spawn engine check covers every recorded file before release 1; starting an engine in place on a write-protected drive is a documented residual | §6.7 |
| G-45 | The upgrade acceptance runs in two stages on the project's used exFAT test drive | §10.5 |

G-10, G-11 and G-25 are decided in their phases (§11.2).

### 1.5 The frozen-forever rule

Whatever release 1 executes during an update, or when it later meets files a newer version wrote,
can never be fixed on a Kit that is not updated. So every frozen contract below gets:
- a golden contract test whose expected values live in data fixtures with an origin other than the
  code under test, locked by a committed sha256 manifest that `repo-hygiene.test.ts` checks (§10.2);
- two independent reviews, each with its own lens;
- after release 1 ships, an owner call for any change to its test's assertions or vectors.

The table lists the contract ids (F-n) that the code and the docs cite.

### 1.6 Frozen contracts

| F | Contract, in one line | § | Owning phase | Status |
|---|---|---|---|---|
| F-1 | Envelope verification: DSSE PAE, Ed25519, standard and URL-safe base64; a 4 MiB size cap checked before the envelope is parsed and a 64-signature cap counted after the parse, whose excess is "too new", never "not genuine"; the typed unknown-signer answer | §2.3, §4.3 | P4 | as built in P4 (`verifyEnvelope`, `updates/envelope.ts`: T4.1 `d6618f79` and its fix rounds to `f1864cbf`), golden `updates/vectors/` (§10.7); values set (T4.0, owner 2026-11-26); T4.1's Fable review, the adversarial review (T4.4d) and the second Fable review (T4.5) sound with limits, their points applied (the record's in T4.D) |
| F-2 | Payload forward compatibility: unknown fields ignored, a new `format` major refused, `files[]` lists every member, the optional `group`, `install_as`, `requires`, `summary` and `min_upgrade_from`, `channel: "stable"` only, other HilbertRaum payload types answered "for a newer HilbertRaum" | §2.4, §2.6, §4.3 | P4 | as built in P4 (`checkPayload`, `updates/payload.ts`: T4.2 `10989dd1` and its fix rounds to `fb9f7160`), golden `updates/vectors/` (§10.7); table A's values approved; values set (T4.0, owner 2026-11-26); the `linux` floor settled by spike 4a, fail closed (§2.4); T4.2's Fable review, the adversarial review (T4.4d) and the second Fable review (T4.5) sound with limits, their points applied (the record's in T4.D) |
| F-3 | The embedded public keys (`keys.json`) | §2.7 | P4; the owner's key ceremony | as built in P4 (`keys.json` with the empty set, `keys.ts`, `parseKeySet` in `updates/envelope.ts`: T4.1 `d6618f79`, the weak-key rule `aeda35af`; the release guard, replaceable, `068ac2c7` and `602677c4`), golden `updates/vectors/spec/key-set.json` (§10.7); the production keys wait for the ceremony (O2); values set (T4.0, owner 2026-11-26); T4.1's and T4.3's Fable reviews, the adversarial review (T4.4d) and the second Fable review (T4.5) sound with limits, their points applied (the record's in T4.D) |
| F-4 | The version rule | §2.5 | P4 | as built in P4 (`checkVersionRule`, `updates/version.ts`: T4.2 `10989dd1`, `3683ea2c`), golden `updates/vectors/` (§10.7); values set (T4.0, owner 2026-11-26); T4.2's Fable review, the adversarial review (T4.4d) and the second Fable review (T4.5) sound with limits, their points applied (the record's in T4.D) |
| F-5 | The `updates/` layout and staging: one commit marker, at most one staged update, the start-up sweep, no import while an update is in progress | §4.2, §4.5, §4.6 | P6 | built in P6 (PR-6a, `feat/updates-import-core`: `updates/staging.ts`, `updates/last-result.ts` and the update service `updates/service.ts`, T6.2 `cfcc2b42` to `5e414418`, T6.2p's fix `0f909530`, the second reviews' fixes `0307d768`), golden `updates/import/f5-staged.json`, `cases.json` and `last-result.json` (§10.8); values approved, set by T6.0 (`f7dae3ba` to `d12e1c6f`); T6.2's two Fable lenses and the second reviews (T6.9 lens 2 and the security review) sound with limits, their points applied (the limits: §4.5, §11.3) |
| F-6 | The hand-off from the app to the apply script after a clean lock: `handoff.txt`, the scripts' copies, the `finish-<n>` cap, the spawn and its acknowledgement, the removal of a finished or dead `updates/applying/` | §5.3, §5.4 | P7 | planned; values approved (the Linux spawn measured by spike 4a; the macOS spawn pending spike 3, §5.4) |
| F-7 | The rules of release 1's start files: resume an interrupted apply (rule 1), the launch counter and its fallback, restore from `updates/previous/` (rule 2), refuse two apps (rule 3), every path ending in one parsed block, and the lines they print | §5.6 | P7 | as built in P7's first half (PR-7a, `feat/updates-apply-scripts`: `Start HilbertRaum.cmd` T7.4a `3a88094b`, `start-hilbertraum.sh` and `Start HilbertRaum.command` T7.4b `99f05403`), golden `updates/start-file-cases/` (T7.0b's rows, written from this record before any start file carried the rules; T7.0e's addendum, from the record alone; T7.0e's rounds 2 to 5, which added the gaps the start files' reviews found, by writers who had read the files and the reviews, their expected values still this record's, as the folder's `PROVENANCE.md` says; §5.6) and `launcher-frozen-text.test.ts`, which holds §5.6's fenced blocks byte for byte against the three files; values approved, set by T7.0 (`728c75cf`; `start-hilbertraum.sh`'s rule 1 measured by spike 4a). **Its reviews, at least two per file** (§10.2), each sound with limits, their points applied or recorded in §5.6 and §11.3: the `.cmd`: T7.4a's class-A review (Fable 5.2), then F-7's second brief (T7.8a review 1, Fable 5.2, over all three files); the two bash files: T7.4b's two class-A reviews (Fable 5.2), and the same second brief. **Its written conditions, by file** (T7.8a review 1 m-3; the owner, 2026-12-05: in the record only, so the `.cmd` stays as reviewed and only the `.command`'s comments name its own): the `.command`'s rule 1 is provisional until P11a's spike 3; `Start HilbertRaum.cmd`'s in-flight probe can reopen on P11a's Defender row, and its rule 1 is re-run by P11a's Japanese-locale VM leg (§5.6); and P8's T8.6 (#849, the prune of old unpacked versions) edits `Start HilbertRaum.command` after PR-7a's reviews, so P8 repeats F-7's second Fable review for that change (CF-64). The later writers' duties F-7 rests on are table B's `R1 (the duty)` cells (§5.1, §5.5) |
| F-8 | Policy key names, and what an absent key, a junk value and a missing or damaged `policy.json` mean (the install half) | §8.1 | P3 | as built in P3 (T3.1 and its fix round), golden `f8-policy/`; first Fable review sound with limits, the second (T3.7) sound with limits, its points applied in its fix round |
| F-9 | The vault-format guard: a descriptor, journal, frame or working copy from a newer version reads as "newer", never as damage, and nothing is written | §7.2 | P2 | as built on master, with P2's fix rounds (T2.9, T2.16, T2.7's security round) as built |
| F-10 | The `schema_meta` table's shape, the `last_writer` stamp, and the keys the migration framework writes | §7.4 | P2, P10 | the table and the stamp as built in P2 (T2.2); the framework's keys planned (P10) |
| F-11 | The `update.log` line grammar, content-free | §8.2, §5.3 | P3 | the line frame's values approved (§5.3); the app's writer and its three events as built in P3 (T3.2 and its fix round, T3.10), golden `f11-update-log/`; first Fable reviews sound with limits, the second (T3.7) sound with limits, its points applied in its fix round (the writer token's shape, a line over 1,024 bytes in the support copy); P6's five import events registered in P6 (PR-6a, T6.2 `cfcc2b42`, §4.5), golden `readers/f11-update-log/vectors-import.json` (§10.8); P7's events: the start files' (`r1-launcher`) and the apply scripts' lines as built in PR-7a, written by the scripts themselves (§5.5, §5.6; goldens `updates/start-file-cases/`, `updates/journal-states/`), the app's hand-off events planned (PR-7b) |
| F-12 | The support-end and age-reminder computation and its inputs | §8.4, §5.10 | P6 | the computation built in P6 (PR-6a: `supportNotice`, `shared/updates/support.ts`, T6.4a `6bee706c` and its fix rounds to `db68687f`; the owner's rule A1, frozen at P6's entry), golden `updates/import/f12-support-dates.json` (97 dates, §10.8); the build-date file approved (§5.10) and built with it (the step, the reader, the guard's check); T6.4a's two Fable lenses and the second review (T6.9 lens 3) sound with limits, their points applied; the notices' placement and dismissal built in P6 (PR-6b, `713ddc3e..afe523f2`: Home's notice slot and Settings → Updates through one renderer helper, `renderer/screens/updates/update-reminders.ts`, one notice at a time, never on the unlock screen, and "Hide for 6 months" kept per code under `hilbertraum.updates.dismissedReminders` on this computer, T6.4b `dc8d77df`, the date at the click and a write that succeeds T6.9b F1b `67c09bd9`; §8.4's rows "Where the notices show" to "Who reads it"), T6.9b's lens 1 sound with limits, its points applied (_Was:_ "the notices on screen are PR-6b's (T6.4b)") |
| F-13 | The `drive-release.json` read contract and the write-once `config/kit-support.txt` | §8.5, §8.4, §5.10 | P3 | the reader's types approved (§5.10); both readers and the builders' writers as built in P3 (T3.3a and its fix round, T3.3b), golden `f13-drive-release/`; the record reader's first Fable review sound with limits; T3.7's review of both halves sound with limits, its points applied in its fix round; P8's in-app writer planned |
| F-14 | The update channels callable while the workspace is locked, also after a failed start, and the content-free text that "Copy details for support" copies | §3.5 (the hand-off channel: §5.4; the copied text: §5.9) | P6, P7 | the first four channels (`updates:importFile`, `updates:status`, `updates:cancel`, `updates:discardStaged`) built in P6 (PR-6a: `ipc/registerUpdatesIpc.ts`, the preload, the failure state's registration, T6.3 `8f006e49` and its fix round `acc1a052`, the cancel's token rule `0307d768`), golden `updates/import/f14-locked-channels.json` (§10.8); T6.3's Fable review and the second review (T6.9 lens 3) sound with limits, their points applied; the fifth channel, "Copy details for support" (`updates:supportDetails`), and the text it copies built in P6 (PR-6b, `713ddc3e..afe523f2`: the channel, the service's fifth method and the block's builder `updates/support-details.ts`, T6.10a `616af85a`; its buttons, `1a1897d2`; the UTF-16 line and the cost rows, `e2cafe03`, `6ac23076`; the redaction only over the lines shown, the probe's folder test right before it writes and the build's caught rejection, T6.9b F2 `006c9c69`), golden `f14-locked-channels.json`'s `pr6b` key and `updates/import/support-block-form.json` (§10.8); the copied text approved (§5.9), its bytes unchanged by T6.9b's fix round; T6.10a's Fable review and T6.9b's lens 2 and security lens sound with limits, their points applied (_Was:_ "the 'Copy details for support' channel PR-6b's"); the hand-off channel P7's |
| F-15 | Released migration step ids and their source hashes | §7.8 | P10 | planned |
| F-16 | The update file container: the ustar subset read in process, the reserved `HRUPDATE` prefix | §4.3 | P1 (table), P6 (reader), P5 (writer) | the reader built in P6 (PR-6a: `updates/bundle.ts`, T6.1 `ea9c8aeb` and its fix round `d6407c36`), golden `updates/golden.hrupdate`, `golden-win32-only.hrupdate` and the hostile cases of `updates/import/cases.json` (T6.0b `006b2062`, written before the reader, §10.8); table A approved; T6.1's Fable review and the second review (T6.9 lens 1) sound with limits, their points applied; P5's writer built (`scripts/release/build-hrupdate.mjs`, T5.4: it reads every file it writes back through the reader and against the two goldens' form, §4.3, §9.3 step 3; _Was:_ "P5's writer planned") |
| F-17 | The online check's request contract | §3.1 | P9, after release 1 | not in release 1 |
| F-18 | The member-name rule, and the root-artifact globs release 1 reads | §4.4 | P4 (the names), P6 | the member-name rule as built in P4 (`updates/member-name.ts`, T4.2 `10989dd1`; golden rows in `updates-artifact-names.test.ts`, CF-45), T4.2's Fable review and the adversarial review (T4.4d) sound with limits, the second Fable review (T4.5) sound; the root globs (`rootArtifactOf`, P3) with their case rule (CF-33, T6.2 `6807e392`) and the star (T6.9 `0307d768`), golden `readers/f13-drive-release/vectors.json` and the scan rows of `commercial-drive-updates-scan.test.ts`, and staging's use of the names (T6.2 `cfcc2b42`) built in P6 (PR-6a), the second review (T6.9 lens 1) sound with limits; values approved |
| F-19 | What release 1 offers at a start when an update is staged or in progress, and the older-than-drive notice | §5.7 | P7 | planned; values approved |
| F-20 | `updates/last-result.txt`, the outcome codes, the `UPD-*` reference codes and the old version's notices | §5.3, §5.8 | P7 | planned; values approved |
| F-21 | The refusal on a root that is not a prepared drive, and the two drive-awareness fixes | §3.6 | P6 (the refusal, the macOS notice), P7 (the static AppImage runtime, T7.12) | the refusal built in P6 (PR-6a: under a root that is no prepared drive the update service's import and discard answer `UPD-NOT-A-DRIVE` (the import, in a build that embeds no key, `UPD-NOT-AVAILABLE` instead, which it checks first) and the service reads and writes nothing there, T6.2 `83600309`; the same in a failure state, T6.3 `8f006e49`), its cases in `updates/import/cases.json` (§10.8), the second review (T6.9 lens 2) sound with limits; the macOS notice built in P6 (PR-6b, `713ddc3e..afe523f2`: `isMacCacheCopy` in `services/workspace.ts`, decided once per start in `initBackend` and carried to the gate as `WorkspaceStateInfo.macCacheCopy`, the notice in place of the unlock or the create screen and main's quit on its close while nothing is unlocked, T6.12 `b241917f`, `c1d65dc0`; the quit measured in the app's sandboxed window and the rows' clean-up, T6.9b F2 `006c9c69`; the heading's focus, T6.9b F1a `aea9f8e6`; §3.6 "The macOS notice's values"), `app.getPath('exe')` measured by the owner's probe on GitHub `macos-15` (cases (a) to (d) there; a real Dock click, the signed app, a re-open at login and App Translocation untested), its macOS-only rows run only on the macOS CI leg; T6.12's Fable review and T6.9b's lens 3 sound with limits, their points applied (_Was:_ "the macOS notice PR-6b's"); the Linux `APPIMAGE` lookup is on master and found the root in every start mode (spike 4a); the static runtime as built in P7's first half (PR-7a, T7.12 `4164ca31`: `toolsets.appimage: "1.0.3"`, which also switches the squashfs compression to zstd; the `.desktop` entry without `--no-sandbox`, so `AppRun`'s probe alone decides the sandbox, S-P7-1; the key, the `.desktop` line and the probe held by `packaging.test.ts` from the installed electron-builder 26.18.0, the compression by no test; the built file read by hand on the release workflow's run `47584316358` at `b47ad36c` (the workflow itself checks none of it), with all of T7.12's expected values, and started in WSL both ways with `APPIMAGE` absolute, §3.6; its extract-and-run folder on a shared `TMPDIR` an accepted residual, §11.3) |
| F-22 | `updates/unconfirmed.txt`, the `updates/confirmed/<v>_<os>` files and the start confirmation | §5.3, §5.7 | P7 | planned; values approved |
| F-23 | The model-manifest old-reader contract | §6.11 | P2 (goldens, reviews) | as built on master, frozen in P2's goldens (T2.10), with the scripts' skip rule (W-62 (b)) and T2.7's fix round as built |
| F-24 | The AI engine contract: pins, install marker, version relation, release 1's own staged swap | §6.7, §6.11 | P2 (goldens, reviews) | as built on master, frozen in P2's goldens (T2.10), with T8.5c's fix rounds as built; the pre-spawn check with T3.12's two Fable reviews and two fix rounds as built in P3 (golden `f24-markers/copy-shapes.json`) |
| F-25 | The skills contract | §6.11 | P2 (goldens, reviews) | as built on master, frozen in P2's goldens (T2.10), with W-65 (T2.14) and T2.7's fix round as built; P8 restates the reader (G-40 (b)) |
| F-26 | Persisted message values | §7.6 | P2 | as built in P2 (T2.12) |
| F-27 | Duties of every later writer of workspace data | §7.7 | P2 | written in P2 (T2.11, T2.D) from the code as built, with W-70's settings duty from P3 (T3.11); frozen at M1 |

---

## 2. Trust

_Status: as built in P4 (branch `feat/updates-trust-core`; this record describes the code at `1942d717`):
the envelope's verification (§2.3), the payload (§2.4), the version rule (§2.5), `keys.json`, its parser
and the release guard (§2.7) and the verdicts (§2.10), with the contract vectors (§10.7). The exact values
were set by P4's value table (T4.0, 2026-11-26) before T4.1 started. Still planned: the production keys,
from the owner's key ceremony (§2.2, O2), and the key proof (§2.8), on release 1's candidate; the import
that calls these functions is P6's (§3, §4), the release tools that sign are P5's (§9)._

### 2.1 Three keys, any one signs alone

Release 1 embeds three Ed25519 public keys (K2):
- **active**: signs every routine release, alone;
- **standby**: takes over when the active key is lost or compromised;
- **succession**: a cold key generated at the same ceremony, kept by a different custodian, never used
  for a routine release.

A release-1 Kit accepts a signature from **any one** of its three keys and has **no way to withdraw a
key** (K1). Each key alone is therefore trusted for the Kit's whole support period. Dropping a stolen
key in a later release protects only the Kits that install that release and stay on it (a "Go back" to a
version that still embeds the key trusts it again, §6.10, §11.3); offline custody is the whole defense.

### 2.2 Custody and the runbook

- Each private key is a password-protected key file on separate offline media with sealed backups,
  held by the owner; never on GitHub, never in CI (K1). The signer takes it only as an encrypted
  PKCS#8 PEM (PBES2 with AES-256 and PBKDF2 with HMAC-SHA-256 or stronger, its iteration count from
  2,048, Node's own default, to 2,147,483,647) and never with an empty password; the key ceremony
  may choose a higher count (T5.2 review, m-2; T5.2 re-check, N-2, N-6). The tool that makes the
  key files, and so their count, is the ceremony's choice (open, O2); the signer only reads them.
- The succession key's sealed file is held by a second custodian (a notary, a bank box or counsel); its
  password is kept elsewhere and named in the succession file, so nobody but the owner signs alone.
  It goes to the custodian only after release 1's key proof has passed for all three keys (§2.8; T5.6
  re-check, note on M-1).
- The rotation and compromise runbook is written before the ceremony (K3): its draft is
  [`packaging.md`](packaging.md) "The signing keys: ceremony, rotation and compromise (runbook draft,
  K3)" (T5.6; the owner approves it, and the points the ceremony still decides are marked open
  there). It says when the
  succession key may sign and who may ask its custodian for it. No private key is destroyed while a
  supported release embeds its public half. A key an attacker already used can sign a release that
  embeds any keys, so speed and offline custody are the defense, not a second signature for key
  changes.
- **The custody case as built** (T5.2, the orchestrator's ruling Q1; T5.2 review, record gaps; T5.4
  Q1): a release's signing key is looked up in the release tag's own `keys.json`; with
  `--keys-of <tag>` the signer looks it up in the `keys.json` of another `v*` tag of the clone
  instead (any local release tag but the release's own, read from git at that tag), for a signature
  by a key the release's own set no longer holds. The signer does not require a second signature
  under the own set and does not check that the named tag is still supported: `check-draft` is the
  authority that every key set a supported Kit may embed verifies a signature (§9.3 step 4). A limit
  as built: the update-file builder reads its files back under the checkout's `keys.json`, so an
  envelope that no key of the release's own set signed is refused there, and such a release also
  needs a signature under its own set (`--add-to`) until the builder takes `--keys-of` (a follow-up
  issue).
- The three keys sign `DSSEv1` PAE bytes only (§2.3), never a file, a commit, a tag or a challenge
  directly.
- Agents never generate, hold or use a signing key (§9.8).

### 2.3 The envelope: DSSE with Ed25519

The update file carries one signed envelope (K5), verified with `node:crypto` (Electron 43.8.10 has
Ed25519 and no BLAKE2b, so minisign's default format is out):
- the DSSE pre-authentication encoding (PAE), with standard **and** URL-safe base64, as the DSSE
  specification requires;
- caps: the envelope at most 4 MiB (4,194,304 bytes), checked before it is parsed; at most 64
  signatures, counted after its JSON parse and before any signature is verified. A file over a cap
  gets the typed answer "too new for this version" (`UpdateTooNew`) with the update address, never
  "not genuine". The caps are generous on purpose: a ten-year-old reader meets envelopes with more
  languages and keys. The envelope is the update file's member 0,
  `hilbertraum-release.dsse.json`; the file's other caps (at most 4,096 members, each under 8 GiB, the
  member names) are table A's (§4.3, §4.4);
- the signature is verified before the payload is parsed; a signature's `keyid` is only a hint, the
  embedded key bytes decide;
- signed only by keys release 1 does not know → the typed answer `UnknownSigner`: "signed with a newer
  key: install the in-between update first", with the update address and the manual replacement, for
  the case where none of release 1's keys signs any more. It is never "not genuine";
- **when no signature verifies under an embedded key**: `UnknownSigner` if no signature's `keyid`
  equals the id of an embedded key, else `UPD-NOT-GENUINE`; confirmed by T4.0 with the `keyid` form
  (§2.7) and the table below, and held by F-1's golden vectors (§10.7). Accepted: a forged file whose
  signatures carry made-up `keyid`s, or none, or that has no signature at all, reads "signed with a
  newer key: install the in-between update first"; it is refused either way, and the copy may send the
  user looking for an in-between update that does not exist;
- no trust on first use and no key a user adds.

The verdicts carry these reference codes (§5.8): `UpdateTooNew` is shown as `UPD-TOO-NEW` and
`UnknownSigner` as `UPD-UNKNOWN-SIGNER`.

The release `payloadType` string and the envelope's place in the update file are part of the
container (§4.3).

**The envelope's values** (T4.0; F-1). One pure function reads member 0's bytes; its only other
arguments are the key set (§2.7) and the running version (a parameter of some answers, §2.10). Its
checks run in the order of the table, the first one that fails deciding; a row without an answer
defines a term the others use. Its answers are §2.10's. As built it is `verifyEnvelope(bytes, keys,
runningVersion)` in `updates/envelope.ts`, and it never throws: not for any bytes, not with the keys
`parseKeySet` read (§2.7), and not with a `keys` that is no array (`undefined`, or `parseKeySet`'s whole
result passed by mistake), which it answers as it answers an empty set, `UPD-NOT-AVAILABLE`. A `keys`
array that holds anything but `parseKeySet`'s keys is no key set and outside this contract (T4.1 review
m-2).

| Value | Exact value | Source | Frozen since |
|---|---|---|---|
| The key set | an empty key set (§2.7) → `UPD-NOT-AVAILABLE`, before a byte of member 0 is read (an empty set can verify nothing; a fork ships one to turn updates off, §2.9). P6 may refuse with `UPD-NOT-AVAILABLE` before the update file is opened; the container's own checks (§4.3, §4.5) otherwise come first | §2.7, §5.8 | R1 |
| Size | more than 4,194,304 bytes → `UPD-TOO-NEW`, before the parse (the container refuses a larger member 0 first, §4.3; the release tools call this function on the bare envelope) | F-1, §4.3 | R1 |
| Text | the bytes are UTF-8 as RFC 3629 defines it (no overlong form, no encoded surrogate, nothing above U+10FFFF) and do not start with a byte-order mark (EF BB BF); else `UPD-FILE-DAMAGED`. A decoder that drops a leading mark by itself is only used after the first three bytes were checked. No writer writes a mark, and member 0 is never edited by hand, so the strict reading costs no genuine file anything | RFC 8259 §8.1 (UTF-8; "MUST NOT add a byte order mark"); owner 2026-11-26 (`UPD-FILE-DAMAGED`) | R1 |
| JSON | one JSON text as ECMA-262's `JSON.parse` reads it (RFC 8259's grammar) whose top level is an object; else `UPD-FILE-DAMAGED` (member 0 has the envelope's name, so a text that is no envelope is most likely damage, and the advice is the same: download it again). In these tables (§2.3, §2.4, §2.7) **an object** is a JSON object: never an array and never `null` (F-13's reader, `parseDriveReleaseText`, draws the same line). Only own keys count (an own `__proto__` key is an unknown key); with a duplicate key the last one counts; keys are compared code unit for code unit after JSON's escapes are decoded; unknown keys are ignored. The reader reads the named own keys only and never walks the parsed value as a whole. Every exception of the parse, whatever its type, is no JSON, a refusal for the text's depth included (how deep `JSON.parse` goes is the engine's); writers never nest beyond 64 levels. A lone surrogate written as a JSON escape is kept by `JSON.parse` (many other JSON parsers refuse the whole text): release 1 reads such a string as the code units written, in every key and value it reads or ignores, and only the rows that need well-formed text refuse or ignore one (`payloadType` below, `summary` in §2.4); held by the vector `rev2-lone-surrogates-in-ignored-strings-accepted` (T4.5 m-7). Writers write none ("Writers: the form") | DSSE `envelope.md` ("Consumers MUST ignore unrecognized fields"); F-13's reader (§8.5), the precedent; owner 2026-11-26 (`UPD-FILE-DAMAGED`) | R1 |
| `signatures` | an own array, else `UPD-FILE-DAMAGED`; more than 64 entries, whatever they hold → `UPD-TOO-NEW`, before any signature is verified; 0 entries is legal (it verifies nothing) | F-1, §2.3 above; owner 2026-11-26 (`UPD-FILE-DAMAGED`) | R1 |
| `payloadType` | an own string without a lone surrogate (so its UTF-8 bytes exist), else `UPD-FILE-DAMAGED`; the empty string is legal. Read here only for the PAE; what it means is decided after a signature verified (the last row) | DSSE `protocol.md` (PAYLOAD_TYPE, UTF8()); owner 2026-11-26 (`UPD-FILE-DAMAGED`) | R1 |
| `payload` | an own string in the base64 grammar of the next row, else `UPD-FILE-DAMAGED`. Its decoded bytes are the payload: verified, then read by §2.4 as they are, never re-encoded, re-serialised or taken from the envelope a second time. They are handed on in a buffer of their own, the very buffer the signature was checked over, never a slice of Node's shared buffer pool (Electron 43.8.10's pool is 64 KiB, so a decoded payload below 32 KiB would otherwise share memory with unrelated buffers of the process; T4.4d m-6, `f1864cbf`) | DSSE `protocol.md` ("MUST NOT re-parse the envelope after verification"); owner 2026-11-26 (`UPD-FILE-DAMAGED`) | R1 |
| The base64 grammar (`payload`, `sig`) | RFC 4648 base64 in one alphabet per string: standard (`A`–`Z`, `a`–`z`, `0`–`9`, `+`, `/`) or URL-safe (`-` and `_` in place of `+` and `/`); a string holding one of `+` `/` and one of `-` `_` is in neither and fails. Padding is required: the length is a multiple of 4, and `=` stands only as the last one or two characters. No whitespace, line break or other character. The unused bits of the last character before the padding are zero. The empty string is legal (0 bytes). The grammar is checked by hand (Node's own `base64` decoder accepts all of the above and more); a string that passes it is then decoded as written, in either alphabet, never rewritten into one alphabet first (no answer changes; T4.4d m-4, `f1864cbf`: a URL-safe text at the cap no longer costs ~0.6 s before any signature is checked) | DSSE `protocol.md` ("verifiers MUST accept either"), `envelope.md` (Base64 is RFC 4648); RFC 4648 §3.2 (padding unless the referring specification says otherwise; DSSE does not), §3.3 (characters outside the alphabet are refused), §3.5 (a decoder may refuse non-zero pad bits); DSSE's reference implementation decodes with padding required | R1 |
| A signature entry | counts when it is an object with an own string `sig` in the base64 grammar that decodes to exactly 64 bytes (an Ed25519 signature). Any other entry (no object, no string `sig`, a `sig` outside the base64 grammar, another length) is skipped: it verifies under no key and is never a refusal on its own, so a later envelope may carry a signature of another scheme beside an Ed25519 one (§4.3's member-0 cap leaves room for ~45 KB signatures) | K5, F-1; §4.3 | R1 |
| Verification | each counting entry, in envelope order, against each embedded key: Ed25519 as RFC 8032 §5.1.7 (pure Ed25519, no context, no prehash) through `crypto.verify(null, …)`. §5.1.7 allows two group equations; the one that decides is the one both of release 1's libraries check: `S` (the signature's last 32 bytes, little-endian) below L, and `[S]B = R + [k]A` without the factor 8 (the cofactorless equation; B the base point, L its order, A the key, R the signature's first 32 bytes decoded as RFC 8032 §5.1.3 says, and `k` as §5.1.7 computes it). So a signature whose R is no canonical encoding (a `y` not below p) never verifies, and neither does one whose `S` is L or above. The equation multiplied by 8 accepts some signatures that this one refuses; release 1 answers those as any signature that does not verify. Measured by the orchestrator (2026-11-26, T4.5 M-1) on Node 24.13's OpenSSL 3.5.4 and Electron 43.8.10's BoringSSL, and held by the vector `rev2-verify-cofactored-only-order-8-in-r` (`UPD-NOT-GENUINE`) with its control; the non-canonical R and an `S` of L or L + 1 were measured on both libraries at P4's exit (T4.D review m-1, with keys made at run time; `S` + L is also the committed vector `env-verify-signature-s-not-below-l`), each `UPD-NOT-GENUINE`. That a library refuses a non-canonical R by comparing R's 32 bytes with the encoding of `[S]B − [k]A` was shown for OpenSSL only; the answer is the same on both. The two libraries do differ in two cases: under keys of small order, which release 1 never embeds (§2.7, "A weak key"), and on a signature whose R is the neutral point, which only the key's holder can make (a nonce of 0): OpenSSL verifies it, while BoringSSL, and so release 1, refuses it (`UPD-NOT-GENUINE`; measured at P4's exit, T4.4c's re-run S-1; no committed vector holds such a signature). A standard RFC 8032 signer reaches that R with a chance of about 1 in 2^252, so the standard-signer duty ("Writers: the caps and the signer") is what keeps release 1 and the release tools, which run on OpenSSL, in step. The message is PAE(UTF8(`payloadType`), payload) = `DSSEv1`, a space, the type's byte count, a space, the type, a space, the payload's byte count, a space, the payload; a count is ASCII decimal without leading zeros (`0` for none). The counts are byte counts; DSSE's Python reference implementation is no oracle for them. The first entry that one key verifies accepts the envelope; nothing after it is tried. `keyid` never selects or skips a key; a verifier may try the key whose id equals an entry's `keyid` first, which changes no answer. At most 64 × (number of embedded keys, at most 16, §2.7) verifications | DSSE `protocol.md` (PAE; KEYID "MUST NOT be used for security decisions"); RFC 8032; K1 (any one key signs alone); the equation: T4.5's review M-1, measured on both libraries; R's decoding, `S`'s bound and the neutral-point R: T4.D review m-1 and T4.4c's re-run (S-1), measured on both libraries at P4's exit | R1 |
| `keyid` | an entry names a key when it is an object with an own string `keyid`; a missing, empty or non-string `keyid` names none (DSSE: an unset field is treated as set-but-empty). Compared code unit for code unit with the embedded keys' ids (§2.7), never case-folded | DSSE `envelope.md` (parsing rules) | R1 |
| No signature verifies | some entry, counting or skipped, names an embedded key's id → `UPD-NOT-GENUINE`; else → `UPD-UNKNOWN-SIGNER`, 0 entries included; the `payloadType` plays no part | §2.3 above; T4.0; owner 2026-11-26 (no signature at all: `UPD-UNKNOWN-SIGNER`) | R1 |
| A verified envelope's type | decided only after a signature verified (DSSE's order), code unit for code unit (DSSE: case-sensitive): exactly `application/vnd.hilbertraum.release+json` → the payload (§2.4); another string that starts with `application/vnd.hilbertraum.` → `UPD-FOR-NEWER-HILBERTRAUM`; any other → `UPD-NOT-AN-UPDATE`. So a file of another HilbertRaum type that no embedded key verifies is `UPD-UNKNOWN-SIGNER` (or `UPD-NOT-GENUINE` by the row above): no field a signature does not cover decides, beyond the `keyid` hint the rule above already accepts | DSSE `protocol.md` ("Verify SIGNATURE … Reject if PAYLOAD_TYPE is not a supported type"); G-30, W-63; owner 2026-11-26 (another HilbertRaum type, unknown key: `UPD-UNKNOWN-SIGNER`) | R1 |
| Writers: the form | the release tools write UTF-8 without a byte-order mark, no duplicate key, no lone surrogate in any string (T4.5 m-7), and standard base64 with padding (never Node's `base64url`, which omits the padding). An envelope that is not this DSSE JSON shape travels in an `HRUPDATE` container (§4.3, §4.8), never as member 0 of a ustar file, where release 1 reads it as damaged | T4.0 | R1 (the duty) |
| Writers: the caps and the signer | every file release 1 should install, or should answer with `UPD-FOR-NEWER-HILBERTRAUM`, has an envelope of at most 4,194,304 bytes in all (base64 adds a third, so its payload stays below 3,145,728 bytes) with at most 64 `signatures` entries of any scheme, among them at least one Ed25519 signature over `DSSEv1` PAE by a key release 1 embeds. Every signature release 1 should accept comes from a standard RFC 8032 signer (§5.1.6, as `crypto.sign(null, …)` signs): its `S` is below L and it meets the equation without the factor 8, so release 1's check ("Verification") and the one multiplied by 8 agree on it (T4.5 M-1). The same duty keeps release 1 (BoringSSL) and the release tools (OpenSSL) in step on the one signature form that the two libraries are known to answer differently under a key that is not weak, a neutral-point R ("Verification"), which a standard signer reaches with a chance of about 1 in 2^252 (T4.4c's re-run, S-1). The `payloadType` of every later HilbertRaum file starts with `application/vnd.hilbertraum.` | F-1, §4.3; G-30; T4.5 M-1; T4.4c's re-run S-1 | R1 (the duty) |
| Writers: `keyid` | a release-1 key's Ed25519 signature over `DSSEv1` PAE carries that key's id (§2.7) as its `keyid`, for ever, also when later versions give later keys another id form; so a file that does not verify is told apart as `UPD-NOT-GENUINE`. A signature of any other construction (another PAE version, a prehash or context variant of Ed25519, another scheme), also one made with the same key, carries another `keyid` or none: the id hashes the key only, and otherwise a file that is only too new for release 1 reads `UPD-NOT-GENUINE` | T4.0 | R1 (the duty) |
| Writers: what a later reader acts on | no later reader takes a decision from an envelope field that the signature does not cover (an unknown field, a signature entry's fields beside its `sig`; `keyid` only as the hint of "No signature verifies") or from member 0's bytes or their hash: one genuine envelope has many byte forms (key order, whitespace, escapes, either base64 alphabet, more or fewer signature entries), so everything a reader acts on is inside the payload and its type, which the PAE covers | T4.4d m-7 | R1 (the duty) |

### 2.4 The payload

The signed payload is forward compatible (F-2):
- unknown fields are ignored; a new `format` major version is refused with `UpdateTooNew` and the hint
  to install the in-between update first;
- `files[]` (name, size, sha256, role) lists **every** member of the update file except the envelope,
  the apply scripts and the start files included. Every listed member the file carries is staged as it
  is, whatever its role (§4.5); nothing is refused for a system the drive carries but the payload lacks
  (the apply script decides: `UPD-INCOMPLETE`, §5.5), except that this computer's own apply script must
  be present (`UPD-NO-HELPER`, §4.4);
- `group` (optional): a label for members staged all or nothing; a member without one is required.
  Release 1 never interprets the label, so one payload serves the full update file and per-system
  files;
- `install_as` (optional): the name a member gets at the drive root. Member names must be fetchable as
  GitHub asset names (§4), so `Start HilbertRaum.cmd`, whose name has a space, travels under a plain
  member name and carries its root name here. Release 1 ignores the field at the import; it reads it
  only for the support details (§5.9); the apply script (through its name table, §5.5) and the sell
  gate use it;
- `product`: `"hilbertraum"`; any other value from a known key is `UPD-NOT-AN-UPDATE` (T4.0, the
  table below); `channel` is checked as §2.6 says; `min_upgrade_from` above the running version is a
  typed refusal (`UPD-NEEDS-IN-BETWEEN`), never "not genuine";
- the engine fields (the engine version a release names, U6, and `engine_min`, §6.6): release 1
  ignores them; their names and shape are set by P5 (the writer) with P8 (the reader) in view and
  recorded here: `engines` and `engine_min`, each an object of one version per engine family (the
  table's rows `engines`, `engine_min` and "Later writers: the engine fields"; T5.1, 2026-11-28);
- `issued`: advisory clock checks only. A date more than 24 hours ahead of this computer's clock gives a
  warning; a file whose `issued` is more than 365 days before this computer's clock needs one explicit
  confirmation that a newer one may exist (the exact units: the table's `issued` rows);
- `requires` (optional): a minimum OS version per system (G-24). `win32` and `darwin` hold a dotted
  version compared component by component with `process.getSystemVersion()`. `linux` holds a minimum
  glibc version as a string of dot-separated decimal integers (`"2.34"`), compared component by
  component as integers (a missing component counts 0) with
  `process.report.getReport().header.glibcVersionRuntime`, a string (`"2.39"` on Ubuntu 24.04; one call
  costs 2–49 ms, so it is read once per import; spike 4a). `glibcVersionCompiler` (`"2.26"`, the glibc
  Electron's Node was built against) and the text of `ldd --version` or `getconf GNU_LIBC_VERSION` are
  never used. **Fail closed** (owner 2026-11-24, Δ-39): a `linux` value that is not such a string
  refuses the import before staging on every system, and so does, on Linux when the update names a
  `linux` floor, a runtime glibc version that is absent or is not such a string (without a `linux` floor
  there is nothing to check; owner 2026-11-26); the answer is `UPD-CANT-CHECK-LINUX-FLOOR` ("this update's
  Linux requirement can't be checked", §5.8), and the release tools never sign such a value (§9.3).
  Unknown keys and systems are ignored. Release 1 refuses **before staging** when this computer is
  below its own system's floor, and shows the drive's other systems' floors as a one-line warning it
  cannot test;
- `summary` (optional): a map from a UI language code to one or two plain sentences of at most 400
  Unicode code points (the table's `summary` row), shown at the import in the UI language, else in `en`,
  else not at all. A wrong type, an unknown language or a longer value is ignored, never an error;
- a well-formed envelope from a known key whose `payloadType` is any other
  `application/vnd.hilbertraum.*` type, or whose payload `kind` is not the release kind (its `format`
  and `product` being release 1's, as every HilbertRaum payload keeps them: the table's "Later
  writers" rows), gets the typed answer "This file is for a newer HilbertRaum. Install the update
  first" (G-30), never "not a HilbertRaum update". A later definitions-only or model-pack file then
  needs no in-between update.

Every answer that refuses a well-formed update file (`UpdateTooNew`, `min_upgrade_from`,
`UnknownSigner`, the OS floor, a `linux` floor that can't be checked, and "for a newer HilbertRaum":
the six codes of the address set, §2.10) shows the running version and the
address
`<G17-ADDRESS>/from/<running version>`, also as plain text (§3.3).

**The payload's values** (T4.0; F-2). The exact types and units below replace the sketch above where
it leaves one open; where the two read differently, the table decides (T4.5 B-1). As built the check
is `checkPayload(verified, input)` in `updates/payload.ts`, pure and never throwing. The checks run in
§4.5's order, the first one that fails deciding; the rows that never refuse (`issued`, `summary`,
`install_as`, `role`) set what an accepted payload shows.

| Value | Exact value | Source | Frozen since |
|---|---|---|---|
| Reading | the envelope's reader (§2.3, rows "Text" and "JSON": UTF-8, no byte-order mark, `JSON.parse`, a top-level object, own keys only, the last of a duplicate key, unknown keys ignored, the parsed value never walked as a whole, every exception of the parse no JSON), over the verified payload bytes. A payload that fails it → `UPD-TOO-NEW`: a known key signed it, so it is a later writer's file, never damage. No size cap of its own (the envelope's 4 MiB bounds it). The engine fields (§6.5, §6.6) and every other field not in this table are ignored. Release 1 reads the payload's values only: key order, whitespace and number spelling carry no meaning; the byte identity of §9.3 is the release tools' own rule (P5) | F-2; Δ-75 row 7; owner 2026-11-26 (`UPD-TOO-NEW`) | R1 |
| `format` | the value `JSON.parse` gives is `=== 1` (so `1.0`, `1e0` and any number text that the parse rounds to 1 pass); anything else, missing included (2 or more, 0, 1.5, `"1"`, `null`) → `UPD-TOO-NEW` with the in-between hint. A later writer keeps 1 for every change release 1 can read (new fields, which it ignores) and writes 2 only for one release 1 must refuse; minor revisions have no number | F-2; `staged.json` and `drive-release.json` use an integer `format`; owner 2026-11-26 (missing or garbled: `UPD-TOO-NEW`) | R1 |
| `product` | exactly the string `hilbertraum`; anything else, missing included → `UPD-NOT-AN-UPDATE`: a file of another product is no HilbertRaum update, and G-30's "for a newer HilbertRaum" would send the user to an update that does not help. Every payload under the release `payloadType`, of whatever `kind`, keeps this value, even after a rename of the product (the "Later writers" rows) | W-2; T4.0; owner 2026-11-26 | R1 |
| `kind` | exactly the string `release`; anything else, missing included → `UPD-FOR-NEWER-HILBERTRAUM` (checked after `format` and `product`, which a file of another kind keeps as release 1's) | §4.3; G-30, W-63 | R1 |
| `channel` | exactly the string `stable`, code unit for code unit (`Stable` is another channel); anything else, missing included → `UPD-WRONG-CHANNEL` | G-22, §2.6 | R1 |
| `version` | a string that is SemVer 2.0.0 (§8.1's grammar, `parseSemver`) of at most 64 bytes (`isReleaseVersion`, §8.5); anything else, missing included → `UPD-TOO-NEW` (it becomes a folder name and the drive's `app_version`, CF-36) | §4.3, §5.1; CF-36; owner 2026-11-26 (missing or garbled: `UPD-TOO-NEW`) | R1 |
| `min_upgrade_from` | absent: no constraint. Else a version as `version` is, or `UPD-TOO-NEW` (`null` included: a writer omits the field); above the running version in SemVer 2.0.0 order (`compareSemver`: a pre-release below its release, build metadata no part) → `UPD-NEEDS-IN-BETWEEN`; equal passes | W-2; F-2; owner 2026-11-26 (garbled: `UPD-TOO-NEW`) | R1 |
| `requires` | absent: no floor. Anything but an object (an array and `null` included) → `UPD-TOO-NEW`. Inside it only the own keys `win32`, `darwin` and `linux` are read (Node's `process.platform` spelling, code unit for code unit); every other key and its value are ignored | G-24; owner 2026-11-26 (no object: `UPD-TOO-NEW`) | R1 |
| A floor's grammar | a string of one or more components joined by single dots, each 1 to 9 ASCII digits (a leading zero means nothing: `07` is 7; nine digits keep every integer exact), at most 64 bytes; no space, sign, letter or empty component. The host's value is read with the same grammar | Δ-39 ("dot-separated decimal integers"); T4.0 (the bounds) | R1 |
| A floor that breaks it | `linux`: `UPD-CANT-CHECK-LINUX-FLOOR` on every system (Δ-39); `win32` or `darwin`: `UPD-TOO-NEW` on every system (fail closed as for `linux`: an import on one system replaces the drive's other systems' apps too, §5, and their floors are only shown). Checked in this order, before this system's floor: `linux`, `win32`, `darwin`. The release tools never sign one (§9.3) | Δ-39; T4.0; owner 2026-11-26 (`win32`, `darwin`: `UPD-TOO-NEW` on every system) | R1 |
| Comparing | component by component as integers, a missing component counting 0 (`10.0` = `10.0.0`), the first difference deciding; the host meets a floor it equals or exceeds. The host's values are arguments: `process.getSystemVersion()` on Windows and macOS (`10.0.26300`, `15.1.0`), `process.report.getReport().header.glibcVersionRuntime` on Linux (read once per import). A recorded limit: a Windows program started in a compatibility mode, or a Mac process with `SYSTEM_VERSION_COMPAT=1`, may be given a lower system version by the OS; release 1 then refuses with `UPD-OS-TOO-OLD` and the address (fail closed) | G-24, the `requires` bullet above; spike 4a | R1 |
| This system's floor | absent: passes. On Linux, when the payload names a `linux` floor, a host glibc that is absent or breaks the grammar → `UPD-CANT-CHECK-LINUX-FLOOR` (without a `linux` floor there is nothing to check). On Windows and macOS a host value that breaks the grammar meets no floor, so a named floor gives `UPD-OS-TOO-OLD` (fail closed as on Linux; Electron always gives a value in the grammar, so this answer is not expected). Below the floor → `UPD-OS-TOO-OLD` | G-24; Δ-39; owner 2026-11-26 (an unreadable host glibc refuses only with a `linux` floor named; an unreadable Windows or macOS version: `UPD-OS-TOO-OLD`) | R1 |
| The other systems' floors | the floors of the known systems other than this one that have an app at the root (the root apps' `system`; every one the payload names when the root could not be listed) → the warning `UPD-OTHER-SYSTEM-FLOOR`, with an accepted payload only; never a refusal | G-24, the `requires` bullet above | R1 |
| `issued` | exactly `YYYY-MM-DDTHH:MM:SSZ` (20 ASCII bytes: UTC, an upper-case `T` and `Z`, no fraction, no offset) naming a real time: year 2000 to 9999 (no HilbertRaum release is older), month 01 to 12, a day that exists in that month of the Gregorian calendar, hour 00 to 23, minute and second 00 to 59. The release tools write the release commit's committer date in UTC, as the build-date file does (§5.10), so CI's payload and the signing tool's rebuild stay byte-identical (§9.3); as built (T5.1, Q5): `make-payload` takes it from the build-date step's own reading of the checkout, `commitDate` (`apps/desktop/build-date-plugin.ts`), so it is the very text a build of that commit embeds. Absent, or anything else: no date is shown and neither clock check runs (an advisory field never refuses); the tools refuse to sign such a payload | §2.4's `issued` bullet, §5.10; T4.0; owner 2026-11-26 (no readable date: no notice) | R1 |
| `issued` in the future | compared in milliseconds, `issued` as milliseconds since 1970-01-01T00:00:00Z (`Date.UTC` of its fields) and `now` as this computer's clock (`Date.now()` at the import, an argument): `issued` − `now` > 86,400,000 (24 hours) → the warning `UPD-ISSUED-IN-FUTURE`. The day absorbs a clock kept in the wrong time zone (at most 14 hours off) | T4.0; owner 2026-11-26 | R1 |
| `issued` old | in the same milliseconds: `now` − `issued` > 31,536,000,000 (365 days) → the confirmation `UPD-OLD-FILE`; exactly 365 days is not old. A day count, not calendar months: no time zone and no month arithmetic, and never more than a day from a calendar year | T4.0; owner 2026-11-26 | R1 |
| `summary` | absent or not an object: no summary. Its own keys are UI language codes as release 1 spells them (`en`, `de`, `es`, `fr`, `it`, `nl`, `pl`, `tr`, `ru`, `uk`: a lower-case primary subtag, `shared/i18n/languages.ts`), code unit for code unit; any other key is ignored. A value counts when it is a string of 1 to 400 Unicode code points without a lone surrogate; any other value is ignored as if absent. Shown: the UI language's value when it counts, else `en`'s when it counts, else none; always as plain text (P6). Code points count the same in every writer's language, unlike UTF-16 units (an emoji counts two) or bytes (Cyrillic two, CJK three); grapheme counts change with the Unicode version | W-75; T4.0; owner 2026-11-26 (code points) | R1 |
| `files` | an own array of 0 to 4,096 entries, each an object with `name`, `size` and `sha256` as §4.3's `files[]` row says (the name by §4.4's rule); else `UPD-TOO-NEW`. Every failure inside `files` is `UPD-TOO-NEW`, so their order there is free | §4.3, §4.4; owner 2026-11-26 (`UPD-TOO-NEW`) | R1 |
| `group` | absent: a required member. A string of at least one character: the member's group, compared code unit for code unit and never interpreted. Anything else (`null`, `""`, a number, an object, an array, a boolean) → `UPD-TOO-NEW`, so a label release 1 cannot compare never turns a member of a group into a required one | the `group` bullet above; F-2; owner 2026-11-26 (`UPD-TOO-NEW`) | R1 |
| `install_as` | never read at the import: any value, or none, never a refusal. Read only for the support details (§5.9), from the applied envelope's `files[]` (verified as §2.3 says, then the payload's reading and its `files` and `group` rows only, with §4.3's and §4.4's entry rules that the `files` row names, without any other check of §2.4; `readPayloadFiles`, T4.5 m-11; _Was:_ "its `files` row only", T4.D review m-8): an entry's root name is its `install_as` when that is a string, else its `name` | the `install_as` bullet above, §5.9 | R1 |
| `role` | never read by release 1: any value, or none (§5.2: the scripts are found by name, whatever their role) | §5.2 | R1 |
| `engines` | never read by release 1 (the "Reading" row). The engine the release installs after the update, one version per engine family (U6; G-31 (b): the update file carries no engine, §6.5): an object whose own keys are the engine families that the release's bundled `model-manifests/runtime-sources.yaml` declares and the app's validator reads (`validateRuntimeSources`, F-24: today `llama_cpp`, `whisper_cpp` and `kiwix_tools`, each spelled as the yaml's top-level key; `ocr` is language data, no engine family, and is never named), each value that family's pinned `version` as the validator gives it, trimmed: the text the engine's install marker records (§6.7, F-24's `version`). Each value is in one of F-24's two tag shapes, a build counter (`b` and 1 to 9 digits) or a dotted release (an optional `v`, then parts of 1 to 9 digits joined by single dots), at most 64 bytes (the shapes F-24's relation orders, `compareRuntimeVersions`; nine digits keep every part exact). A family the yaml does not declare is absent, never `null`. As built (T5.1): `make-payload` reads them from the release commit's checkout through the app's validator; as built (T5.2): the signer checks them against the tag's yaml, and signs only when `engines` names exactly the families that yaml declares, each with its pinned version (T5.1 review, F8; _Was:_ "planned (T5.2)"). The field's limits (T5.1 review, F7): an equal value does not mean the same bytes (G-28 (a)'s re-signed archives, project builds under the upstream tag); per-system availability is not expressed (a family with no build for a system gives no "new engine" there); a richer meaning takes a new field name; G-35's "notice-and-wait of (b) for that OS only" on a breaking release needs a new field then | U6, G-31 (b), F-24; T5.1 | R1 (the writers' duty; release 1 ignores the field) |
| `engine_min` | never read by release 1. Per engine family, the lowest version, in F-24's order, of that family's engine that this release's code starts (the argument set it keeps working; §9.3's per-pin-bump gate runs on it), never above the family's own pin in `engines`. Policy (G-35 (a)): never above the lowest pin of that family in any release a supported Kit may have been built or updated from, release 1's included for as long as a Kit may still run release 1's engine folder (§6.6, until the prune); raising it is a breaking release behind G-35. "Supported" is G-25's `supported-tags.json` with its `support_end` (T5.1 review, F2; _Was:_ "Per engine family, the oldest engine version on which this release starts that family's sidecars until its own pin is installed, choosing their arguments by the marker's version (§6.6): under G-35 (a) the oldest pin a supported Kit may run, so release 1's own pin of the family for every release offered to release-1 Kits (for a family release 1 does not ship, this release's own pin)"). An object with exactly the keys of `engines`, each value in the tag shape of that family's `engines` value (so F-24's relation orders the two and never answers `unknown`) and not newer than it. The owner's decision for the release, from the release's inputs (T5.1), never from the yaml, which names the release's own pin; as built (T5.3; _Was:_ "planned (T5.3)"): `check-draft` checks that it is not above the lowest, in F-24's order, of the family's pins over **every release tag from release 1 on** (each tag's yaml is in git; a release that has left `supported-tags.json` may still be what an offline Kit runs), never that it equals the oldest tag's pin, and refuses a pair F-24 cannot order (F1: a family keeps its shape) (T5.1 re-check, N-3, N-6; T5.1 review, F2, F8; _Was:_ "`check-draft` checks it against the oldest supported tag's pins (T5.3)") | G-35 (a), §6.6, F-24; T5.1 | R1 (the writers' duty; release 1 ignores the field) |
| P5's writer: the members, `group`, `install_as`, `role` | as built (T5.1, `make-payload`): `files[]` has one entry per member of the update file but member 0, sorted by name in code unit order, each with `name`, `size`, `sha256` (lower-case hex), `group` where the member has one, `role`, then `install_as` where the member's root name is no member name. The top-level keys stand in the order the tool writes them, `format`, `product`, `kind`, `channel`, `version`, `issued`, `min_upgrade_from`, `requires`, `summary`, `engines`, `engine_min`, `files` (an optional one only where present), for a re-implemented writer's byte-identical rebuild (§9.3); key order carries no meaning for a reader (§2.3) (T5.1 review, F13); the order inside each object (`requires`, `summary`, `engines`, `engine_min`, a `files[]` entry) and the one-line form are as the golden `apps/desktop/tests/fixtures/release-tooling/payload-golden/expected-payload.json` holds them, and `summary`'s codes stand in release 1's order `en`, `de`, `es`, `fr`, `it`, `nl`, `pl`, `tr`, `ru`, `uk` (those present), a `files[]` entry's keys as `name`, `size`, `sha256`, `group`, `role`, `install_as` (T5.1 re-check, N-9). The members: the three apps under their canonical root names, role `app` (`HilbertRaum-<v>-portable.exe` in group `win32`, `HilbertRaum-<v>-mac-arm64.app.zip` in `darwin`, `HilbertRaum-<v>.AppImage` in `linux`); `apply.cmd` in group `win32` and `apply.sh` in group `posix` (the one script macOS and Linux share), role `apply`; the start files, role `start`: `start-hilbertraum.cmd` (`install_as` `Start HilbertRaum.cmd`, group `win32`), `start-hilbertraum.command` (`install_as` `Start HilbertRaum.command`, group `darwin`) and `start-hilbertraum.sh` (group `linux`); and `read-me-first.txt` (`install_as` `READ ME FIRST.txt`, no group: every file holds it), role `doc`. A file for a set of systems (T5.4) keeps whole the group of each of its systems, and `posix` when it holds macOS or Linux, and drops every other group whole, so each holds its own apply script (§4.4 "Names release 1 looks for", `UPD-NO-HELPER`). The labels are this writer's: release 1 compares them and never interprets one (the `group` row). `role` is written for every member, one of `app`, `apply`, `start` and `doc`: release 1 never reads it (the `role` row), and no reader P5 knows of acts on it (the apply finds members by its name table, §5.5; the sell gate by root name, T5.10); how a later reader reads a `role` it does not know is the row "Later writers: `install_as` and `role`" (T5.1 review, F11). A later writer may add groups (a new system's) and roles | §2.4 (`files[]`, `group`, `install_as`, `role`), §4.3, §4.4; Δ-79 row 13, Δ-81 R6; T5.1 | — (P5's writer; release 1 reads `group` and the names as their rows say) |
| Later writers: the fixed values | every payload signed with the project's keys under the release `payloadType`, of whatever `kind`, keeps `format` 1 (unless release 1 must refuse it as too new: the `format` row) and `product` `hilbertraum`, so that release 1 answers a file of another kind with `UPD-FOR-NEWER-HILBERTRAUM` (G-30), never with `UPD-NOT-AN-UPDATE`; every file release 1 must install also keeps `kind` `release` and `channel` `stable`. The envelope's duties are §2.3's "Writers" rows (the form, the caps, the signer, the `keyid`) | T4.0; G-30, W-63 | R1 (the duty) |
| Later writers: types for ever | a field this table reads keeps its type and its grammar for ever: `requires` an object, each named floor in the floor grammar, `files` an array of at most 4,096 objects, `group` a string. A richer meaning takes a new field name (in `requires`: a new key), which release 1 ignores | T4.0 | R1 (the duty) |
| Later writers: `version` | SemVer 2.0.0 of at most 64 bytes, without build metadata (a `+` cannot stand in a member name, §4.4, so no root artifact could carry such a version, §2.5); no two releases differ only in the case of a pre-release identifier (SemVer orders `RC1` below `rc1`, while the drive holds both as one folder, §4.5 "Folder names"); every numeric identifier (the major, minor and patch, and each pre-release identifier of digits only) has at most 9 digits, as a floor's components do (release 1 compares longer ones exactly and accepts them, the vector `edge-writer-duty-60-digit-major-accepted`, but a reader or tool that holds them as numbers would not). Release 1 accepts a version that breaks any of these three duties (the three `edge-writer-duty-…` vectors), so P5's `check-draft` (T5.3) and the signer (T5.2), both as built, refuse one before it is signed, through the one shared module `scripts/release/writer-duties.mjs`; the signer and `make-payload` look for the case-only twin among the checkout's `v*` tags, `check-draft` among the published releases, which is the real catch (CF-52; T5.1 review, F8; _Was:_ "planned (T5.3)", "planned (T5.2)"). A version longer than 24 bytes is no breach of these duties: §9.3 step 4 has `check-draft`'s warning. The three duties cover `min_upgrade_from` too, which names a released version (T5.1 review, F6) | T4.0; §4.4, §4.5; T4.4d m-9 | R1 (the duty) |
| Later writers: `issued` and `summary` | always writes `issued` in exactly the grammar above: the committer date converted to UTC, no fraction (neither `toISOString()`'s form nor git's `%cI`); the tools refuse any other. Every `summary` value is 1 to 400 code points (counted as `[...text].length`) of plain text without line breaks or control characters, under one of release 1's ten codes, for each language release 1 should show, `en` always included; the tools refuse a longer or an empty value | T4.0; owner 2026-11-26 (code points) | R1 (the duty) |
| Later writers: floors | a `win32` or `darwin` floor has at most three components and a `linux` floor at most two: release 1's host values have no more (`10.0.26300`, `15.1.0`, `2.39`), so a further component above 0 is never met by any computer on that build | T4.0; spike 4a | R1 (the duty) |
| Later writers: `install_as` and `role` | `install_as`, where a member has one, is a root name of 1 to 99 bytes of ASCII `0x20`–`0x7E`, without `<`, `>`, `:`, `"`, `/`, `\`, `\|`, `?` or `*`, with no leading or trailing space and no trailing dot, not `.` or `..`, not a Windows device name alone or before a dot, spaces before the dot included (`CON`, `PRN`, `AUX`, `NUL`, `COM0`–`COM9`, `LPT0`–`LPT9`, as the member-name rule has them; `NUL .txt` is `NUL`), and not member 0's name (both after the fold), unique after the A–Z fold (§4.4 "Uniqueness"; with ASCII only that is uniqueness on every file system a Kit uses) and never another member's root name; the release tools refuse any other (T5.1 review, F10; T5.1 re-check, N-8; `COM0`, `LPT0` and the spaces before the dot are added to `writer-duties.mjs` by T5.2, T5.1 fix round 2 Q1, Q2; _Was:_ "a non-empty string … with no `/`, `\` or `:`, no control character, not `.` or `..`, and no trailing dot or space"). A later reader that acts on `role` reads a value it does not know as no role (T5.1 review, F11; _Was:_ a clause of the "P5's writer" row) | §2.4 (`install_as`, `role`), §4.4; T5.1 review | R1 (the duty) |
| Later writers: the engine fields | `engines` and `engine_min` keep these names and this type for ever: an object of version strings keyed by engine family, in F-24's two tag shapes; a richer meaning (a build per system, an archive's hash) takes a new field name. A family keeps its tag shape for ever; a pin under another shape is a new family key (F-24's "`version` keeps the upstream tag shapes", §6.11, made explicit; T5.1 review, F1). A release whose `engines` lacks a family that release 1 or a later release tag names (a family dropped, or replaced by a new key) is a breaking release behind G-35 for that family; as built (T5.3; _Was:_ "planned (T5.3)"): `check-draft` refuses it unless the owner confirms the break, per family, with `--confirm-engine-break <family>`, which prints a banner (T5.1 re-check, N-1). `engines` is never empty and names exactly the families the tag's yaml declares and the validator reads (`make-payload` derives it; as built (T5.2): the signer checks the equality; T5.1 review, F3, F8). Every release payload names both, so a later reader never meets a release payload without them (the release tools refuse one, each as built: `make-payload` (T5.1), the signer (T5.2), `check-draft` (T5.3); the key proof's payload, §2.8, is no release payload, and the engine-field duty does not apply to it: T5.2, Q5; T5.1 review, F8). A reader compares a value only with a version of the same family, by F-24's order; a family the payload does not name, or one the drive has no engine of on the reader's system, gives it nothing to compare. The reader rules, frozen with the fields (T5.1 review, F3). (a) A field or a family's value a reader cannot read (missing, no object, no string, outside the shapes of the `engines` row) names nothing for that family in that field, and never refuses the import; the family then counts as named in the other field only, rule (b) (T5.1 re-check, N-5). (b) A family named in only one field is read from that field alone. A reader compares family keys code unit for code unit and ignores a key it does not know; a writer never writes two family keys that differ only in letter case (T5.1 re-check, N-5). (c) An installed version F-24 cannot order against the payload's value (no marker, a suffix, a damaged marker, another shape) is not below `engine_min` and not equal to `engines`: the reader neither holds the family for it nor takes the release's engine as installed (G-35 (a): the new version runs every sidecar on the engine it finds). (d) "Installed", "below" and "equal" are decided by F-24's order, never by text (`v1.8.6` = `1.8.6`). A pin's text is the upstream tag, byte for byte, and never changes spelling for one version (T5.1 review, F12). What a later version does with them is P8's (W-30, G-35); the two uses in view: telling at the import that the update brings a new engine (`engines` against the installed engine's marker), and holding one family behind its engine's install while the drive's engine of it is below `engine_min` (a breaking release behind G-35, §6.6) | U6, G-35 (a); T5.1, with P8's reader in view | R1 (the duty) |
| Later writers: the rest | omits `group` (never `null`) for a required member and `min_upgrade_from` when there is none, and keeps §2.5's "A drive ahead of the running app" duty; writes no duplicate key, no byte-order mark, no lone surrogate in any string (§2.3 "JSON"; T4.5 m-7) and no nesting beyond 64 levels. The pre-publish check runs release 1's import-reader snapshot over every Kit update file (§10.1) | T4.0; §10.1 | R1 (the duty) |

### 2.5 The version rule

An update installs when (G-19 (b), F-4):
- its version is **newer than the running version**, and
- its version is **not below the drive's `app_version`** (`config/drive-release.json`, §8.5).

`app_version` counts only when some root artifact carries that version (its name is exactly
`HilbertRaum-<app_version>-portable.exe`, `HilbertRaum-<app_version>-mac-arm64.app.zip` or
`HilbertRaum-<app_version>.AppImage`, §4.4), when a root `*.app` exists (whose version is unknown), or
when the root could not be listed (without the evidence the floor stays). Otherwise it is stale, logged
and treated as absent (T4.5 B-2; _Was:_ "counts only when some root artifact carries that version … or a
root `*.app` exists"). The "not below" lets a
lagging system install the version the drive already has and makes a re-install after "Go back"
work; a downgrade below the drive is still refused. Release 1 does not act on `highest_version_seen`
(a reserved field, §8.5): a hard floor there would refuse every security fix of the fix line to a
user who went back. A looser rule can be tightened by any later version; a tighter one could never
be loosened. The accepted risk: an old but genuine update file can move a Kit up to an outdated
version, never down.

**The version rule's values** (T4.0; F-4). The exact values below replace the sketch above where it
leaves one open; where the two read differently, the table decides (T4.5 B-2). As built the rule is
`checkVersionRule` in `updates/version.ts`, pure and never throwing; `checkPayload` calls it in §4.5's
order (§2.4).

| Value | Exact value | Source | Frozen since |
|---|---|---|---|
| Inputs | one pure function of the payload's `version` (already well-formed, §2.4), the running version (the app's own `package.json` version), the drive's `app_version` (`driveAppVersion(readDriveRelease(root))`: the valid value, else null, §8.5) and the root apps as data (`rootApps(root)`, or null when the root could not be listed); P6's import does the two reads and catches `rootApps`'s throw | Δ-75 row 3; CF-44 | R1 |
| Order | SemVer 2.0.0 precedence (`compareSemver`, §8.1): pre-releases ordered (`0.2.0-rc.1` is below `0.2.0`), build metadata no part (`1.1.0+a` equals `1.1.0+b`) | F-8, F-4 | R1 |
| Which `app_version` counts | null: none. Otherwise it counts when a root app's carried version equals it byte for byte, when a root `*.app` folder exists (a root app of kind `folder`), or when the root could not be listed (without the evidence the floor stays: the stale rule only ever loosens it). Otherwise it is stale: treated as absent, with the flag `staleDriveVersion` (P6 logs it with its import event, CF-44). A root file of no known version (`HilbertRaum-junk-portable.exe`) keeps no constraint | §4.4; Δ-75 rows 3, 6 | R1 |
| The answer | accepted when `version` is above the running version and, where an `app_version` counts, not below it (equal passes); else `UPD-SAME-OR-OLDER`, both halves alike | G-19 (b) | R1 |
| Not read | `highest_version_seen` (§8.5) | G-19 (b) | R1 |
| A drive ahead of the running app | a recorded limit: when the counting `app_version` is above the running version and the update of that version names a `min_upgrade_from` above the running version, that file is `UPD-NEEDS-IN-BETWEEN` and a file of the in-between version is `UPD-SAME-OR-OLDER` (below the drive), so no file installs. Release 1's own flows are not known to produce that state (its apply refuses an incomplete file, `UPD-INCOMPLETE`, and "Go back" sets `app_version` to its target, §8.5); a later version's per-system apply, or apps copied by hand, could. The duty: a later version that leaves one system's app behind never names a `min_upgrade_from` above that app's version | T4.0's review (lens 1) | R1 (the limit); every later writer (the duty) |

### 2.6 The channel

- **Frozen:** release 1 accepts `channel: "stable"` only. Any other value gets the typed refusal "not
  a release for this drive" (G-22).
- **Reversible:** which releases the owner signs. Only Kit releases get an envelope now; signing more
  later stays possible. DIY users get in-app updates from stable releases like Kits; DIY pre-releases
  stay manual.
- Kits receive only releases published as stable ("Latest"), plus security fixes on their own line
  (U8, §9.6).

### 2.7 The keys inside a build

- The public keys live in a JSON file in the source, `keys.json`, which the app embeds and the release
  tools read (F-3).
- The production keys enter the repository only from the owner's ceremony, through a pull request on
  `master` after the integration branch merged (one of release 1's release pull requests, §9.2). Until
  then the production key set is empty. A build with an empty set says that updates are not available
  in this build; of the project's own builds only walk and dispatch builds before the ceremony can
  have one (a fork may ship one to turn updates off, §2.9), and no Kit is ever
  built with it: P5's sell-gate envelope check (T5.10, §9.5) and its pre-publish check (`check-draft`,
  T5.3) refuse an empty set, each by name; nothing built in P4 refuses one (the release guard passes an
  empty set that matches, below).
- **The release guard** (W-3, as built by T4.3): its own step on each build leg of `release.yml`
  (`build-win`, `build-mac`, `build-linux`), on a tag push and on a `workflow_dispatch` run alike, runs
  the packed row of `tests/unit/updates-bundle-check.test.ts` (through `npx --no-install`, so a vitest
  missing from the tree fails the step and none is installed, though npx may first ask the registry
  once; `8da2d9e0`, T4.5 security review L-2) over the `app.asar` that leg packed: the key set
  embedded in its main bundle (the SPKI bytes, not only the ids) equals the committed `keys.json`
  ("The release guard's reading", below). A red step fails its leg, and the tag-only
  `release` job, which needs all three legs, then makes no release ([`packaging.md`](packaging.md)).
  As built in P6 (T6.4a, `6bee706c` and its fix rounds to `db68687f`): the same packed row also checks
  that the embedded build date equals the release commit's committer date (`checkBundleBuildDate`; the
  build-date file, §5.10, §8.4), and each build leg prints its tracked changes directly before its first
  build; the exact rule is §5.10's row "The guard's build-date check".
- **No test entrance in the product** (G-4 (d)): tests that need a test-signed update build throw-away
  copies with a one-time test key written into their `keys.json` (§10.4). Test key pairs are generated
  at test time; committed test vectors hold public keys, envelopes and verdicts only, never a private
  key.

**`keys.json` and the embedded key set** (T4.0; F-3). Each build reads only its own `keys.json`; the
release tools read the one of every `v*` tag (to find release 1) and verify under every supported
tag's and every published stable release's from the oldest supported tag on, from release 1 on when
the list is empty (§9.3 step 4; T5.3 review, M-2; its re-check, record gap 1), and the walk writes its one-time key into a
scratch copy's (CF-46).

| Value | Exact value | Source | Frozen since |
|---|---|---|---|
| Path | `apps/desktop/src/main/services/updates/keys.json`. `keys.ts` is the one module that imports it; the release tools, the release guard and the walk read it as a file | W-1; Δ-75 rows 4, 9 | R1 (its own copy) |
| Shape | UTF-8 JSON without a byte-order mark: one object whose own field `key_set` is a string, the marker `hilbertraum-key-set-1:` followed by zero or more public keys joined by `,` (no space, no other character). Each key is the 44-byte DER SubjectPublicKeyInfo of an Ed25519 key (the fixed 12-byte prefix `302a300506032b6570032100`, then the 32 key bytes) in standard base64 with padding: 60 characters that start `MCowBQYDK2VwAyEA`. The `1` in the marker is the format: a later version that changes the set's shape or adds a key type takes a new marker number, and the release tools keep a parser for every marker a supported tag carries. Every other field is ignored (a fork may add one) | T4.0; RFC 8410 (the Ed25519 SPKI) | R1 (its own copy; the tools read it from every supported tag) |
| The empty set | committed until the owner's ceremony (O2): the object with the one field `"key_set": "hilbertraum-key-set-1:"`, two-space indent, LF line ends, an LF at the end | C8, C15; §2.7 above | R1 (until O2) |
| A key's id | the lower-case hex of SHA-256 over the key's 44 SPKI bytes: 64 characters (the form RFC 6962 uses for a log's id). The id commits to the key's type, so a later key of another type never shares one. The release tools write it as the `keyid` of each Ed25519 signature over `DSSEv1` PAE that the key makes (§2.3, "Writers: `keyid`") | T4.0; RFC 6962 §3.2 | R1 |
| No role or label | which key is active, standby or succession is the runbook's (K3), never the file's: release 1 treats every embedded key alike (K1) | K1, K3 | R1 |
| A set that does not read | a missing or non-string `key_set`; another marker; an entry that is not canonical standard base64 (§2.3's grammar, the standard alphabet only); an entry whose bytes are not the 12-byte prefix followed by 32 bytes (any 32 bytes; 44 in all); an entry that `crypto.createPublicKey` throws on when it loads it (no input is known to make OpenSSL or BoringSSL throw; T4.4c runs the key-set vectors in the packaged app); a repeated entry; more than 16 keys (release 1 embeds three); **a weak key** (below): the whole set is invalid, and the verifier is given an empty set (`UPD-NOT-AVAILABLE`: fail closed, and visible). A unit row over the committed file fails first, and the key proof (§2.8) shows that the real binary's keys verify. Release 1 knows no other key type | T4.0; weak keys: owner 2026-11-26 (T4.4c) | R1 |
| A weak key | read the 32 key bytes as a little-endian number and clear its top bit (bit 255): that is the key's `y`. The key is **weak**, and the whole set invalid, when `y` is not below p = 2^255 − 19 (a non-canonical encoding), or when `y` is one of the five values that the eight small-order points of Ed25519 have: 0, 1, p − 1, and the two numbers whose 32-byte little-endian forms (top bit clear) are `26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05` and `c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a`, either sign bit. This covers every small-order and every non-canonical encoding; a key made by an Ed25519 key generator is never weak. The reason: under a small-order key a signature made without any private key can verify, and whether it does depends on the crypto library (Node 24.13's OpenSSL accepts such signatures; Electron 43.8.10's BoringSSL refuses them, measured by T4.4c), so release 1 refuses the key itself rather than rely on a library. A key that is not weak is not thereby the owner's: a point whose scalar is public (the base point is one) reads as valid and verifies in both libraries; what keeps such a key out is the key proof with each real private key and the key count (§2.8), not this row (T4.4d m-1). _Was (T4.0 fix 1):_ "The parser does not check that a key is a sound curve point; the key proof (§2.8) and the review of the pull request that adds the keys do (…), so no list of such encodings is frozen." | owner 2026-11-26 (T4.4c, Δ-78); RFC 8032 §5.1.3 (point decoding), the small-order points | R1 |
| The file readers | the release tools, the release guard and the walk read `keys.json` as a file: one that starts with a byte-order mark, is no JSON or whose top level is no object is refused loudly, never read as an empty set (the app's own bundler import drops a leading mark silently, so only these readers can see one). As built the release guard reads it with §2.3's reader (`readKeysFile` in `updates/bundle-check.ts`, through `readJsonObject`: rows "Text" and "JSON", own keys only), and so does the repository row over the committed file ("Test keys" below); the release tools, as built in P5, call the same function through `scripts/release/trust-core.mjs` (the signer and `check-draft` on the blob git holds at a tag, `check-draft` reading every `v*` tag's file in one batch; the update-file builder on the checkout's file; P6's `walk-build.mjs` on its scratch copy's; the sell gate's tool carries the set through `keys.ts`, as the app does), and the walk, not built yet (P11a), is to call it too (_Was:_ "the release tools (P5) and the walk, not built yet, are to call the same function"). So when `key_set` stands twice, the last one counts (T4.5 m-9). _Was:_ "As built they read it with §2.3's reader" (T4.D review m-5) | T4.0 | — (the tools' and the guard's) |
| One parser | the `key_set` string is read by one pure function in a module the release tools load (never `keys.ts`, Δ-75 row 4); `keys.ts`, `bundle-check.ts`, the tools and the walk use it | Δ-75 rows 4, 9 | — |
| The embedded form | the `key_set` string as it stands in `keys.json`: every one of its characters needs no escape in a JavaScript string in any quote style, so a minifier keeps it as it is, and an empty set is still the marker. As built the bundler's JSON import writes it as one plain string literal, opened and closed by the same quote (T4.3's build: `const key_set = "…";` in the main bundle), the one form the guard passes. The bundler's other output form for a JSON import, `JSON.parse("…")`, puts escaped quotes around the value and fails the guard loudly (`marker-not-quoted`); Vite 6 writes it only for a JSON text longer than 10,000 characters, and a `keys.json` of 16 keys is about 1,000. `keys.ts` reads the set once; the start-up line `Update keys` (`main/index.ts`: the key count and whether the set read, never a key or an id) is the use that keeps it in the main bundle. No source file in the main bundle spells the marker with its colon or builds it: the parser compares the part before the first `:` with `hilbertraum-key-set-1`. A helper that joins the marker and `:` could be folded by a minifier into a second copy of the marker (the guard's `marker-repeated` catches one), and so would a second bundle under `out/main` that imports `keys.ts`: a worker that verifies off the main thread (P6, CF-47) receives the key set as data. _Was:_ "so the bundler's JSON import (either of its output forms) and a minifier keep it as it is" (T4.3 re-check N-2) | T4.0; Δ-75 rows 5, 22; T4.3 fix round 1 | — (each build's own) |
| The release guard's reading | as built, `checkBundleKeys` in `updates/bundle-check.ts` (T4.3, its fix round `602677c4`; main never imports it): over every file under `out/main` in the packed `app.asar`, chunks and any `.map` file included (never all of `out/`: P5's gate tool bundles its own copy of `keys.json` under `out/tools`, T5.10, CF-48), and the bytes of the `keys.json` of the tree the build was made from. It is a byte search, not a parse: the marker is ASCII, no byte of a multibyte UTF-8 character is below 0x80, and nothing is decoded. Its checks, in this order, the first failure deciding, each with its reason: (1) `keys.json` reads as "The file readers" read it, else `committed-unreadable` (with the parser's fault), whatever the bundle holds; (2) the marker with its colon, taken from `keys.json`'s own value, is found exactly once in all those files together, else `marker-not-found` (never) or `marker-repeated` (more than once, two in one file included; a `.map` holding the source text makes two); (3) that occurrence is in a file whose name ends `.js`, `.mjs` or `.cjs` in any letter case, else `marker-not-in-code` (a source map, a JSON file or any other file that is not code); (4) the byte directly before the marker is a quote (`"`, `'` or a backtick) and the byte directly after the value is the same quote, else `marker-not-quoted`, the value being the longest run of `A`–`Z`, `a`–`z`, `0`–`9`, `+`, `/`, `=` and `,` that follows the marker (so the string the app reads is exactly the run compared, and no escape, line continuation or other character carries it on; T4.3 review R-1); (5) the marker and that run read through the one parser, else `embedded-unreadable` (a weak key fails here); (6) the run equals `key_set`'s value after the marker byte for byte, so in order too, two empty sets included, else `keys-differ` (with both lists of ids; no key bytes). It passes with the committed key count. Refusing an empty set is left to P5's sell-gate envelope check (T5.10, W-33) and `check-draft` (T5.3), both of which refuse one by name. **Its bounded claim** (owner 2026-11-26, Δ-77): it proves that the key-set literal in the built main bundle equals `keys.json`, not what the code makes of that literal: a build whose source was changed to build or extend the set from it passes, and catching such a change is the code review's and the key proof's (the key count, §2.8). It compares and does not judge, so a passing bundle may embed no key: an empty committed set passes, and a quoted literal inside a comment or inside another string is not told apart from one in code, so a bundle that holds the set only there passes while its app embeds no key (fail closed: every file then answers `UPD-NOT-AVAILABLE`). What it catches: a stale build, a wrong or second `keys.json`, a bundler or minifier change, an altered literal. _Was:_ "the marker with its colon found exactly once … It passes when that value equals `key_set`'s value …" without the code-file and quote checks (T4.3 fix round 1; T4.5 m-1) | W-3; Δ-75 rows 5, 9; T4.3 review R-1, R-4, re-check N-1–N-3; Δ-77 | — (replaceable: T4.3; T6.4a adds the build date) |
| Test keys | a test or vector key pair is made at run time and only its public half is written, never into the committed `keys.json` (the walk writes its own into a scratch copy, §10.4). Two rows of `repo-hygiene.test.ts` hold it (T4.1, widened by the security fixes `8da2d9e0`): no file under `tests/fixtures/` holds a private key in the forms §10.7 "No private key" names; and no key of the committed `keys.json`, read as "The file readers" read it, is one of RFC 8032 §7.1's five test keys (the RFC prints their private halves) or a public key that a committed vector names (in a `keys` list, a `keySet` string or a `keysJson` text, anywhere under `tests/fixtures/updates/vectors/`), compared by id (T4.5 security review M-1). Neither row catches a test key that no committed file names (one a test makes at run time, the walk's one-time key): the key proof and the owner's key count keep those out (§2.8) | C8; T4.5 security review M-1, L-1 | — |

### 2.8 The key proof before release 1 is published

After release 1's build and before it is published, the owner signs one throw-away update file per
key the owner holds (three, K2), each for a version below every build that embeds the production keys
(`0.0.0-keyproof.<n>`). The exact release-1 candidate binary must refuse each with the "same or older"
answer, which it reaches only after the signature verified. The proof runs on each sold system's draft
asset whose sha256 equals the signed payload's entry (the signed `.exe` for a Windows Kit). The
throw-away files are never uploaded, and immutable releases are on before the publish click, so the
published asset is the one tested. _Was:_ "one throw-away update file per embedded key" (T4.D review
m-7: a key the build embeds that the owner does not hold gets no file, and the key count below stops
that release).

_Status: the two tools are built (P5: `sign-release.mjs --key-proof`, T5.2, and
`build-hrupdate.mjs --key-proof`, T5.7 M-1) and ran once with a throw-away key in the dry run of
2026-11-30 (T5.8); the proof itself is the owner's, at the key ceremony O2 and before each release
that embeds the keys, and stays planned. The owner's step list is the runbook draft in
[`packaging.md`](packaging.md), "The signing keys: ceremony, rotation and compromise (runbook draft,
K3)", "The key proof" (T5.6). P4 added the steps below (Δ-77; T4.1 review m-1; T4.4d m-8;
the security review's M-1)._
- **The proof payload as built** (T5.2, Q5): the signer builds it itself, exactly
  `{format, product, kind, channel, version, files: []}` with release 1's fixed values and the
  version `0.0.0-keyproof.<n>` (`n` of 1 to 9 digits without a leading zero); it has no `issued`, no
  engine fields and no member. It is no release payload: the engine-field duty of §2.4 does not apply
  to it, the release mode refuses such a version, and the key-proof mode signs only when release 1's
  `checkPayload` answers the proof with `UPD-SAME-OR-OLDER` on every system running the candidate's
  version. The mode requires a clean checkout whose HEAD is the commit of exactly one `v*` tag and a
  candidate version above the proof's.
- **The in-app half is first possible on release 1's candidate** (T5.8, C6): a build made before the
  ceremony embeds the empty key set and answers `UPD-NOT-AVAILABLE` before member 0 is read (§2.3), so
  the dry run showed the tools' read-back ("same or older" on the three systems), never the binary's
  own answer; the import screen the owner uses for it is PR-6b's.
- **The second message** has no tool in P5: which tool checks it is the ceremony's choice (open, O2).
- **Offline, as every signing** (K1; T5.6 review, B-1): the proof's first command (`sign-release
  --key-proof`) decrypts each private key, the standby and the succession key included, exactly as a
  release signing does; the second (`build-hrupdate --key-proof`) packs the signed proof and reads no
  key (T5.6 re-check, N-1). The ritual runs both offline, directly after the release's signing and
  before the network comes back; only
  the candidate's own answer and the key count, which read no key, may run online.
- **The succession key stays with the owner until release 1's proof has passed** (the orchestrator's
  ruling, 2026-11-30; T5.6 review, M-1): the proof needs every key once more, and the signer signs a
  proof only on a checkout whose HEAD is a `v*` tag whose `keys.json` holds the key, so none can be
  made at the ceremony. The sealed file goes to its custodian (§2.1, §2.2) after the proof passed for
  all three keys. Open (O2): how a later release that changes `keys.json` proves the succession key
  again, by recalling it or by re-using a proof made before the hand-over (the proof payload names no
  candidate, so a kept proof envelope can be packed and read again without the private key; not
  tried).
- **"Before each release that embeds the keys"** (the status line above): the ritual cites this
  sentence and marks only its reading open (O2), for a later release whose key set did not change
  (T5.6 review, gap 2).
- **One proof file per real key.** The owner proves each key they hold (three, K2) with a throw-away
  file of its own, and each reaches "same or older" on the candidate. Together the files prove that
  every key the owner proved is embedded; they cannot show that no other key is.
- **The key count.** The candidate's start-up line `Update keys` (`main/index.ts`: the key `count` and
  whether the set read, `valid`; never a key or an id) must show `valid` true and a `count` equal to
  **the number of keys the owner proved**, three, never the committed file's own count: an extra key
  in `keys.json` would match its own count. With the proof files this proves equality: the build
  trusts exactly the owner's keys. A committed key without a ceremony private key, so without a proof
  file of its own, stops the release. The comparison with the committed set's count (Δ-77) stays as a
  second one. The release guard proves only that the build carries the committed literal (§2.7, "Its
  bounded claim"), so this count is where a key set changed in code surfaces.
- **A second message, as a belt.** Each key's proof signature must also be refused for a second,
  unrelated message under that same signature (T4.1 review m-1). Weak keys are refused by the parser
  (§2.7, "A weak key"), not by this step: under such a key, whether a signature made without the
  private half verifies depends on the crypto library (measured by T4.4c: Node 24.13's OpenSSL accepts
  such signatures, Electron 43.8.10's BoringSSL refuses them), and a second message does not catch
  every weak key. The step stays as a belt.
- Before any of this, a CI row refuses a committed `keys.json` that holds one of RFC 8032's test keys
  or a key a committed vector names (§2.7, "Test keys").
- **The packer** (T5.7 M-1, the orchestrator's ruling, 2026-11-29): `build-hrupdate.mjs` in a key-proof
  mode takes the envelope `sign-release --key-proof` writes (version `0.0.0-keyproof.<n>`, `files: []`,
  no `issued`, no engine fields) and writes one file, `HilbertRaum_Update_0.0.0-keyproof.<n>.hrupdate`
  (§9.4's rule; its version marks it, and no release has such a version), holding member 0 alone and
  the end blocks. Its read-back expects P6's reader to verify the signature and then answer "same or
  older", never "checked". The mode refuses a release envelope, and the normal mode refuses a key-proof
  one. _Was:_ nothing packed it (`sign-release.mjs` named T5.4's builder, which refused the envelope at
  its first writer duty).

### 2.9 The fork rule

- Builds from this repository, free DIY builds included, carry the project's public keys (K4). They
  accept the project's signed update files and offer the same "Install update from a file…" as a Kit.
  There is one program and one support story.
- **A fork that publishes its own builds** replaces `keys.json` with its own public keys (its builds
  then accept only the fork's signed releases), or ships an empty key set, which turns the in-app
  update off. A fork must already use its own name and logo ([`TRADEMARKS.md`](../TRADEMARKS.md)).
- **A fork that keeps the project's keys** accepts every update file the project signs. Installing one
  replaces the fork's app on the drive with the project's own HilbertRaum build.
- A fork that replaced the keys and imports one of the project's update files sees the
  "signed with a newer key" answer, which is misleading for it; the fork's own documentation should
  say so.
- A fork with its own keys keeps the protocol's tokens (`product` `hilbertraum`, the `payloadType`
  `application/vnd.hilbertraum.release+json`, member 0's name `hilbertraum-release.dsse.json`, the
  key-set marker `hilbertraum-key-set-1:`) or changes its reader with them: they are format constants,
  not brand use, and the keys alone tell a fork's file from the project's.
- A fork never spells the key-set marker with its colon anywhere else in the main bundle: not in another
  field of `keys.json` (a fork may add one, §2.7), not in any other source file. The release guard finds
  the marker exactly once, and a second copy fails it (`marker-repeated`, §2.7; T4.3 review R-5).

### 2.10 The verdicts of the envelope and the payload

_Status: as built in P4 (T4.1, T4.2: the types in `shared/updates/types.ts`); the shape set by T4.0._

Each of P4's functions returns a typed verdict: a code token of §5.8 and its parameters, never copy and
never an address. The address is joined to the running version where the copy lives (P6), and P4 adds
no catalog key (Δ-75 row 17). The first failing check in §4.5's order decides.

| Code | From | Kind | Parameters |
|---|---|---|---|
| `UPD-NOT-AVAILABLE` | the envelope | refusal | — |
| `UPD-TOO-NEW` | the envelope, the payload | refusal; address set | `runningVersion` |
| `UPD-FILE-DAMAGED` | the envelope | refusal | — |
| `UPD-NOT-GENUINE` | the envelope | refusal | — |
| `UPD-UNKNOWN-SIGNER` | the envelope | refusal; address set | `runningVersion` |
| `UPD-FOR-NEWER-HILBERTRAUM` | the envelope (`payloadType`), the payload (`kind`) | refusal; address set | `runningVersion` |
| `UPD-NOT-AN-UPDATE` | the envelope (`payloadType`), the payload (`product`) | refusal | — |
| `UPD-WRONG-CHANNEL` | the payload | refusal | — |
| `UPD-NEEDS-IN-BETWEEN` | the payload | refusal; address set | `runningVersion`, `minUpgradeFrom` |
| `UPD-SAME-OR-OLDER` | the version rule | refusal | `version`, `runningVersion`, `driveVersion` (the `app_version` that counted, or null when none counted, a stale one included) |
| `UPD-ABOVE-MAX-VERSION` | the payload | refusal | `version`, `maxVersion` (the cap's text) |
| `UPD-CANT-CHECK-LINUX-FLOOR` | the payload | refusal; address set | `runningVersion` |
| `UPD-OS-TOO-OLD` | the payload | refusal; address set | `runningVersion`, `system`, `floor`, `hostVersion` (as the host gave it) |
| `UPD-OTHER-SYSTEM-FLOOR` | an accepted payload | warning | `floors`: one `system` and `floor` per system, in the order `win32`, `darwin`, `linux` |
| `UPD-ISSUED-IN-FUTURE` | an accepted payload | warning | `issued` |
| `UPD-OLD-FILE` | an accepted payload | confirmation (one explicit answer before staging) | `issued` |
| `staleDriveVersion` (no code) | the version rule | a flag for `update.log` (P6, CF-44) | — |

- **The address set** is the six codes Δ-75 row 7 names: `UPD-TOO-NEW`, `UPD-NEEDS-IN-BETWEEN`,
  `UPD-UNKNOWN-SIGNER`, `UPD-OS-TOO-OLD`, `UPD-CANT-CHECK-LINUX-FLOOR`, `UPD-FOR-NEWER-HILBERTRAUM`.
  Each carries the running version, so P6 builds `<G17-ADDRESS>/from/<running version>` (§2.4).
- **A verified envelope** hands its payload bytes to the payload check as they are; it is no verdict of
  its own.
- **An accepted payload** carries its `version`, `issued` (or null), the `summary` text shown (or
  null), its `files[]` entries in payload order (`name`, `size` (a `-0` carried as 0, §4.3), `sha256`
  lower-cased, `group` or null, `installAs` or null) and the four flags.
- **The flags** are four fields: `otherSystemFloors` (a list, empty for none), `issuedInFuture`,
  `oldFile` and `staleDriveVersion` (booleans). The three user-visible ones (`UPD-OTHER-SYSTEM-FLOOR`,
  `UPD-ISSUED-IN-FUTURE`, `UPD-OLD-FILE`) are set with an accepted payload only. `staleDriveVersion` is
  set with every verdict from the version rule on, accepted or refused, so P6 can log it with
  `import-refused` too.
- **The parameters** hold versions, floors, a system token and a time, each as the text exactly as
  the payload, the host or the policy wrote it, never normalised (a floor `07.1` stays `07.1`;
  `maxVersion` is the parsed cap's `text`), and `hostVersion` as Electron gave it, or `""` when the host
  gave no string at all (a `null` system version on Windows or macOS: an input outside the payload
  check's type, which P6 never passes; T4.5 m-8); `driveVersion` is null when no `app_version`
  counted, a stale one included; no path and no user text. P6 logs only what F-11's token rules
  allow.
- The policy's `managed` and `invalid` refuse before the file is read (§3.6); only the cap,
  `updates.max_version`, reaches the payload check, as its `maxVersion` argument: `readUpdatePolicy`'s
  `maxVersion`, a parsed version or null (Δ-75 row 16). A version above it → `UPD-ABOVE-MAX-VERSION`.

---

## 3. Finding and importing an update

_Status: the import core built in P6's first half (PR-6a, on `feat/updates-import-core`, `f7dae3ba` to
`0307d768`): the four channels callable while locked and the update service behind them (§3.5), and the
refusals before the file is read (§3.6). Built in P6's second half (PR-6b, on `feat/updates-import-ui`,
`713ddc3e..afe523f2`): the entry points of §3.4 (Settings → Updates and the notice on Home, T6.4b; the
unlock screen and the start-failure card, T6.5), the macOS notice of §3.6 (T6.12), what §3.7 shows, and
the fifth channel, "Copy details for support" (T6.10a; §5.9). An import prepares the update on the drive;
"Restart and update", "Continue the update" and the hand-off channel stay planned (P7, PR-7b) (_Was:_
"with no screen yet. Still planned: the entry points of §3.4, the notices of §3.6 and what §3.7 shows
(PR-6b, T6.4b and T6.5), the 'Copy details for support' channel (PR-6b), the hand-off channel (P7)").
The entry points and the locked channels are frozen. The values
PR-6a's import core was built against were set by P6's value table (T6.0, 2026-11-27) before T6.1
started: the channels (§3.5), the order, the links rule, the start step, the `cleared` line and the
import's `update.log` events (§4.5), the build-date file's mechanics (§5.10) and the support computation
(§8.4)._

### 3.1 No online check in release 1

Release 1 makes no network request for updates (G-21 (b')). Every update of a release-1 Kit is
installed from a file. A check the user clicks (U1 (b)) is built after release 1, for the first update,
on its own branch; its request contract (F-17) is not frozen in release 1. Release 1 keeps the policy
key that a later version's check will obey (`updates.allow_online_check`, §8.1). `PRIVACY.md`'s
statement that the app makes no update checks stays true for release 1.

### 3.2 How people learn of an update

- **A Kit buyer**: the owner's buyer notice by email, for each release that matters to Kits; a GitHub
  Security Advisory for a security release; a registration route for buyers who did not buy direct;
  in the app, the offline age reminder and, at the end, the end-of-support notice (§8.4).
- **A DIY user**: the GitHub releases page and the age reminder (no support date: a DIY drive has no
  `config/kit-support.txt`).
- **An administrator**: the advisory and the admin section of the user guide (how to block updates,
  how to update a blocked fleet, `updates.max_version`, allow-listing the update helper).
- **The download**: one update file for all systems, from the release page or the project page
  (§9.4). The buyer notice links the per-version page `<G17-ADDRESS>/update/<version>`, never a raw
  asset, so an old email can never serve a withdrawn file.

### 3.3 The update addresses

Release 1's frozen copy prints two addresses, so that one survives the other (G-17 (d)):
1. a short page on `hilbertraum.ai` without a language prefix (the site's own pages use `/en/` and
   `/de/`). **Its exact path is open**; this record and the copy write it `<G17-ADDRESS>` until the
   owner sets it, at the latest by the release-1 tag;
2. the project's GitHub releases page, `github.com/HilbertraumAI/HilbertRaum/releases`.

The project page answers two sub-paths: `/from/<version>` (every refusal of a well-formed update file,
§2.4, and the three reminders, §8.4: T6.0c, _Was:_ "every refusal of a well-formed update file, §2.4")
and `/update/<version>` (the buyer notice, §3.2). It says "you have the newest version" where a
Kit's line has nothing newer. The copy reads correctly with and without a later online check. The plan
is to keep the domain and both sub-paths for ten years.

As built in P2 (T2.6): the copy's `<G17-ADDRESS>` is the catalogs' `{address}`, filled from one
constant, `UPDATE_ADDRESS` in `shared/update-address.ts`, which main and the gate both import
(`workspaceFailureParams`). Until P11c types the real address it is the placeholder
`https://update-address.invalid` (RFC 2606), so a dev or test build shows
`https://update-address.invalid/from/<version>` in X01's and C01's text on the lock screen (the legend of
these ids is in §7.6); a `repo-hygiene.test.ts` row fails
once the app's version moves off 0.1.66 while the placeholder is still there.

**The addresses' values for PR-6b** (T6.0c, 2026-12-08; G-17 (d), O4; Δ-100 R-4; the copy deck's S1, Q1
and Q2). User-visible: the texts named below print them.

| Value | Exact value | Source | Frozen since |
|---|---|---|---|
| The second address | `RELEASES_ADDRESS = 'https://github.com/HilbertraumAI/HilbertRaum/releases'`, in `shared/update-address.ts` beside `UPDATE_ADDRESS`. Like it, the string is written once under `apps/desktop/src/` (`repo-hygiene.test.ts`'s row "src/ writes the update address once", extended to the new constant) and both main and the renderer import it. It is the real value already (item 2 above), so it has no placeholder | §3.3 item 2; G-17 (d) | R1 (the address) |
| Which texts print the second address | the catalogs' `{releasesAddress}` in exactly two texts: `updates.arrive.listed` (Settings → Updates, "How you get updates") and `updates.notice.moreHelp` (the last line under "What you can do" of every update notice, in Settings → Updates, on Home and on the unlock screen). X01 and C01 (P2's frozen copy on the lock screen) keep their one address, `UPDATE_ADDRESS` with `/from/<version>` | G-17 (d); copy deck part 2 | R1 |
| The reminders' address | `<G17-ADDRESS>/from/{runningVersion}` in the three reminders' texts (`UPD-AGE-REMINDER`, `UPD-SUPPORT-ENDED`, `UPD-SUPPORT-ENDED-LONG-AGO`, §8.4), as the refusals print it: the page needs the running version to answer "you have the newest version" where the Kit's line has nothing newer (G-29 (a)). `{runningVersion}` is `updates:status`'s `runningVersion` | G-29 (a); §8.4 | R1 |
| O4's two values | two more constants beside `UPDATE_ADDRESS`, each written once under `apps/desktop/src/` and held by the same two rows (written once; the placeholder never ships): `REGISTRATION_ADDRESS` (the page where a buyer registers for update emails; placeholder `https://registration-address.invalid`) and `SUPPORT_CONTACT` (the named support contact of §8.3; placeholder `https://support-contact.invalid`). The renderer imports them (the module is pure) and fills the catalogs' `{registration}` (`updates.arrive.announce`) and `{contact}` (`updates.support.contact`) from them; no channel carries them. The values are the owner's (O4); P11c types them, as it types the update address, and the row fails once the app's version moves off 0.1.66 while a placeholder is still there. That row compares each of the two with its own placeholder text, byte for byte, never by a URL test: the support contact may be typed as an email address or as plain text, on which `new URL` throws (T6.0c fix round 1, lens m11). `UPDATE_ADDRESS` keeps its own test as built (its host ends in `.invalid`), which a byte comparison would weaken | O4; §8.3 | — (the owner's values, by P11c) |

### 3.4 Where the import starts

"Install update from a file…" is offered in these places (W-4):
- **Settings → Updates**, a new tab, with an unlocked workspace;
- **on the unlock screen, without unlocking**: (i) a button inside the failure banner (its visible
  box, after the banner's alert region, which holds the failure's text alone: T6.9b ruling G2, §3.7
  "What a screen reader hears, and where the focus goes"; _Was:_ the box or the region unstated), for the
  failures an update can fix: a workspace from a newer version (`workspace_newer`), a workspace that
  could not be opened (`vault_open_failed`), the copy for a database schema this version cannot read,
  and the vault-format refusal; the create form shows it too; while an import started there still runs or
  shows its answer, the button stays on the card when the password is sent again, whatever that next
  failure is (T6.9b lens 4 m-6; _Was:_ a password sent again took it off the card, and the run and its
  answer showed only in the sheet); (ii) one secondary link in the card's
  footer that opens a small sheet with the import, the "Last update attempt" line (PR-7b's, T7.9: R-6)
  and "Copy details for support" (§8.3, §5.9). The calm unlock card gains one line, not three;
- **on the start-failure card** (a start that could not finish, `start_failed`): in the card's banner
  slot, for the cause `other` only (W-82, §3.5).

An import from the unlock screen is finished from there: after it, the screen offers "Restart and
update", without unlocking (§5).

### 3.5 The channels callable while locked

The update channels answer while the workspace is locked (F-14):
- `updates:importFile`, `updates:status` and `updates:cancel`;
- the decline channel `updates:discardStaged`, behind "Don't install this update", for a merely staged
  update (refused while an update is in progress, §4.5);
- the "Copy details for support" channel `updates:supportDetails` (§8.3, §5.9), read-only in this
  sense: it never touches `workspace/` and never makes a folder, and its one write is §5.4's probe file,
  which the probe removes again: the probe's name is the one place it writes or removes, and it appends
  no `update.log` line and calls no audit hook (§5.9 "The channel's values", `Drive writable`; T6.0c V4,
  the orchestrator's ruling 2026-12-08; fix round 1, lens m13 (c); _Was:_ "the read-only 'Copy details
  for support' channel (§8.3, §5.9)");
- the hand-off channel behind "Restart and update" and "Continue the update" (§5.4).

They are registered even in a run whose start failed (W-82): inside `registerStartFailureIpc`, on the
narrow start-failure context (the senders, the drive root, `isDev`, the app version), never on the full
app context, which does not exist in that state ([`data-contracts.md`](data-contracts.md), the
start-failure section). "Every other channel refuses while locked" holds for the `updates:*` channels;
other modules answer before unlock by design.

**The channels' values** (T6.0, 2026-11-27; F-14; entry decision D-2). What release 1 freezes here is the
list of channels callable while locked, what each one does to the drive, and the codes it answers. The
argument and answer shapes are this build's own contract between its main process and its renderer, which
always ship together, so a later version changes its own (the types: the last row). Every answer is a
typed code of §5.8 with its parameters (§2.10), never copy and never an address; the one exception is
`updates:supportDetails`'s block, data in §5.9's fixed English form (T6.0c; _Was:_ no exception).

| Value | Exact value | Source | Frozen since |
|---|---|---|---|
| The list (PR-6a) | `updates:importFile`, `updates:status`, `updates:cancel` and `updates:discardStaged`; PR-6b adds `updates:supportDetails`, the "Copy details for support" channel (§5.9; T6.0c; the golden gains it under a new `pr6b` key in T6.10a, test-first, a recorded golden change; _Was:_ "PR-6b adds the 'Copy details for support' channel (§5.9)") and P7 the hand-off channel (§5.4). None calls `requireUnlocked()`, each goes through `guardedHandle` (#252), and none reads or writes `workspace/`. `registerUpdatesIpc` stands in `ipc-lock-coverage.test.ts`'s `COVERED_ELSEWHERE` (its `MODULES` rows need a channel that refuses while locked), and its own test holds this list as a golden row: the channels `registerUpdatesIpc` registers are exactly this list; the same test asserts, per channel, that its handler takes the narrow context (never `AppContext`, so it cannot reach `workspace/` or the database) and never calls `requireUnlocked()` (T6.0 fix 1, L2-m-8; _Was:_ the list alone) | F-14; entry decision D-9 | R1 |
| Who picks the file | main. `updates:importFile` opens the system's file dialog itself (`dialog.showOpenDialog`, parented to the window that called; one file, `openFile`, no `defaultPath`), titled by `tMain('main.dialog.importUpdate')` ("Install update from a file", the approved label without its ellipsis, as this app's dialog titles are written), with two filters: `tMain('main.dialog.filterUpdate')` ("Update file", extension `hrupdate`) and the existing `tMain('main.dialog.filterAll')` (`*`: the user may rename the file, §4.2). The two new keys are in all ten catalogs, as built in PR-6a: T6.3 inserted them (`8f006e49`; `tMain` takes only an existing key) and T6.6a set their final values in all ten (`e0b0a848`): each title is that catalog's own rendering of the label "Install update from a file…" as its C01 and X01 texts name it (§7.6's legend), without the ellipsis, and each filter name its one rendering of "update file"; the English values are the ones above and the German "Update aus Datei installieren" and "Update-Datei", both unchanged since T6.3 (the owner reads the German at PR-6a's exit); `i18n.test.ts`'s row "a quoted label is the real one — the update file dialog" binds each title to the label C01 and X01 name, in every language (CF-24; T6.6a Q1; _Was (T6.3 sheet question 2, 2026-11-27):_ "T6.3 inserts them (the English above, a German draft, the English as a placeholder in the other eight catalogs …), and T6.6a sets their values in the ten catalogs from CF-24's labels and the glossary"; _Was:_ "(T6.6a, ten catalogs, from CF-24's labels and the glossary)"). The renderer never names a path: no channel callable while locked takes one, and the picked path never leaves main (the repository's rule, `ipc/picker-tokens.ts`). A dialog that cannot open counts as closed | D-2; `picker-tokens.ts`; §4.2; CF-24 | R1 |
| `updates:importFile`'s argument | none, or an object of which only an own `confirmToken` property is read. With one, the call redeems that confirmation (below) and opens no dialog; any other argument (none, `{}`, an object with other fields, a string) opens the dialog. No other field is read, so no argument can carry a path | D-2 | R1 |
| `updates:importFile`'s answer | one per call, when its run ends: `staged` (`update`: `version`, `issued` or null, `summary` or null; `notices`: the warnings `UPD-ISSUED-IN-FUTURE` and `UPD-OTHER-SYSTEM-FLOOR` with their parameters, §2.10); `confirm` (`token`, `update`, the notice `UPD-OLD-FILE` with `issued`, and `notices`); `refused` (`refusal`: one code of §4.5's order, §3.6's and §4.7's, with its parameters: P4's of §2.10 or P6's twelve, last row); `cancelled` (the user's `updates:cancel`); `closed` (the dialog closed without a file: nothing read, nothing written); `busy` (another run is going: nothing done); `expired` (a `confirmToken` that is not live: nothing done). In a start that answers older than the drive, `refused` carries P7's `UPD-OLDER-THAN-DRIVE` (§4.5 "The start step" (0)). A run that read the file, or that a check before the dialog refused, writes at most one `update.log` line (§4.5's events, which also say when a repeated refusal before the dialog writes none); `closed`, `busy`, `expired`, a `cancelled` before the file was read (T6.0 fix 2, N-8; _Was (T6.0 fix 1):_ "while `choosing` (no file read)") and `UPD-OLDER-THAN-DRIVE` write none. _Was (T6.0 fix 1, L1-M-1, L1-m-10, L2-M-3):_ "writes one `update.log` line (§4.5); `closed`, `busy` and `expired` write none" | D-2; §2.10 | R1 |
| The old-file confirmation | the one explicit answer `UPD-OLD-FILE` asks for (§2.10) travels through `updates:importFile` itself (F-14 lists no confirm channel). A run whose payload is accepted with `oldFile` set stops once every check before the data pass has passed (§4.5's order), removes nothing, writes `import-refused code=UPD-OLD-FILE` and answers `confirm` with a token: `crypto.randomUUID()`, bound in main to the picked file and to the payload's `version` and `issued` text. At most one token lives: minting one spends the one before; a token is also spent by the call that redeems it, as soon as that call is past `busy` and before any other check (§4.5's order), whatever the call then answers, so a redeeming call refused early cannot be repeated; and by any call that opens the dialog, by `updates:cancel`, and when the process ends; it has no clock (T6.0 fix 1, L2-M-6; _Was:_ "a token is also spent by the call that redeems it, by any call that opens the dialog, …"). A call that redeems a live token runs the whole import again on that file, from the first check of §4.5's order, `now` read again; when that run reaches the confirmation with the same `version` and `issued` it goes on to the data pass, otherwise it answers as any run does (a refusal, a new `confirm` with a new token, or, for a file that is no longer old, staging without asking). A token that is not live (spent, replaced, unknown, not a string) answers `expired`. The answer is the user's as the renderer reports it: a renderer that answers by itself can stage a genuine old file, which the version rule allows anyway (§2.5) | D-2; §2.4 "`issued` old"; §3.7 | R1 |
| A second `importFile` while one runs | `busy`. A run is going from its call to its answer, the dialog's time included; a second call opens no dialog, reads nothing, writes nothing and no line, and shows no message (the running import stays on screen); a `confirmToken` in it is not looked at and stays as it was (T6.0 fix 1, L2-M-6). The same `busy` answers a call made while the start step's asynchronous part still goes on after the channels' 10 s wait (§4.5 "The start step"; T6.0 fix 2, N-2). A discard going (`updates:discardStaged`, from its call to its answer) counts as a run here: an import or a second discard called meanwhile answers `busy`, since both remove and write the same folders (T6.2 ruling, 2026-11-27; _Was:_ a discard going unstated). The probe of a `updates:supportDetails` call (§5.9, `Drive writable`), from its start to its end, counts as a run here too: an import or a discard called meanwhile answers `busy`, since the import's own probe uses the same name (T6.0c; _Was:_ no such probe). For the probe `status`'s `import` stays `idle`, no drive reads are held for it, and `cancel` and a live confirmation token are untouched. So that such a `busy` is never unexplained, while a `supportDetails` call of this window has not answered, the renderer disables the copy button (the pressed button keeps the focus: it is marked disabled and takes no press; T6.9b ruling G3; _Was:_ "the renderer disables the copy button", every copy button by the `disabled` attribute, so Chromium dropped the pressed one's focus, T6.8's A2) and every control that calls `updates:importFile` (the import button, and the old-file confirmation's answer) or `updates:discardStaged` ("Don't install this update"), and shows `updates.drive.sweeping`'s text beside whichever of those three controls is on screen; a copy button that stands alone, with none of the three on screen (Home's notices, a root that is no prepared drive), is disabled without the text (§3.7): a duty, as for `sweeping` (T6.0c fix round 1, lens M5; fix round 2, re-check N3; fix round 3, re-check 2 N8). As built (T6.10a, `1a1897d2`): the pending state lives in the renderer, in one store per window, the module state of `renderer/screens/updates/SupportCopy.tsx` read through `useSyncExternalStore` (each window has its own renderer), raised when a call starts and lowered when it answers, whatever it answers; every copy button and every one of the three controls reads it, so a screen mounted while a call is pending (Home → Settings, the unlock screen → Home) shows them disabled from its first render; the text shows once, beside the first of the three controls on the screen in reading order (T6.5's rule for the drive check's text) (_Was:_ where the state lives unstated). No code: none of §5.8 fits, and a new message would only ever answer a double click | D-2 | R1 |
| A run's states | `idle` → `checking` (the checks before the dialog: the policy, `updates/`, the probe with its retries, the margin) → `choosing` (the dialog is open) → `checking` (the file is open: §4.5's checks before the data pass) → `copying` (the data pass) → `committing` (the commit) → the answer, then `idle`. A refusal before the dialog goes from `checking` to its answer, so `status` never shows `idle` while a run goes (on Windows the probe's retries can take up to about 36 s: its three retried steps, the removal of a leftover at its name, its open and its final removal, up to about 12 s each; T6.9b lens 2 n-2, _Was:_ "up to about 24 s"), and a second call answers `busy` as for any run (T6.0 fix 2, N-8; _Was (T6.0):_ "`idle` → `choosing` (the dialog is open) → `checking` … A refusal before the dialog goes from `idle` to its answer") | D-2; §4.5 | R1 |
| Progress | by polling: while a run goes, the renderer asks `updates:status` at most every 250 ms (§4.5 "Progress"); main computes the answer when it is asked, reading the drive for it at most once per 250 ms (next row; T6.0 fix 1, L2-M-3, _Was:_ "main computes the answer at each call"; T6.0 fix 2, N-1, _Was (T6.0 fix 1):_ "its `drive` part at most once per 250 ms"), and keeps no timer for progress and no push channel (the start step's 10 s wait has its own timer; T6.0 fix 3, P-7, _Was:_ "keeps no timer and no push channel"; F-14 lists none, and a pushed event would be one more channel on the locked surface, in both start states). `copying` carries `done` and `total` (the bytes staged and the sum of the sizes of the members present) with the run's `update` and `notices`, so the warnings show while the update is copied and with the answer | D-2; §4.5 "Progress" | R1 |
| `updates:status` | no argument (any is ignored). The answer: `runningVersion`; `available` (false when the build embeds no key, so `importFile` answers `UPD-NOT-AVAILABLE`); `import` (the run's state, above); `buildDate` (§5.10's reader: the text or null); `drive`: on a prepared drive `{ kind: 'prepared', updatesFolder, policy, inProgress, staged, notice, sweeping, supportEnd }`, else `{ kind: 'none' }`. The 250 ms rule covers what is read from the drive (`updatesFolder`, `policy`, `inProgress`, `supportEnd`): main reads them at most once per 250 ms by a monotonic clock, a call inside that time gets the last reads, and a commit, the end of every run whatever it answered and the end of every discard that reached the drive (one answered `busy` or `UPD-NOT-A-DRIVE` reads nothing and ends nothing) also end them (the next answer reads again; T6.2 review lens B m-5 and its re-check, _Was:_ "a commit or a discard of this process also ends them", then also "the start of a data pass that may remove the staged update"); while a run goes, `policy` is the run's own read (§4.5's order) and is not read again for it. **While a run or a discard goes, nothing of the drive part is read**: the run or the discard takes the reads once when it starts (only when the last ones are older than 250 ms or ended), and every answer while it goes carries those, so `status` never waits on the drive behind the run's own writes (T6.2p, 2026-11-27: on a USB 2 stick one `status` read held the main process 97.5 ms, the import's longest stall 112 ms, behind the data pass's writes; _Was:_ read at most once per 250 ms while a run goes too). `staged`, `notice` and `sweeping` are the service's own state and are current in every answer (T6.0 fix 2, N-1; _Was (T6.0 fix 1):_ "Main computes the `drive` part at most once per 250 ms by a monotonic clock: a call inside that time gets the last computed `drive` part with the current `import` part"). `sweeping`: true while the start step's asynchronous part (the sweep's reads, then its removals, §4.5 "The start step") goes on, false once it ends, by an error too; `staged` and `notice` are null until the sweep's reads have ended, then current while its removals may still go on (T6.0 fix 2, N-2). PR-6b shows `sweeping` where the import is offered (the gate and Settings → Updates, T6.4b and T6.5), so a `busy` answer during a long sweep is explained: a duty, not an option (T6.0 fix 3, P-3, P-4; _Was (T6.0 fix 2):_ "`sweeping`: true while the start step's asynchronous part … goes on", with no end by an error and no PR-6b duty). `updatesFolder`: `real`, or `not-real` when `updates/` exists and is not a real folder (§4.5 "Links under `updates/`"; then nothing under it is read: `inProgress` false, `staged` null, and an import can only refuse). `policy` is `readUpdatePolicy`'s three fields, read from disk at that computation: `install` (`allowed`, `managed` or `invalid`), `maxVersion` (the cap's text, or null) and `file` (`read`, `none` or `unreadable`: "Policy file unreadable" comes from `file`, never from `PolicyStatus.policyFilePresent`, CF-29). `inProgress`: `updates/applying/` exists (one `lstat` at that computation; a stat that fails other than with `ENOENT` counts as existing). `staged`: `{ version }` of what the drive holds as staged, read from its marker: the start step's survivor (never an entry the sweep decided to remove), then this process's commits and discards; null from the moment a run or a discard of this process may have removed it, whatever that call then answers: a re-import of the staged version (or of one equal to it after the folder-name fold) once its data pass starts, a commit that ends refused (its removal of the other versions may have run), and a discard of the staged version answered `not-staged` or refused `UPD-CANT-WRITE-DRIVE`; null while the drive still holds it is the safe direction, the next start reads again (T6.2 review, 2026-11-27, M-1 of both lenses; _Was:_ these removals unstated, so `staged` named a removed update until the process ended); the highest in F-4's order should a later writer have left two; null in a start that answers `UPD-OLDER-THAN-DRIVE`; only an import of this process has verified it. `notice`: the next row. `supportEnd`: `readKitSupport`'s answer, read at each computation of the `drive` part (so a read that failed for a moment counts for that read only, G0): `{ state: 'month', month }`, `{ state: 'absent' }`, or `{ state: 'unreadable' }` for its `unreadable` and `damaged` arms (§5.9's reading). _Was (T6.0 fix 1, L2-M-3, L2-M-5, L2-m-7, L1-M-1, L1-M-5, L1-m-5):_ the `drive` part "read from disk at this call", no `updatesFolder`, "`staged`: `{ version }` of the staged update (the start step's survivor, …)", and "`supportEnd`: `readKitSupport`'s answer, read once by the start step" | D-2; CF-29; CF-37; §8.1 | R1 |
| The sweep's notice, once | when the start step's sweep decided to remove a staged update for `member-missing` (§4.5; whether or not the removal then succeeds), every `status` answer of this process carries `notice: { code: 'UPD-FILE-DAMAGED-ON-DRIVE', params: {} }` until a run commits or the process ends, and the renderer shows it once in this run, where the user is in that start (the unlock screen or Home, not only Settings → Updates: a PR-6b duty for T6.4b and T6.5) (T6.0 fix 1, L1-M-5 and owner question 5's condition; _Was:_ "when the start step's sweep removed a staged update … and the renderer shows it once in this run (PR-6b)"). As built (T6.5, `8dc5df86`; its ruling Q-A): the card "HilbertRaum could not start" has no notice slot, so it shows none of §5.7's standing notices, code 29 included (its import, for the cause `other`, still shows its own answers); in a start that fails code 29 is not shown, and the next start shows it only when the removal failed, so a damaged update removed in a failed start is never announced (_Was:_ unstated). As built (T6.9b F1b, lens 1 m-5): Home reads `updates:status` again every 250 ms while it answers `sweeping`, as the import places do, so a notice the check finds after Home opened shows there; unlike the import places, Home reads no more after one read that failed (it keeps what it shows), and the next Home shows code 29 (T6.9b F3, re-check n-2) (_Was:_ Home read it once, at its mount). When the removal succeeded, the next start's sweep finds nothing to remove, so the notice never shows again for that update; when it failed (a drive that cannot be written), the next start decides the same and shows it again, at every start (§11.3); nothing is written to record it (T6.0 fix 2, N-6; _Was (T6.0):_ "The next start's sweep finds nothing to remove, so it never shows again for that update") | D-2; §4.5 "The start-up sweep" | R1 |
| A root that is no prepared drive, and the failure state | with `isPreparedDrive` false, or in a failure state whose layout is null (a start that threw before `resolvePaths`, which cannot throw: not expected): `status` answers `drive: { kind: 'none' }` and reads nothing under the root; `importFile` answers `UPD-NOT-A-DRIVE` with `runningVersion` (the copy names the address, §3.6), right after `UPD-NOT-AVAILABLE` and before the dialog; `discardStaged` answers the same refusal; `cancel` as anywhere; `supportDetails` answers its block with every drive field `not a prepared drive` (§5.9; T6.0c, V5; _Was:_ no `supportDetails`). Nothing is read or written under the fallback root or userData (F-21). In a failure state with a layout the channels answer as after a normal start | F-21, W-58, W-82; `registerStartFailureIpc.ts` | R1 |
| `updates:cancel` | no argument. While a run is `choosing`, `checking` or `copying`: `stopping`, and the run stops at its next check point (when the dialog returns, between two checks, after each 1 MiB slice, and once after the data pass, right before the run becomes `committing`, so a cancel answered `stopping` while the last member is closed and moved is honoured; a synchronous step such as the envelope's verification ends first, §4.5 "The verification's cost"; T6.2 review, 2026-11-27, lens B M-2, _Was:_ no check point after the data pass) and answers `cancelled`: before the data pass nothing is removed, from it on `.incoming-<v>/` and `<v>/` are (§4.5). While `committing`: `committing` (the commit finishes and the run answers `staged`). With no run: `idle`. **In every case** the live confirmation token, if any, is spent, as "The old-file confirmation" row says: so a run cancelled before its dialog leaves no earlier confirmation to redeem, and a `confirm` that a run answers after a `stopping` (it had passed its last check point when the cancel came) carries a spent token, whose redeeming call answers `expired` (T6.9 lens 3 m-1, m-2; _Was:_ "With no run: `idle`, and the live confirmation token, if any, is spent", which read narrower than the confirmation row). A run cancelled before it read the file (while `checking` before the dialog, or `choosing`) writes no line (T6.0 fix 1, L1-m-10; T6.0 fix 2, N-8, _Was (T6.0 fix 1):_ "A run cancelled while `choosing` has read no file and writes no line"). A quit does not wait for a run: the process ends, and the next start's sweep removes what it left (L2-7) | F-14; §4.5 | R1 |
| `updates:discardStaged` | its argument is an object with an own string `version`, compared byte for byte with the staged update's version and never used to build a path. The first answer that applies: a root that is no prepared drive → `refused` `UPD-NOT-A-DRIVE`; a run going (another discard included: the row "A second `importFile` while one runs"; T6.2 ruling, 2026-11-27), or the start step's asynchronous part still going when the channels' wait ends (§4.5 "The start step"; T6.0 fix 2, N-2) → `busy`; in a start that answers `UPD-OLDER-THAN-DRIVE` → `refused` with that code, no line (P7's place, §4.5 "The start step" (0); T6.0 fix 1, L1-M-1); `updates/applying/` exists (one `lstat`, as `status` reads it) → `refused` `UPD-IN-PROGRESS` (an update in progress, as for an import, §3.6 item 3; the UI never offers the button then); no staged update of that version (a junk argument included) → `not-staged`; else that version's `updates/staging/<v>/` is removed by §4.5's removal rule (its `staged.json` first), `staging-discarded` is logged and the answer is `discarded`. A removal that fails, or a link at the name, → `refused` `UPD-CANT-WRITE-DRIVE` (whatever stays, without its `staged.json`, is swept at the next start). The request is the user's as the renderer reports it: a renderer that discards by itself removes a staged update that can be imported again, and nothing else (T6.0 fix 1, L2-m-3) | F-5, F-14; §4.5 | R1 |
| `updates:supportDetails` (PR-6b; T6.0c, V1 to V3) | the fifth channel, "Copy details for support": IPC key `updatesSupportDetails`, the channel `updates:supportDetails`, the preload's `window.api.updatesSupportDetails`, the service's fifth method `supportDetails`, registered by `registerUpdatesIpc` with the other four (both start states, all or none, `guardedHandle`, no `requireUnlocked()`, the narrow context). **Argument**: an object of which only an own string property `reference` is read; main copies it into the block only when it equals, byte for byte, one of the codes of `SUPPORT_REFERENCE_CODES` (§5.9's `Reference` row: the codes of table B.9 this build can show on a notice that carries the button; T6.0c fix round 1, lens m6, _Was:_ "one of the codes of table B.9 that this build lists"); anything else (none, `{}`, a string, a code not in the list, other fields) gives `Reference: none`. No other renderer text reaches the block, and no argument can carry a path. **Answer**: `{ kind: 'details', text }`, the block of §5.9 as one string (ASCII, every line ending in LF, the last one included): the one answer of these channels that is text, since the block is data in a fixed English form, never a translated copy. It never refuses: on a root that is no prepared drive it answers the block with the drive fields `not a prepared drive` (V5). **The clipboard**: the renderer writes it, with the existing `window.api.copyToClipboard` (`clipboard:write`, registered in both start states), and shows the existing `diag.copied` or `diag.copyFailed` in a live region, as the start-failure card's `copyDetails()` does (`WorkspaceGate.tsx`); a rejected call shows `diag.copyFailed`. As built (T6.10a, `1a1897d2`), a limit kept: a call whose screen is gone still writes the clipboard when it answers, which can replace what the user copied meanwhile, and no "Copied" shows on another screen; it can answer late by the start step's wait (at most 10 s) and, on Windows, the probe's retries (up to about 36 s; in T6.7's walk a call answered 10 s after the press, with the probe file held for 9 s), and a read the system never returns keeps the window's copy, import and discard controls disabled (T6.7 Q3; T6.9b lens 2 n-1, n-4, the disposition: keep the write; _Was:_ unstated). The update service never holds Electron's clipboard. Where the block is built and what it reads: §5.9 "The channel's values". The request is the user's as the renderer reports it: a renderer that calls by itself makes main read the drive for a block at most once per 250 ms (§5.9, V7), writes and removes the probe file at most once per such read and holds imports and discards off (`busy`) for the probe's time; it reads only what a click reads and writes nowhere else (T6.0c fix round 1, lens M5). As built (T6.10a, `616af85a`; the caught rejection T6.9b F2, `006c9c69`): the service reads the argument's own data property `reference` only (by its property descriptor: a getter is never called, an inherited `reference` is not read) and compares it with `isSupportReferenceCode`; the method answers `{ kind: 'details', text }` and never rejects, which rests on the reads it is handed: each field's read is guarded inside the builder, and main's own reads (`rootApps`, `readDriveRelease`, `readUpdatePolicy`, `readKitSupport`, `findUpdates`, `folderContainment`) catch their file-system calls or answer their types; a handed read that answered another type would make the call reject (the channel's fixed error, which the renderer shows as "Could not copy"), the next call builds again, and the promise the service keeps to clear its one build has its rejection caught, so none is left unhandled (T6.9b lens 2 m-4; _Was:_ "and never rejects"); its probe is counted in the service's `occupied()` by a flag of its own, so `status`'s `import` stays `idle`, `cancel` answers as before and a live confirmation token stays live | F-14; §5.9; Δ-100 R-4 | R1 (the id and the text; the shapes are this build's) |
| The service and its start | one update service per process, built with its start step (§4.5 "The start step") in `initBackend` right after the `Update keys` line, before `loadPolicy` and `workspace.init()`, and its channels registered there. When the start throws, `runBackendStart` removes them with the partial start's other channels and `registerStartFailureIpc` registers them again on the same service (`BackendStartDeps` hands it over, as it hands over the layout), or builds the service, start step included, when the throw came before it: the start step runs once per process. The start step never throws, so it can never take the failure state with it; its synchronous part ends after the `lstat`s of its steps (0) and (2) (step (1) is P7's), its asynchronous part (the sweep's reads, then its removals, by awaited calls that never hold the main process) runs once `initBackend` has ended, and the service's one wait for that part ends with it or 10 s after its start (§4.5 "The start step"; T6.0 fix 1, L2-M-2; T6.0 fix 2, N-2; T6.0 fix 3, P-1, P-2, P-5, _Was (T6.0 fix 2):_ "its synchronous part ends after the `lstat`s of its steps (0) to (2), its asynchronous part (the sweep's reads, then its removals) runs once `initBackend` has ended, and every `updates:*` channel waits for that part at most 10 s before its first answer"; _Was (T6.0 fix 1):_ "it returns after its stats, its removals run once `initBackend` has ended, and every `updates:*` channel waits for them before its first answer"). The registrar takes a narrow context (the senders, the layout or null, `isDev`, the app version, which `StartFailureContext` gains), never `AppContext`. The service takes an audit sink that the normal start sets once the app context exists and the failure state never sets (W-18's events, PR-6b). **As built** (T6.3, `8f006e49`, `acc1a052`): `index.ts` builds the one service through `oneUpdateService` (`backend-start.ts`) right after the `Update keys` line and registers the channels with `registerUpdatesIpc` on the narrow context `{ trustedSenders, paths, isDev, appVersion }`; the failure state's update part is registered last, in a `try` of its own, all or none: a throw there (a service that cannot be built, Electron's refusal of a second handler) is logged by a fixed reason and leaves none of the update channels registered, so each of them then rejects with Electron's own "No handler registered for 'updates:…'" (the channel only, no path), not with the channels' message-less `UpdateChannelError`; on the start-failure card every rejection of an update channel, whatever its text, is the same generic failure (T6.3 review m-5; T6.4b and T6.5 show it so). The host values come from `main/update-service-deps.ts`, made once per process: on Linux the runtime glibc is read from Node's diagnostic report at the first import that asks, on the main thread (9.7 ms cold in Linux Electron 43.8.6, then 0 ms; T6.3 fix round 1's probe in WSL), and the answer is kept for the process, a failed read included, so after a report that could not be read every update that names a `linux` floor answers `UPD-CANT-CHECK-LINUX-FLOOR` until the app starts again (§11.3; T6.3 re-check n-2). P11a's packaged Linux leg confirms the read with one real import | W-82; entry decisions (Δ-80 row 15); `backend-start.ts`; CF-54 | R1 |
| The types | in a new types-only file, `apps/desktop/src/shared/updates/import-types.ts`, beside P4's `shared/updates/types.ts`, which stays unchanged (the new file takes P4's unions by `import type`; erasable TypeScript, so the release tools load the reader's types through type stripping): P6's twelve refusal codes, the sweep's notice and the four channels' argument and answer shapes. The twelve and their parameters: `UPD-DOWNLOAD-INCOMPLETE`, `UPD-NO-HELPER`, `UPD-PATH-TOO-LONG`, `UPD-DRIVE-READ-ONLY`, `UPD-FILE-TOO-BIG-FOR-DRIVE`, `UPD-CANT-READ-FILE`, `UPD-CANT-WRITE-DRIVE`, `UPD-IN-PROGRESS`, `UPD-POLICY-MANAGED` and `UPD-POLICY-INVALID` have none; `UPD-DRIVE-FULL` has `requiredBytes` and `freeBytes` (byte counts as numbers, integers from 0 to 2^53 − 1: the 64 MiB margin or the free-space formula's need, and the free bytes it counted; both null after an `ENOSPC`; T6.0 fix 1, L1-m-15, _Was:_ "decimal byte counts"); `UPD-NOT-A-DRIVE` has `runningVersion` (for the address). `UPD-FILE-DAMAGED-ON-DRIVE` has none. The preload exposes `window.api.updatesImportFile`, `updatesStatus`, `updatesCancel` and `updatesDiscardStaged`; PR-6b adds the fifth channel's argument and answer shapes to the same file and `window.api.updatesSupportDetails` (T6.10a; T6.0c; _Was:_ four channels only). As built (T6.10a, `616af85a`): `SupportDetailsArgument` (none, or `{ reference?: string }`) and `SupportDetailsAnswer` (`{ kind: 'details'; text: string }`) | D-2; Δ-80 row 11; check §2.1 | — (this build's) |

### 3.6 What the import refuses before it reads the file

1. **A root that is not a prepared drive** (F-21, W-58). When the app runs on the user-data fallback
   root (`isPreparedDrive` is false: a standalone download in a downloads folder, a Dock-pinned Mac app
   started from its cache, an AppImage started off a drive), release 1 offers neither the import nor
   staging. The Updates tab and the unlock screen say that this copy of HilbertRaum isn't running from
   a prepared drive and name the address where the new version can be downloaded. Otherwise the apply
   script, which finds its root from its own location, would plant apps in the app-data folder. The
   test is `isPreparedDrive`, never `HILBERTRAUM_DRIVE_ROOT` (that variable wins without a marker
   check).
2. **The policy**, read again from disk (§8.1): `updates.allow_user_install: false` refuses before
   anything is read ("Updates are managed by your organization"), and so does a junk value of either
   key ("the update policy on this drive has an invalid value"); `updates.max_version` is applied once
   the file's version is known. The reader is built (P3, `readUpdatePolicy`); P6 calls it here.
3. **An update already in progress** (`updates/applying/` exists, after release 1 has removed a
   finished or dead one, §5.4): the import is refused (`UPD-IN-PROGRESS`) and the screen offers
   "Continue the update" instead (§4.5, §5.7).
4. **A drive that is read-only or full**: a writability probe and a fixed 64 MiB free-space margin at
   the start of every import (§5.4); the full free-space formula follows once the members are known
   (§4.5).

The two drive-awareness fixes of F-21:
- **macOS**: an app started from the start file's cache (`~/Library/Caches/HilbertRaum/`) without a
  drive root shows "Start HilbertRaum on the drive" with Quit as the main action; a workspace on the
  Mac stays reachable as the secondary one, instead of being offered silently. How it is detected,
  where it is decided and how it reaches the screen: "The macOS notice's values" below (T6.0c).
- **Linux**: the drive is also found through `APPIMAGE`, so an AppImage started directly from the drive
  lands on the drive. **As built on master** (PR #866: only when `APPDIR` contains the running
  program). The AppImage uses electron-builder's static runtime (type2-runtime `dd6cebe`, no
  libfuse2; G-6), **as built in P7's first half** (T7.12, `4164ca31`): `toolsets.appimage: "1.0.3"` in
  `electron-builder.yml`. The installed electron-builder 26.18.0 accepts it offline (the toolset is
  fetched only while an AppImage is built, from an archive whose sha256 the installed package pins, so
  the lockfile pins it). From that key, read in its installed sources (T7.12; T7.8a review 2 N-4):
  the squashfs is compressed with zstd (`-comp zstd`; the legacy runtime's build passed no compression,
  so gzip), since `electron-builder.yml` sets no `compression`; the `.desktop` entry is
  `Exec=AppRun %U`, without the `--no-sandbox` the legacy toolset adds by default (a
  `linux.executableArgs` or `appImage.executableArgs` would replace that default, so neither is set);
  and `AppRun` is the same as before, its `unshare -Ur true` probe adding `--no-sandbox` whenever that
  command fails: where user namespaces are not available, and also where no `unshare` program is
  installed (util-linux's; the template's own comment, T7.Da review n-8). So a desktop shortcut made
  from the entry no longer turns the sandbox off, and **every start's sandbox now rests on that probe
  alone** (S-P7-1): where user namespaces are blocked (expected on a stock Ubuntu 24.04 desktop, whose
  AppArmor restricts them) the app starts without the sandbox as before, and where they are available
  and `unshare` is installed it starts sandboxed; the probe passed in WSL only (spike 4a, and the
  release run below), and P11a's spike 4b records it on stock desktops. `packaging.test.ts` pins the key
  and reads, offline, the `.desktop` line and the probe that the installed electron-builder makes from
  this config; no test holds the compression. **Read on the built file** by hand (`release.yml` checks
  none of it; the reads: `packaging.md` "The `workflow_dispatch` pre-flight"): the `linux-appimage`
  artifact of the release workflow's run `47584316358` at `b47ad36c` (`HilbertRaum-0.1.66.AppImage`)
  has every value T7.12 expected (type2-runtime `dd6cebe`, offset 944,632, spike 4a's runtime sha256,
  `Compression zstd`, `Exec=AppRun %U`, the probe in `AppRun`), and it started in WSL Ubuntu 24.04 on a
  scratch drive root both ways, with FUSE and under `APPIMAGE_EXTRACT_AND_RUN=1`, with `APPIMAGE`
  absolute and no `--no-sandbox` on any command line. The libfuse2 workaround in
  [`troubleshooting.md`](troubleshooting.md) is now a fallback note for an AppImage of version 0.1.66
  or older.
  **What the lookup relies on** (spike 4a, Δ-39): with the static runtime (and the legacy one under
  `APPIMAGE_EXTRACT_AND_RUN=1`) `APPIMAGE` is the image's absolute path and `APPDIR` contains the
  running exe in every start that starts: a normal start, extract-and-run, a relative `./` start, a
  start through the start file and the start the apply `exec`s (the new runtime overwrites both with
  the new image's values); `locateDriveRoot` as built found the root in every one, so no code changes.
  `OWD` (unset under extract-and-run and after a start from a deleted folder) and `ARGV0` (the path as
  typed) are never used. The static runtime still needs a `fusermount3` or `fusermount` program
  (package `fuse3`) and `/dev/fuse`, without which only extract-and-run starts; it keeps its
  extract-and-run folder in `$TMPDIR` and reuses it at the next start, without checking who owns one
  that already exists (§11.3); and no AppImage starts from a drive mounted `noexec` (§11.3).

**The macOS notice's values** (T6.0c, 2026-12-08; F-21, W-58; T6.12 builds them; Δ-100 R-4). The notice
is `UPD-MAC-CACHE-COPY` (§5.8), its copy `updates.import.macCacheCopy.*`. User-visible: the notice, its
two buttons, and when it shows again.

| Value | Exact value | Source | Frozen since |
|---|---|---|---|
| The fact | "started from the macOS cache without a drive root" holds when all three hold: `process.platform` is `darwin`; `locateDriveRoot` answered `root: undefined` (no `HILBERTRAUM_DRIVE_ROOT`, and no prepared drive found from the app's own location); and `app.getPath('exe')` starts with `<home>/Library/Caches/HilbertRaum/`, where `<home>` is `os.homedir()` without one trailing `/`, compared byte for byte (no case fold, no link resolved). An empty `os.homedir()`, or one of slashes only, answers false: the prefix would otherwise be the root's own `/Library/Caches/HilbertRaum/` (T6.12, its sheet's Q6). That folder is the start file's one cache path (`Start HilbertRaum.command:334`, `CACHE="$HOME/Library/Caches/HilbertRaum/<zip name>"`), and T6.12's source-text row ties the two together. It is a pure function, `isMacCacheCopy({ platform, driveRoot, exePath, home })`, in `services/workspace.ts` beside `locateDriveRoot`. Not recognized, so no notice and a start as today (the safe side: nothing is refused): a home folder whose `$HOME` spelling is itself a link (the executable's path arrives with the link resolved, `os.homedir()` does not; a binary started through a link that spells the home folder differently is recognized, case (c) below; T6.12 re-check, separate list; _Was:_ "a home folder reached through a link whose spelling differs from `$HOME`'s"), a home folder and an executable path in different Unicode forms (NFC against NFD), and a copy macOS runs from another place (App Translocation). The form `app.getPath('exe')` takes for a copy started from the cache (from the Dock too), and under App Translocation, decides whether the notice shows at all; it was first read, not run (no Mac here), and is measured in part: for the cases the probe below ran, not for a real Dock click or App Translocation, which stay untested (T6.12 fix round 1; _Was:_ "**To be confirmed**: the form … was read, never run (no Mac here); it decides whether the notice shows at all"; T6.12 re-check, separate list, _Was:_ "and is measured as follows"). T6.12 builds the comparison as written. Its macOS CI row (d10, `workspace.test.ts`) runs a copy of Node from the real cache folder and only stands in for Electron's answer; the input counts as confirmed only by a run of Electron itself from that folder (T6.0c fix round 1, the lens's open point; T6.12 fix round 1, _Was:_ "T6.12's first macOS CI row measures it before T6.12 builds on the detection, and the detection's input counts as confirmed only by that row"). The owner's probe (2026-12-08; a throwaway workflow on GitHub `macos-15`, macOS 15.8.2, Electron 43.8.10, run 48107522923) copied Electron.app into `~/Library/Caches/HilbertRaum/` as the start file does (`ditto -x -k`) and found `app.getPath('exe')` under that folder, so the comparison holds (a) for the binary run directly, as the start file runs it, (b) for a start through LaunchServices (`open`, as Finder and the Dock start an app), and (c) for the binary run through a link that spells the home folder differently: Electron reports the path with the link resolved; (d) the quarantine mark of a zip marked as downloaded (the probe set the mark by hand; T6.12 re-check, separate list, _Was:_ "of a downloaded zip") reaches the copy `ditto -x -k` unpacks, and that copy run directly starts in place, not translocated. **Untested**, so still "To be confirmed" for these alone: a real Dock click on a pinned copy, the signed app from a release zip, a re-open at login, and App Translocation (the quarantined copy started through `open` gave no answer on the runner); each, if its path differs, means no notice and a start as today. Also owed on a Mac (the owner's list): the notice's Quit button, "Quit HilbertRaum", whose `window.close()` in the app's sandboxed window was measured on Windows only (the row "Quit HilbertRaum"; T6.9b lens 3 m1; _Was:_ not listed) | F-21; W-58; `Start HilbertRaum.command:45`, `:334` | R1 |
| Where it is decided | in `initBackend`, from `locateDriveRoot`'s answer, right after that call and before `resolvePaths` and `ensureWorkspaceDirs`, once per start. The start then goes on as on any root that is no prepared drive (the fallback root, its folders made by `ensureWorkspaceDirs`), so "Use a workspace on this computer instead" needs no restart. Nothing is written for it: no `update.log` line (no event is registered for it) and no `app.log` field. The plan's "before `ensureWorkspaceDirs`" is met by the decision: `ensureWorkspaceDirs`' four empty folders under the Mac's app-data folder are made at every such start, before the user chose (a packaged copy keeps its log in memory until an unlock, so no `app.log` is written there before one; T6.9b lens 3 m6 (b), _Was:_ "`ensureWorkspaceDirs`' empty folders and `app.log` under the Mac's app-data folder are made"); they are no workspace, so W-58's "instead of silently offering to create a workspace" holds: no workspace is made before a choice (T6.0c fix round 1, lens m12, the orchestrator's confirmation) | F-21; plan T6.12 | R1 |
| How it reaches the screen | on the workspace state the gate already reads: `WorkspaceStateInfo` gains `macCacheCopy?: true`, present only on such a start. `index.ts` hands the decided value to `registerWorkspaceIpc` in its hooks, beside `appVersion`, and `forGate` puts it on the states the gate is shown (`getWorkspaceState`, and `lockWorkspace`'s answer), as it puts `appVersion` there. So no update channel, no PR-6a module and no `updates:status` field changes: `updates:status` keeps §3.5's fields, and on such a start answers `drive: { kind: 'none' }` like any root that is no prepared drive. A failed start (`start_failed`) does not carry it: the start-failure card shows as today. As built (T6.12, `b241917f`): the hook is `WorkspaceIpcHooks.macCacheCopy`, and `forGate` adds `macCacheCopy: true` only while this process's workspace state has never been `unlocked`: `registerWorkspaceIpc` notes the first `unlocked` at its registration (a workspace opened before the channels), after every unlock and create answer (one that opened the workspace and then failed a step included), when a lock begins, and on any state it hands the gate; from then on, by an unlock, a create or any other way, no state carries the field, and a start without the fact has no such key on any state. [`data-contracts.md`](data-contracts.md)'s `WorkspaceStateInfo` gains the field with T6.12. **The orchestrator's ruling** (2026-12-08, T6.0c point 2): this route; rejected, a top-level `updates:status` field: it would add to three PR-6a modules (`import-types.ts`, `service.ts`, `update-service-deps.ts`) and change the R12 pin's call text in `index.ts` (`backend-start-wiring.test.ts`) | F-21; T2.6's `appVersion` hook | — (this build's shape) |
| What the gate shows | in place of the unlock or the create screen, before either: the notice's title and text, "Quit HilbertRaum" as the main button and "Use a workspace on this computer instead" as the secondary one, and its "Details for support" part with the reference line only (§3.7, "The notices that carry 'Copy details for support'"; T6.0c fix round 2, re-check N5). Never once a workspace is unlocked. The notice is no live region (§3.7 "What a screen reader hears, and where the focus goes"), and the card's heading, the notice's title, takes the focus when it shows (a heading with `tabIndex={-1}`), so a screen reader starts reading there; no button takes the focus, so an Enter press quits nothing (T6.12 ruling Q8). T6.9b lens 3 m7, F1a; _Was:_ nothing took the focus at mount, and the notice was a polite region put into the page holding its text, which says nothing (T6.8's A1) | F-21; W-58 | R1 |
| "Quit HilbertRaum" | the renderer closes its window (`window.close()`), and main, on a start that decided the fact, quits when the main window closes **while the workspace state is not `unlocked`** (`WorkspaceStateName`: `locked`, the unlock screen; `uninitialized`, the create screen; the notice shows in place of either. Main never reads `start_failed` at the close, a name the workspace controller never answers: in a failed start it reads `null` (no context) or, after a late throw, the controller's own state, and the close quits all the same; T6.9b lens 3 m6 (c), _Was:_ "`start_failed`, the start-failure card; the notice shows in place of the first two"), as it already does on Windows and Linux (#910: the main window's `closed`, with `window-all-closed` as the fallback); in those states the window's own close button therefore quits too. Once a workspace on this computer is unlocked (`unlocked`), a close behaves as on any Mac start: the close guard as built (`closeQuits` false on macOS) with #935's question about running work and #936's hold. Main reads the state at the close; the lifecycle's existing `workspaceLocked` test (`state === 'locked'`, `index.ts`) is too narrow for this, and T6.12's brief names the wider one. Quitting in those states is safe: nothing is unlocked and no run can go. No new channel. **The orchestrator's ruling** (2026-12-08, T6.0c point 3; its scope narrowed by fix round 1, lens M6: the quit on close holds only while the state is not `unlocked`, never for the whole run): this way; rejected, a quit channel callable while locked, one more channel on the locked surface. Measured on real Electron (Electron 43.8.10, Windows, 2026-12-09; `close-guard-electron-smoke.test.ts`, the `locked-close` scenario: the page's own `window.close()` in a window with the app's own settings, `SECURE_WINDOW_WEB_PREFERENCES`, sandboxed as the main window is; the Mac branch; the state `locked`): that close takes Chromium's own route, not the guard's. The guard's `close` does not fire, so no save is asked (nothing is unlocked to save); the window's `closed` fires, and the rule quits (`before-quit`, `will-quit`). So in the app's window a page's `window.close()` passes no close guard: the notice is the one screen that calls it, and only before an unlock; a screen that called it while a workspace is unlocked would skip the guard's save and #935's question about running work (T6.9b lens 3 m1; _Was:_ "T6.12 found that the close guard lets a locked window close: measured on real Electron (Electron 43, Windows; `close-guard-electron-smoke.test.ts`, the `locked-close` scenario: the page's own `window.close()`, the Mac branch, the state `locked`), that close reaches the guard's `close` like any other close (held once, the renderer answers saved, the guard's own close goes through), the window's `closed` fires, and the rule quits (`before-quit`, `will-quit`)", measured in a window with Node and no sandbox, which takes another route); the guard on macOS (`closeQuits` false) asks nothing and saves at once on an X (`close-guard.test.ts`, "an X on macOS (the red button) … asks nothing and saves at once"). The rows (`shutdown.test.ts`): on such a start the close while the state is not `unlocked` quits; the close while `unlocked` does not; the rule reads the state at each close | F-21; `index.ts`'s quit on close (#910); #935, #936 | — (this build's) |
| "Use a workspace on this computer instead" | closes the notice for this run, in the renderer's memory, and the gate goes on to the unlock or the create screen on the fallback root. It is not stored: the notice shows again at every such start. A reload of the page before the first unlock (the error screen's Reload, `src/renderer/main.tsx:35`, or a dev build's menu Reload, `app-menu.ts:45`) shows the notice again; nothing is lost, and the user chooses again | F-21 | R1 |

Then the file itself is checked: the envelope and the payload as §2 says, the container and its
members as §4 says, in the order of §4.5.

### 3.7 What the import shows

Before "Restart and update" the import shows what the update is: its version, its date (`issued`) and,
if present, its signed `summary` in the UI language (§2.4). The confirmation for an update file issued
more than 365 days before this computer's clock, the warning for one issued more than 24 hours ahead of
it (§2.4's `issued` rows) and the warning about the other systems' OS floors come at the import, before
staging. As set by T6.0 (§3.5): the confirmation stops the import right before the data pass and waits
for its one explicit answer; the two warnings need no answer, so the import does not stop for them: they
show from the end of the checks on, while the update is copied (the `copying` state) and with the
answer, before the update is staged.

**PR-6b's screens: the values the record left open** (T6.0c, 2026-12-08; the copy deck's Q3 and Q4,
review rows 9 and 17 (iv); T6.4b and T6.5 build them). User-visible.

| Value | Exact value | Source | Frozen since |
|---|---|---|---|
| A refusal's notice | every refusal shows its `.text` with its `.help` already open (G-37 (c)'s "What you can do"), so the address it names is on screen without a click (§3.6 item 1). A refusal here is a run's `refused` answer (§3.5) and the line that stands in the import button's place because no import can run: `UPD-NOT-AVAILABLE`, `UPD-IN-PROGRESS`, `UPD-POLICY-MANAGED`, `UPD-POLICY-INVALID`, `UPD-NOT-A-DRIVE`, and `UPD-CANT-WRITE-DRIVE` while `updatesFolder` is `not-real`. When more than one of these holds, one line stands in the button's place: the first in the import's own order (§4.5 "Order of an import"): `UPD-NOT-AVAILABLE`, `UPD-NOT-A-DRIVE`, `UPD-POLICY-MANAGED`, `UPD-POLICY-INVALID`, `UPD-CANT-WRITE-DRIVE` (`not-real`), `UPD-IN-PROGRESS`; after these, `updates.drive.sweeping`'s text while `sweeping` is true (§3.5). While `updatesFolder` is `not-real`, the line in the button's place is `UPD-CANT-WRITE-DRIVE`'s text with `updates.drive.folderNotReal` in place of its help (code 23's help, on a disconnected or write-protected drive, does not fit that cause); its reference stays `UPD-CANT-WRITE-DRIVE` (as built in `update-messages.ts`'s `folderNotRealMessage`, T6.4b `dc8d77df`; T6.4b rulings Q6; _Was:_ unstated). While a `updates:supportDetails` call of this window has not answered, the copy button and every control that calls `updates:importFile` or `updates:discardStaged` (an import button that is offered, the old-file confirmation's answer, "Don't install this update") are disabled (the pressed copy button keeps the focus: it is marked disabled and takes no press; T6.9b ruling G3, §3.5's `busy` row; _Was:_ every copy button by the `disabled` attribute), and the same text shows beside whichever of those three controls is on screen; a copy button that stands alone, with none of the three on screen (Home's notices, a root that is no prepared drive), is disabled without the text, so the text never shows where no import control stands (§3.5's `busy` row; fix round 2, re-check N3; fix round 3, re-check 2 N8). So a build without keys on a root that is no prepared drive (a standalone download before O2) shows `UPD-NOT-AVAILABLE`, with no exception for W-58's text (T6.0c fix round 1, lens m8). The macOS notice `UPD-MAC-CACHE-COPY` (code 34, §3.6) shows its help open too, though it is no refusal: its help holds the action (T6.12). Every other notice (a warning, the confirmation, the sweep's notice, a reminder, `UPD-POLICY-UNREADABLE`) shows its help closed behind "What you can do" | §3.6 item 1; G-37 (c); deck Q3; §4.5 | R1 |
| The notices that carry "Copy details for support" | inside "Details for support", with the reference line: every refusal (a run's `refused` answer and the line in the button's place, the row above), the warnings `UPD-ISSUED-IN-FUTURE` and `UPD-OTHER-SYSTEM-FLOOR`, the confirmation `UPD-OLD-FILE`, the sweep's notice `UPD-FILE-DAMAGED-ON-DRIVE`, `UPD-POLICY-UNREADABLE`, and the three reminders (the deck's frame of every update notice; a support person asks about a reminder with the block's `App version` and `Support end`). The macOS notice `UPD-MAC-CACHE-COPY` carries no button: it stands in place of the unlock screen on a root that is no prepared drive, where the block would hold the app version and the system only, and its two buttons are Quit and the workspace on this computer (§3.6). It shows its reference line without the button: its "Details for support" part holds only `Reference: UPD-MAC-CACHE-COPY`, with no copy button and no support contact line (which stands beside the button, on Kits only, §8.3), so §5.8's rule (each frozen update message shows its code as the muted last line inside "Details for support") holds with no exception (fix round 2, re-check N5). These codes, and only these, are `SUPPORT_REFERENCE_CODES` (§5.9's `Reference` row); a notice that is no PR-6b's (PR-7b's offers and outcomes) adds its code there with its button (T6.0c fix round 1, lens m6). As built (T6.10a, `1a1897d2`), the places the button shows: inside "Details for support" of each such notice, wherever the notice shows (Home, Settings → Updates, the unlock screen's sheet, and the failure banners of the unlock card, the create form and the card "HilbertRaum could not start", where the notice stands in the banner's box after its alert region, so the button's line is a status region of its own there as everywhere: T6.9b ruling G2; _Was:_ "where its line carries no live role of its own: the banner announces it, #436", and T6.8 measured each copy there re-reading the whole failure twice, A3), with the notice's code as its reference; at the foot of Settings → Updates and of the unlock screen's sheet (the create form's too), with no reference and `updates.support.what`'s line under it; on a Kit the contact line under each (§8.3). The card "HilbertRaum could not start" keeps its own "Copy details for support" beside them (§8.3) (_Was:_ the places unstated) | §5.9; deck §3.3, §3.6 | R1 |
| Where the import is offered, and its two lines | `updates.install.hint` (Settings → Updates) and `gate.updates.intro` (the unlock screen's sheet) show only together with the "Install update from a file…" button: never beside a line that stands in its place (the row above), so never with `UPD-NOT-AVAILABLE` or `UPD-NOT-A-DRIVE`. `gate.updates.intro` shows on the unlock card's sheet only, never on the create form's (no workspace exists to stay locked); there the sheet opens with the button | deck review row 9 | R1 |
| The sweep's notice and the import button | `UPD-FILE-DAMAGED-ON-DRIVE` carries no button of its own on Home; its help says where the button is ("Install update from a file…" in Settings → Updates; on the unlock screen the button stands beside the notice already) | §3.5 "The sweep's notice, once"; deck Q4 | R1 |
| What a screen reader hears, and where the focus goes (T6.9b F1a) | **What is said.** Each import place (Settings → Updates, the unlock screen's sheet, and the failure banners of the unlock card, the create form and the card "HilbertRaum could not start") has one polite region of its own (`role="status"`, visually hidden; `screens/updates/StatusRegion.tsx`), mounted with the import control and empty at rest; nothing is said at its mount or at the first status answer (what stands then is the page itself). Each change of the import is said as a change inside that region: the region is emptied in the render that brings the new words, and the words are set two animation frames later (the start-failure card's pattern, #1024), in approved texts only: `updates.run.checking` (at the press, and when main reports it), `updates.run.choosing`, `updates.run.copying` once when the copy starts (never per percent), `updates.run.committing`, `updates.run.stopping`, `updates.run.cancelled`, `updates.run.busy`, `updates.run.expired`, `updates.run.failed`, `updates.staged.discarded`, a refusal's and the old-file question's own `.text`, and for a prepared update the card's two lines `updates.staged.title` and `updates.staged.version`, as two elements, never joined into a new sentence (ruling G5). **When it is said** (T6.9b F1b, F1a's W-1): a state a run passes through (`checking`, `choosing`, `copying`, `committing`, `stopping`) is said only once it has stood 300 ms (`PASSING_STATE_MS`), and not at all when a newer state comes first; a result (a prepared update, a refusal, the question, `cancelled`, `busy`, `expired`, `failed`, a removal) is said at once; the lines on screen do not wait (_Was:_ every change said at once: in F1a's walk "Checking…" stood about 240 ms before the file window opened, and both its event and the next one read "Choose the update file…", so a screen reader could say that line twice and "Checking…" never). The moment between the end of a run main reported and the call's answer (the screen shows the call as checking again) says nothing; a state with nothing to say (the file window closed without a file, a run that ended elsewhere) empties the region; a failure stays said while it shows. The region keeps its last words until the next change, so a screen reader that reads the page line by line meets them twice. The visible lines and notices carry no live role: a notice's banner gets `role={null}`, so opening one of its parts is no change inside a live element (T6.8's A4); the copy line of "Copy update details for support" is a status region of its own everywhere (the row above). In a failure banner the import stands in the banner's box after its alert region, which holds the failure's text alone and is the same element before and after a failure arrives (ruling G2); while the unlock screen's sheet is open, the banner's control says nothing and shows no drive check's text (the sheet's does). After a `staged` answer a failure banner, which has no prepared update's card beside it, shows the card's two lines as one plain line under the button (T6.9b lens 4 m-1; the start-failure card's limit: §11.3). The notice slot (Home, Settings → Updates, the unlock screen's sheet) stands as an element of its own from its first notice on, with a polite region of its own: when a notice is closed (its ✕, "Hide for 6 months") and another takes its place, the region says the new notice's `.text`, and so does a notice that a newer status brings into the slot (Home's next read while the drive check runs, §3.5 "The sweep's notice, once"), the focus then staying where it is (T6.9b F1b; _Was:_ only a close was said); Home and the sheet decide code 29's once-per-start claim before the browser paints, so the notice behind code 29 is never put into the page first (T6.9b lens 1 m-3; _Was:_ the claim was taken after the first paint, which put the reminder into the page for a moment); the new notice's two parts start as the first row of this table sets them, with no copy line of the one before (each part and the copy button are keyed by the notice's code; T6.9b lens 1 m-4, lens 2 m-2). **Where the focus goes.** The import button stays on screen while a run (one of this window, or one started elsewhere) or the old-file question stands, marked disabled (`aria-disabled="true"`, drawn as a disabled button, its press ignored): the same button, never a fresh one and never pressable twice (ruling G4), so it keeps the focus through the file window and the run, and the run's line and Cancel stand under it. A control that leaves by its own press hands the focus to the import button of the same place: "Use this file anyway", the question's Cancel, a refusal's ✕, the run's Cancel when it leaves (at a stop, at the run's end) and "Don't install this update" (at the press: the card's button is disabled at once and the card then leaves). Where no import button stands in that place (a line stands in its place, the first row of this table), or where it stands `disabled` while a "Copy update details for support" call of this window has not answered (a disabled button takes no focus), the focus goes to the place itself, which stands as an element of its own (`tabIndex={-1}`) (T6.9b F1b, F1a's ruling (c); _Was:_ the focus fell to the page there; T6.9b F3, re-check m-1, _Was:_ "Where no import button stands in that place (a line stands in its place, the first row of this table), the focus goes to the place itself, which stands as an element of its own (`tabIndex={-1}`)", so a refusal's ✕ or the question's Cancel pressed during a copy call left the focus on the page). A slot notice's ✕ or "Hide for 6 months" hands the focus to the next notice's first control, or, when none is left, to the slot itself (`tabIndex={-1}`), so the place in the page is kept. The pressed copy button keeps it (§3.5's `busy` row, ruling G3). The macOS notice's heading takes the focus at mount (§3.6 "What the gate shows"). _Was:_ unstated; as built in T6.4b, T6.5 and T6.10a each line and notice carried `role="status"` and was put into the page already holding its text, which T6.8 measured silent in 28 of 28 cases (A1); in a failure banner the import stood inside the alert region, so each of its changes re-read the whole failure (16 assertive events in one short pass, A3); and the pressed controls left the page or became `disabled`, so the focus fell to the page (A2) | T6.8's A1 to A4; T6.9b lens 4 D-1, D-2; rulings G2 to G5 | — (this build's) |
| What an import place keeps across screens (T6.9b F1b) | **An answer whose screen is gone.** main's run goes on when the screen that called unmounts (a tab left, as "You can keep working while this runs." invites, or a lock), so its answer can come back to a screen that is gone. This window keeps that answer in memory (`screens/updates/staged-facts.ts`; no storage of any kind, so a reload or a new start loses it), and the next import place whose status read shows no run takes it and shows it, closed with its ✕ or by the next action; a place that already stands when the answer is kept (it was opened again while the run still went) is told, reads the status once more and takes it. Taken once, it shows once. Taken at a place's mount it is page content (nothing is said); taken by a place that stands, it is said in that place's region. A prepared update is not kept: its card shows it from the status, with the answer's facts (rulings Q4), as before. A question kept this way may meet a spent token (§3.5 "The old-file confirmation"): "Use this file anyway" then answers `expired`, whose approved text says what to do. On the unlock screen the place that takes it is the gate's one import state, so it shows in the sheet, and in the failure banner when one with the import stands; an answer the gate's state took but drew nowhere (the sheet never opened, no failure banner with the import) goes back to this window's keeping when the gate goes (the unlock), and the next import place shows it, once (T6.9b F3, re-check m-3; _Was:_ "On the unlock screen the place that takes it is the gate's one import state, so it shows in the sheet, and in the failure banner when one with the import stands.", and an unlock without the sheet lost the answer). **A discard under the old-file question** keeps the question (a discard does not spend its token, §3.5): only a refusal of the discard takes its place, and a removal is said in the place's region, since the card's leaving is all the screen shows of it; while the discard runs, "Use this file anyway" is disabled, as every control that calls `updates:importFile` is while a call of this window goes (T6.9b F3, re-check n-3; _Was:_ unstated: the button stayed enabled and its press was ignored). **A failed status read** shows the generic failure; a later read that answers clears it, while a failure of a call stays until the next action, so the failure never stands beside a healthy run; when a failure clears, its words also leave the place's region at once (T6.9b F3, re-check m-2; _Was:_ unstated: the region kept them until the run's next state). _Was:_ an answer whose screen was gone was dropped (a refusal or the question never shown, the `update.log` line the only trace; T6.9b lens 4 M-4), a discard dropped an open question without a word (m-5), and one failed read left the failure beside a running import until the next action (m-4) | T6.9b lens 4 M-4, m-4, m-5 | — (this build's) |

---

## 4. Staging and the update file container

_Scope: what release 1 does between the file pick and "Restart and update": the update file's
container (the ustar subset, F-16), the member-name rule (F-18), the `updates/` layout and staging
(F-5). The frozen values come from the protocol table A._

_Status: the reader and staging built in P6's first half (PR-6a): the update file's reader
`updates/bundle.ts` (T6.1), staging, the commit and the start-up sweep `updates/staging.ts` with the
`cleared` line's `updates/last-result.ts` (T6.2), run in §4.5's order by the update service
`updates/service.ts`; measured in the packaged app by T6.2p (the rows "Reads", "The verification's cost",
"Progress", "The start step" and §4.3's "Member count"); the golden update files are committed (§10.8).
P5 builds the writer and tests it against this reader. Table A below is the decided contract. Its evidence is spike 9 (§10.6: the prototype reader in
Electron 43.8.10's main process, a 450.6 MB file on NTFS, exFAT USB 3 and exFAT USB 2, Norton
on, 80 runs and 51 hand-built refusal files), its method review (T1.11, finding ids `S9-n`, `C-n`) and
G-5 (c)._

### 4.1 How to read table A

Table A uses §5.1's columns ("frozen since": _R1_ or _Scripts_), its spellings of systems, versions and
tokens, and its common text rules G0 for `staged.txt`. A cap is frozen for ever: an update file over
one of release 1's caps is "too new" for release 1 (`UPD-TOO-NEW`), so every update that release 1
must install directly has to fit inside them. The caps are therefore set for what a 2035 file may need,
not for today's file (each one's reason is in its row).

### 4.2 Names (table A.1)

| Name | What it is | Written by | Read by | Frozen since |
|---|---|---|---|---|
| `updates/staging/` | the staging folder | R1 app (the import) | R1 app, the apply | R1 |
| `updates/staging/.incoming-<v>/` | the members of version `<v>` while they are written and hashed, each under its member name; a dot name, so no version folder and no member can collide with it | R1 app | R1 app (the start-up sweep) | R1 |
| `updates/staging/<v>/` | the staged update of version `<v>`: the folder `files/`, then `hilbertraum-release.dsse.json`, `staged.txt` and `staged.json`. Only these four names are ever in it | R1 app | R1 app (the offer, the re-hash, the copy of the scripts), the apply | R1 |
| `updates/staging/<v>/files/` | the staged members, each under its member name, one level below the markers, so no member name can ever meet a marker (T1.11 S9-2) | R1 app | R1 app, the apply (the members) | R1 |
| `updates/staging/<v>/hilbertraum-release.dsse.json` | the verified envelope, byte for byte as member 0 carried it; the apply keeps it as `updates/applied/<v>.dsse.json` (§6.9) | R1 app | the apply | R1 |
| `updates/staging/<v>/staged.txt` | the member list for the scripts (§4.6) | R1 app | the apply (sizes and names) | R1 |
| `updates/staging/<v>/staged.json` | the one commit marker, written last (§4.6) | R1 app | R1 app; a later app | R1 |
| `updates/.write-probe` | the writability probe (§5.4): a file or a link at the name is removed by its name, never followed; a folder there by one `rmdir` (which removes an empty folder or a junction and enters nothing); then the name is opened `wx`, one byte written, closed, deleted. On Windows that first removal (the one before the open) and the open are retried as §4.5's moves are. Their answers, after the retries where they apply: a name still occupied (`EEXIST`, `ENOTEMPTY`) → `UPD-CANT-WRITE-DRIVE` (`link=probe`, §4.5); `ENOSPC` → `UPD-DRIVE-FULL` (its parameters null, as after an `ENOSPC` while staging); every other failure of that removal, the open or the write → `UPD-DRIVE-READ-ONLY` (`EROFS` and Windows' write-protect error among them); a removal that finds nothing at the name (`ENOENT`, the usual case) is no failure (T6.0 fix 3, P-7, _Was:_ "every other failure of that removal, the open or the write → `UPD-DRIVE-READ-ONLY`" alone). The final delete's failure is retried as the moves are, then ignored (§5.4: a scanner that holds the new file on Windows is no read-only drive). T6.0 fix 2, N-3, N-4: _Was (T6.0 fix 1):_ "On Windows the removal and the open are retried as §4.5's moves are. A removal, open or write that fails with `EROFS`, or on Windows with the write-protect error, or that still fails after the retries → `UPD-DRIVE-READ-ONLY`". Measured by T6.2 on exFAT (a USB 3 stick, 2026-11-27): a leftover that another program holds with delete sharing is unlinked, but exFAT keeps its name pending until the holder lets go, so the open that follows answers `EPERM`, never `EEXIST`; on Windows the retry waits that out for up to its budget (about 12 s) and then answers `UPD-DRIVE-READ-ONLY` (a holder that keeps the name longer gets a misleading answer, never a write through a link); a holder without delete sharing makes the removal itself answer `EBUSY`, retried the same way; exFAT holds no junction (making one answers `EISDIR`), so there the one `rmdir` meets only a real folder (on NTFS it removes a junction's link alone, its target kept). Whether libuv gives Windows' write-protect error as `EROFS` was not measured (no elevated shell): the row answers it `UPD-DRIVE-READ-ONLY` either way. So the row stands as written (T6.2 part 1; _Was (T6.0 fix 1, L2-M-4):_ "T6.2 measures exFAT's delete-pending state of a held leftover and `rmdir` on a junction (on `E:`) before this row is final"; _Was (T6.0):_ "whatever is at the name removed by its name (a leftover file, or a link, never followed), then opened `wx`, one byte written, closed, deleted"; _Was:_ "opened with flag `w` (a leftover is overwritten)", which follows a link planted at the name and truncates its target) | R1 app | — | R1 |
| the update file's own name | not frozen: the user may rename it. The release tooling names it outside the `HilbertRaum-*` prefix that the start files and the sell gate glob (§9.3); its extension is `.hrupdate` | P5's writer | nobody reads the name | — |

### 4.3 The update file container (table A.2; F-16, G-5 (c))

| Value | Exact value | Source | Frozen since |
|---|---|---|---|
| Format | a strict subset of POSIX ustar, read and written in process over `node:fs` and `node:crypto` (no OS `tar`, no dependency): a sequence of members, each a 512-byte header then the member's bytes zero-padded to a multiple of 512, then the end | G-5 (c), C9 | R1 |
| The reserved prefix | a file whose first 8 bytes are the ASCII `HRUPDATE` is a future container: `UPD-TOO-NEW` with the in-between hint (§2.4), tested on those 8 bytes before any header | F-16 | R1 |
| Header check order | magic, checksum, type, name, size (spike 9 DD2). For member 0's header with the right magic only a checksum failure is `UPD-FILE-DAMAGED`; a type, name or size field that fails is `UPD-NOT-AN-UPDATE` (an ordinary archive that bsdtar wrote has the same magic and starts with a pax header or a folder; T1.12 review V-1, orchestrator 2026-11-24, Δ-41; §4.7) | spike 9 DD2; V-1 | R1 |
| Magic and version | bytes 257–262 `ustar` + NUL, bytes 263–264 `00`; anything else (GNU's `ustar  ` included) fails | spike 9 DD2 | R1 |
| Checksum | bytes 148–155: `[0-7]{1,7}`, then only NUL or space bytes to the end of the 8-byte field; equal to the unsigned sum of the header's 512 bytes with these 8 bytes counted as spaces. The writer writes 6 zero-padded octal digits, NUL, space | spike 9 DD2; L1-10 | R1 |
| Type | byte 156 must be `0`; `x`, `g`, `L`, `K` (pax and GNU extension headers) and every other value, NUL included, fail | spike 9 DD2, G-5 (c) | R1 |
| Name | bytes 0–99: the member name (§4.4), then at least one NUL, only NULs after it | spike 9 DD2 | R1 |
| Link name, prefix | bytes 157–256 and 345–499 all zero | spike 9 DD2 | R1 |
| Size | bytes 124–135: `[0-7]{1,11}`, then only NUL or space bytes to the end of the 12-byte field; no leading space, no base-256 form; so every member is 0 to 8,589,934,591 bytes (a member of 0 bytes is legal). The writer writes 11 zero-padded octal digits and NUL | spike 9 DD2, G-5 (c); L1-10 | R1 |
| Ignored fields | mode, uid, gid, mtime, uname, gname, devmajor, devminor and bytes 500–511; the writer writes `0000644` NUL, `0000000` NUL, `0000000` NUL, `00000000000` NUL, zeros, zeros, `0000000` NUL, `0000000` NUL and zeros | spike 9 DD2 | R1 (the reader ignores them) |
| Member 0 | the signed envelope, member name **`hilbertraum-release.dsse.json`** (the release asset's name, §9.3), at most **4 MiB** (4,194,304 bytes; a larger header size is `UPD-TOO-NEW` before a byte of it is read); read whole into memory and verified as §2.3 says before anything else is read. Any other first member is `UPD-NOT-AN-UPDATE`; the first header's name is compared with `hilbertraum-release.dsse.json` byte for byte, so a member 0 named in another letter case (`Hilbertraum-Release.dsse.json`) is another first member, `UPD-NOT-AN-UPDATE` (T6.0 fix 4; _Was:_ the comparison unstated). Member 0's padding, up to the next header, is checked by the header walk below (non-zero padding there → `UPD-FILE-DAMAGED`, before the data pass, so nothing is removed). The cap is F-1's and §2.3's (T1.11 S9-1), the one thing it protects being the bytes parsed before the signature is checked: it holds a 4,096-entry payload as base64 (1.1 MB, light run below) plus 64 signatures of up to ~45 KB each (room for a later hash-based signature scheme) | F-1, F-16, §2.3; T1.11 S9-1 | R1 |
| Where the payload lives | **inside the envelope**, as DSSE's base64 `payload` field; the update file has no separate payload member (spike 9's prototype used one only as a stand-in for P4). `files[]` lists every member after member 0 (§2.4) | F-2, F-16; T1.11 S9-1 | R1 |
| DSSE `payloadType` | `application/vnd.hilbertraum.release+json`; decided only after a signature verified (§2.3, DSSE's order): any other type that starts with `application/vnd.hilbertraum.` → `UPD-FOR-NEWER-HILBERTRAUM` (G-30); any other type → `UPD-NOT-AN-UPDATE`; a file that no embedded key verifies is `UPD-UNKNOWN-SIGNER` or `UPD-NOT-GENUINE`, whatever its type (T4.0: _Was:_ "any other `application/vnd.hilbertraum.*` type from a known key → `UPD-FOR-NEWER-HILBERTRAUM` (G-30); any other type → `UPD-NOT-AN-UPDATE`") | F-2, G-30; owner 2026-11-26 (an unknown signer, whatever the type) | R1 |
| The payload's `kind` | `"release"`; any other value from a known key, in a payload whose `format` and `product` are release 1's, → `UPD-FOR-NEWER-HILBERTRAUM` (§2.4; T4.0 re-check, `product` comes before `kind` in §4.5's order) | F-2 | R1 |
| Signatures | at most 64 per envelope, counted after the envelope's JSON parse and before any signature is verified (§2.3; the 4 MiB size cap comes before the parse) | F-1; L1-30 | R1 |
| `files[]` entries | `files` is an array; each entry is an object with a string `name` (§4.4), an integer `size` from 0 to 8,589,934,591 (the value `JSON.parse` gives is a safe integer in that range: `1.0`, `1e3` and any number text that the parse rounds to such an integer pass; `-0` is 0, and the accepted payload carries it as 0, T4.5 m-6, `fb9f7160`), and a `sha256` of 64 hex characters (either case; compared lower-cased); `group` absent or a string of at least one character; `install_as` and `role` never read at the import (§2.4's table); no two names equal after folding; the payload's `version` is SemVer and at most 64 bytes (it becomes a folder name). Anything else from a known key → `UPD-TOO-NEW` (a later writer's file) (T4.0: _Was:_ "each entry has a string `name` (§4.4), an integer `size` from 0 to 8,589,934,591, and a `sha256` …; no two names equal after folding", without `group`'s type) | F-2; L1-6 | R1 |
| Members after member 0 | every one listed in the payload's `files[]`, in any order, each at most once (case-folded, §4.4), its header size equal to the listed `size`; every listed member without a `group` present; each `group` present whole or absent whole (§2.4). "Listed" means a header name equal to a `files[]` name byte for byte; the fold serves only "at most once" (two header names equal after it fail). So a header `NOTES.TXT` where the payload lists `notes.txt` is an unlisted member, `UPD-FILE-DAMAGED`, found by the header walk (T6.0 fix 4; _Was:_ the matching unstated). **The order P5's writer writes** (`build-hrupdate.mjs`, T5.4, Q4; the writer's choice, which no reader relies on): member 0, then of the members the file keeps the apps (Windows, macOS, Linux), the start files and `READ ME FIRST.txt` (in `drive-release.ts`'s `START_FILE_NAMES` order), then the apply scripts (`apply.cmd`, `apply.sh`), then the two zero blocks; no notices, and no engine archive or kiwix source until §6.5's escape hatch is built | F-2, W-5 | R1 |
| Member count | `files[]` holds at most **4,096** entries, checked before staging; more → `UPD-TOO-NEW`. The reason is what a later file may carry (T1.11 S9-1, C-12): the apps of more systems and architectures, the scripts and start files, the engine archives of §6.5's escape hatch (families × systems), and, if M2's content ever travels one file at a time, the drive content: 35 model manifests today, the skills, the drive docs and notices in ten languages; a few hundred members in all, so 4,096 leaves more than ten times that. The cost is time only: a light run of spike 9's prototype (plain Node 24.13, NTFS, 4,096 members of 1 KiB and an 830 KB payload with ten 400-character `summary` texts; 3 runs) staged them in 8.3–9.3 s, 1.6 ms per member (median; max 32 ms), memory +11.3 MB; on a stick spike 9 measured 9–10 ms per member (median, ≤ 81 ms), so ~41 s at the median. **Measured in the packaged app** (T6.2p, Electron 43.8.10, the import as built at `0f909530`; 2026-11-27): 4,096 members of 0.5–6 KiB (13.8 MB in all, a 965 KB payload with ten 400-character `summary` texts) stage in 87.4–87.8 s on exFAT, on USB 3 and USB 2 alike (the data pass 86.0–87.3 s, 16.3 ms per member at the median), not the ~41 s estimated; the header walk takes 0.29–1.34 s; RSS grows by 24.4–24.7 MB, a step in the first 100 ms (member 0's read, its verification and the payload's parse) that peaks at 10 % of the data pass and does not grow with the members written, so this cap bounds it (400 members: +9.5–10.0 MB; 16 members: +5.8–6.5 MB); the longest main-process stall stays ≤ 48.5 ms (T6.2p report-2 S-6, report-3). P8's sheet confirms the M2 file stays under the cap (C-12). Spike 9 proposed 256 (judgement value) | spike 9 DD3; T1.11 S9-1, C-12; T6.2p | R1 |
| Total size | no cap of its own beyond the member bound (< 8 GiB each) and the free-space check (§4.5). Spike 9: 450 MB stage in 15–16 s on USB 2, linear (not measured beyond). T6.2p, the import as built in the packaged app: a 2 GiB file (2,147,572,224 bytes, 14 members) stages in 40.5 s on exFAT USB 3, at the 450 MB file's rate, with RSS +5.9 MB (§4.5 "Reads"); a file near FAT32's 4 GiB limit is not measured (`EFBIG` is typed; P11a) | spike 9 DD3; T6.2p | R1 |
| The end | exactly two 512-byte zero blocks, then the end of the file; any byte after them, a tar record's zero padding included, fails (so P5 never writes an update file with the OS `tar`, whose 10,240-byte records this rule refuses) | spike 9 DD2 | R1 |
| The header walk | right after member 0 verified and the payload passed §2.4–§2.6 and the version rule, the reader reads every following header by seeking (512 bytes per member, no member data) up to the two zero blocks: each header is checked as above, the set of members against `files[]`, and the end against the file's length. An end of file before a header, inside a member or before the zero blocks (one zero block and then the end of the file included, whatever members were seen) → `UPD-DOWNLOAD-INCOMPLETE`, before any member is written; a zero block followed by a block that is not zero, with every required member seen → `UPD-FILE-DAMAGED`; bytes after the end → `UPD-FILE-DAMAGED`. The walk also checks member 0's padding (the bytes from the end of its data to the next header are zero, else `UPD-FILE-DAMAGED`); every other member's padding is read, and checked, in the data pass (T6.0 fix 4; _Was:_ "An end of file before a header, inside a member or before the zero blocks → `UPD-DOWNLOAD-INCOMPLETE`, before any member is written; bytes after the end → `UPD-FILE-DAMAGED`"). With every member present this equals spike 9's early length check (payload end + Σ (512 + size + pad₅₁₂(size)) + 1024; measured 31–75 ms instead of 6.3–10.7 s), and it also holds when whole groups are absent (one payload serves the full and the per-system files, §2.4). The first failing check in file order decides the verdict (§4.7) | spike 9 DD2 (judgement: the walk generalises the measured check to absent groups); L1-9 | R1 |
| Then the data pass | one sequential pass over the members (§4.5); each header is read again and must equal the walk's, else `UPD-FILE-DAMAGED` (the file changed meanwhile); each member's padding is read after its last byte and must be zero, else `UPD-FILE-DAMAGED`, a refusal from the data pass on, which removes `.incoming-<v>/` and `<v>/` (§4.5; T6.0 fix 4, _Was:_ where padding is checked unstated) | spike 9 DD1; L1-9 | R1 |

### 4.4 The member-name rule (table A.3; F-18)

_The rows "Characters" to "Uniqueness" are as built in P4 (T4.2, `updates/member-name.ts`:
`isMemberName`, `foldMemberName`, `hasFoldedDuplicate`; CF-45): the payload check applies them to every
`files[]` name (§2.4: a name that breaks the rule there is `UPD-TOO-NEW`), and P5's writer and P6's
staging import the module, never copy it. The header half of "A name that breaks the rule" and "Names
release 1 looks for" are as built in P6 (PR-6a: the reader, `updates/bundle.ts`, T6.1), and so are the
root globs' case rule and star (`rootArtifactOf` in `updates/drive-release.ts`: T6.2 `6807e392`, T6.9
`0307d768`), which the import's version rule reads through `rootApps` (§2.5); their use for the
older-than-drive notice and the confirmation is P7's (§5.7)._

| Value | Exact value | Source | Frozen since |
|---|---|---|---|
| Characters | ASCII `[A-Za-z0-9._-]` only (no space, no `+`: GitHub renames asset names with other characters, and every member must be fetchable under its own name; the root name of a member whose root name differs travels in `install_as`, §2.4) | F-18 | R1 |
| Length | 1 to 99 bytes (the ustar name field with its NUL) | F-18 | R1 |
| First and last character | the first is `[A-Za-z0-9]` (a leading `-` reads as an option to the scripts' commands, a leading `.` is a hidden file on macOS and Linux and the staging folder's own dot names start so; spike 9 DD8, decided here); the last is not `.` | F-18; spike 9 DD8 | R1 |
| Reserved names | refused, compared case-folded: the Windows device names `con`, `prn`, `aux`, `nul`, `com0`–`com9`, `lpt0`–`lpt9`, alone or before a `.` (`nul.txt`); `hilbertraum-release.dsse.json` anywhere but member 0. The staging folder's own files can never meet a member, because members live one level down in `files/` (§4.2; T1.11 S9-2, decided here instead of reserving `staged.*`): a member named `staged.json` is legal and is staged as `files/staged.json`. A later version that adds a marker puts it beside `files/`, never inside it | F-18; T1.11 S9-2 | R1 |
| Uniqueness | no two names equal after folding `A`–`Z` to `a`–`z` (ASCII only, never a locale), so NTFS, exFAT and APFS hold them all | F-18 | R1 |
| Names release 1 looks for | `apply.cmd` and `apply.sh`, byte-exact (§5.2): the one for this computer's system must be listed **and present in the file** (found by the header walk; a script in an absent group does not count), checked right after the walk, before the free-space formula; else `UPD-NO-HELPER` (W-5) | W-5; L1-7 | R1 |
| A name that breaks the rule | in the signed payload → `UPD-TOO-NEW` (a later writer's file release 1 cannot take); in a header but not in the payload → `UPD-FILE-DAMAGED` | F-18 | R1 |
| One rule, no list | no enumeration of systems or artifact patterns: a later file that adds a system or renames an artifact stages whole (W-2) | F-18 | R1 |
| The root globs release 1 reads | its own system's start-file globs (`HilbertRaum-*-portable.exe`; `*.app` and `HilbertRaum-*-mac-arm64.app.zip`; `HilbertRaum-*.AppImage`), for the older-than-drive notice and the confirmation (§5.7). An artifact **carries version `V`** when its name is exactly `HilbertRaum-V-portable.exe`, `HilbertRaum-V-mac-arm64.app.zip` or `HilbertRaum-V.AppImage` (never by prefix or substring: `HilbertRaum-1.4.0-rc.1-portable.exe` does not carry `1.4.0`); a root `*.app` carries no known version. **Case** (T6.2, CF-33): each system's own start file decides, so the app counts what that start file would start. The Windows start file's `for` glob matches without regard to case on the file systems a Kit uses, so a `win32` name is compared after an ASCII case fold of the glob's fixed parts (`hilbertraum-1.4.0-PORTABLE.EXE` is a `win32` artifact carrying `1.4.0`; the version segment is taken as written and carries a version only when it is one as written); the macOS and Linux start files are bash globs, which match case-exactly, so a `darwin` or `linux` name, and a folder's `.app` suffix, are compared byte for byte (`HilbertRaum-1.4.0.appimage` is no artifact). **The star** matches any characters, line ends included (U+000A, U+000D, U+2028, U+2029), as cmd's and bash's `*` do (T6.9 lens 1 m-2). **Where the app and a start file still differ, on purpose** (T6.9 lens 1 m-1, m-3): a hidden Windows file inside the glob counts as a `win32` artifact although the Windows start file's `for` skips hidden files (the count errs high, a second Windows app and never a missing one; an `lstat` gives no attribute); a link at a root-app name is no artifact (§8.5's reading), although the macOS and Linux start files follow one. _Was:_ the case rule unstated (the code compared every name byte for byte) | F-18; L1-17, L2-12 | R1 |
| Later writers: a second architecture | a later Kit that carries a second architecture of one system gives it a root name outside release 1's three globs (release 1 would count it as a second app, rule 3) or makes it share that system's confirmation | L1-29 | R1 (the duty) |

### 4.5 Staging (table A.4; F-5, W-5)

| Value | Exact value | Source | Frozen since |
|---|---|---|---|
| Order of an import | a run already going, or the start step's asynchronous part still going when the channels' 10 s wait ends ("The start step") → `busy` (no code, no line; a `confirmToken` in that call is not looked at and stays as it was; §3.5) → for a call with an own `confirmToken`: not live → `expired`; live → spent now, whatever this run then answers → (0) **P7's place**: in a start that answers `UPD-OLDER-THAN-DRIVE` (§5.7, "The start step" (0)), that code, writing no line (PR-6a has no such check) → **an empty key set → `UPD-NOT-AVAILABLE`, first of every refusal an import logs** (T6.0, D-3, CF-22: before the not-a-drive refusal and before the file dialog; only a build whose key set is empty or does not read meets it, never a Kit) → the refusals before the file is read (§3.6), in this order: not a prepared drive → `UPD-NOT-A-DRIVE`; the policy, read from disk once for this run (`managed` → `UPD-POLICY-MANAGED`, `invalid` → `UPD-POLICY-INVALID`; the same read's `maxVersion` is the payload check's cap below); `updates/`: missing → made with one plain `mkdir` (one that fails `EEXIST` runs the listing again, once, and when that again finds no entry → `UPD-CANT-WRITE-DRIVE`, T6.0 fix 3, P-8; `ENOSPC` → `UPD-DRIVE-FULL`, its parameters null; any other failure counts as the probe failing → `UPD-DRIVE-READ-ONLY`, with `err` and `syscall`); an entry there that exists and is not a real folder, or a test that proves nothing (the listing's failures included) → `UPD-CANT-WRITE-DRIVE`; the same for an existing `updates/staging/` (the row "Links under `updates/`", whose listing rule finds both names); `updates/applying/` present → `UPD-IN-PROGRESS` (present: an `lstat` that does not answer `ENOENT`, so any entry at the name, a plain file included; T6.0 fix 4, _Was:_ "present" unstated); the writability probe → its answers in table A.1 (`UPD-CANT-WRITE-DRIVE` for a name still occupied, `UPD-DRIVE-FULL` for `ENOSPC`, else `UPD-DRIVE-READ-ONLY`), and the 64 MiB margin → `UPD-DRIVE-FULL` (§5.4: free bytes of at least 67,108,864 pass, exactly that number included; below it the answer carries `requiredBytes` 67,108,864 and `freeBytes` the free bytes; T6.0 fix 4, _Was:_ "and the 64 MiB margin → `UPD-DRIVE-FULL` (§5.4)"); all of them before the file dialog opens, so a refused import never asks for a file, and a confirming call (§3.5) runs them again → the dialog (closed: `closed`, nothing read) → the file's open (the row "The update file's open") → the `HRUPDATE` prefix → member 0 and its verification (§2.3, in its table's order, the `payloadType` last; the empty key set was refused first) → the payload, the first failing check deciding, in this order: `format` major → `product` → `kind` → `channel` → `version` well-formed → `min_upgrade_from` → the version rule (§2.5) → `updates.max_version` (the policy's cap, an argument of the payload check, Δ-75 row 16) → `requires` (the `linux` value's form on every system, then the `win32` and `darwin` values' forms, then this system's floor) → `issued` (it never refuses: the warning for more than 24 hours ahead and the confirmation for more than 365 days old come with an accepted payload only, §2.4, §2.10) → `files[]` (the order written by the T1.12 review, R-5, confirmed by T4.0 with one change: `product` before `kind`, since a file of another product is no HilbertRaum file and G-30's "for a newer HilbertRaum" must not answer it (every HilbertRaum payload, of whatever `kind`, keeps `format` 1, unless release 1 must refuse it as too new, and `product` `hilbertraum`, §2.4 "Later writers: the fixed values"); _Was:_ "`format` major → `kind` → `product` → …", "`requires` (the `linux` value's form on every system, then this system's floor)" and "P4 confirms or corrects it before F-2 freezes") → the header walk (§4.3) → this system's apply script present (§4.4) → on Windows the path check (below) → `updates/staging/<v>/` and `updates/staging/.incoming-<v>/`, where they exist, real folders (else `UPD-CANT-WRITE-DRIVE`, the links row) → the free-space formula (below) → the old-file confirmation when the accepted payload is old (§3.5: the run stops, removes nothing and asks; a confirming call goes on) → the data pass (which makes `updates/staging/` when it is missing, never earlier; T6.0 fix 5, m-4, _Was:_ "→ the data pass", when `updates/staging/` is made unstated) → the commit. **A refusal before the data pass removes nothing** (a good update of the same version staged earlier stays), and neither does the stop for the confirmation. _Was (T6.0):_ "the refusals before the file is read (§3.6: not a prepared drive, the policy, `updates/applying/` present → `UPD-IN-PROGRESS`, the writability probe and the 64 MiB margin of §5.4) → the `HRUPDATE` prefix → member 0 and its verification (§2.3, in its table's order: an empty key set first, the `payloadType` last; P6 may refuse an empty key set before the file is opened, §2.3)", with no link check, no dialog and no confirmation step. _Was (T6.0 fix 1, L1-M-1, L1-M-3, L2-M-6):_ "a run already going → `busy` (no code, no line; §3.5) → **an empty key set → `UPD-NOT-AVAILABLE`, first of every refusal**", with no token clause and no place for P7's answer, and "`updates/` (made with one plain `mkdir` when it is missing) or an existing `updates/staging/` not a real folder → `UPD-CANT-WRITE-DRIVE`". _Was (T6.0 fix 2, N-2, N-3, N-5):_ "a run already going → `busy`", "a `mkdir` that fails counts as the probe failing → `UPD-DRIVE-READ-ONLY` (with `err` and `syscall`)", "or a stat that proves nothing" and "the writability probe → `UPD-DRIVE-READ-ONLY`, or `UPD-CANT-WRITE-DRIVE` for a name it finds still occupied (table A.1)". _Was (T6.0 fix 3, P-8):_ "one that fails `EEXIST` runs the listing again, once", with no answer when that listing again finds no entry | W-5, §3.6; L1-7, L1-8; D-3, D-5 (Δ-80 rows 3, 5) | R1 |
| The update file's open | the picked path is opened once, asynchronously (`fs.promises.open`, so a share that has gone away cannot hold the main process for the system's time-out), read-only (`O_RDONLY`, and `O_NONBLOCK` on macOS and Linux, so a named pipe at the name cannot hold it either), and read only through that `FileHandle` (T6.0 fix 1, L2-m-5; _Was:_ "the picked path is opened once, read-only", without saying how); it must be a regular file on its descriptor (`fstat`), else `UPD-NOT-AN-UPDATE` (a pipe or a device is no update file); a failed open or `fstat` → `UPD-CANT-READ-FILE`. The file's length for §4.3's end checks is the descriptor's size at the open (a download still growing is cut there: `UPD-DOWNLOAD-INCOMPLETE`); a read that ends inside that length (the file shrank after the open) → `UPD-FILE-DAMAGED`, in the reader's checks and in the data pass alike (the file changed meanwhile; no error was thrown, so not `UPD-CANT-READ-FILE`; T6.1 reading 1). The path may be on another drive or a share and under a non-ASCII name (Cyrillic, `&`, `%`); it is never logged, shown or sent to the renderer. Not measured: an update file that a cloud provider's placeholder or a lease holds (its open on macOS or Linux, where `O_NONBLOCK` keeps a named pipe from holding the open, not every regular file; its reads on any system). Such a call waits off the main process; the run stays in its state (`checking`, or `copying` in the data pass), a cancel answered `stopping` takes effect once the call returns, and until then every other import and a discard answer `busy` (T6.1 review; T6.Da review m-8) | brief core; L1-5; §4.3 | R1 |
| The verification's cost | `verifyEnvelope` runs synchronously on the main process's thread, once per run, with no worker (CF-47, decided by T6.0). What is bounded is the work: release 1 embeds three keys (K2), so a file at the caps does at most 64 signature entries × 3 keys = 192 Ed25519 verifications, each over the PAE of a payload below 3,145,728 bytes (an envelope of at most 4 MiB). How long that takes is a measurement: 916–945 ms on the reference computer (§10.6's box; T4.4c, the packaged app, BoringSSL) for a hostile file whose 64 signatures verify under no key, 14–23 ms for a genuine one; a slower computer takes several times that. It is reached only through an import the user started, or its one confirming call (§3.5), on a file the user picked, after the cheap checks before it; the run's state is `checking` before member 0 is read, the renderer keeps painting (it is its own process), and `updates:status` and `updates:cancel` answer when the verification ends. A worker was not chosen: it would be a second bundle under `out/main` that must receive the keys as data and never carry the key marker (§2.7), a further failure class kept for ever, and a copy of up to 4 MiB, against one second on a file that is refused anyway. Measured through the real import in the packaged app (T6.2p, three keys none of which signed, on NTFS, 2026-11-27): a file at the caps holds the thread 866–897 ms (`verifyEnvelope` alone 863–867 ms; T4.4c 916–945 ms) and is refused `UPD-UNKNOWN-SIGNER`; an `updates:status` and an `updates:cancel` asked as member 0's read ended answered 864–893 ms later; `checkPayload` takes 7.6–11.9 ms on the genuine payload of a 4,096-member file (965 KB) and 0.1–0.2 ms on a realistic one (16 members). The limit is recorded in §11.3 and in `known-limitations.md` ("App updates: the import and staging") (_Was:_ "T6.2p measures the verification and `checkPayload` through the real import in the packaged app; the limit is recorded in §11.3 and in `known-limitations.md` (T6.Da)"). _Was (T6.0 fix 1, L1-m-13, L2-M-3):_ "so a hostile file at the caps (64 signature entries that verify under no key, a ~3 MiB payload) holds that thread for about 1 s (T4.4c, the packaged app, BoringSSL: 916–945 ms) … It is reached only through an import the user started, on a file the user picked" | CF-47; T4.4c; Δ-80 row 10 | R1 (the bound: the work) |
| Links under `updates/` | release 1 never follows a link under `updates/`: a damage limit, not a boundary (whoever can plant a link can already write the drive; #1047 is the same family). The tests below narrow the window and do not close it: a name replaced by a link while a run goes, between its test and the call that follows the test, is not caught (T6.2 fix round 1; the commit tests `<v>/` again before its first write, T6.2 review lens A M-2). **Which entry a name is**: release 1 finds `updates` under the root, `staging` under `updates/`, and `<v>` and `.incoming-<v>` under `updates/staging/`, by listing the parent folder: the entry spelled exactly as asked when there is one, else the one entry whose name equals the asked name after the fold of "Folder names" (`A`–`Z` to `a`–`z`), and that entry only when an `lstat` of the asked name finds it. So on a file system that folds case (NTFS, exFAT, and APFS as macOS formats it by default) a case variant such as `Updates/` or `1.0.0-RC1/` is that folder; on one that does not (ext4 and Linux's other usual file systems) the `lstat` answers `ENOENT`, the variant is another folder that release 1 never touches, and `updates/` is made beside it. Every test below runs on the entry under the name the listing gave, and a name that differs from the asked one only by the fold is the same folder, never a link. A listing (`readdir`) that fails other than with `ENOENT`, and an `lstat` of the asked name that succeeds while the listing holds no exact and no fold-equal entry (a race, or a file system that matches names by another rule), count as a test that proves nothing (`unknown`): the import answers `UPD-CANT-WRITE-DRIVE`, the sweep leaves the entry (T6.0 fix 2, N-5). (On macOS the import so works under a case-variant `Updates/`, while P3's `update.log` writer skips its lines there, §5.3's residual.) **A real folder** at a name: `lstat` reports a folder, not a symbolic link (which covers a Windows junction whose target is a `\??\` path), and `folderContainment` (`workspace-vault.ts`, the test `update.log` applies to `updates/`, §5.3 "Where") finds it where its path says, through `realpathSync.native`, which resolves every reparse point, so a junction that `lstat` reads as a folder (one to a volume GUID or a device path) is found too; a plain file or anything else at the name is no real folder either, and a stat that proves nothing (`unknown`) is not a real folder. A mount point under `updates/` is not seen: a bind mount, a FUSE mount or a disk image attached there reads as a plain folder, and some of these need no root (T6.9 security L-2; _Was:_ "A Linux bind mount (it needs root) is not seen"). **Every read** under `updates/` checks first that `updates/` is a real folder; when it is not, nothing under it is read or written: no sweep, no `update.log` line (§5.3), `status` as §3.5 says, and an import refused. **The import**: for a missing `updates/` its one plain `mkdir` that fails `EEXIST` (something appeared between the listing and the `mkdir`) runs the listing again, once, as `update-log.ts`'s `updatesFolder` looks again, and a second listing that again finds no entry counts as `unknown` (`UPD-CANT-WRITE-DRIVE`, as the race above; T6.0 fix 3, P-8, _Was:_ the second listing's empty answer unstated); one that fails `ENOSPC` answers `UPD-DRIVE-FULL` (its parameters null), and any other failure counts as the probe failing (`UPD-DRIVE-READ-ONLY`, table A.1; T6.0 fix 2, N-3, _Was (T6.0 fix 1):_ "a missing `updates/` that its one plain `mkdir` cannot make counts as the probe failing"); `UPD-CANT-WRITE-DRIVE` answers only an entry that exists at the name and is not a real folder, or a stat that proves nothing (on `updates/` that is `link=updates`), and it comes before anything is written there: for `updates/` or an existing `updates/staging/` before the probe, which would write through it, and for an existing `updates/staging/<v>/` or `.incoming-<v>/` before the free-space formula (whose count never enters a link inside them either). Every folder it makes (`updates/staging/`, `.incoming-<v>/`, `<v>/`, `<v>/files/`) is made with one plain `mkdir`, which fails on any entry at the name, and checked the same way before anything is written into it; all of them are made by the data pass, never earlier, so a refusal before the data pass creates nothing under `updates/` but the probe's own name, which the probe deletes again unless another program holds it (table A.1's row), and `updates/` itself only when it was missing (§5.4) (T6.0 fix 5, m-4; _Was:_ when they are made unstated; PR-6a exit, T6.Da review m-4, _Was:_ "which the probe deletes again"). **The sweep and the commit** never list, read or remove through a link: an entry of `updates/staging/` that is a link (a symbolic link, a junction, or a folder `folderContainment` finds elsewhere) is left as it is (`staging-swept reason=link`); an entry whose test proves nothing (`unknown`) is left too and counted under no reason (so a commit that leaves such an entry may leave a second valid staged update beside the one it committed: this process names the one it committed, and the next start's sweep names the higher of the two in F-4's order, §3.5's `staged`; a limit, T6.2 re-check of fix round 1); when `updates/staging/` itself is not a real folder (a link, a plain file or anything else), nothing is swept (`reason=link`, `n=1`: there the reason means "left as it is, no real folder"). Release 1 never removes `updates/` or `updates/staging/` that is not a real folder: such an entry ends imports on that drive until someone removes it by hand (§11.3); a plain file at the name of `<v>` or `.incoming-<v>` is removed by the next start's sweep (`not-a-folder`). **Every removal** of a folder release 1 made under `updates/staging/` (`<w>/`, `.incoming-<w>/`) removes its `staged.json` first, when there is one (so a cut removal never leaves a valid one), then walks it by `lstat` at every level (`files/` and any other folder inside): a sub-folder is entered only when `folderContainment` finds it where its path says; a link or a junction met inside, also one found only by `folderContainment`, is removed by its own name (`unlink`, or `rmdir` of the junction) and never entered; a file is unlinked. The data pass, the commit and `updates:discardStaged` retry on Windows with `removeRetry`'s budget (`services/fs-retry.ts`); the start step's removals take no retry (a held entry stays for the next start, "The start step"). **A file** release 1 writes there is never opened through a link: a member `wx` in a folder it has just made; the markers' `.tmp` names by `openWriteTemp`'s rule (whatever is at the name removed by its name, then `wx`); the probe by table A.1's row (a folder at its name removed by one `rmdir`); `staged.json` is read as §4.6 says and `last-result.txt` as `update.log` is (the `cleared` row). _Was (T6.0 fix 1, L1-M-2, L1-M-3, L2-m-1, L2-m-2, L2-m-6, L2-M-2, L2-M-4):_ the tests ran on the asked name with no listing; a missing `updates/` that could not be made answered "`UPD-CANT-WRITE-DRIVE` … when `updates/` … is not a real folder"; `unknown` in the sweep, a plain file at `updates/staging`, the walk below the first level and the sweep's retries were not stated; and "the markers' `.tmp` names and the probe by `openWriteTemp`'s rule" | D-5 (Δ-80 row 5); #1047; `update-log.ts`'s `updatesFolder`; T2.7's `openWriteTemp` | R1 |
| Path length (Windows) | before the data pass: the length of `<root>updates\staging\<v>\files\` (the root with its trailing `\`) plus the longest listed member name is at most 259 characters (`MAX_PATH` 260 with its NUL; the cmd twin moves from there, and cmd is bound by `MAX_PATH`); else `UPD-PATH-TOO-LONG`. "Listed" means the members present, those the header walk found before this check: a member of a group the file does not carry is never written to `files\` and never moved by the cmd twin, so its name sets no path (T6.0 fix 5, m-3; _Was:_ "the longest listed member name", the members counted unstated). Argued from the path forms, not measured; a P7 row measures the real limit | L2-18 | R1 |
| Free space | before the data pass, with `c` = the drive's cluster size from `fs.statfs` `bsize` (1 MiB when it reports 0) and `w` = the write size, and free bytes = `bavail × bsize` (when `statfs` reports a `bsize` of 0, `c` is 1 MiB and free bytes are `bavail × c`; the same for §5.4's 64 MiB margin; T6.0 fix 4, _Was:_ free bytes with a `bsize` of 0 unstated), counting the bytes that `updates/staging/<v>/` and `updates/staging/.incoming-<v>/` hold now as free (the data pass removes them first; the count walks the two folders as a removal walks them, the links row: by `lstat`, a link, a junction or a folder `folderContainment` finds elsewhere counts 0 bytes and is never entered, and only regular files count, by their `lstat` size; T6.0 fix 1, L2-M-1, _Was:_ the count had no walk rule): free bytes ≥ Σ over the members present of ⌈size ÷ `c`⌉ × `c` + `c` (the staging folders' own entries) + max(64 MiB, 64 × `w`); else `UPD-DRIVE-FULL`, with `requiredBytes` the right side and `freeBytes` the free bytes counted. The members present are the `files[]` members the walk found; member 0 (kept as `hilbertraum-release.dsse.json`) and the markers are not in the sum: at most 8,712,192 bytes together (4,194,304 + `staged.json`'s cap 4,063,232 + `staged.txt`'s 454,656), they fit in the last term's room beside the measured run-ahead (T6.0 fix 4; _Was:_ "Σ over the members present", member 0 and the markers unstated). The last term covers exFAT's allocation ahead of the data in an open file, about 32 × the write size (≤ 33.7 MB measured at 1 MiB writes), with 2× room; at P6's 1 MiB writes it is 64 MiB (67,108,864 bytes). Spike 9's flat 1 MiB per file is replaced by the real cluster size (T1.11 S9-3); P11a's legs add a peak-free-bytes row on macOS and Linux exFAT and on the Kit SSD. The update file itself is already on its volume when the check runs. When `statfs` fails, the check passes and `ENOSPC` is the typed answer. Another version's `updates/staging/<w>/` stays until the commit, so the drive needs room for both | spike 9 DD5; T1.11 S9-3; L1-8, L1-23, L2-23 | R1 |
| Reads (P6's constant) | an implementation constant, not a format value: any read size reads any update file (T1.11 S9-4). Release 1 reads 1 MiB (1,048,576 bytes) at a time into one reused buffer (`FileHandle.read` into a single `Buffer.allocUnsafe(1048576)`), hashing (SHA-256) and writing each slice before the next read; the re-hash before the hand-off (W-6) reads the same way. Spike 9, in the packaged app's main process: a read stream stalls the event loop by 66–155 ms and adds 73–89 MB; one reused buffer stays ≤ 43 ms and +6.4–9.8 MB at the same speed; 64 KiB reads are 1.5–2.4× slower on sticks; 4 MiB gain nothing and quadruple exFAT's run-ahead. Plain Node shows no stall, so P6's performance row runs in the packaged app. **P6's performance row** (T6.2p, 2026-11-27, on §10.6's box: the import as built at `5e414418` and at `0f909530`, which differ only in what `status` reads while a run goes, in a packaged probe app, Electron 43.8.10 with its Node 24.22.1 and BoringSSL, one import per launch): a 450.7 MB update file of 16 members (one of 115 MB, the size of the app's exe) imports in 1.5–1.9 s on NTFS, 7.2–11.6 s on exFAT USB 3 and 15.1–15.6 s on exFAT USB 2, and a 2 GiB file in 40.5 s on USB 3; the longest main-process stall is the reader's own, ≤ 25.9 ms by the event-loop delay monitor (≤ 17.7 ms by a 1 ms interval), whatever the size, once `status` reads nothing during a run; RSS grows by 5.8–8.8 MB (`external` +1.1 MB), +5.9 MB for the 2 GiB file; while a run goes `updates:status` reads nothing of the drive and answers in ≤ 0.1 ms (§3.5; before that rule one such read held the main process 97.5 ms on USB 2); that file cut short at 64 % of its length (inside a member's header) is refused `UPD-DOWNLOAD-INCOMPLETE` by the header walk in 21.6–49.5 ms, nothing written. The stalls and the memory stay inside spike 9's numbers for the files of this row (16 and 14 members), and so does the time but for one USB 3 run of 11.6 s against spike 9's 8.5–10.0 s (the stick's own spread); a 4,096-member file leaves them in its time, its stall (≤ 48.5 ms) and its memory (+24.4–24.7 MB) (§4.3 "Member count"), and the longest flat stretch of progress is longer (the "Progress" row) | spike 9 DD1; T1.11 S9-4; T6.2p | P6 (constant) |
| Where a member is written | `updates/staging/.incoming-<v>/<member name>` (opened `wx`), every byte hashed as it is written, fsynced and closed; on a hash match it is moved (same name) into `updates/staging/<v>/files/`; on a mismatch it is deleted and the import refused (`UPD-FILE-DAMAGED`). Nothing is ever renamed to an `.exe` name (S-P1-14: such a rename costs 240–391 ms on a stick with Norton on; the move costs 4.4–39.4 ms), and no temporary name can collide with a member name (a `.part` suffix did: `apply.cmd.part` is a legal name) | spike 9 DD4 (decided here) | R1 |
| Staged names | every member keeps its member name in staging; the release tooling gives each root artifact a member name equal to its root name (`HilbertRaum-<v>-portable.exe`), so the apply's move from staging to the root renames no `.exe` (spike 1 DD6); a member whose root name differs (a start file) carries it in `install_as`, which the apply applies (§5.5) | spike 1 DD6, spike 9 DD4 | R1 (the staged name); Scripts (the move) |
| Moves | every move in staging uses the rename retry of `services/fs-retry.ts` (`renameWithRetry`: `EBUSY`, `EPERM`, `EACCES`, its 12 s budget); spike 9: 0 retries in 802 renames, Norton's inspection runs inside `close()`. On Windows the data pass's `mkdir` of a folder takes the same retry for those codes (`EEXIST` still answers at once): exFAT keeps a removed folder's name pending while another program holds it, so a re-import's `mkdir` right after its removal can answer `EPERM` for a moment (T6.9 lens 2 m-1; each attempt stays one plain `mkdir`, the links row) | W-5, spike 9 DD7 | R1 |
| Errors while staging | never a raw error: `ENOSPC` → `UPD-DRIVE-FULL`; `EFBIG` (a FAT32 drive and a member of 4 GiB or more) → `UPD-FILE-TOO-BIG-FOR-DRIVE`; any read error on the update file but a short file (its stick or share went away, `EIO`, `EACCES`) → `UPD-CANT-READ-FILE`; any other write, move or remove error (an unplug, an antivirus denial, a path the system refuses, a move that failed after its retry budget) → `UPD-CANT-WRITE-DRIVE`. Each removes `.incoming-<v>/` and `updates/staging/<v>/` as far as it can | spike 9 DD3; L1-5 | R1 |
| The data pass starts | by removing `updates/staging/<v>/` and `updates/staging/.incoming-<v>/` (a re-import of a staged or failed version replaces it; the free-space formula before it counted their bytes as free) | W-5; L1-8, L2-22 | R1 |
| A refusal or a cancel from the data pass on | a refusal, or the user's cancel (`updates:cancel`), removes `updates/staging/.incoming-<v>/` and `updates/staging/<v>/`, moved members included (spike 9: 4–49 ms, 0 files left in 414 refusals). T6.2p, the import as built in the packaged app: a cancel 200 MB into a 450 MB file's data pass answers `stopping` in ≤ 0.2 ms and the run answers `cancelled` 48–73 ms later, `updates/staging/` empty at the answer, the moved exe-sized member included (four runs on exFAT USB 3 and USB 2; the time adds the slice in flight to the removal) | W-5, F-14; L1-8; T6.2p | R1 |
| The commit | in this order, so that a kill at any point leaves no staged update or exactly one that nothing marks (L2-7): every present member in `updates/staging/<v>/files/` → remove every other `updates/staging/<w>/` and `.incoming-<w>/` (at most one staged update, F-5 GAP-8; they are re-importable) → append the `cleared` line of §5.7 when `last-result.txt` marks `<v>` → write `hilbertraum-release.dsse.json`, then `staged.txt`, then, last, `staged.json` into `updates/staging/<v>/` (each to a `.tmp` name, fsynced, renamed; on macOS and Linux the folder fsynced after, opened with `O_DIRECTORY`, `O_NOFOLLOW` and `O_NONBLOCK`; `<v>/` is tested again as a real folder before the first of these writes, else `UPD-CANT-WRITE-DRIVE` `link=version` (T6.2 review lens A M-2, _Was:_ the open's flags and the second test unstated)) → remove `updates/staging/.incoming-<v>/`. **A kill, not a power cut:** this order holds for a kill of the app at any point. A power cut or a pulled drive before the system has written its cache is not covered: on Windows no folder can be fsynced, so the renames' folder entries are durable only once the system writes them (a drive pulled right after `staged` can come back without `staged.json`, which the next sweep removes as `no-marker`, with no notice); and no removal makes its unlink of `staged.json` durable before the members go, so after a power cut a discarded or replaced update can stand again (whole, as staged; or with members missing, as `member-missing`). Every such direction is safe: nothing is taken as staged that this release did not verify when it was imported, and the hand-off hashes every file again (§5.4). The folder fsync on exFAT and FAT under macOS and Linux is first run on real media in P11a's packaged legs (CF-61) (T6.9 lens 2 m-2, m-3). On macOS and Linux a folder open or fsync that fails after `staged.json`'s rename refuses the commit as an error while staging (`UPD-CANT-WRITE-DRIVE`, or `UPD-DRIVE-FULL` for `ENOSPC` and `UPD-FILE-TOO-BIG-FOR-DRIVE` for `EFBIG`) although `staged.json` stands; the removal that follows takes `staged.json` first, so the drive and the answer differ only when that removal fails too, and then the next start finds a staged update that this run answered as refused, of bytes it verified (T6.2 review lens A m-2, accepted as a limit) | F-5; L2-7 | R1 |
| The `cleared` line | the commit's step "append the `cleared` line of §5.7 when `last-result.txt` marks `<v>`", by a small reader and appender of table B.2's grammar in a new module, `updates/last-result.ts`, which P7 extends and never copies (CF-53). **Read**: `updates/last-result.txt`, never through a link (`lstat`: absent, or a regular file with one name, else absent for this read; opened read-only, with `O_NOFOLLOW` and `O_NONBLOCK` on macOS and Linux, and checked on its descriptor); its last 65,536 bytes; when the file is longer, everything up to and including the first LF in that window is dropped (as `update-log.ts`'s `keptTail` drops it); G0's rules (§5.1), in this order: a line is the bytes between two LFs (the last one may end without an LF), one CR at its end is removed first, then a line holding a byte outside 0x20–0x7E and TAB, or over 1,024 bytes, is ignored; spaces and TABs trimmed; empty lines skipped; fields split at runs of spaces and TABs (T6.0b: a golden whose last line ends CR LF); a valid line is §5.3's (at least three fields; `<code>` matches `[a-z][a-z0-9-]{0,31}`; `<version>` SemVer 2.0.0, `parseSemver`, of at most 64 bytes; `<token>` 1 to 64 bytes); the last valid line wins; a read that fails means no mark (G0: absent for that read). **Marks `<v>`**: that line's version equals `<v>` byte for byte and its code is neither `applied` nor `cleared` (a `helper-blocked` line of another computer included; its `cleared` also ends the failed-hand-off count, §5.4 (d)). **Append**: `cleared <v> <token>`, the token 16 lower-case hex characters from `crypto.randomBytes(8)`, drawn again while it equals the last valid line's token or the third field of `updates/last-result.seen`'s line (read by the same rules; absent or damaged: nothing to avoid); one write of LF, the line, LF, to the file opened as `update.log` is (absent or a regular file with one name; append and create, `O_NOFOLLOW` and `O_NONBLOCK` on macOS and Linux; checked on its descriptor), then fsynced. A failed append fails the commit with `UPD-CANT-WRITE-DRIVE` (its cleanup as any write error), so a staged update is never left marked by a failed append. A read that finds no mark appends nothing: when `last-result.txt` is a link or has a second name (read as absent), or a read fails for a moment (a scanner's hold), the commit stages without a `cleared` line, and the update can stay marked until a later re-import (a recorded limit; the start files and the apply read that name by their own means). _Was (T6.0 fix 1, L1-m-1, L1-m-2, L2-m-4):_ "its last 65,536 bytes, the first partial line dropped when the file is longer; G0's rules (§5.1: a line holding a byte outside 0x20–0x7E and TAB, or over 1,024 bytes, is ignored; one CR before the LF removed; …)" and "so a staged update is never left marked" | CF-53; §5.1 G0, §5.3, §5.7; L2-9; Δ-80 row 11 | R1 |
| Folder names | compared after folding `A`–`Z` to `a`–`z`: a version that equals a staged one after folding replaces it (`1.0.0-RC1` and `1.0.0-rc1` are one folder on NTFS, exFAT and APFS). The existing folder is found by listing `updates/staging/`, and every test runs on the name the listing gave (§4.5 "Links under `updates/`"), so the replacement holds on macOS too; on a file system that does not fold case the two are two folders, and the commit removes the other one as any other version's (T6.0 fix 1, L1-M-2; _Was:_ without the listing) | L1-11 | R1 |
| The start step | once per process, when the update service is built (§3.5), on a prepared drive only, and never throwing to its caller: every error is caught, counted and reported in `app.log` by a fixed reason and the error's code (never a path), and the service is then built with `staged` null and no notice. In this order: (0) **P7's place**: when this start answers `UPD-OLDER-THAN-DRIVE` (§5.7, checked before `ensureWorkspaceDirs`; F-19), nothing more of the start step runs (no removal of `applying/`, no sweep, `staged` null), and `updates:importFile` and `updates:discardStaged` are refused with that code, writing no line (PR-6a has no such check; P7 adds the code to the answers' types); then, when `updates/` is a real folder (the links row; else nothing more runs): (1) **P7's place**: a finished or dead `updates/applying/` is removed (§5.4 "A finished or dead `applying/`"; F-6, CF-54); PR-6a has no such step and creates no `applying/`; (2) when `updates/applying/` exists (an `lstat` that does not answer `ENOENT`: any entry at the name, a plain file or a link included, and a failed stat; T6.0 fix 4, _Was:_ "an `lstat` that does not answer `ENOENT`, a failed stat included"), no sweep: so a failed stat other than `ENOENT` skips the sweep, and `staged` is null for the whole process although an update may be staged (`discardStaged` then answers `not-staged`; the next start reads again; T6.0 fix 2, N-9). **The synchronous part** ends there: in `initBackend` it does only the listing of the drive root, the `lstat` of `updates/` (a second one when the listing finds the name only by the fold) and its real-folder test (the links row: an `lstat` walk and two native `realpath` calls), and the `lstat`s of steps (0) and (2) (step (1) is P7's, which bounds it or moves it), and the start step returns (PR-6a exit, code review L-3; _Was:_ "in `initBackend` it does only the `lstat` (and the listing) of `updates/` and the `lstat`s of steps (0) and (2)"). **The asynchronous part** runs once `initBackend` has ended (returned or thrown): (3) the start-up sweep's reads and decisions (next row: its `lstat`s and `staged.json` reads, §4.6); (4) the staged update is noted (the survivor of those decisions, §3.5's `staged`), and the notice set; (5) the removals the sweep decided, with no retry budget (a held entry is left for the next start), then the `staging-swept` lines. **The asynchronous part's reads and removals never hold the main process**: every read and removal in it is an awaited file-system call (`fs.promises`: `readdir`, `lstat`, the native `realpath` of the real-folder test, which so runs as the awaited form of `folderContainment`'s two calls, the `open` and `read` of a `staged.json`, `unlink`, `rmdir`), and its walk yields to the event loop between entries, so IPC (the unlock included) and the 10 s timer keep running; no read or removal of it holds the main process longer than one such call's own work. Its `staging-swept` lines go through `update.log`'s synchronous appender, as every `update.log` line does (a few short calls per line; a trim with one fsync when the file passes its 64 KiB cap) (PR-6a exit, code review L-4; _Was:_ "**The asynchronous part never holds the main process**" and "no step of it holds the main process longer than one such call's own work"). An error that ends the part (caught as above) also sets `sweeping` false and lets the import and the discard take calls, with `staged` null and no notice. **The channels' wait**: one wait for the service, counted from the asynchronous part's start: a call made while the part goes on waits until it ends or until 10 s after its start, whichever comes first, and a call after that never waits. The reason for 10 s: one staged update of 4,096 members (one capped `staged.json` read and 4,096 `lstat`s) is estimated at about 2 s on USB 2, so a genuine drive does not meet the end, while a planted or a cut tree that takes longer does not hold the unlock screen. When the wait ends first: `status` answers with `staged` and `notice` null and `sweeping` true; `importFile` and `discardStaged` answer `busy` (the sweep may still remove a name an import would write); `cancel` answers `idle`. A later answer is current once the sweep's reads have ended (`staged`, `notice`), and the import and the discard take calls again once the removals have ended. **Measured** (T6.2p, 2026-11-27: the start step as built at `0f909530` in the packaged app, `status` polled every 250 ms from the start on, the metadata warm since the import had just written it): the synchronous part takes 2.2–3.2 ms; the case the 10 s rests on, one staged update of 4,096 members (its `staged.json` read and 4,110 `lstat`s), takes 0.58 s on exFAT USB 3 and 0.60 s on USB 2 (estimated: about 2 s); a genuine drive's sweep that removes 400 members (a staged update with one member deleted, `member-missing`, the notice set; or an `.incoming-<v>/` left by a kill) takes 2.4–3.5 s on USB 3 and USB 2, inside the wait, its longest hold ≤ 16.8 ms (a 1 ms interval; ≤ 24.9 ms by the event-loop delay monitor). Past the wait, only on a cap-sized or a hostile drive: an `.incoming-<v>/` of 4,096 members takes 33.6 s on USB 3 (the wait ends at 10.0 s, `importFile` answers `busy`, `status` `sweeping` true), and the hostile tree (2,000 folders, each a 4.0 MB `staged.json`) 41.3 s when its folders survive and 96.0 s when they are removed; each `staged.json`'s parse holds the thread ≤ 50 ms and the walk yields between them, so they never add up to one hold; the reads' memory peaks at +163–210 MB, then falls back (§11.3). No genuine case came near a 2 s hold and every one ended inside the wait, so the 10 s stands (the orchestrator's rulings on T6.2p's parts 2 and 3: a genuine drive holds up to 400 members, §4.3's "a few hundred"; _Was:_ "T6.2p times the synchronous part and the asynchronous one at a start on USB 2 (one staged update of 4,096 members; and an `.incoming-<v>/` of 4,096 members to remove), and measures the longest main-process stall during the sweep of the hostile tree (…); a genuine case above 2 s reopens the 10 s before the reviews close"). _Was (T6.0 fix 3, P-1, P-2, P-3, P-5):_ "in `initBackend` it does only the `lstat` (and the listing) of `updates/` and steps (0) to (2)", "every `updates:*` channel waits for the asynchronous part before its first answer, at most 10 s", with nothing said of how the part runs or of an error that ends it, and T6.2p timing the two parts only. _Was (T6.0 fix 2, N-2, N-9):_ "(3) otherwise the start-up sweep's decisions (next row): its `lstat`s and `staged.json` reads (§4.6), synchronous in `initBackend`; (4) the staged update is noted … **The removals** the sweep decided run after `initBackend` has ended …; every `updates:*` channel waits for them to end before its first answer … T6.2p measures the step's time at a start on USB 2 (an `.incoming-<v>/` of 4,096 members)". _Was (T6.0 fix 1, L1-M-1, L2-M-2, L1-m-5, L1-m-14):_ "`config/kit-support.txt` is read once (`readKitSupport`, for §3.5's `supportEnd`); then, when `updates/` is a real folder … (3) otherwise the start-up sweep (next row); (4) the staged update is noted (the sweep's survivor, §3.5's `staged`). Then the channels answer", with no place for the older-than-drive answer, no throw rule and no split of the removals | CF-54; §5.4, §5.7; F-5; Δ-80 row 11; T6.2p | R1 |
| The start-up sweep | at every drive-aware start, in the start step's asynchronous part (the import gate waits for it by the channels' wait; the offers come from `status`, whose `staged` is null until the sweep's reads end; T6.0 fix 3, P-7, _Was:_ "in the start step (before the offers and the import gate)"), and **never while `updates/applying/` exists** (the apply moves members out of staging). Each entry of `updates/staging/`, by `lstat`: a link (a symbolic link, a junction, or a folder found elsewhere: the links row) → left as it is (`link`); neither a folder nor a link (a stray file, such as a `.DS_Store` or `._*` that macOS writes) → unlinked by its name (`not-a-folder`); a folder whose name starts `.incoming-` → removed (`incoming`: a member written but not yet verified, an `.exe` included, T1.11 S9-7); a `<w>/` without `staged.json` → removed (`no-marker`: an import cut by a kill or an unplug); one whose `staged.json` is not valid (§4.6: its read and its checks) → removed (`invalid-marker`); one with a valid `staged.json` of which a listed file under `files/` is missing, of another size, or not a regular file by `lstat` (a `files/` that is not a real folder counts as every member missing) → removed (`member-missing`: an antivirus removal; §3.5 shows `UPD-FILE-DAMAGED-ON-DRIVE` once); a stat or a read that fails other than with `ENOENT`, and a real-folder test that proves nothing (`unknown`), leave the entry as it is for this start, counted under no reason and unlogged (G0, L2-11); an `ENOENT` that would decide a removal (`no-marker`, `member-missing`) is confirmed by one more real-folder test of `<w>/` (its `lstat` and the links row's test), and when that fails, proves nothing or finds no real folder (a link) the entry counts as `unknown` too, so a drive that has dropped out and is still away at that test loses no staged update; one that answers again by that test is not caught (T6.9 lens 2 m-6, T6.2 review lens A m-4, T6.9 fix round 1 Q1, Q2; _Was:_ an `ENOENT` taken as proof; PR-6a exit, T6.Da review m-5, _Was:_ "one more `lstat` of `<w>/` as a real folder", "still away at that `lstat`" and "within that one call"); and such an entry is never taken as the staged update: a `<w>/` whose `staged.json` cannot be read is no survivor, so with no other valid one `staged` is null for this process (T6.0 fix 4, _Was:_ whether such an entry can be the staged update unstated). `updates/staging/` itself not a real folder: nothing is swept (`reason=link`, `n=1`, the links row). An entry the sweep decided to remove is never the staged update, whether or not its removal succeeds; `n` counts the entries decided; a removal that fails (the start step's removals take no retry) leaves what stays for the next start and is reported in `app.log` by its code and system call, never in `update.log`; the `member-missing` notice shows either way. Each removal follows the links row. One `staging-swept` line per reason that counted an entry, in the order `incoming`, `no-marker`, `invalid-marker`, `member-missing`, `not-a-folder`, `link`. _Was (T6.0 fix 1, L1-M-5, L2-m-1, L2-M-2):_ "one whose `staged.json` is not a regular file or not valid (§4.6)", and nothing said of `unknown`, of a removal that fails or of what `n` counts. _Was (T6.0):_ "remove every `updates/staging/.incoming-*` folder, every `updates/staging/<w>/` without a valid `staged.json` (§4.6; an import cut by a kill or an unplug), and every `<w>/` in which a file its `staged.json` lists is missing or has another size (an antivirus removal; logged `staging-swept reason=member-missing`, and the Updates screen shows `UPD-FILE-DAMAGED-ON-DRIVE` once)", without the links, the stray files or the other reasons | F-5; L2-8, L1-11; D-4, D-5 (Δ-80 rows 4, 5) | R1 |
| Later writers | nothing under `updates/staging/` but a `<w>/` with a valid `staged.json` (§4.6) survives a release-1 start; a later version keeps nothing else there. A staged update release 1 should install after a fallback or "Go back" also keeps A1's duty: its envelope, `staged.txt` and `staged.json` as §4.6 "Later writers" says (§5.4 "Order"; T7.0 fix round 1) | L1-11 | R1 (the duty) |
| "Don't install this update" | removes that version's `updates/staging/<v>/`; never offered, and the channel `updates:discardStaged` refused, while `updates/applying/` exists | F-5, F-14 | R1 |
| The re-hash refusal | the hand-off's re-hash (W-6) removes that version's `updates/staging/<v>/` on a mismatch (`UPD-FILE-DAMAGED-ON-DRIVE`) | F-5, F-6 | R1 |
| Progress | bytes staged / Σ sizes of the members present, shown at most every 250 ms; the re-hash has its own label (UX-10). Spike 9: the longest flat stretch is 0.11–0.66 s (the exe's close, a content scan of ~245 ms on a stick). T6.2p, the import as built in the packaged app: 0.26–0.29 s on exFAT USB 3 and 0.25–0.84 s on USB 2 for the 450 MB file (the exe-sized member's fsync, close and move), and 1.36 s once on USB 2 in a 4,096-member import (a stall of the stick); the 250 ms rule is the polling's, so a flat stretch is no break of it | spike 9 DD6; T6.2p | R1 |
| A staged member's use | the apply moves only the members of the systems the drive carries; it removes `updates/staging/<to>/` whole in J6 (§5.5), the unused members of other systems included (L1-12: one rule, J6's) | W-21; L1-12 | Scripts |
| `update.log` events of the import | `r1-app <os> <event> [<key>=<value>…] t=<…>` (§5.3), the five events registered in `UPDATE_LOG_EVENTS` by one task (T6.2), each key in this order with one of §5.3's token rules or a closed list; a line is at most 226 bytes (`import-refused` with every key at its cap and an 8-byte OS token), so none reaches 256. **`import-refused`**: `code` (closed list, the codes an import answers, from table B.9: `UPD-NOT-AVAILABLE`, `UPD-NOT-A-DRIVE`, `UPD-POLICY-MANAGED`, `UPD-POLICY-INVALID`, `UPD-IN-PROGRESS`, `UPD-DRIVE-READ-ONLY`, `UPD-DRIVE-FULL`, `UPD-TOO-NEW`, `UPD-FILE-DAMAGED`, `UPD-NOT-GENUINE`, `UPD-UNKNOWN-SIGNER`, `UPD-FOR-NEWER-HILBERTRAUM`, `UPD-NOT-AN-UPDATE`, `UPD-WRONG-CHANNEL`, `UPD-NEEDS-IN-BETWEEN`, `UPD-SAME-OR-OLDER`, `UPD-ABOVE-MAX-VERSION`, `UPD-CANT-CHECK-LINUX-FLOOR`, `UPD-OS-TOO-OLD`, `UPD-DOWNLOAD-INCOMPLETE`, `UPD-NO-HELPER`, `UPD-PATH-TOO-LONG`, `UPD-FILE-TOO-BIG-FOR-DRIVE`, `UPD-CANT-READ-FILE`, `UPD-CANT-WRITE-DRIVE`, and `UPD-OLD-FILE` for a run that ends by asking, §3.5; `UPD-NOT-A-DRIVE` stands in the list though no file receives it, since off a prepared drive the appender writes nothing, §5.3); `version` (V, or the sentinel `unknown` for a version of 25 to 64 bytes, which V cannot hold; present when the run knows the update's version, from an accepted payload or from the refusal's own `version` parameter, `UPD-SAME-OR-OLDER` and `UPD-ABOVE-MAX-VERSION`; else left out); `stale_drive_version` (`yes` or `no`: the `staleDriveVersion` of the run's `checkPayload` result, its refused arm's flag or the accepted payload's `flags`, CF-44; present when the run reached `checkPayload`; `yes` only when the version rule ran and found the drive's `app_version` stale, §2.5); `err` (E) and `syscall` (C): the thrown error's code and bare system call, for the codes an I/O error gives (`UPD-DRIVE-READ-ONLY`, `UPD-DRIVE-FULL`, `UPD-FILE-TOO-BIG-FOR-DRIVE`, `UPD-CANT-READ-FILE`, `UPD-CANT-WRITE-DRIVE`); a failed listing is such an error, so a listing of `updates/` that fails `EIO` gives `err=EIO syscall=scandir link=staging` (`scandir` is the system call Node names for `readdir`; T6.0 fix 6, _Was:_ a listing's error unstated), left out when none was thrown or it fails its rule; `link` (closed list `updates`, `staging`, `version`, `incoming`, `probe`: which name blocked the import, with `UPD-CANT-WRITE-DRIVE` only: `updates/`, `updates/staging/`, `updates/staging/<v>/` or `.incoming-<v>/` that is not a real folder, a plain file included, or `probe` for `updates/.write-probe` still occupied, table A.1; `link=updates` reaches the file only when the appender's own test of `updates/` passes, which reads no listing (§5.3 "Where": `lstat` and `folderContainment`): so a refusal because the import's listing of the drive root failed, or found no entry for `updates` (§4.5 "Links under `updates/`", `unknown`), is written, `import-refused code=UPD-CANT-WRITE-DRIVE link=updates` with the listing's `err` and `syscall`, every message shown being logged (§8.2); while `updates/` is not a real folder the appender writes nothing (T6.0 fix 6; _Was (T6.0 fix 1):_ "`link=updates` never reaches a file, since the appender writes nothing while `updates/` is not a real folder, §5.3, so T6.0b holds it as a formatter golden only")). **`import-staged`**: `version` (as above); `stale_drive_version` (the accepted payload's flag); `files` (I: the `files[]` members staged, member 0 not counted; T6.0 fix 4, _Was:_ "`files` (I: the members staged)"); `old_file` (`confirmed` only when this run's payload had `oldFile` set and the call redeemed a token for it, else `no`); `issued_in_future` and `other_floors` (`yes` or `no`: whether `UPD-ISSUED-IN-FUTURE` and `UPD-OTHER-SYSTEM-FLOOR` were shown). **`import-cancelled`**: `version` (as above, when the payload was accepted before the cancel). **`staging-swept`**: `n` (I: the entries of this reason); `reason` (closed list `incoming`, `no-marker`, `invalid-marker`, `member-missing`, `not-a-folder`, `link`); `code` (closed list `UPD-FILE-DAMAGED-ON-DRIVE`, with `member-missing` only). **`staging-discarded`**: `version` (as above, the discarded folder's). A run writes at most one of `import-refused`, `import-staged` and `import-cancelled`, where the log can be written (§5.3): one when it read the file, and one when a check before the dialog refused it, except that such a refusal writes its line only when the last import line this process wrote was not the same code from a check before the dialog (one code remembered: a page that repeats a refused call adds one line, not one per call; only `import-refused`, `import-staged` and `import-cancelled` count as import lines, so a `staging-swept` or `staging-discarded` line between two equal refusals changes nothing; T6.0 fix 2, N-7); `closed`, `busy`, `expired`, a cancel before the file was read (while `checking` before the dialog, or `choosing`; T6.0 fix 2, N-8) and P7's `UPD-OLDER-THAN-DRIVE` write none (§3.5). **What the formatter writes** (`formatRegisteredLine`, §5.3; T6.0 fix 4, _Was:_ unstated for these cases): it takes each key's first value that the key's rule or list admits, drops every other value, and checks each key alone, never one key against another; a line is not written only for an unregistered event or a line over 256 bytes (none here reaches it). So: a `version` that is no SemVer, or over 24 bytes, fails V and is dropped, the line written without it (the caller passes `unknown` for a valid version of 25 to 64 bytes itself; no SemVer or over 64 bytes cannot come from an accepted payload or a valid `staged.json`); a `link` beside a code other than `UPD-CANT-WRITE-DRIVE`, and a `code` beside a `reason` other than `member-missing`, are written as given (the pairing is the service's duty, held by the service's rows, not by the formatter); a `syscall` that fails C is dropped; a count is passed as its decimal text and kept only when it passes I (`[0-9]{1,6}`), so a value that is no string, or text that fails I (a word, a sign, seven digits: a sweep that decided more than 999,999 entries of one reason), is dropped and the line written without it. Data-fed, named in the module's header: the `version` of `staging-discarded`, and of any line about a staged update found at a start, read from a `staged.json` under `updates/staging/` (release 1's or a later version's), which release 1 does not verify again; bounded by V. The `version` of a run's own lines is its verified payload's. _Was (T6.0 fix 1, L1-M-4, L2-M-3, L2-M-4, L2-M-5, L2-m-2, L1-m-9, L1-m-10, L1-m-11):_ "`link` (closed list `updates`, `staging`, `version`, `incoming`: which of `updates/`, `updates/staging/`, `updates/staging/<v>/`, `.incoming-<v>/` was not a real folder …)", "`old_file` (`confirmed` when a confirming call staged it, else `no`)", "A run writes exactly one of `import-refused`, `import-staged` and `import-cancelled` when it read the file or a check before the dialog refused it; `closed`, `busy` and `expired` write none" and "Data-fed …: every `version` here (a verified payload's, or the `staged.json` release 1 wrote from one), bounded by V". _Was (T6.0 fix 2, N-7, N-8):_ "a cancel while `choosing` (no file read)", and which lines count as import lines unstated. _Was (T6.0):_ "`<event>` one of `import-refused` (`code=`), `import-staged` (`version=`), `import-cancelled`, `staging-swept` (`n=`, `reason=`), `staging-discarded` (`version=`)" | L1-20; CF-41, CF-44; D-4 (Δ-80 row 4) | R1 |

### 4.6 `staged.txt` and `staged.json` (table A.5; F-5)

**`staged.txt`** (R1 writes, the apply reads). G0 (§5.1), except its 65,536-byte limit: a reader reads
the whole file (at most 4,096 lines of at most 111 bytes, 454,656 bytes; L1-3). One line per staged
member, in `files[]` order: `<size> <name>`. `<size>` is the member's byte count in decimal, no sign, no
leading zero (`0` for an empty member), 1 to 10 digits; `<name>` is the rest of the line after one space
(a member name, §4.4, so it holds no space; the file is `updates/staging/<v>/files/<name>`). The app
writes LF; cmd reads it with `for /f "usebackq tokens=1,*"` and bash with `read -r size name`, both
accepting CR LF. A line whose first field is not decimal is ignored. The apply checks each member's
size against it before it moves the member, **as text** (cmd `if "%%~zF"=="<size>"`, never `EQU`, which
is 32-bit and reads a leading zero as octal; bash a string comparison; L2-16); it never hashes (C12).
`staged.txt` gives presence and size only: the member names, their systems and their root names are
the two scripts' committed constants, which a test row holds equal to the release tooling's data (§5.5
"Name tables"; T7.0 V-2, _Was:_ "the member names, systems, roles and `install_as` names are constants
the release tooling writes into the two scripts of that version"). Since A1, "Restart and update" also
requires `staged.txt`'s lines to be exactly `<size> <name>` of `staged.json`'s entries, in their order
(§5.4 "Order"), so the apply moves no member the hand-off did not compare and hash.

**`staged.json`** (R1 writes and reads; a later app may read it). UTF-8 JSON without a byte-order mark,
one object: `{"format":1,"version":"<v>","files":[{"name":"<member name>","size":<bytes>,"sha256":"<64
lower-case hex>"},…]}`, the `files` entries in `files[]` order and only for the members present; a
`group` key per entry that had one in the payload. Readers ignore unknown keys. **Valid** is the table
below's "The read" and "Valid" rows (T6.0 fix 1, L1-M-4; _Was:_ "it parses, `format` is the integer 1,
`version` equals its folder's name, and every `files` name keeps §4.4"). A `staged.json` that is not
valid means "not staged": the folder is swept (L1-11). R1 ignores every other name in
`updates/staging/<v>/`.

**`staged.json`'s values** (T6.0 fix 1, 2026-11-27; F-5; L1-M-4, L2-M-2).

| Value | Exact value | Source | Frozen since |
|---|---|---|---|
| The size cap | 4,063,232 bytes (62 × 65,536), the largest file release 1's writer can make, rounded up: the object's fixed bytes (100, with a 64-byte `version`), 4,096 entries of at most 204 bytes without `group` (a 99-byte name, a 10-digit size, the 64-character hash) and the 4,095 commas between them, the 11 bytes of each entry's `,"group":""` frame (45,056), together 884,835 bytes; plus the `group` texts, which take no more bytes than they take in the signed payload (the writer writes each string in its shortest JSON form), which is below 3,145,728 bytes (§2.3, "Writers: the caps and the signer"): at most 4,030,562 bytes in all. Below member 0's 4,194,304 | F-5; §2.3; §4.3 | R1 |
| The read | by `lstat` a regular file with one name of at most the cap, else not valid and never opened; opened read-only, with `O_NOFOLLOW` and `O_NONBLOCK` on macOS and Linux, and checked on its descriptor (a regular file, the same file the `lstat` saw); read to one byte past the cap, and more is not valid; then §2.3's reader (`readJsonObject`: strict UTF-8 without a byte-order mark, one JSON text whose top level is an object, own keys only, the last of a duplicate key). The `lstat`, the open and the reads are awaited calls (`fs.promises`), as the start step's asynchronous part makes every call (§4.5 "The start step"; T6.0 fix 3, P-1, _Was:_ the calls unnamed) | F-5; L2-M-2; §2.3 | R1 |
| Valid | all of: `format` is `=== 1`; `version` is a SemVer 2.0.0 string (`parseSemver`) of at most 64 bytes, equal byte for byte to the folder's name as the listing gave it (§4.5 "Links under `updates/`"); `files` is an array of at least one entry, each an object with a string `name` that keeps §4.4 (`isMemberName`), no two names equal after the fold (`hasFoldedDuplicate`), a `size` that `JSON.parse` gives as a safe integer from 0 to 8,589,934,591, a `sha256` of exactly 64 lower-case hex characters, and a `group` that is absent or a string of at least one character. Unknown keys are ignored at every level. No count bound beyond the cap: the writer lists at most 4,096 entries (F-2's member cap), and the sweep's estimate in the 10 s wait assumes it; a longer list (about 42,000 minimal entries fit the cap) only lengthens the sweep, as §11.3's hostile-tree entry says (T6.9 lens 2 m-4 (a)) | F-5; L1-11; §4.3, §4.4 | R1 |
| The writer's bytes | `JSON.stringify` of an object built with its keys in the order `format`, `version`, `files`, each entry's in the order `name`, `size`, `sha256`, then `group` when the entry has one; no whitespace; UTF-8 without a byte-order mark; no line end at the end (no reader of table A or B needs one: the apply reads `staged.txt`, never `staged.json`, and §2.3's reader takes JSON's whitespace either way); written by the commit through its `.tmp` name, fsynced, renamed (§4.5) | F-5; §4.5 "The commit" | R1 |
| Who wrote it | release 1, or a later version (after a fallback or "Go back" release 1 reads a `staged.json` a later version wrote, §4.2): release 1 verifies the staged update again only at "Restart and update", never at a start or in the sweep, so a version read from `staged.json` at a start is data-fed (§4.5's events). So a staged update this process did not import (a later version's, or one left by whoever can write the drive) is named by `status` on its valid `staged.json` alone, without a signature check and without the version rule against the running version. **Before "Restart and update" runs its apply script** the hand-off verifies it again (§5.4 "Order"): `staged.txt` present, the kept `hilbertraum-release.dsse.json` read and verified under the embedded keys, `checkPayload` with this computer's inputs (the version rule against the running version included, which settles CF-62), the payload's `version` equal to `<v>`, every `staged.json` entry equal to the verified payload's entry, this system's apply script listed in `staged.json`, and `staged.txt`'s lines exactly `staged.json`'s entries in order; the apply scripts are then written from the bytes the re-hash read; a missing kept envelope fails it (CF-57). "Continue the update" verifies nothing (§5.4, §11.3) (owner 2026-11-30, A1 and O-3; T6.9 security L-1, lens 2 m-4 (b); re-check N-7). _Was:_ "release 1 never verifies it again, so a version read from it is data-fed … what the hand-off checks before it runs one is P7's (§5.4; the owner's question CF-56, and CF-62)" | L2-M-5; §4.2; owner 2026-11-30 (A1) | R1 |
| Later writers | a later version's `staged.json` keeps these rows (the cap included), or release 1 reads it as not valid and sweeps its folder (`invalid-marker`); and it keeps the members' folder spelled `files`, byte for byte (on macOS a `Files/` is no real folder to release 1 and counts as every member missing; T6.9 lens 2 note). **Since A1** (§5.4 "Order"), a later version that stages an update keeps the envelope at `hilbertraum-release.dsse.json`, byte for byte as imported, keeps `staged.txt` with exactly `<size> <name>` of `staged.json`'s entries in their order, and lists in `staged.json` only members of that envelope's payload, each with its payload size and sha256, this system's apply script among them; otherwise release 1's "Restart and update" refuses that update after a fallback or "Go back" (T7.0 fix round 1, lens 1 minor 3; _Was:_ without this sentence) | §4.5 "Later writers"; §5.4 | R1 (the duty) |

### 4.7 Verdicts of the container and of staging (table A.6)

The first failing check in file order decides (L1-9).

| Case | Code (§5.8) |
|---|---|
| a file of 0 bytes, or shorter than 512 bytes whose bytes are a prefix of a valid member-0 header (the name `hilbertraum-release.dsse.json`, then NULs); the end of the file inside member 0 or its padding (L2-17, L1-9). "A prefix of a valid member-0 header" is tested on every byte the short file holds, field by field (T6.0 fix 4, _Was:_ the test unstated beyond the name): the name and NULs to byte 99; each further field the bytes reach holds the start of a value its row of §4.3 accepts (the ignored fields anything; the checksum and size fields octal digits, then NUL or space bytes; the type `0`; the link name and prefix zero; the magic `ustar` and NUL; the version `00`); the checksum's sum is not computed (the bytes it needs are not there). So a 300-byte file with the right name and a wrong magic is `UPD-NOT-AN-UPDATE` (next row) | `UPD-DOWNLOAD-INCOMPLETE` |
| any other file shorter than 512 bytes; a first block that has no ustar magic and is not `HRUPDATE`; member 0 not named `hilbertraum-release.dsse.json`; a first header whose magic and checksum are right and whose type, name or size field fails (an ordinary archive: a pax header, a folder; V-1, Δ-41) | `UPD-NOT-AN-UPDATE` |
| a first header whose magic is right and whose checksum fails (L2-17; V-1) | `UPD-FILE-DAMAGED` |
| the first 8 bytes are `HRUPDATE`; member 0 over 4 MiB; over 64 signatures; `files[]` over 4,096 entries, or an entry or a `version` that breaks §4.3's `files[]` row (a name against §4.4, a size of 8 GiB or more, a `sha256` that is not 64 hex characters, two names equal after folding) | `UPD-TOO-NEW` |
| an empty key set, or one that does not read, refused first, before the file dialog (§4.5's order; T6.0, D-3) | `UPD-NOT-AVAILABLE` |
| the picked name is not a regular file on its descriptor (a pipe, a device; §4.5 "The update file's open") | `UPD-NOT-AN-UPDATE` |
| `updates/`, `updates/staging/`, `updates/staging/<v>/` or `.incoming-<v>/` exists and is not a real folder: a link, a junction, a plain file or anything else, or its test proves nothing; or the probe's name stays occupied (§4.5 "Links under `updates/`", table A.1; T6.0, D-5; T6.0 fix 1, L1-M-3, L2-M-4: _Was:_ "… is not a real folder: a link, a junction or anything else") | `UPD-CANT-WRITE-DRIVE` |
| member 0's envelope and its payload: an empty key set, the envelope's text, JSON and fields, its signatures and `payloadType`, the payload's fields, the version rule, the policy's cap and the OS floors, decided by §2.3's, §2.4's and §2.5's tables in §4.5's order (an envelope that cannot be read is `UPD-FILE-DAMAGED`, never `UPD-NOT-AN-UPDATE`) | the codes of §2.10 |
| a header that fails §4.3's checks after member 0; one zero block followed by a block that is not zero, with every required member seen (T6.0 fix 4, _Was:_ "one zero block not followed by a second zero block, with every required member seen"; one zero block and then the end of the file is the next row's); an unlisted (a name equal to a listed one only after the fold included, §4.3), repeated or case-colliding member; a header size ≠ the listed size; a missing member without a group, or a partial group, after a complete end (a complete end is exactly two zero blocks that end at the file's length, §4.3 "The end"; any other zero block where a header should be while a listed member is still missing is the zero-filled row below, `UPD-DOWNLOAD-INCOMPLETE`; T6.0 fix 5, m-5, _Was:_ "after a complete end" undefined); bytes after the end (`TrailingData`); non-zero padding (member 0's found by the header walk, nothing removed; any other member's in the data pass, both staging folders removed, §4.3; T6.0 fix 4, _Was:_ "non-zero padding" alone); a member's hash ≠ its listed `sha256` | `UPD-FILE-DAMAGED` (its copy says the file is damaged or not completely downloaded, and to download it again: the action is the same) |
| the end of the file before a header, inside a member or before the two zero blocks, one zero block and then the end of the file included, whatever members were seen (T6.0 fix 4: the end came before the two zero blocks, and the commonest cause is a cut download; _Was:_ "the end of the file before a header, inside a member or before the two zero blocks") | `UPD-DOWNLOAD-INCOMPLETE` |
| a zero block where a header should be while a listed member without a group, or part of a group, is still missing, unless it starts a complete end (exactly two zero blocks that end at the file's length: the damaged row above): a preallocated, zero-filled partial download (a browser's) of the full length (T1.11 S9-6; T6.0 fix 5, m-5, _Was:_ without the complete-end exception) | `UPD-DOWNLOAD-INCOMPLETE`, found by the header walk (a tail that starts inside any member but the last puts zeros where the next header belongs); a zero-filled tail inside the last member's data passes the walk and ends as a hash mismatch, `UPD-FILE-DAMAGED`; a zero-filled tail that starts inside member 0's data is decided by member 0's own check first (§4.5's order: nothing after member 0 is read before it verifies): its envelope does not read (§2.3 "JSON"), `UPD-FILE-DAMAGED` (T6.0 fix 4, _Was:_ a tail inside member 0 unstated) |
| no `apply.cmd` (Windows) or `apply.sh` (macOS, Linux) listed and present in the file | `UPD-NO-HELPER` |
| on Windows, a staging path over 259 characters (§4.5) | `UPD-PATH-TOO-LONG` |
| free space under the formula; the 64 MiB margin (§5.4); `ENOSPC` while staging, at the probe or at the `mkdir` of a missing `updates/` (T6.0 fix 2, N-3; _Was:_ "free space under the formula; `ENOSPC` while staging") | `UPD-DRIVE-FULL` |
| `EFBIG` while staging | `UPD-FILE-TOO-BIG-FOR-DRIVE` |
| a read error on the update file (not a short file), its open or its `fstat` included | `UPD-CANT-READ-FILE` |
| any other write, move or remove error while staging | `UPD-CANT-WRITE-DRIVE` |
| the probe fails, or a missing `updates/` cannot be made, for any reason but an occupied name and `ENOSPC` (table A.1, after its retries) (T6.0 fix 1, L1-M-3, L2-M-4; T6.0 fix 2, N-3: _Was (T6.0 fix 1):_ "the probe fails (table A.1: `EROFS`, the write-protect error, or a failure that stays after the retries), or a missing `updates/` cannot be made"; _Was:_ "the probe fails") | `UPD-DRIVE-READ-ONLY` |

### 4.8 Cases table A was checked against

- **The staged name** (S-P1-14): every member is written under its own name in `.incoming-<v>/` and moved
  under the same name, and artifact members carry their root names, so no step of the import or of the
  apply renames anything to an `.exe` name.
- **A version from 2035** writing an update file for release 1: it fits as long as it keeps ustar's
  subset, one envelope of at most 4 MiB with at most 64 signatures as member 0, at most 4,096 members,
  §4.4's names and members under 8 GiB; any other container starts with `HRUPDATE` and is told "too new",
  never "not an update". Unknown payload fields are ignored (§2.4), unknown `staged.json` keys too.
- **Absent groups**: the header walk accepts a file that carries whole groups only, which spike 9's
  length equation alone would not.
- **A link inside an earlier `<v>/`** (T6.0 fix 1, L2-M-1; a hostile case for T6.0b): the free-space
  count counts it as 0 bytes and never enters it, and the data pass removes it by its own name, never
  what it points to (§4.5 "Free space", "Links under `updates/`").
- **Spike 9's limits** (its Not covered): cold reads of a file already on a stick and a cold re-hash
  (spike 6, P11b; the restart time, O22), Defender active (P11a; Δ-30 adds a Defender PC to O22), FAT32
  (not measured; `EFBIG` is typed; P11a), files near 2 GiB (measured by T6.2p in P6: §4.3 "Total size";
  _Was:_ "FAT32 and files near 2 GiB (not measured; `EFBIG` is typed)"), macOS and Linux (P11a).

---

## 5. Hand-off, apply script, start files, outcome

_Scope: what happens from "Restart and update" to the new version's confirmed start or the old
version's notice: the hand-off (F-6), the apply script and its journal, the start-file rules (F-7),
"Continue the update" (F-19), the outcome codes and notices (F-20, G-37, G-39) and
`updates/unconfirmed.txt` (F-22). The frozen values come from the protocol table B._

_Status: the apply scripts (§5.5) and release 1's start files (§5.6) as built in P7's first half
(PR-7a, `feat/updates-apply-scripts`; each section's own status line names its files); the app's
side, the hand-off (§5.4), the confirmation and the offers (§5.7) and the outcome notices (§5.8),
planned for P7's second half (PR-7b; the confirmation also ships in release 1, T7.5a), and "Copy
details for support" (§5.9) for P6's second half; the app's own `update.log` lines in §5.3 as built in
P3 (and `update.log.tmp`, §5.2). No build of the app hands off yet, so none writes
`updates/applying/` before PR-7b. Table B below is the decided
contract. Its evidence: spike 1 (`budget 30`), spike 8 (the profile and lock facts), spike 10 (the
spawn, rule 1, the lock, the cmd rules) and the method review of those spikes (T1.11, its finding ids
`S1-n`, `S8-n`, `S10-n`, `C-n`), the addenda spike 1b and spike 10b, and spike 4a for the Linux half (the
bash spawn, wait, final step and rule 1; Δ-39). A row marked **pending** states
its value and waits for the named measurement. Every finding that once marked a row OPEN is closed._

### 5.1 How to read table B

- **Frozen since.** _R1_: release 1 writes or reads the value, so it holds for ever (§1.5). _Scripts_:
  a convention of the two apply scripts of one version (`apply.cmd`, `apply.sh`) and of the start
  files a version ships. Release 1's scripts follow it; a later version may change it for its own
  scripts, but must still converge on every state an R1 writer can leave (§5.5). _R1 (the duty)_: a
  duty release 1's frozen side puts on every later version's writers (here: its apply scripts and the
  start files it installs); release 1 does not run that code but counts on it for ever, so no later
  version may drop it (the form of §2's and §4's "Later writers" rows; T7.8a review 1 m-4, the owner,
  2026-12-05).
- **Systems** are written as `win32`, `darwin` and `linux` (Node's `process.platform`, the same spelling
  as the payload's `requires`, §2.4) wherever a file holds one.
- **A version** is the SemVer 2.0.0 string of the app's `package.json` `version`, as the artifact names
  carry it (`HilbertRaum-<version>-portable.exe`): ASCII, no space, at most 64 bytes. Two versions are
  the same when their bytes are equal; order is F-4's (§2.5). A version field that is not SemVer names
  an unknown version, never an error.
- **A token** is 1 to 32 characters of `[0-9A-Za-z]`. Release 1's app writes 16 lower-case hex
  characters from `crypto.randomBytes(8)`; release 1's start files write `%RANDOM%%RANDOM%%RANDOM%`
  (cmd) and `$RANDOM$RANDOM$RANDOM` (bash: both bash start files start bash by their first line); the
  apply scripts build theirs the same way. **An app** never appends a `last-result.txt` line whose token
  equals the token of the file's last valid line or of `last-result.seen`; it draws again (as built for
  `cleared`, `last-result.ts`). **The start files and the apply scripts draw once per line and read
  neither file** (T7.0, V-5): finding the last valid line needs F-4's SemVer test, which neither cmd nor
  bash has, and release 1's counter text is frozen with one draw (§5.6). What that leaves: cmd seeds
  `%RANDOM%` from the clock in whole seconds when it starts, so two cmd processes started in the same
  second draw the same digits (measured, T7.0's probe: six starts in 170 ms, one value; two start
  files 0.8 s apart wrote the same `fallback` token); within one cmd process every draw differs, and
  bash seeds from the time and its process id. A script line then matches `last-result.seen` only if
  its code and version match too and its writer started in the same clock second as that line's writer
  (a clock reset to the same time at each boot makes that likelier); such a line's notice is not shown
  again. _Was:_ "A writer never appends a `last-result.txt` line whose token equals the token of the
  file's last valid line or of `last-result.seen`; it draws again." cmd's `%RANDOM%`, `%date%` and
  `%time%` are the environment's when a variable of that name is set there (then a fixed token, or a
  `"` inside `d="…"`): the scripts strip every `"` from `%date%` and `%time%` (§5.3), and a fixed token
  only makes the same-second residual above certain for that environment (T7.0 fix round 1, lens 2
  m-8); an inherited `RANDOM` holding `)` or `"` ends release 1's `.cmd` before any start (§5.6
  "Recorded limits of the start files' text"). Readers accept 1 to 64 non-space ASCII bytes.
- **Common text rules (G0)**, for every text file of this section:
  - bytes 0x20–0x7E and TAB only; a line holding any other byte is damaged and is ignored;
  - lines end in LF or CR LF; a reader removes one CR before the LF, trims spaces and TABs at both ends,
    skips empty lines and splits fields at runs of spaces and TABs; a last line without a line end
    counts;
  - **writers:** cmd writes CR LF (its `echo`); bash and the app write LF;
  - keys and codes are lower-case ASCII compared byte for byte, never case-folded (so a `tr-TR` locale
    cannot change them);
  - a writer's line is at most 256 bytes; a reader ignores a line over 1,024 bytes (`update.log`
    excepted: §5.3) and reads at most 65,536 bytes of a file (append-only files: the last 65,536
    bytes, the first partial line dropped);
  - an unknown key, an unknown extra field or an unknown extra line is ignored, never an error; a
    missing, unreadable or damaged file means "absent" unless its row says otherwise; a read error (a
    sharing violation while a scanner holds the file) is "absent" for that read only: nothing is
    deleted or rewritten because of it (L2-11);
  - **every writer that appends** to a file first appends an empty line, then its line (cmd
    `>>"…" echo(` then `>>"…" echo …`; bash and the app `\n<line>\n`), so a torn earlier append (a
    partial line, a zero-filled tail) can never join a later line (L2-9).

### 5.2 Names (table B.1)

All paths are relative to the drive root; names are exact, case included. `<os>` is a system token,
`<v>` a version, `<n>` the digit 1, 2 or 3.

| Name | What it is | Written by | Read by | Frozen since |
|---|---|---|---|---|
| `updates/` | the update folder (table A, §4, owns staging) | R1 app | everyone below | R1 |
| `updates/applying/` | the pending-apply folder: while it exists an update is in progress (F-6, F-7) | R1 hand-off; "Go back" and every later fallback write it before moving an app (F-7's later-writer duty) | R1 start files (rule 1, the counter), R1 app (F-19), every apply | R1 |
| `updates/applying/handoff.txt` | the hand-off record (§5.3) | R1 hand-off and "Continue the update"; later writers | the apply | R1 |
| `updates/applying/apply.cmd`, `updates/applying/apply.sh` | byte copies of the staged members `apply.cmd` and `apply.sh` (member names exact, lower case; R1 finds them by name, whatever their `role`); R1 writes each one `staged.json` lists, for every system, so the other system's twin can resume, at "Restart and update" from the bytes the re-hash read (§5.4 "`applying/` write order"; a twin lying in `files/` that `staged.json` does not list is not written); each through `<name>.tmp`, fsync, rename (rule 1 tests the final name only, so it never meets a cut copy; L1-15, L2-2) (owner 2026-11-30, O-3; T7.0 re-check N-7, _Was:_ "R1 copies each one the staging holds") | R1 hand-off; R1 "Continue the update" re-copies one that is missing, or whose size or SHA-256 differs from its `staged.json` entry, from `updates/staging/<v>/files/` (`<v>` = `handoff.txt`'s `version`) | R1 start files (rule 1), the apply | R1 |
| `updates/applying/started` | empty file: the apply's first action creates it (the start acknowledgement); R1 deletes it before the spawn of a "Continue the update", so it always acknowledges this spawn (L1-2, L2-6). `journal.txt`, not `started`, marks J2 and later | the apply; R1 deletes it | R1 app (≤ 10 s after the spawn, §5.4) | R1 |
| `updates/applying/done` | empty file: the apply creates it before its terminal start and removal (§5.5); an `applying/` that holds it is finished, and R1 removes it (§5.4) | the apply | R1 app | R1 |
| `updates/applying/launch-1`, `launch-2`, `launch-3` | empty files: one per resume a start file began (N = 3) | R1 start files (rule 1); later start files keep rule 1 | R1 start files; the apply deletes them | R1 |
| `updates/applying/finish-1`, `finish-2`, `finish-3` | empty files: one per hand-off of one version by an app ("Restart and update" and "Continue the update"; N = 3); a fourth hand-off finds no free marker and is refused (§5.4; Δ-41, the owner's "three tries") | R1 app | R1 app; the apply deletes them | R1 |
| `updates/applying/apply.lock` | the cmd twin's lock: a file held open by redirection handle 9 for the whole run; its presence means nothing | `apply.cmd` | `apply.cmd` | Scripts |
| `updates/applying/apply.lock.d/` and its `owner` | the bash twin's lock: a directory made with `mkdir`; `owner` holds `pid`, `os`, `boot` and `lstart` lines (§5.3's `key value` form) | `apply.sh` | `apply.sh` | Scripts |
| `updates/applying/journal.txt` (and `journal.tmp` while it is written) | the apply journal's header (§5.3, §5.5) | the apply | both twins of the version whose scripts lie there | Scripts |
| `updates/applying/step-saved`, `step-launchers`, `step-result` | empty files: journal steps done (§5.5; `step-saved`: the replaced start files are copied to `previous/`, T7.0 V-9, _Was:_ only `step-launchers` and `step-result`) | the apply | both twins | Scripts |
| `updates/previous/` | the previous set: at most one artifact per system, the replaced start files, and the previous content set (P8 names its folder, §6.10) | every apply | R1 start files (rule 2, the counter), "Go back" | R1 (rule 2 reads it) |
| `updates/applied/<v>.json`, `updates/applied/<v>.dsse.json` (and `<v>.json.tmp`, `<v>.dsse.json.tmp` while they are written) | the apply's record (its bytes: §5.5 "J5's records", T7.0 V-3) and the kept signed envelope (§6.9) | a forward apply, in J5 | the new version (P8) | Scripts |
| `updates/unconfirmed.txt` (and `updates/unconfirmed.tmp` while it is written, T7.0 V-10) | F-22's trigger (§5.3, §5.7) | a forward apply, before its first move | R1 app, R1 start files' counter, later start files | R1 |
| `updates/confirmed/<v>_<os>` | empty file: version `<v>` had a confirmed start on system `<os>`; `<os>` matches `[a-z0-9]{1,16}`; the separator `_` is in no SemVer string, so the glob `confirmed/<v>_*` never matches a pre-release of `<v>` (L1-4, L2-12; owner 2026-11-24, §5.12 question 4) | every confirming app, R1 included | every app; R1's counter tests `updates/confirmed/<v>_*` | R1 |
| `updates/launch-count.txt` | R1's launch counter, one per drive (§5.3) | R1 start files (the counter); removed by a confirming app (F-22) and by a counter fallback | R1 start files | R1 |
| `updates/launch-count-<anything>.txt` | reserved for later start files' per-computer counts (W-21); R1 never reads them and its confirmation removes them | later start files | later start files | R1 (the name is reserved) |
| `updates/starting-<os>` | later start files' in-flight record (W-7 (d)) | later start files | later start files | Scripts |
| `updates/last-result.txt` | the outcome lines (F-20, §5.3, §5.8) | the apply, start files, R1 app | R1 app, every later app | R1 |
| `updates/last-result.seen` | the line R1 showed last (§5.3) | R1 app on dismissal; later apps in the same form | R1 app | R1 |
| `updates/update.log` | the support log (§8.2); table B's writers' lines in §5.3 | R1 app, R1 start files, later start files, the apply; only an app trims it (§5.3) | support, `/check`, "Copy details for support" | R1 |
| `updates/update.log.tmp` | the trim's temporary copy: the newest part of `update.log`, flushed, then renamed over it (§5.3); a file or link at the name when a trim starts is removed by its name, never followed (a folder there fails the trim), and a failed trim removes the copy it made | R1 app (T3.2) | nobody (renamed over `update.log`) | R1 (the name is R1's) |

### 5.3 Grammars (table B.2)

Every file below follows G0 (§5.1).

**`handoff.txt`** (R1; F-6). `key value` lines: the key is the first field, the value the rest of the
line after one run of spaces or TABs. The first line with a key wins; a key R1 does not know is kept
and ignored.

| Key | Value | Written by |
|---|---|---|
| `pid` | decimal, 1 to 10 digits: `process.pid` of the app that hands off (on Windows the main process inside `%TEMP%`, whose parent is the stub) | R1, every later writer |
| `version` | the version whose scripts were copied into `applying/` (the staged version) | R1, every later writer |
| `budget` | decimal seconds, 1 to 86400: the wait floor; R1 writes `30` (spike 1). The apply waits at least this long, and may wait longer, never shorter | R1, every later writer |
| `os` | the system token of the computer that handed off | R1, every later writer |
| `boot` | decimal: that computer's boot time in epoch seconds, `max(0, Math.round(Date.now() / 1000 - os.uptime()))` (a dead clock battery can make the difference negative; L2-24) | R1, every later writer |
| `mode` | `forward`, `back` or `fallback`; absent means `forward` | later writers only ("Go back", a fallback) |
| `to` | the version the apply moves to the root (for `back` and `fallback`) | later writers only |

- R1 writes the five lines in the order above, LF line ends, to `handoff.txt.tmp`, fsyncs it, renames it
  to `handoff.txt`. No host name, user name or path is written.
- **"Continue the update"** (R1, §5.4) rewrites the file: new `pid`, `os`, `boot` and `budget 30`,
  and **every other line kept in its order** (`version`, `mode`, `to`, unknown keys), so a fallback or
  a "Go back" that release 1 continues keeps its direction. R1's four lines come first, then every
  kept line byte for byte; a damaged line is dropped. A `handoff.txt` that is missing or has no valid
  `version` is rewritten with all five keys, `version` being the one staged version (`staged.json`,
  table A); with nothing staged the `version` line is left out, R1 writes no `last-result.txt` line for
  this continue and logs `version=unknown` (L1-14, L2-3). An apply that finds no usable `version` (a
  `handoff.txt` that exists read three times over at least 2 s, §5.3 "An open journal", before it concludes so) has
  nothing to resume: it removes the folder and starts the root's app (§5.5 "Nothing to resume"; the
  apply's own version is `handoff.txt`'s `version`, §5.5 "The apply's own version", T7.0 V-1). _Was:_
  "An apply that finds no `version` uses its own version, written into the script."
- The apply reads `pid`, `os`, `boot` and `budget` only to wait (§5.5); it never takes its direction
  or its versions from `handoff.txt` once `journal.txt` exists (from then on `journal.txt` holds them,
  its own version included).

**`journal.txt`** (Scripts; W-21). `key value` lines as `handoff.txt`, written once per apply run by
the first instance that holds the lock, to `journal.tmp`, then renamed (bash: `sync` after), and never
rewritten; a resume reads it.

| Key | Value |
|---|---|
| `journal` | `1` (the journal format) |
| `version` | the apply's own version: `handoff.txt`'s `version` when the journal opened (§5.5 "The apply's own version"; T7.0 V-1, _Was:_ no such key, the version "written into the script") |
| `mode` | `forward`, `back` or `fallback` (from `handoff.txt`; absent there means `forward`) |
| `to` | the target version: the staged version for `forward` (= `version`), `handoff.txt`'s `to` otherwise |
| `from-win32`, `from-darwin`, `from-linux` | one line per system: the version the system's one root artifact carries when the journal opened (§4.4, by that system's own start-file case rule whatever system the apply runs on: `win32` after an ASCII fold of the fixed parts, `darwin` and `linux` byte for byte, the version as written); `none` when the root had none; `unknown` for a root `*.app`, for two or more root artifacts of the system (a `*.app` beside a zip included), for a name whose version part is not usable (below), and for a version part that is the word `none` or `unknown` (T7.0 V-14, fix round 1 lens 1 minor 9; _Was:_ "the version of that system's root artifact when the journal opened, `none` when the root had none, `unknown` for a root `*.app`") |

The keys are written in the order of this table, LF from bash and CR LF from cmd. Every version value
the apply reads from a file or a name (`handoff.txt`'s `version` and `to`, `journal.txt`'s, an
artifact's version part) is **usable** only when it is 1 to 64 characters of `[0-9A-Za-z.+-]` (the test
the start files make, §5.6), starts with a digit, holds no `..` and does not end in `.` (each a substring
test on text that passed the character test; `.`, `..` and `1.0.0.` would name other folders on Windows,
and the apply builds paths from these values; T7.0 fix round 1, lens 2 m-4; _Was:_ the character test
alone). cmd and bash cannot test SemVer, and a line whose version is no SemVer is ignored by every
`last-result.txt` reader (§5.3). The start files' `UV` test stays the character test: it only compares.

**An open journal** (T7.0 fix round 1, lens 1 M-1): the journal is open when the name `journal.txt`
exists (`if exist` / `-e`), whatever it holds. A run that finds the name but not all seven lines usable
(`journal 1`; `version`, `mode` and `to`; each `from-<os>` a usable version, `none` or `unknown`: a missing
`from-<os>` cannot be guessed, since `unknown` would install a system the drive never carried) (after
three reads spread over the start-file replacement's bound, so a scanner or backup tool that holds the
file for a while does not decide: cmd up to 500 attempts of §5.5 "The delay and its budgets", at least
2 s; bash `sleep 1` between reads, over at least 2 s; a usable read ends the waiting at once; T7.0 fix
round 2, re-check N-2, N-3, _Was:_ "three reads, with the delay … between them", one attempt each, about
24 ms) never writes a journal again: it ends as **T-aborted** (`aborted reason=journal`), moving nothing
more, and writes its lines as `apply`, whatever the file holds (re-check N-4); rules 2 and 3 repair the
root, and `unconfirmed.txt` is left for the app's stale rule (§5.7). The same reads and bound apply to a
`handoff.txt` that exists before the apply concludes it holds no usable `version` (§5.5 "Nothing to
resume"). G0's "a damaged file means absent" does not
apply to this name: read as absent, the run would open a second journal from the root as it stands
mid-swap, and a system moved out and not yet in would read `from-<os>` `none` and never be moved in
(cmd cannot flush, so an unplug can leave the name with no content). _Was:_ no rule for a present,
unusable journal.

For `unconfirmed.txt` and `launch-count.txt`: **only the first non-empty line counts** (after G0's
trimming); valid means two or more fields of the forms below; if the first non-empty line is not
valid, the file is damaged, and later lines are never read. R1 deletes a damaged file only after a
read that succeeded (L1-27, L2-11).

**`unconfirmed.txt`** (R1; F-22). `<version> <token> [<field>…]`, the rest of the line ignored. Written
by a forward apply before its first move (temp + rename, CR LF from cmd, LF from bash; the temp file is
`updates/unconfirmed.tmp`, moved over the name with `move /y` / `mv -f`, T7.0 V-10). A damaged file
is removed by R1's app as stale (§5.7), only while `updates/applying/` is absent.

**`launch-count.txt`** (R1; F-7). `<count> <version> [<field>…]`. `<count>` is
decimal; a count above 3 reads as 3, a count that is not decimal reads as 0, and a `<version>` other than
`unconfirmed.txt`'s reads as 0. R1's start files rewrite the whole file (`>"…" echo <count> <version>`;
bash `printf '%s %s\n'`). A confirming app removes it (F-22). The `.cmd`'s first write on a full drive
leaves it empty (§5.6 "Write results in the start files"); an empty file reads as 0.

**`last-result.txt`** (R1; F-20, W-51). Append-only; nothing ever deletes or shortens it.
- A valid line: `<code> <version> <token> [<field>…]` with `<code>` matching `[a-z][a-z0-9-]{0,31}`.
  A line with fewer than three fields, a malformed code or a non-SemVer version is ignored (a torn or
  hand-edited line never counts).
- **The last valid line wins.** Its code decides (§5.8): every code outside the success set `applied`,
  `cleared` means "don't offer this version again"; an unknown code gets the generic copy.
- Writers append one line per event, after an empty line (G0; `>>"…" echo(` then `>>"…" echo …`, with
  the redirection first in cmd).
- **`helper-blocked` lines** carry two extra fields, `os=<os> boot=<boot>` (this computer's, as in
  `handoff.txt`), so another computer or a restarted one is not bound by the mark (§5.7; L2-14; owner
  2026-11-24, §5.12 question 5).

**`last-result.seen`** (R1). One line: the last valid `last-result.txt` line that R1 showed, as R1
read it after G0's trimming, then LF. A `last-result.txt` line is new when its trimmed text differs
from this line. R1 writes it when the notice is dismissed (W-51), never on render; an absent or
unreadable file means nothing was shown. On a drive that cannot be written the notice therefore shows
at every start (accepted, W-51).

**`update.log` lines of table B's writers** (R1; F-11, §8.2). One line per event:
`<writer> <os> <event> [<field>…] <time>`.
- `<writer>`: `r1-launcher` (release 1's start files), `r1-app` (release 1's app), `lb` (a later
  version's start files), `apply-<version>` (an apply script). **A writer token is 1 to 32 bytes of
  0x21–0x7E without `=` and `"`** (T3.7's review, F11-2): a later app writes its own ("Not written",
  below), and an apply script writes `apply-<version>` only when that fits 32 bytes (its own version,
  §5.5, of at most 26 bytes) and otherwise the token `apply` alone, also when it knows no own version
  (CF-43; T7.0 V-4; _Was:_ "an apply script whose version is longer than 26 bytes writes another token
  of this shape"). **A reader keeps a line whatever its writer, OS and event tokens are**: a token it
  does not know is read and copied like a known one (golden `a7`, `a14`, `a15`).
- `<field>`: `key=value`, value ASCII without spaces (versions, codes, counts, the class names below).
  No path, no host or user name, no free text.
- `<time>` is the last field: `t=<YYYY-MM-DDTHH:MM:SSZ>` (the app and bash, UTC), or
  `d="<%date% %time%>"` from cmd, whose content between the quotes is opaque bytes in the console's code
  page and is never parsed. The scripts write it as `d="%date:"=% %time:"=%"`: every `"` is stripped, since
  a `%date%` or `%time%` that holds one (a custom date format, or a variable of that name in the
  environment) would end the quoted field early and leave the enclosing `( … )` block unparsable, so the
  start file would end with a syntax error before any start (measured by lens 1, `run-p3.txt`; T7.0 fix
  round 1, lens 1 minor 1; _Was:_ `d="%date% %time%"` in every frozen cmd line).
- **`update.log` is exempt from G0's damaged-line rule and from its 1,024-byte rule**: no reader drops a
  line. G0's byte rule and field split stop at ` d="`; from there to the end of the line any bytes but
  CR and LF are allowed and never parsed (`%date%` carries non-ASCII bytes, `%time%` a space or a comma
  in some locales; L1-19, L2-10). "Copy details for support" replaces every byte outside 0x20–0x7E in a
  copied line by `?`, and shows a line over 1,024 bytes (counted after G0's trimming) as the fixed
  placeholder `[line of <n> bytes not shown]`, `<n>` its length in decimal bytes, never its bytes (T3.7's
  review, F11-3, which settles CF-34; golden `a11`, and `a16`, a line of exactly 1,024 bytes shown as
  is; P6 builds the copy's reader against them). No
  conforming writer's line comes near it (every app line is at most 256 bytes); a torn tail of zero
  bytes with no line end can.
- Every writer appends an empty line first (G0). A write failure is ignored (`2>nul`; bash
  `2>/dev/null || true`); it never stops a start file or an apply. **The script forms** (T7.0, measured
  by its probe): cmd `2>nul (>>"<file>" echo(` + line end + `)`, then `2>nul (>>"<file>" echo <line>)`,
  the redirection inside a parenthesised group (a bare `2>nul >>"<file>" echo …` still prints cmd's
  "path not found" when `updates\` is absent); bash writes the whole frame in **one write**,
  `date -u "+%n<line> t=%Y-%m-%dT%H:%M:%SZ" 2>/dev/null >> "<file>" || true` (every `%` of `<line>`
  doubled; with no `date` at all, exit 127, the line goes out as `printf '\n%s\n'` with an empty `t=`;
  a `date` that is found but cannot run writes no line; the preamble's no-bash line, written by `date`
  alone, is not written without one: the apply.sh synced review m-4), the `2>` first for the same
  reason: `printf '\n%s\n'` wrote its pieces separately, and two bash writers' frames then interleaved
  (7 of 100 runs of two instances; 0 of 100 with one `date` write; T7.3, the orchestrator 2026-12-01;
  _Was:_ `printf '\n%s\n' "<line>" 2>/dev/null >> "<file>" || true`). Neither creates `updates/` (an append into a missing folder
  fails), so a start file never makes the folder the sell gate refuses (§9.5). **Two writers at once**
  (CF-39, measured by T7.2 and its review): cmd opens a redirection without write sharing, so when an app
  append and a script append overlap, one of them fails as a whole: the app's with `EBUSY` (swallowed and
  counted, as any app write failure), or the script's (dropped by its `2>nul`). No byte is damaged and no
  two lines join (0 in 1,500 overlapping trials, Norton on); a whole line is lost instead (with the app
  appending once inside a burst of 20 script lines: the app's line in 2–4% of trials, one script line in
  about 15%). `update.log` is therefore not a complete trace of an apply: a missing line proves nothing,
  and nothing reads the log to decide a state.
- **A script line's size**: its fields before the time field are at most 200 bytes (the writer token
  at most 32, every version value at most 64, §5.5 "The apply's own version"); bash's `t=` field is
  22 bytes; cmd's `d="…"` holds the locale's `%date% %time%` (25 bytes under de-DE; a custom short-date
  format can make a line longer than G0's 256, which no `update.log` reader minds, as above).

**The app's lines (`r1-app`), as built in P3** (F-11; T3.2 and its fix round, T3.10;
`main/services/updates/update-log.ts`; golden `tests/fixtures/readers/f11-update-log/`). Release 1's
app writes the file through one appender, `appendUpdateLogLine`, which takes only a registered event.
- **The frame.** Every app line is `r1-app <os> <event> <key>=<value> … t=<YYYY-MM-DDTHH:MM:SSZ>`,
  written as one append of LF, the line, LF; tokens of bytes 0x21–0x7E, one space between tokens, at
  most 256 bytes without the two LFs; never a CR, never `d="…"`. `<os>` is `process.platform` when it
  matches `[a-z0-9]{1,8}`, else `unknown`. An event matches `[a-z][a-z0-9-]{0,31}`, a key
  `[a-z][a-z0-9_]{0,31}`; a value is 1 to 64 bytes of `[0-9A-Za-z._+-]`; `t` is the writer's own key. A
  field that fails, or a second field with the same key, is dropped; an invalid event, or a line still
  over 256 bytes, is not written (skipped and counted). The time is UTC to the second, the milliseconds
  dropped, never rounded; it is left out when it fails
  `^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z$`.
- **Registered events only** (Δ-66). The frame alone does not make a line content-free: a one-word file,
  host or account name passes the value rule. So the appender writes only the events of the frozen
  table `UPDATE_LOG_EVENTS`, each with its keys in a fixed order and each key with one token rule (with
  only the sentinels that key admits) or a closed list of words. An unregistered event is no line
  (skipped and counted, on any root); a key the event does not name, or a value its key's rule refuses,
  never reaches the file. A later event (P6's, P7's) is registered in that module as data: every key
  with a token rule or a closed list (the `UPD-*` code as a closed list of table B.9's codes), a key
  whose value comes from a file another program or build wrote named in the module's header as
  data-fed, and a new token rule numeric-shaped or a closed list, which is a golden change (CF-41).
- **The token rules.** V: a SemVer 2.0.0 version (T3.1's parse) of at most 24 bytes. P: an engine pin
  `[0-9A-Za-z][0-9A-Za-z._+-]{0,15}` that holds a digit. I: `[0-9]{1,6}`, from JSON only as an integer.
  S: the SQLite version `[0-9]{1,3}(\.[0-9]{1,3}){2,3}`. E: an error code `E[A-Z0-9]{1,30}`,
  `ERR_[A-Z0-9_]{1,36}`, `SQLITE_[0-9]{1,5}` or the literal `UNKNOWN` (libuv's code for a Windows error it
  does not map, seen on failing USB media), at most 40 bytes. C: a bare system call `[a-z_]{1,16}`
  (`bareSyscall`). N (T3.10): a signed integer `-?[0-9]{1,10}`. A (T3.10): the `last_writer` stamp's
  applied-through token `[0-9A-Za-z._-]{1,16}`, used only for `applied`. The sentinels `unknown`,
  `absent`, `unreadable` and `none` hold no digit; every value of V, P, I, S and N holds one, so a
  sentinel never passes for a value of those rules, which are the only ones whose keys admit a sentinel.
  A and C admit words that may equal a sentinel (`applied=none`, `syscall=unknown`); that is not
  ambiguous, because no `applied` or `syscall` key admits a sentinel (T3.7's review, F11-6).
- **Word-shaped rules and data-fed keys.** P and C admit a word (`Steuer_2026.xlsx` is a pin by shape,
  `peter` a system call), V and E admit one in their own shapes (`1.0.0-peter`, `EMMA`), and A is
  word-shaped outright; they cannot be tightened without changing frozen golden lines. So such a key is
  filled only from its own source (the pins from the app's own bundled `runtime-sources.yaml`, a system
  call from a thrown error's `syscall`), or it is named as data-fed: `startup`'s `release` (V) and
  `release_format` (I) from `config/drive-release.json` and `drive_format` (I) from `config/drive.json`;
  `unlock`'s `writer` (V) and `applied` (A) from the workspace's `last_writer` stamp, and `user_version`
  (N) and `found` (I) from its header or a newer-format refusal. Each is bounded by its rule. `applied`
  is release 1's one word-shaped data-fed key, the exception to CF-41's rule; only a build holding the
  workspace key, or a person with the password, writes the stamp. P10's T10.3 chooses a token that
  passes A, or `applied` is left out of release 1's lines for ever. Every later registration is
  reviewed against this paragraph.
- **256 bytes per an event's actual fields.** `startup` and `start-failed` fit by their whole schema
  (their longest golden lines: 252 bytes, `s46`, the worst case, and 179 bytes, `f14`). `unlock` fits per
  result: its nine keys at their caps would come to about 290 bytes, but no result carries them all,
  and its longest real line is 210 bytes (golden `u61`).
- **The 24-byte version cap.** V's cap keeps the startup line under 256 bytes, so a valid version of 25
  to 64 bytes is logged as `version=unknown` (the app's own), `release=unreadable` (the record's) or
  `writer=unreadable` (the stamp's): `release=unreadable` reads "unreadable, or longer than 24 bytes"
  (T3.2's review, m-4).
- **`startup`** (T3.2; W-14, W-68), in order: `version` (V: `app.getVersion()`, else `unknown`);
  `llama`, `whisper`, `kiwix` (P: the pins of the app's own bundled `runtime-sources.yaml`; `absent` for
  no file or no block, `unreadable` for a read error, text that does not parse or validate, or a pin
  that fails P); `release` (V: the drive-release reader's `app_version`, §8.5; `absent` for no file or no
  valid `app_version`, `unreadable` for a read that failed, a damaged file or a version over 24 bytes);
  `release_format` (I: only when the record was read and its `format` is valid and passes I);
  `drive_format` (I: `config/drive.json`'s `drive_format_version`; `absent` when the key is missing or
  not an integer, `unreadable` for no file, a link or anything else but a regular file at the name
  (never followed, unlike `loadPolicy`'s read and the prepared-drive test, which follow a link; T3.7's
  review, F11-8), a read error, text that is no JSON object, a file over 65,536 bytes or an integer
  that fails I); `sqlite` (S: `process.versions.sqlite`, else `unknown`); `t`.
  Written once per start, in `initBackend` after logging exists and before the policy and the
  workspace's start.
- **`start-failed`** (T3.2; W-82), in order: `version` (V, else `unknown`); `cause`
  (`drive_not_writable`, `drive_full` or `other`; anything else is `other`); `err` (E: the start gate's
  code when it passes E; when the gate shows none and the thrown value's code is libuv's `UNKNOWN`,
  `UNKNOWN`; else left out); `syscall` (C: bare, else left out); `t`. Written in the start runner's catch
  (`backend-start.ts`); never a message, a path or SQLite's text.
- **`unlock`** (T3.10; CF-23): after every unlock attempt, a success and every refusal, one line
  `r1-app <os> unlock result=<token> [<field>…] t=<UTC>`. `result` is `ok` or the answer's reason
  (`wrong_password`, `vault_damaged`, `workspace_schema_unreadable`, `vault_open_failed`,
  `vault_missing`, `vault_descriptor_missing`, `vault_descriptor_unreadable`, `vault_recovery_blocked`,
  `workspace_newer`); any other value is `error`. The fields follow in the order
  `result user_version writer applied damage what found err syscall`, only the result's own: `ok`
  `user_version`, `writer`, `applied`; `vault_damaged` `user_version`, `damage` (`failed-authentication` or `not-a-database`);
  `workspace_schema_unreadable` `user_version`; `vault_open_failed` `user_version`, `writer`,
  `applied`, `err`; `vault_recovery_blocked` `err`; `workspace_newer` `user_version`, `what`
  (`database`, or the vault format's `descriptor`, `kdf`, `frame` or `journal`, refused before the
  password, with no `user_version`), `found`; `error` `user_version`, `writer`, `applied`, `err`,
  `syscall`; every other refusal the result alone. `user_version` (N) is the workspace file's own, read
  from its SQLite header after the decrypt and before the migrations (only when the header starts with
  SQLite's magic), or a newer database's version. `writer` is the `last_writer` stamp found before the
  overwrite, through `parseLastWriter`: `none` when there is no stamp, `unreadable` when it does not
  parse or its version is no SemVer of at most 24 bytes, otherwise the version, with its second field as
  `applied` when that passes A; `writer` is left out when the open never got as far as the stamp. `err`
  is SQLite's result code as `SQLITE_<n>` when the error carries one (node:sqlite reports the extended
  code, such as `SQLITE_1811`), else the error's code. What the line means, and when none is written:
  §8.2.
- **Where.** Lines only on a prepared drive (`config/drive.json` exists), never through a link:
  `updates/` must be a real folder at its name (`folderContainment`; made with one plain `mkdir` when it
  is missing), and `update.log` absent or a regular file with one name, opened once and checked on its
  descriptor (on macOS and Linux also opened with `O_NOFOLLOW` and `O_NONBLOCK`). A skip or a failure is
  swallowed, counted and reported in `app.log` as "Update log: line skipped" with the event, a fixed
  reason, the error's code and system call and the count, never a path; nothing throws. The reasons and
  the `app.log` text are not part of F-11.
- **The cap and the trim.** The cap is 65,536 bytes. After an app append that takes the file over it,
  and only while `updates/applying/` is proven absent, the app keeps the newest 32,768 bytes from the
  byte after the first LF in them, copied as bytes and never decoded, through `update.log.tmp`, a flush
  and a rename (§5.2); a failed trim is counted and tried again at the next app append. The kept part
  fits the 65,536-byte window every reader takes from an append-only file (G0). Start files and apply
  scripts only append; readers accept any size.
- **Not written.** No quit line and no line for C09 (§7.6). Release 1 parses a writer token and an event
  in one place only, and decides nothing from them: "Copy details for support" finds the newest line
  whose first field is `r1-app` and whose third is `startup`, to copy it (§5.9, CF-40; T6.0c, _Was:_
  "Release 1 parses no writer token or event"). A later app writes its own writer token, not `r1-app`,
  in the shape `<writer>` gives above (which token is an open item for the first release after release
  1), so release 1's copy never takes a later app's `startup` line for its own.
- **Residuals** (T3.2's review, N-4 and m-3; also in [`known-limitations.md`](known-limitations.md)): on
  Windows, which has no `O_NOFOLLOW`, a symbolic link planted between the `lstat` and the open is
  followed, so only a content-free line can land at its target; the log's own `O_NONBLOCK` is a belt no
  row can prove (an `O_RDWR` open of a pipe never blocks on Linux); a line another writer appends while
  the app trims can be lost (a trim comes once per 32 KiB of appends: about every 200 starts where
  startup lines are all a drive writes, sooner with unlock lines); a case-variant `Updates/` folder on
  macOS gets no line; two app instances writing one drive's log are not coordinated.

### 5.4 The hand-off (table B.3; F-6, F-14's hand-off channel)

| Value | Exact value | Source | Frozen since |
|---|---|---|---|
| Who hands off | the app, on the `will-quit` leg only: P7 gives `performShutdown` a typed result (`clean`, `working_copy_lost`, `failed`; today it returns nothing), and the hand-off runs only after `clean` (`working_copy_lost` and `failed` end with nothing written, the update still staged); an app that survived a session-end lock and shows its unlock screen runs the hand-off directly from there, with no second lock (W-6 (i)–(v)) | W-6 | R1 |
| Order | "Restart and update" → pre-check (below) → policy re-read (§8.1) → **the staged update verified again** (below) → re-hash every staged file against `staged.json` (table A; a mismatch removes that version's staging folder, code `UPD-FILE-DAMAGED-ON-DRIVE`) → the question about running text recognition or translation (`UPD-RESTART-TASK-RUNNING`, #935) and the save of unsaved changes (`UPD-RESTART-UNSAVED`, #888), each only when it applies → the restart dialog last → lock → teardown → write `applying/` (below) → spawn → wait for `started` → `app.exit(0)`. Every abort choice before the lock writes nothing.<br>**The verification** (owner 2026-11-30, A1, on CF-56 with CF-57 and CF-62; T6.9 security L-1's fix 1), in this order, the first failure deciding: `updates/staging/<v>/staged.txt` is present (a regular file; CF-57's presence test: the apply reads its sizes, §4.6); the kept `updates/staging/<v>/hilbertraum-release.dsse.json` is read (a missing file fails the verification) and `verifyEnvelope` verifies it under the embedded keys (§2.3); `checkPayload` accepts its payload with this computer's inputs, as at an import (§2.4, §2.5: the format, product, kind and channel, the version rule against the running version and the drive's, `min_upgrade_from`, the OS floors, `max_version` from the policy just re-read); the verified payload's `version` equals `<v>` byte for byte (the folder's name and `staged.json`'s `version`); every `staged.json` entry (name, size, sha256) equals the verified payload's `files[]` entry of that name; `staged.json` lists this system's apply script (§4.4); and `staged.txt`'s lines are exactly `<size> <name>` of `staged.json`'s entries, in the same order (release 1 wrote both from one list, §4.6), so the apply moves no member that was not compared with the signed list and hashed (owner 2026-11-30, O-3; lens 2 M-1; _Was:_ without the version, the apply script and `staged.txt` checks). Then the re-hash as before, which reads each listed file whole; `apply.cmd` and `apply.sh` are then written into `applying/` **from the bytes that re-hash read** ("`applying/` write order"). **What stays outside the check**: between the re-hash and the apply's moves the staged app members are not read again, and the apply compares their sizes only (C12); a program that can write the drive during that time is outside what the verification covers (§11.3). Once per click, never at a start or in the sweep (a genuine file 14–23 ms; 916–945 ms at the caps with release 1's three keys, CF-47). So "Restart and update" runs only an apply script whose bytes were verified on this computer at the click; a staged update that a later version verified under a key release 1 does not embed (after a fallback or "Go back") is not installed from release 1, which could not import that file either (accepted). **"Continue the update" verifies nothing** (its row below): start-file rule 1 already resumes any `applying/` without a click (§11.3). What the user sees when the verification fails (an unknown signer is not damage) and whether that refusal removes the folder are open for PR-7b (§5.12). _Was:_ "pre-check (below) → policy re-read (§8.1) → re-hash every staged file against `staged.json`", with no verification of the kept envelope (what the hand-off checks first was the owner's question CF-56) | W-6, F-6; owner 2026-11-30 (A1) | R1 |
| Precondition: the running app is the drive's app | the apply finds the root from its own place and swaps the root's artifacts (`%~dp0..\..\`), so the hand-off assumes the running app is a root artifact of the root R1 resolved (`locateDriveRoot`, `services/workspace.ts:42-53`): Windows, `dirname(PORTABLE_EXECUTABLE_FILE)` is that root; macOS, `HILBERTRAUM_DRIVE_ROOT` names that root (a start through the root's start file) or the running bundle is a root `*.app`; Linux, `dirname(APPIMAGE)` is that root or `HILBERTRAUM_DRIVE_ROOT` names it. Two paths are the same after `path.resolve` (no `realpath`), compared without case on `win32` and byte for byte elsewhere (the start file's `%~dp0` has a trailing `\`, `dirname` none; L1-18). On macOS and Linux a root given by `HILBERTRAUM_DRIVE_ROOT` always passes: release 1 cannot tell an override from a start through the start file, so only Windows can refuse an override root. When it fails (a bare exe one folder below the root, or on Windows an override that names a folder other than the exe's; every start through the start file sets the override to the exe's own folder and passes), "Restart and update" and "Continue the update" are refused before the lock with `UPD-NOT-DRIVE-APP` (copy key prefix `updates.restart.notDriveApp`), nothing is written and the update stays staged; the import and the staging stay allowed (owner 2026-11-24, Δ-31, §5.12) | T1.11 S10-1; owner | R1 |
| Pre-check | before the lock, and at the start of every import (table A, §4.5): `updates/` is created when it is missing (one plain `mkdir`: one that fails `EEXIST` runs the listing of §4.5 "Links under `updates/`" again, once, and a second listing that again finds no entry → `UPD-CANT-WRITE-DRIVE` (T6.0 fix 3, P-8, _Was:_ that answer unstated); `ENOSPC` → `UPD-DRIVE-FULL`, its parameters null; any other failure → `UPD-DRIVE-READ-ONLY`) and an entry there must be a real folder (§4.5 "Links under `updates/`"); the probe is table A.1's `updates/.write-probe` row (a file or a link at the name removed by its name, a folder by one `rmdir`, then `wx`, one byte written, closed, deleted; so a file left over by a kill is replaced, and a link there is never followed), with that row's answers (an occupied name → `UPD-CANT-WRITE-DRIVE`, `ENOSPC` → `UPD-DRIVE-FULL`, every other failure after the retries → `UPD-DRIVE-READ-ONLY`; a failing final delete is retried as §4.5's moves are, then ignored; L1-23, L2-15; T6.0 fix 2, N-3, _Was (T6.0 fix 1):_ "a `mkdir` that fails counts as the probe failing: `UPD-DRIVE-READ-ONLY`", and read-only as the answer to `EROFS`, the write-protect error or any failure that stays after the retries); free space = `bavail × bsize` ≥ 64 MiB (67,108,864 bytes, the third term of table A's formula; exactly 67,108,864 passes; with a `bsize` of 0 the free space is `bavail` × 1 MiB, as table A's formula reads it; when `statfs` fails this part passes; T6.0 fix 4, _Was:_ the equal case and a `bsize` of 0 unstated); failing either → no shutdown, code `UPD-DRIVE-READ-ONLY` or `UPD-DRIVE-FULL`; an entry at `updates/` that exists and is not a real folder, or the probe's name still occupied → `UPD-CANT-WRITE-DRIVE`, before the lock, nothing written (T6.0 fix 1, L1-M-3, L2-M-4; _Was (T6.0):_ "the probe removes whatever is at `updates/.write-probe` by its name and opens it `wx`", with no code for an entry that is not a real folder, and "only a failing open or write means read-only"; _Was:_ "the probe opens `updates/.write-probe` with flag `w` (a file left over by a kill is overwritten)") | W-6 (GAP-23, A-6); spike 9 DD5 | R1 |
| `applying/` write order | `mkdir updates/applying` → `handoff.txt` (temp, fsync, rename; §5.3) → `apply.cmd` then `apply.sh`, each written to `<name>.tmp`, fsynced and renamed with §4.5's retry (rule 1 only ever sees a whole script; L1-15, L2-2): at "Restart and update" **from the bytes the re-hash read** (each script read whole, hashed and kept in memory until the copy; a script over 1 MiB is read again and hashed while it is written, and a hash other than its verified entry's is a write failure of class `write-failed`), so no second read of `files/` decides what runs (owner 2026-11-30, O-3; lens 2 M-1); at "Continue the update" copied from `updates/staging/<v>/files/` (its row) → `finish-<n>` (below) → on macOS and Linux fsync `updates/applying/` and `updates/` (W-6, lens A-9). Any write failure after the teardown is handled as a failed spawn (below). _Was:_ "`apply.cmd` then `apply.sh` from `updates/staging/<v>/files/`, each copied to `<name>.tmp`" for both paths | W-6; L1-15, L2-2; O-3 | R1 |
| `finish-<n>` cap (per computer and boot) | **before the lock**, with the pre-check (L1-1, L2-1): (a) when `updates/applying/handoff.txt` is missing or damaged, or its `os` is not this system, or its `boot` is more than 300 s from this computer's (another computer, or a restart since), R1 deletes every `finish-<n>` and `launch-<n>`: a new computer, or a restarted one, gets three new tries, and rule 1 resumes there again; (b) then, if `finish-1`, `finish-2` and `finish-3` all exist (no free marker), the hand-off is refused like a failed spawn of class `finish-cap`, with no spawn: R1 shows `UPD-HELPER-BLOCKED` without the "Try again on this computer" button, logs `handoff-failed class=finish-cap`, appends no new line when the last valid one already is this version's `helper-blocked`, and does **not** shut down; (c) otherwise the hand-off goes on and, after the scripts, creates the lowest free of `finish-1`, `finish-2`, `finish-3`. So one computer spawns at most three times per boot without the apply making progress (the apply deletes the markers when it takes its lock; Δ-41, aligned to the owner's "three tries per computer": _Was:_ `finish-3` was created by the refusal of a third hand-off, so only two spawned); (d) a failed spawn that removed `applying/` took its markers with it, so R1 also keeps **the failed-hand-off count**: going back from the last valid line of `last-result.txt` (within the 65,536 bytes G0 reads), the number of consecutive valid lines that are `helper-blocked`, name this version and carry this computer's `os` and a `boot` within 300 s of this computer's; the count stops at the first valid line that is anything else (another code, another version, another computer or boot, a `cleared`). Every failed spawn and every missing acknowledgement appends one such line; refusals by (b) or (d) append none. At a drive-aware start a count of 1 or 2 offers "Try again on this computer" (§5.7); a count of 3 (the third failed hand-off: the first "Restart and update" plus two "Try again on this computer") ends the retries on this computer and boot: nothing is offered, the notice shows without the button, and a hand-off reached anyway is refused as at (b), except that no file is created (there may be no `applying/`), no line is appended and nothing shuts down. A restart, another computer or a re-import (its `cleared` line) starts a new count. **One limit**: at most three hand-offs per computer and boot, whichever record counts them, the `finish-<n>` markers while `applying/` stays or the failed-hand-off count after a removal; the first of the two to reach three ends the tries (T1.12 review V-2, owner 2026-11-24, Δ-41) | W-6 (GAP-24); L1-1, L2-1; V-2 | R1 |
| Windows spawn | `spawn(<SystemRoot>\System32\cmd.exe, ['/d', '/c', '.\\apply.cmd', String(process.pid)], { cwd, detached: true, stdio: 'ignore', windowsHide: true, env })`; no `shell`, no `windowsVerbatimArguments`. `<SystemRoot>` = `process.env.SystemRoot`; unset, empty or not an absolute path → a failed spawn of class `no-shell`, no spawn tried (L1-26, L2-25). Node builds the command line `C:\WINDOWS\System32\cmd.exe /d /c .\apply.cmd <pid>` (spike 10: `spawnargs`). No path on the command line: the script finds the root from its own place (`%~dp0..\..\`). Measured on 12 roots × NTFS and exFAT, 72 of 72 runs (spike 10, Norton on, Windows 11 x64 build 26300). Its open legs, placed by the owner 2026-11-24 (Δ-30): a Defender-only PC in O22's pre-release timing leg (T1.11 S1-1) and GitHub's `windows-11-arm` runner in the walk (T1.11 C-3) | spike 10 DD1; W-6 | R1 |
| `cwd` (both systems) | `path.join(<the drive root R1 resolved with locateDriveRoot and wrote applying/ under>, 'updates', 'applying')`; **never** `dirname(PORTABLE_EXECUTABLE_FILE)` (spike 10's probe shortcut; T1.11 S10-1). Two T7.1 rows: the exe one folder below the root; an override root | T1.11 S10-1 | R1 |
| Environment | `env` = `process.env` minus every name below, then `NoDefaultCurrentDirectoryInExePath=1` and `ComSpec=<SystemRoot>\System32\cmd.exe` added (Windows only). Iterate `Object.entries(process.env)` (it keeps the stored spelling). **Dropped** on Windows matched case-insensitively, on macOS and Linux case-sensitively: names starting `HILBERTRAUM_`, `PORTABLE_EXECUTABLE_`, `ELECTRON_`, `NODE_`, `BASH_FUNC_`, `LD_`, `DYLD_`; the names `BASH_ENV`, `ENV`, `SHELLOPTS`, `BASHOPTS`, `IFS`, `CDPATH`, `GLOBIGNORE`, `TAR_OPTIONS`, `POSIXLY_CORRECT`, `PS4`, `COPYCMD`, `DIRCMD`; on Windows also every spelling of `NoDefaultCurrentDirectoryInExePath` and `ComSpec` before they are set. Measured: the stub adds `PORTABLE_EXECUTABLE_APP_FILENAME`, `_DIR`, `_FILE`, Electron adds `ELECTRON_NO_ATTACH_CONSOLE`; all four are dropped (spike 10: 116 names → 92). A later apply may drop more; it can never restore a name | spike 10 DD1; W-6 | R1 |
| macOS and Linux spawn | `spawn(<sh>, ['./apply.sh', String(process.pid)], { cwd, detached: true, stdio: 'ignore', env })`; `<sh>` = the first of `/bin/bash`, `/usr/bin/bash`, `/bin/sh` that is a regular file with execute permission; none → a failed spawn of class `no-shell`. `detached` makes the child a session leader (`setsid`). `apply.sh` re-execs itself under bash when bash exists (W-21). **Measured on Linux** (spike 4a, Δ-39: WSL2 Ubuntu 24.04, the packaged static-runtime AppImage, 52 spawns on 10 roots × ext4, FUSE exFAT and drvfs, plus a namespace with no bash): the lookup works with `/bin` a link to `usr/bin`; the child is its own session, outlives the app and the old mount, and renames 67–224 ms after the app's exit (39 runs of the three base groups); with no bash the child runs under `/bin/sh` (dash) and still writes `started` (the spike's test script; release 1's own `apply.sh` then writes no `started`, so this wait ends in the `helper-blocked` notice: §5.5 "`apply.sh`: preamble, options, signals, `PATH`", T7.0 V-12); no denied name reaches it (Linux matching is case-sensitive, as written). The spawn inherits 37–39 descriptors (the AppImage runtime's pipe, descriptor 1023 on the old mount, files inside the mount, Chromium's sockets): closing them in `apply.sh` (§5.5, the bash rules) is what releases the old mount (without it the old image stays mounted for the new app's session). **macOS pending** P11a's spike 3 | W-6, B-13; spike 4a DD7 | R1 |
| Failed spawn, classes | R1 classifies before and at the spawn (spike 10 DD4): `cwd.length > 258` → `cwd-too-long` (no spawn tried); `child.pid === undefined` right after `spawn()`, or an `error` event, with code `ENOENT` while the shell exists → `cwd-missing-or-too-long`; `EPERM` or `EACCES` → `blocked`; the shell missing → `no-shell`; any other code → `spawn-failed`; plus `finish-cap` and `write-failed` (a write after the teardown failed). Measured: a cwd of 259 characters or more gives `ENOENT` naming `cmd.exe` 2 ms after `spawn()` (`LongPathsEnabled` doesn't help); with the real exe name a too-deep root never reaches the hand-off (the stub fails first at a 256-character exe path) | spike 10 DD4, item 5 | R1 |
| After a failed spawn | append `helper-blocked <v> <token> os=<os> boot=<boot>` to `last-result.txt` (§5.3); log `r1-app <os> handoff-failed version=<v> class=<class> code=UPD-HELPER-BLOCKED`; remove `updates/applying/` when this hand-off created it and `started` is absent (a "Continue the update" never removes it here); show the `helper-blocked` notice until it is dismissed, at most 60 s (owner 2026-11-24, §5.12 question 6), then quit (the teardown already ran). The update stays staged. When this hand-off removed `applying/`, the next drive-aware start on this computer and boot offers "Restart and update" labelled "Try again on this computer" at once, within the cap ((d) above; §5.7; V-2, owner 2026-11-24, Δ-41), so a buyer who allow-lists the helper can retry without a restart. R1's other removals are only the two of the next row | W-6 (CC-21, CE-D7); V-2 | R1 |
| A finished or dead `applying/` | at a drive-aware start, before the offers and the import gate, and in "Continue the update": when the folder holds `done` (finished: the apply's removal was cut short), or holds no apply script for this system and none can be re-copied from `updates/staging/<v>/files/` (dead), R1 removes the folder (recursively, with §4.5's retry; logged `applying-removed reason=done` or `reason=no-script`) and treats it as absent everywhere: the offers, the import gate, the confirmation (§5.7). A torn swap left that way is rule 2's and rule 3's, as for the accepted "apply script missing" class (L2-4). T1.11 S10-2 is closed by spike 10b: with the final line's order (removal before `start`, §5.5) and rule 1's `(goto)` prefix (§5.6), the cmd apply removes its folder with `LockBatchFilesWhenInUse` = 1 (34 of 34) and = 0 (the final text, 12 of 12); the measured residues of the old texts, an `applying\` that holds **only `apply.cmd`** at 1 (the old order) and an **empty** `applying\` at 0 (the `cd /d` before the `(goto)`), no longer arise from the order itself. This row stays the backstop for a removal cut short (an unplug, an Explorer window or a scanner on the folder). A folder left holding only `apply.cmd` can still arise at either value when something holds the script at the final line's `rmdir`, which then deletes `done` with the rest (T1.11 P3-5): it holds a script, so this row keeps it, and the apply removes it itself (§5.5 "Nothing to resume", a Scripts rule). R1 gets no further rule (orchestrator 2026-11-24) | W-6; L2-4; spike 10b DD4 (c); T1.11 S10-2 (closed), P3-5 | R1 |
| Start acknowledgement | before the spawn of a "Continue the update" R1 deletes `updates/applying/started` (if it cannot, it skips the wait and logs `handoff-started ack=stale`; L1-2, L2-6). After a successful spawn R1 polls `updates/applying/started` every 100 ms for at most **10 s**. Present → log `handoff-started`, `app.exit(0)`. Absent after 10 s → append `helper-blocked <v> <token> os=<os> boot=<boot>`, log `handoff-no-ack … code=UPD-HELPER-BLOCKED`, show the notice (as above), remove nothing (a slow first scan may still let the apply run; its later lines win), `app.exit(0)`. Measured spawn → `started`: **16–41 ms over 82 runs** (spike 1 item 4: 16 runs, 25–41 ms; spike 10: 66 runs, 16–39 ms; Norton on, the script's hash known; T1.11 C-6), so 10 s is more than 200× the worst case seen. The wait stays also because a helper can fail before its first line: a script held open for writing at the spawn makes cmd exit 1 and run no line at value 1 (5 of 5), and a Restart Manager query about the running script breaks it at value 0 (5 of 5; spike 10b DD4 (b)). The one spawn of spike 10b that ran no line at value 1 (1 of 41) was **likely the harness's Restart Manager query: reproduced at value 0, not at value 1** (a query loop during the start at value 1 left the script running 5 of 5; T1.11 P3-2). The 10 s acknowledgement covers it either way, and T7.2's value-1 row runs at least 40 spawns with no Restart Manager query and counts those that ran no line. R1 writes `apply.cmd` by temp + rename and closes it before the spawn (§5.4's write order), and the missing `started` stays the signal for a helper that never got going. A Defender-only PC joins O22's pre-release timing leg (owner 2026-11-24, Δ-30; T1.11 S1-1) | W-6; T1.11 C-6, S1-1, P3-2; spike 10b DD4 | R1 |
| `budget` | `30` seconds, a floor, in `handoff.txt`. Its clock starts at the spawn, after the lock, so the lock's own time is outside it. After the old app's process is gone the stub releases the exe in 0.22–0.27 s and exits in 0.42–0.62 s (spike 1: 45 runs, both stub builds, NTFS, exFAT USB 3, exFAT USB 2); the 10 s acknowledgement wait ends as soon as `started` appears. Times are spike 1's; spike 8 gives the mechanism only (the stub exits last; T1.11 S8-6) | spike 1 DD1 | R1 |
| End of the app | `app.exit(0)`, never a graceful quit (a hung quit would keep the single-instance lock and swallow the apply's start, CE-D6) | W-6 | R1 |
| "Continue the update" | offered only while `updates/applying/` exists at a drive-aware start (F-19, §5.7); when the last valid `last-result.txt` line is `helper-blocked` for that version it is labelled "Try again on this computer" (not after the cap). After a failed spawn that removed `applying/` the same label sits on "Restart and update" instead, on this computer and boot, within the cap (§5.7; V-2). "Continue the update" runs the whole path above with these differences: no re-hash of a staged update and no policy gate (W-13: once `applying/` exists the policy no longer stops it), the pre-check still runs, the `finish-<n>` cap runs first, `handoff.txt` is rewritten (§5.3), an `apply.cmd` or `apply.sh` that is missing, or whose size or SHA-256 differs from its `staged.json` entry, is re-copied from `updates/staging/<version>/files/` (through `.tmp`, as above) when that folder holds it, `started` is deleted before the spawn, and it removes `applying/` only by the previous row. A script for the other system that is missing and cannot be re-copied does not stop it | W-6, F-19; L2-2, L2-4 | R1 |
| Kill-on-close job (accepted residual) | a detached spawn from Node never requests breakaway: inside a `KILL_ON_JOB_CLOSE` job the apply dies within ~25 ms of the job's close, even with `BREAKAWAY_OK` (spike 10 item 6, 4/4). Kit starts are in no such job (the start-file path is in no job; a double-click on the exe runs in a job with `BREAKAWAY_OK` only, without kill-on-close). It is the class "apply killed after `started`": `applying/` stays and rule 1 or "Continue the update" resumes (owner 2026-11-24, S-P1-11) | spike 10 DD5 | R1 |
| `update.log` events of the hand-off | `r1-app <os> <event> version=<v> [<field>…] t=<…>` with `<event>` one of `handoff-refused` (`reason=` `read-only`, `full`, `policy-managed`, `policy-invalid`, `damaged`, `lock-failed`, `working-copy-lost`, `not-drive-app`), `handoff-aborted` (the user's abort choice), `handoff-spawned`, `handoff-started` (`ms=<n>`, or `ack=stale`), `handoff-no-ack`, `handoff-failed` (`class=`), `applying-removed` (`reason=done` or `no-script`), each with `code=` when a message is shown (L1-20) | F-11, W-6 | R1 |

### 5.5 The apply script and its journal (table B.4; W-21)

_Status: as built in P7's first half (PR-7a): `launchers/apply/apply.cmd` (T7.2, `a963f22e`) and
`launchers/apply/apply.sh` (T7.3, `b878346c`; `0c0a1348`), each written from this section and run
against the goldens `tests/fixtures/updates/journal-states/` (T7.0b, written from this record before
either script existed, and its later rounds) through `tests/helpers/apply-harness.ts`, and against
release 1's start files in the joint rows (`apply-joint.*.test.ts`, T7.13). Each script's class-A
review (Fable 5.2) found it sound with limits, and so did PR-7a's phase and security reviews (T7.8a);
their points are applied, or recorded in this section and §11.3. The release workflow
passes `launchers/apply` as `--apply` (§9.3, T7.13), so an update file built from this tree carries
these two scripts. No build of the app hands off to them yet (PR-7b)._

The apply scripts ship in every update file and are replaceable, but frozen code starts them (F-6,
F-7) and they must converge on every state an R1 writer leaves. One on-disk state machine serves both
twins: an apply interrupted on Windows may be resumed by `apply.sh` on a Mac after the drive moved,
and the reverse (T7.10's shared fixtures).

| Value | Exact value | Source | Frozen since |
|---|---|---|---|
| Arguments | `apply.cmd <pid>` / `apply.sh <pid>` from the app; `apply.cmd resume` / `apply.sh resume` from a start file. The script never takes a path argument: root = its own folder's grandparent (`%~dp0..\..\`; bash `$(cd "$(dirname "$0")/../.." && pwd)`). With any other argument list (a `<pid>` is 1 to 10 decimal digits, so any other single argument is another list; T7.0b O-6), or from a folder that is not `<root>\updates\applying` with `<root>\config\drive.json` present (a double-click on a staged copy; cmd compares the two folder names case-blind, `if /i`, as the frozen side finds the folder under any case, T7.2 review m-1; bash compares them byte for byte, so a case variant of `updates/` on macOS met by the hand-off's spawn exits here, a recorded limit, T7.3 review m-7; a link or junction at `updates` or `updates/applying` is not that folder, the owner's links rule in "Move order"; a cloud-synced folder there is that folder and goes on, to end in J1 as "Synced folders" says), it exits 0 having written nothing (L2-26 (a)) | F-6, F-7; L2-26 | R1 (R1 starts it so) |
| First action | create `updates/applying/started` (before the lock) | W-6 | R1 (R1 waits for it) |
| The apply's own version | **taken at run time, never written into the script** (T7.0 V-1): until the journal opens, the value of `handoff.txt`'s first `version` line when it is usable (§5.3: 1 to 64 characters of `[0-9A-Za-z.+-]`); from J2 on, `journal.txt`'s `version`, which J2 writes from it. It is the `<v>` of every `last-result.txt` line the apply writes (§5.8), the version in the writer token (`apply-<version>` when that fits 32 bytes, else `apply`; CF-43), `to` for `forward`, and through `to` the app members' names (the name table's patterns, "Name tables"). With no usable value (no `handoff.txt`, or one without a usable `version` line) the apply has no own version: "Nothing to resume" applies, its writer token is `apply`, and it writes no `last-result.txt` line. Why at run time: by §5.3 `handoff.txt`'s `version` is "the version whose scripts were copied into `applying/`" (R1 copies them from `updates/staging/<version>/files/`, and "Continue the update" re-copies a script that differs from that folder's entry; a later writer copies its own), so a constant could only repeat that line or disagree with it; no tool writes one (`make-payload`, `sign-release` and `build-hrupdate` read the scripts as bytes), and a constant would have to follow every version bump and the walk's build version `<v>-e2e` (`walk-build.mjs`, which leaves `package.json` alone). The scripts' bytes so stay the same from release to release until their text changes. _Was:_ "its own version, written into the script" (§5.3), with no writer | T7.0 V-1; entry check §3.3 | Scripts |
| Reading `handoff.txt` | §5.3's `key value` form under G0, the first line of a key winning; a line holds exactly two fields, the key and its value, and a third field makes that value unusable (§5.3's "the rest of the line" then holds a space, which no value allows; T7.0b O-3): cmd `for /f "usebackq tokens=1,2,3 eol= "` with `%%c` required empty (with `eol=` a space, which the default delimiters already strip, no line is a comment, so a first character `;` is read, never skipped; T7.0's probe), bash `IFS= read -r` with one trailing CR removed and the fields split with `set -f` on, exactly two of them required. `version`, `to`: usable as §5.3 says. `budget`: 1 to 5 decimal digits without a leading zero and at most 86400, else 30; cmd computes with `set /a` only on a value so tested (a leading `0` reads as octal, a word as a variable name). `pid` (bash's wait; cmd does not read it): 1 to 10 digits, read as a decimal number (leading zeros dropped, never octal), and 0 reads as absent (T7.3). `os`: `[a-z0-9]{1,16}`. `boot` (bash): 1 to 12 digits. `mode`: `forward`, `back` or `fallback`, absent = `forward`. The first line of a key decides: when its value is empty, has a third field or fails its test, that key is **unusable**, and a later line of the same key is never read (T7.0b O-7; _Was:_ "A value that fails its test reads as absent."). An unusable `version` or `to` is no usable value; an unusable `budget` reads as 30; an unusable `pid`, `os` or `boot` reads as absent; an unusable `mode` (empty, or a value other than the three) ends as T-aborted below, while a file with no `mode` line at all is `forward` (T7.0b O-5). `journal.txt`'s keys are read by the same rule. **G0's damaged-line rule does not apply to these reads** (as for the start files' reads, §5.6: cmd cannot test a line's bytes without a console program): a line whose first field is a known key is that key's line whatever bytes it holds, and a byte outside 0x20–0x7E or TAB in its value fails the value's test, so the key is unusable; a line whose first field is no known key is ignored (T7.0b review M-1, the orchestrator 2026-12-01). The scripts read each of these files whole: no line-length limit and no byte window of the app's readers (§4.5's 65,536 bytes) applies, since cmd cannot cap a read (T7.3). R1's "Continue the update" rewrites `handoff.txt` keeping only the non-damaged lines after its own four (§5.3), so after a Continue such a line is gone and a later valid line of the key decides: the same drive can end T-done after a Continue and T-nothing after a start file's `resume`, both safe (T7.0b re-check N-4; _Was:_ "writes a fresh `handoff.txt`, so it never hands such a line on"). **Recorded limits of cmd's reads** (T7.0b re-check N-1, N-3): the byte test above holds under a single-byte code page: the system's ANSI code page for the hand-off's own spawn, whose cmd is detached and has no console (measured 1252), and the console's OEM code page for a start file's resume and a double-click (measured 850), on a system where both are single-byte (T7.10 S1, its review Q3; _Was:_ "under a single-byte console code page, the one the hand-off's own spawn and a double-click give on a system set to a single-byte OEM code page"). Under code page 65001 (Windows' "Use Unicode UTF-8 for worldwide language support" option, or a console inherited at 65001) cmd decodes a lone non-ASCII byte to U+FFFD and the two-token test passes it (measured), and cmd cannot change its code page without `chcp`, a console program the cmd rules forbid. Such a damaged value is then read as usable and takes that value's ordinary path; it names no artifact or folder release 1 writes. P11a's UTF-8 Windows leg (T11.3a) runs it. A NUL byte: cmd's `for /f` stops reading a file at a line holding one, while bash's `read` drops the byte and reads on, so a file with a NUL inside a line can end differently on the twins (a journal: T-aborted `reason=journal` on cmd, a resume on bash; a zero-filled tail after whole lines reads alike). No golden pins a NUL line as equal across the twins. The same holds for `unconfirmed.txt`'s first line: bash keeps a line that is valid but for a NUL byte (T7.3 fix round 2, S-1). In J1 a `mode` of any other value, or a `back` or `fallback` without a usable `to`, ends as **T-aborted** (`aborted reason=mode`): the apply cannot tell its direction, so it moves nothing and writes no `last-result.txt` line (T7.0). A `handoff.txt` or `journal.txt` that exists is read three times, spread over the start-file replacement's bound (at least 2 s; a usable read ends it at once), before the apply concludes that it holds no usable value (§5.3 "An open journal"; re-check N-2). **Every cmd character test of the apply** (`version`, `to`, `budget`, `pid`, `os`, `boot`, `staged.txt`'s sizes, `journal.txt`'s values) uses the start files' two-token form, and runs only after the field is seen non-empty (`if not "%%b"==""`: an empty field hands `"?"` to the test, which gives `?` and no second token, so it would pass, and the substring tests that follow break the line's parse on an undefined variable, §5.6; re-check N-5): `if not "%%b"=="" for /f "tokens=1,2 delims=<allowed>" %%x in ("%%b?") do if "%%x"=="?" if "%%y"=="" …`, the second token required empty, since with one token a field that **begins** with the sentinel `?` would pass (measured by lens 1: `?a"&echo…` then ran its command; T7.0 fix round 1, lens 1 B-1) | T7.0; G0 | Scripts |
| Lock, cmd | the whole run inside `9>"%~dp0apply.lock" (call :main %*)` (or a multi-line block with `)` on its own line; on one line `( … do rem )` swallows the `)` and cmd exits 255 without the lock, spike 10 item 4). A second instance tests `2>nul (9>>"%~dp0apply.lock" (call ))`: failure = a live holder. The handle dies with the process (kill, `taskkill /T /F`, unplug: no stale state). A console child of the holder would inherit handle 9 and keep the lock, so the apply starts no console program and starts the new app with `start` (a `start`ed child does not inherit it) | W-21; spike 10 DD6 (a) | Scripts |
| Lock, bash | `mkdir updates/applying/apply.lock.d` succeeds = taken; then `owner` is written (`pid <$$>`, `os <os>`, `boot <boot>`, `lstart <ps -p $$ -o lstart=>`). A failing `mkdir` with a readable `owner`: live when the PID is alive and `ps -p <pid> -o lstart=` equals `lstart` (both compared with their leading and trailing blanks removed and each run of blanks read as one, since `ps` pads the day of the month; T7.3), whatever `boot` says (a clock step must not make a live lock stale; L2-24), provided `os` is this system; otherwise stale, and taken over by the steps below (a stale folder that still stands after six turns ends as one that cannot be made, below; T7.3). **The takeover of a stale lock is exclusive** (T7.3 review M-3: two instances that judged the same stale lock both removed the folder by its name and both took it, 1 in 120 pairs): it goes through renames that only one instance can win, never through removing the folder by its name on a judgement (the steps below; _Was:_ the review's form, in which the winner of the rename of `owner` removed the folder by its name and made it again: a winner stalled for more than (5)'s second then removed a folder another instance had just made, T7.3's `probe-lock2.sh`, confirmed by its re-check); a folder with no readable owner is taken the same exclusive way; **the steps** (T7.3, as `apply.sh` runs them; six turns at most): (1) `mkdir apply.lock.d`; made: `owner` written and read back, and one that does not read back as this instance's (`pid`, `os`, `lstart`) is a failed write: the folder removed, the end below; (2) the `mkdir` failed and nothing stands at the name: the end below; (3) a link or a file at the name is no lock: removed by its name (`rm -f`, which never removes a folder), back to (1); (4) a readable `owner`: live, the lock is held (`lock-busy`); stale: the instance writes its own owner to `owner.<$$>.new`, then renames `owner` to `owner.<$$>` (`mv -f`, judged by existence; both names deleted by name first), a rename only one instance wins, and only the winner reads `owner.<$$>`: the same `pid`, `os` and `lstart` it judged stale, it renames `owner.<$$>.new` over `owner` and reads it back as its own: taken (a rename or a read-back that fails goes back to (1)); another owner (a fresh one caught) is renamed back to `owner` and the lock held; a rename of `owner` that fails (another instance won it) waits 1 s and goes back to (1). The winner takes the folder over in place and never removes it by its name; (5) no readable `owner`: the instance drops its own marker `seen.<$$>` (an empty file) into the folder and looks again after 1 s; a folder that then has no readable `owner` and no `seen.<$$>` is another folder: a first look again; with the marker there, the folder is renamed to `apply.lock.d.<$$>` (such a folder removed first), a rename only one instance wins, and the renamed folder must still hold `seen.<$$>`: then it is removed and back to (1), whose `mkdir` one instance wins; a folder caught without it (one another instance made after the first look) is renamed back while the name is free, and the lock held; a rename that fails waits 1 s and goes back to (1) (T7.3 re-check, case (a): without the marker 14 of 40 pairs started 10 ms apart both took an owner-less folder); (6) six turns without the lock end as below. The names a takeover uses and may leave in `applying/` until the folder goes (an interrupted takeover): `apply.lock.d/owner.<$$>`, `apply.lock.d/owner.<$$>.new`, `apply.lock.d/seen.<$$>`, `apply.lock.d.<$$>`; an instance whose pid meets one deletes it first. Residual: a holder that stays more than 1 s between its `mkdir` and its `owner` write can lose its lock, and both instances then run (two instances suffice: the other's marker and second look meet that owner-less folder; L2-26 (d)); step (1)'s removal of the folder after a failed read-back can then remove the other instance's folder; a fresh owner caught in (4) is held by the catching instance for the moment before its put-back, and a third instance within that moment meets the folder owner-less, so its second look, 1 s later, meets the owner put back (harmless); a folder caught in (5) leaves the name free for that moment, and a third instance whose `mkdir` falls in it takes the lock beside the holder (the put-back then finds the name taken and leaves the caught folder at `apply.lock.d.<$$>`). An `owner` write that fails gives the lock up (the folder removed, then the end below), since a holder with no readable owner loses its lock to the next instance after 1 s. **Recorded limit** (T7.3 re-check N-2): the owner's read-back needs this instance's own `lstart`, so a system whose `ps` cannot print `lstart` for the apply's own process (BusyBox's `ps`) never takes the lock and ends every run as a lock that cannot be made (below: `started` only, the marker kept); the desktops release 1 runs on ship procps (Linux) or BSD `ps` (macOS), which print it. A lock folder with no readable `owner` is checked again after 1 s before it is called stale (the holder may be between `mkdir` and its write; L2-26 (d)). **A failing `mkdir` after which nothing stands at `apply.lock.d`** (the folder could not be made: a full or read-only drive) has no holder: the instance deletes no marker (its start counts, so the start files' bound falls through after three, §5.6), logs nothing, writes nothing more, starts nothing and exits 0; it is not terminal (T7.3 Q2, the orchestrator 2026-12-01). cmd cannot tell this case from a live holder (a failed redirection is its one test, "Lock, cmd") and ends as `lock-busy`; recorded limit: on a drive where `apply.lock` can never be opened while `updates/applying/` stays writable, each resume deletes its own marker and starts nothing, and no writer of release 1 makes such a file. `LC_ALL=C` and `TZ=UTC` are set on every `ps` command (`LC_ALL=C TZ=UTC ps -p "$pid" -o lstart=`; one live PID reads 01:11, 09:11 or 00:11 under three `TZ` values), never exported: an exported value would reach the app the apply starts with `exec` on Linux, which would then show times in UTC and run in the C locale (T7.0 V-12; _Was:_ "are exported before any `ps`"). cmd ignores `apply.lock.d`; bash ignores the `apply.lock` file | W-21 (GAP-5) | Scripts |
| Markers on the lock | an instance that finds a live holder deletes the one marker its own start caused and exits: started with `resume` (rule 1), the highest-numbered `launch-<n>`; started with `<pid>` (an app's hand-off: "Restart and update" or "Continue the update"), the highest-numbered `finish-<n>`; none when no such marker exists. It logs `lock-busy marker=<launch-1…3, finish-1…3 or none>`, writes nothing else and starts nothing. The instance that takes the lock deletes every `launch-<n>` and `finish-<n>` (progress, W-7) (T7.0 V-13; _Was:_ "a resume that finds a live holder deletes the highest-numbered `launch-<n>` (the one its start caused) and exits", silent on a start with `<pid>`). **Every later apply script keeps both deletions** (T7.8a review 1 m-4 (a); the owner, 2026-12-05): release 1's rule 1 counts its three `launch-<n>` markers and R1's `finish-<n>` cap counts its hand-offs on them, so without the taker's deletion every resume of one `applying/` would count, also those that made progress, and the fourth hand-off would be refused; without the deletion by an instance that finds a live holder, three double-clicks during one apply's wait would use the markers and the fourth start fall through while the apply runs. Only the `lock-busy` line and which marker ("highest-numbered") stay the scripts' own (_Was:_ `Scripts (R1 counts on it)`, a value §5.1 did not define) | W-7, W-6 | R1 (the duty) |
| Wait, Windows | **in J1, by a probe that moves nothing** (L2-13, L1-24; spike 1b): §5.6's write-open probe (`if exist "<x>" ( 2>nul (>>"<x>" (call )) \|\| set "HELD=1" )`) on every root artifact of this system, whatever its version, retried until all read "free", `budget × 250` attempts of a `for /l` delay (the loop's measured rate as T7.2 set it: "The delay and its budgets (cmd)" below; _Was:_ "T7.2 records the measured rate of the loop it ships"); an artifact whose attributes hold `r` (read-only, read with the built-in `%%~a`) is skipped by the probe, since a write-open of a read-only file always fails and the probe would read it held for ever (every apply a `timeout`, `applying\` never gone); a holder of such an artifact is then waited for by the first out-move's bounded retry (T7.2 review M-3); the journal opens only after it succeeds, so a `timeout` moves nothing and rests in the state it found: J1, or on a resume from J2 on the journal's state (the paragraph below B.5); it writes only its `update.log` line and, with a usable own version, its `timeout <v> <token>` line (T7.0b S-a; _Was:_ "a `timeout` always rests in J1 with nothing written but its line"). It reads "held" from the stub's process creation to the stub's exit, never-seen first starts sandboxed for 71.7 s and 77.9 s included (spike 1b: 2,457 of 2,457 samples), so it also waits for a start of the old version that the buyer double-clicked during the apply; the rename retry it replaces would have moved the exe from under such a stub while the stub had not yet opened its file (0.57–10 s; spike 1b surprise b). A free probe implies the old app's process is gone and the stub's unpack folder deleted, for both stub builds (the folder was gone at the re-check right after the first successful rename in 18 of 18 starts, spike 1b; the order rests on electron-builder's `portable.nsi`). Exhausted → `timeout`. **The first move keeps a bounded retry** (T1.11 P3-4; script text, T7.2): a holder that shares read and write but not delete (a state in spike 1b's own table) lets the probe read "free" and fails the rename, so the apply's first move of a root artifact (the out-move (b) of `win32`, §5.5's move order) is retried with the same `for /l` delay for at most `budget × 250` attempts, judged by `if exist` on source and target; still failing → T-io-error with nothing moved (J3's rule). No spike ran an apply that waits with the probe and then moves (spike 10b's applies still waited by `ren`): T7.2 runs this wait in a detached apply against a real stub. Residual (known limitation, T7.D): a start that begins after the probe read "free" and before the apply's first move, while its stub process is created but has no handle yet, is not seen by the move that follows | spike 1 DD3; spike 1b; W-21; L2-13, L1-24; T1.11 P3-4 | Scripts |
| The delay and its budgets (cmd) | every cmd wait and retry counts attempts: one attempt is its test (the probe, a move, `if exist`) and then one delay `for /l %%i in (1,1,<k>) do rem` in the same parsed block. **T7.2 sets `<k>`** so that one attempt takes at least 12 ms on the box (DESKTOPDIT; the median and the minimum over at least 1,000 attempts of the loop as shipped), so a host three times faster still spends at least 4 ms an attempt and `budget × 250` attempts never wait less than `budget` seconds (the floor, §5.4; the plan's T7.2, T1.11 S1-7: the rate depends on the loop's exact text, 600,000 to 1.5 million iterations a second on this box); **T7.2 then writes here** the loop line with its `<k>`, the box's median and minimum per attempt, and a CI windows runner's median as information. The budgets: the J1 wait and the first out-move, `budget × 250` attempts each; the start-file replacement, 500 attempts per name (at least 2 s at 4 ms or more an attempt). A CI row that runs a wait or a retry out uses `budget 1` (250 attempts) and asserts the outcome, never a duration (a slow runner makes the attempts longer, never fewer); a row that asserts "waited at least `budget` seconds" runs on the box only (T7.0 V-15). **The limit** (T7.0 fix round 1, lens 1 minor 5): the floor holds on hosts up to three times faster than the box; a faster host (2.4 ms an attempt, five times) ends a `budget 30` wait after about 18 s with a `timeout`, which is not terminal and starts nothing, and the next start resumes. No clock-based count is added: counting `%time%` changes needs a `call` or delayed expansion in the frozen path's parsed block. **As T7.2 set it** (2026-12-01): the loop line is `for /l %%i in (1,1,27000) do rem`. On the box (Norton on), over 2,498 attempts of each kind as `apply.cmd` carries them, in the faster of the two ways cmd runs the script (the hand-off's detached cmd, which has no console), the median and the minimum per attempt are 13.0 ms and 12.4 ms with `if exist` as the test (the cheapest test, so the one that sets `<k>`), 13.8 ms and 13.3 ms with a failed move, and 17.3 ms and 16.6 ms with the probe; in a console of its own (rule 1's resume) 13.0 and 12.6 ms, 14.2 and 13.7 ms, 18.1 and 17.5 ms. The delay alone is about 12.9 ms (about 2.1 million iterations a second in this form). **Measured again** (2026-12-08, PR-7a's admin session, on `apply.cmd` as shipped: T7.2's fix rounds made the move retry and the probe dearer after the figures above; the same `<k>`, attempts and ways, the box quiet, Norton on; each figure less the timing stamp's own cost of 0.04 to 0.16 ms): detached, the median and the minimum are 12.5 and 11.97 ms with `if exist`, 15.6 and 14.9 ms with a failed move, and 19.4 and 18.6 ms with the probe; in a console of its own 12.7 and 12.3 ms, 15.9 and 15.4 ms, 20.1 and 19.4 ms. **Every median holds the 12 ms floor; the lowest minimum misses it by 0.03 ms** (detached `if exist`: 11.97 ms, 12.01 ms before the stamp's cost is taken off), the box's own spread, as that test's body has not changed since 2026-12-01. On a host three times faster that minimum is 3.99 ms an attempt, so a `budget 30` wait lasts at least about 29.9 s instead of 30 s; `<k>` stays 27000 (the owner, 2026-12-08). A CI windows runner's median: **not measured.** The CI rows assert outcomes, never durations, and no CI log prints a figure per attempt; the whole `timeout-j1-app [cmd]` row, which waits out a `budget 1` J1 wait, took 3.9 to 8.6 s on the windows legs of PR-7a's CI and release runs, the harness's own work included, which sets no lower limit. It stays unmeasured until a CI job runs the loop the way the box run did. | T7.0 V-15; T1.11 S1-7; T7.2 | Scripts |
| Wait, macOS and Linux | only when `handoff.txt`'s `os` is this system, its `boot` is within ±300 s of this computer's (`sysctl -n kern.boottime` / `/proc/stat` `btime`), the last `/`-separated part of `ps -p <pid> -o comm=` is `HilbertRaum` (`executableName`, pinned by W-15 (v)) and `ps -p <pid> -o stat=` does not start with `Z`; then while all of them hold, at most `budget` seconds (or longer, never shorter). Exhausted → `timeout`. The `stat` test (spike 4a DD2, Δ-39): a zombie, an exited app that its launcher has not reaped, keeps its `comm`, and without the test the wait ran 24 s and would have ended in `timeout`; with it the wait ended 63 ms after the exit. Measured on Linux (procps-ng 4.0.4; the probe's `comm` matched its executable's name in 150 of 150 records, and the runtime's and `AppRun`'s never did; the real app's `HilbertRaum` is P11a's spike 4b); macOS (`comm`, `stat`) pending spike 3 (P11a) | W-21; spike 4a DD2 | Scripts |
| Nothing to resume | in J1, after the wait and in place of writing `journal.txt`: a run that finds no `journal.txt` and no `done`, and **no usable own version**: either **no `handoff.txt`** (rule 1's `resume`; the wait then uses `budget` 30 and, on macOS and Linux, has no process to wait for) or a `handoff.txt` with **no usable `version` line** (R1's rewrite in "Continue the update" when nothing is staged, §5.3), has nothing to resume: it creates `done` and runs the final line (below), `<artifact>` being the one root artifact of this system that the start file's root glob finds (§5.5 "The new app's start"); with none or two, the line removes the folder and starts nothing, and the next start goes through rules 2–3. No `last-result.txt` line; `update.log` `result code=nothing-to-resume`, writer `apply`. A `handoff.txt` that exists is read three times, spread over at least 2 s as §5.3 "An open journal" says, before the apply concludes it holds no usable `version` (G0: a read error deletes nothing; T7.0 fix round 1, lens 1 M-1; fix round 2, re-check N-2). A `version` line with no value is no usable version (T-nothing). A wait that runs out with no usable own version logs `timeout` (writer `apply`), appends no `last-result.txt` line (it has no version to name) and stays J1 (lens 2 m-6). (T7.0 V-1, _Was:_ "or a `handoff.txt` with **no `version` line** while `updates/staging/<its own version>/` does not exist": with no version written into the script there is no such folder to test, and an apply that went on without a version would install from a staging folder that R1 had just judged not staged.) No state of table B.5 meets the condition: R1 writes `handoff.txt` before the scripts and "Continue the update" rewrites it, and J2 on holds `journal.txt`. The case (T1.11 P3-5): something holds `apply.cmd` at the final line's `rmdir`, which deletes `done`, `handoff.txt` and the journal and leaves the held script; R1's removal rule (§5.4) keeps a folder that holds a script, and without this rule rule 1 would resume it at every start until three markers exist while R1 offers "Continue the update" and refuses imports. T7.2's row: a folder holding only `apply.cmd`, resumed by rule 1 and by R1's continue, ends with the folder gone, the root's app started and no result line; the protocol model gains the state "`applying/` with only the scripts" (W-59; P7's re-run adds it). Plan-rule change 21 | W-21; T1.11 P3-5 | Scripts |
| Systems an apply moves | forward: each system whose `from-<os>` is not `none` (the apply installs only systems already on the drive, G-36); `back` and `fallback`: each system whose `from-<os>` is not `none` | W-21 | Scripts |
| Move order, per system | systems in the order `win32`, `darwin`, `linux`; for each: (a) forward only: delete from `previous/` every artifact of that system, a stale copy of `to` left there by an earlier fallback included (`to` comes from staging), so that after (b) `previous/` holds exactly the one artifact moved there (F-7/W-21: at most one artifact per platform; the protocol model found a later fallback picking the stale copy as its target, T1.8 stage 3); (b) **out**: move every root artifact of the system whose version is not `to` into `previous/` (a root `*.app` has no version and always moves; `updates/previous/` is made first when it is missing, by one `mkdir` judged by existence, and when it cannot be made the move fails, `io-error step=out`; T7.0b review m-2); (c) **in**: if the root lacks `to` for the system, move it from its source: forward `updates/staging/<to>/files/` (the member the script's name table gives for that system, when `staged.txt` lists it, to the table's `install_as` name where there is one), `back` and `fallback` `updates/previous/`. Out first: a stop between (b) and (c) leaves an empty root, which rule 2 repairs, never two artifacts (CE-D9). `previous/` never receives an artifact of version `to`. Every move is `move /y` (cmd) / `mv -f` (bash), judged by the existence of source and target, never by an exit code. **A move that fails is retried while its source still exists**, for the start-file replacement's bound (cmd 500 attempts of the `for /l` delay; bash 3 tries with `sleep 1` between: at least 2 s), the first out-move keeping its own `budget × 250` attempts on cmd (Windows' probe and holder model; bash, which waits on the process and has no probe, gives its first out-move the same 3-try bound as every other move; T7.0c review m-1); it fails for good only when that bound runs out, while a missing source, a failed size test, a folder or a link standing at the move's target, and a `previous/` that cannot be made fail at once (a state, not a passing hold; T7.0c review m-1). This holds for every move and rename of the apply: the out-moves and in-moves, the rollback's moves, and the renames of `journal.tmp`, `unconfirmed.tmp` and the records (the owner, 2026-12-01, on T7.2 review M-2: an antivirus opens a file for a moment right after it is written, and a 1.5 s hold ended the update as `io-error`; _Was:_ every move but the first out-move and the start-file renames tried once). **A folder at a file's name** is never deleted or moved into: a folder standing at a name the apply deletes as a file, or at a move's target, makes that step fail as a write or move that cannot be made (cmd `if exist "<name>\*"`, since `del` empties a folder and `move` moves into one; bash `[ -d ]`; T7.2 review m-7, T7.3 review m-1); and **any entry** at the target of a folder's move (a `*.app`), a plain file included, makes that move fail, since `move /y` replaced a file there with the folder (T7.2 fix round 1, Q1). **cmd's folder test is `if exist "<name>\*"`, never `if exist "<name>\"`** (measured on NTFS and on the exFAT stick, directly and through a junction: `"<name>\"` answers "a folder" for a plain file whenever the path runs through a junction; `"<name>\*"` answers a file no, a folder, an empty folder or a junction yes, nothing no; T7.2 S-A, the orchestrator 2026-12-01; the start files' rule 1 text, §5.6, takes the same form). A stale file the apply deletes before a write is retried like a move while it still stands, and then the write fails (T7.2 fix round 1, Q4). **Links and junctions** (the owner, 2026-12-01, T7.3 review M-4: through a link at `updates/previous` a forward apply deleted `*.app` folders outside the drive): the apply never deletes, moves into or writes through a link. `updates/previous` and `updates/applied` that are a symbolic link or a junction (cmd: a reparse point, `%%~a` holding `l`) count as folders that cannot be made (`io-error step=out`; `not-recorded … reason=not-written`); an entry of `previous/` that is a link is removed as the link itself (bash `rm -f`; cmd `rmdir` without `/s` for a folder link, never `del` through it); every file the apply writes (`<name>.tmp`, `<name>.new`, `unconfirmed.tmp`, the keep-safe copies in `previous/`) is first deleted by name and written only when nothing stands at the name afterwards (§5.5 "J5's records", extended). A link at such a name, to a file or to a folder, is removed as the link itself (bash `rm -f`; cmd `rmdir` without `/s` for a junction or a folder link, `del` only for a file link) and the file is then written; only a real folder at the name makes the step fail (the folder rule above; T7.0c STOP-2). A root artifact that is a link moves as the link. The drive itself may be reached through a link (a root or a mount path that is one): the link tests judge only the entries named above, never the root's own path (T7.3 re-check N-1: a test that answered for the root left a resume seeing no app at all). `updates/staging/<to>/` reached through a link is read, and its members are moved out (and the Linux member given its bit) as from a folder: the app's own reads of staging follow §4.5, and the apply deletes nothing there through a link (T7.3 re-check). The start files' following of links stays §5.6's recorded limit. Recorded limit: a `previous/` that becomes a link after a swap began (a drive tampered with during the update) is not moved out of by the rollback either (nothing through a link), so that system's root can stay without its artifact until rule 2 repairs it (T7.0d review). Every apply finds each system's root and `previous/` artifacts by that system's own start-file rule, whatever system it runs on (§4.4, CF-33: `win32` names after an ASCII fold of the fixed parts, `darwin` and `linux` names byte for byte, the version part as written; so `apply.cmd` tests a `darwin` or `linux` name's fixed parts byte for byte after its case-blind `for`, and `apply.sh` folds a `win32` name). (a)'s deletion is judged by existence too; a stale artifact that stays in `previous/` is **T-io-error** (`io-error step=prune`), as a move that fails for good is (T7.0). A folder in `previous/` at an artifact's name is no artifact (each system's start-file rule lists files only): (a) leaves it; at the out-move's target it makes that move fail (the folder rule: `io-error step=out`); at any other name it stays (T7.0c STOP-4). **(a) runs only while the root still holds an artifact of the system whose version is not `to`**, so a resume after (b) never deletes what (b) moved there (T7.0 fix round 1, lens 2 M-3; _Was:_ (a) unconditional, which on a resume between (b) and (c) deleted the only copy of the old version). Recorded limit: with `from-<os>` `unknown` and two root artifacts, a kill between their two out-moves lets the resume's (a) delete the first one moved; `previous/` then holds one, as F-7 wants | W-21 duty 3 | Scripts |
| Synced folders | **An update is never installed in a cloud-synced folder, and never left stuck there** (the owner, 2026-12-01, after `impl/p7/sync-folders/analysis.md`: A1 the app refuses up front, at the import and at "Restart and update", with a message to move the whole HilbertRaum folder to a USB drive or an unsynced folder, PR-7b with the import's `service.ts` place; A2 the scripts, below; A3 the app removes an `applying/` that no script can be working on, PR-7b. Why: a Cloud Files folder carries the reparse flag cmd's link test reads, so before this row the apply exited at the gate, `applying/` stayed and every import was refused; a synced drive also uploads the encrypted workspace with its key file, T7.2 re-check N-1). **cmd**: an entry whose `%~a` holds `l` is told apart with `dir`: the script writes a `dir /a /-c` listing (of which, below) into a listing file **outside the drive**, `%TEMP%\hilbertraum-dir-<token>.tmp` (a per-run name with §5.1's token, deleted by name before and after each read; since §5.1's token repeats for two cmd processes started in the same second, the name is first reserved by an atomic `mkdir "%TEMP%\hilbertraum-dir-<token>"`, redrawn up to 20 times while another instance holds it, and the reservation removed after the read; T7.2's synced round), and reads it with `for /f`, so no listing is ever written through a link that is still being judged, nor shared by two instances (T7.2 synced round, QA, QB; _Was:_ `updates\applying\dir.tmp`); when `TEMP` is unset or the listing cannot be written, an entry holding `l` counts as a link, the safe side; a folder's listing is of `<parent>\<name>*` (a file's is of `<parent>\<name>` itself, which lists that file alone: no sibling can stand in), and the entry's line is found by its name (compared case-blind, as listed) standing at the place where the `.` line of `updates\applying\`'s listing puts its name, and **every `.` line of that listing must agree** (the same word, the same padding): when two disagree there is no reference, and every entry holding `l` counts as a link, the safe side (`dir`'s own `.` line cannot be removed, so a forged `.` line, from the volume label in the listing's header above it or from a junction's printed target below it, either agrees with it, harmless, or makes every entry a link; T7.2 synced re-check N-2, where a forged later `.` line voided the rule below, and T7.2 fix round 4's STOP, where a label forged an earlier one), with nothing trimmed, so a sibling whose name prints alike (a leading space, a letter the code page's best fit prints in ASCII, a leading `;`) never stands in for the entry (T7.2 synced review M-1, m-1: such a decoy made a real junction read "cloud", and the apply then deleted, moved and wrote through it); and a listed line with any other word that reads the name followed by ` [` (a link's own line, which no sibling hides) makes the entry a link whatever else matched, so a twin in a case-sensitive folder or a sibling whose short name starts with the name never turns a link into cloud (its review, fixed2's residuals); a listing's text is drive data (`dir` prints a junction's target raw, line breaks included, so one junction, made without admin rights, adds whole lines of any text): no listed text is ever expanded as a command, every `"` is dropped before any expansion, and the matched line's type word is tested only as a `for` variable, the outcome kept as a flag, never the word, as the cmd rules hold for the fields of `handoff.txt`, `journal.txt` and `staged.txt` (T7.2 synced re-check N-1: a forged line ran an injected command and stopped the apply with no terminal state); the entry's type word is compared with the word `dir` prints for `.` in the listing of `updates\applying\` itself: the same word is a cloud placeholder folder (OneDrive and every client of Windows' cloud-files system; measured: OneDrive folders `<DIR>`, a junction `<JUNCTION>`), any other word (`<JUNCTION>`, `<SYMLINKD>`) a link, for which the links rule holds; a file with `l` is a cloud file when its line shows a size (in parentheses when online-only), a link when it shows `<SYMLINK>`. No fixed word is compared, since `dir`'s words are translated in some Windows languages (German Windows 11 26300 prints them in English). At the gate ("Arguments") a link at `updates` or `updates\applying` exits as before, having written nothing; a cloud folder there goes on. In J1, after the wait and before the journal, the root, `updates`, `updates\applying`, `updates\previous`, `updates\applied`, `updates\staging` and the root's artifacts are judged so: any cloud entry → **T-aborted `reason=synced`**: nothing moved, `synced-folder <v> <token>` appended (§5.8), the staged update kept, `done`, `applying\` removed, the root's app started. **bash**: the root's physical path (`pwd -P`) under `$HOME/Library/CloudStorage/` or `$HOME/Library/Mobile Documents/` (macOS's File Provider and iCloud Drive folders) → the same end; "under" is strictly below the folder (the folder itself is no root), `$HOME` is compared both as given and as its own physical path (a home reached through a link), and an unset, empty or relative `HOME` tests nothing (a `HOME` of `/` tests `/Library/…`, harmless); on macOS (`uname -s` `Darwin`) the compare is case-blind (an ASCII fold), since `pwd -P` keeps the spelling it was given and APFS is case-insensitive by default, while on Linux it is byte for byte (the apply.sh synced review m-1, m-3); both bash twins test it (the row names no system; T7.0d R-3). **J1 alone ends an apply as synced**: the root's artifacts of every system count (T7.0d R-2), and from J2 on (a resume of an apply whose journal opened before any cloud entry was seen) every later link test uses the same `dir` classification, so a cloud entry is a plain folder or file there and the apply finishes, while a real link still ends by the links rule (stopping a swap already begun would leave more to repair; the app's A1 check refuses the next update; T7.0d, the orchestrator 2026-12-01). **Recorded limits**: Google Drive's streamed drive, plain-folder clients (a Dropbox folder outside Windows' cloud-files mode, a Google Drive mirror folder, Syncthing, every Linux client) and macOS's "Desktop & Documents in iCloud" show no mark and are not seen here (the app's A1 check covers what it can); a folder the client has not yet converted carries no `l` (a just-copied root), and an entry the J1 check did not meet is, for every later step, a plain folder or file when `dir` calls it so (above), never a reason to stop; the `dir` comparison was measured on German Windows 11 26300 only; any reparse point that is no link, a folder or a file (for example one with a third-party tag a user can set without admin rights), counts as a cloud entry (T7.2 synced round, QC; its review m-2: `compact /exe` gives no `l` on this build); a killed apply leaves its listing in `TEMP` (the names of the listed folder's entries, no data; its review m-3); a volume label is drive data that `dir` prints in every listing's header: one that forges a `.` line in disagreement makes a real cloud folder at `updates` or `updates\applying` read as a link, so the gate exits having written nothing (the stuck state above, reachable only through a crafted label; the app's A1 check covers it), and one holding `<…>` text, agreeing or not, makes every cloud file read as a link (a cloud file at a move's target is deferred instead of replaced, a cloud `confirmed` or `launch-count` file kept instead of removed); the same label also hides cloud entries from J1's synced end (a disagreeing one every entry, one holding `<…>` every file, so the root's artifacts), and the apply then goes on as the later steps and the links rule decide, possibly in the synced folder, which only a crafted label reaches and the app's A1 check refuses first; none of these writes through a link (T7.2 fix round 5; its re-check n-3); a root whose name the console's code page cannot show is not matched in its parent's listing, so the root itself is not judged (its `updates` and `applying` still are) | the owner 2026-12-01 (A1–A3); T7.2 re-check N-1; `impl/p7/sync-folders/` | Scripts |
| Start files | **Which files** (T7.0 V-9): the four root names of the name table, `Start HilbertRaum.cmd`, `Start HilbertRaum.command`, `start-hilbertraum.sh` and `READ ME FIRST.txt` (`START_FILE_NAMES`; the READ ME goes with the start files, whose messages point to it), each only when the staged update lists its member in `staged.txt`; a name whose member it does not list (a per-system update file) is left as it is, and a member that is missing or not of its `staged.txt` size is counted as deferred and leaves no `<name>.new` (it is not copied, or its copy is deleted; T7.0b review m-3). A listed name the root lacks is installed. **Only a forward apply** replaces start files: a `back` or `fallback` apply leaves the root's start files as they are (the newer version's, which keep release 1's rules and run with any version, as release 1's do) and writes `step-launchers` with `launchers replaced=0 deferred=0 unsaved=0` (owner 2026-11-30, O-2 (A): no apply ever puts an older start file back). **Later writers' duty** (O-2, lens 1 M-2): every later start file starts every older version's app, release 1's included, with `HILBERTRAUM_DRIVE_ROOT` and `HILBERTRAUM_MANIFESTS_DIR` set as release 1's start files set them (release 1's app runs under the newer start files after a fallback or "Go back" until the next forward update); the copies in `updates/previous/` are a keep-safe of the replaced files that nothing reads. **When**: a drive with none of the three start files at the root (every `prepare-drive` drive) gets them in J2, before any artifact moves, by sub-steps (3) and (4), then `step-launchers` in J2 (a `READ ME FIRST.txt` already at the root is not overwritten in J2; a later forward apply's J4 replaces it); otherwise in J4, after the swap. **The sub-steps** (J4): (1) each listed name the root holds is copied to `updates/previous/<name>` (`copy /y` / `cp -f`, over an older copy; judged by existence and size; `updates/previous/` made first when it is missing, T7.0b review m-2); a copy that fails is counted in `unsaved=<n>` and does not defer the name (the copy is a keep-safe nothing reads; T7.0 fix round 1, lens 2 m-7 with O-2 (A); _Was:_ "a copy that fails defers that name"); (2) `step-saved` is created: a resume that finds it skips (1), so a start file this apply already replaced is never copied over the saved one; (3) each listed member is copied from `updates/staging/<to>/files/` to `<root>/<name>.new` (`copy /y` / `cp -f`, judged by existence and the `staged.txt` size; bash gives the `.new` of `Start HilbertRaum.command` and `start-hilbertraum.sh` its execute bit before (4)); (4) `<name>.new` is renamed over `<name>` (`move /y` / `mv -f`). (3) and (4) run **per name, in `START_FILE_NAMES` order**: (3) then (4) for one name before the next (so a kill leaves at most one `<name>.new`; lens 1 minor 4). **The root is never without a start file**: the old file keeps its name until the rename replaces it in one step (NTFS, ext4 and APFS replace a name in one step; exFAT's replace was not measured, a residual that a resume repairs, since `<name>.new` is still there). A kill leaves at most a partial copy in `previous/` (in (1)) or one `<name>.new` at the root (after (2)): no root glob matches either, and the resume overwrites both. _Was:_ "a drive with no start file at the root (every `prepare-drive` drive) gets the new ones before any artifact moves; otherwise after the swap: each replaced start file moves to `previous/`, each new one is copied to `<name>.new` and renamed over the root name (never written in place)": moved first, the old file left the root before the new one arrived. Each rename is retried with the `for /l` delay for at least 2 s (bash: 3 tries with `sleep 1` between; T7.3 review m-9) and judged by `if exist` (never by errorlevel; spike 10b DD2): with `LockBatchFilesWhenInUse` = 1 a start file is locked while it runs and while any process its `start` created runs, so on the Kit path the old version's stub holds it until a few ms after it releases the exe (the replacement failed 5–7 times after the exe's move, then succeeded; 0–42 ms after the holder's exit). At value 0 the rename succeeds at once even under a running start file, and that start file then reads on in the new file at its old offset (12 of 12; spike 10b part 2): the rename is not what keeps a start file safe. What does is that every start file hands over and ends inside one parsed block (rule 1 with its `(goto)` prefix; rules 2–3's `start` of the exe followed by the end of the file), and the apply runs only after that. Residual (not measured): a user who starts a start file by hand in the very milliseconds of its replacement could read mixed lines at value 0. When the bound (500 attempts) runs out the apply keeps the start file it has, deletes `<name>.new`, counts the name in the `launchers` line's `deferred=` and goes on to its terminal state (a failed replacement is never `io-error`). Then `step-launchers` and one `launchers replaced=<n> deferred=<n> unsaved=<n>` line, `replaced` counting every name whose member now stands at the root, an installed one included (lens 2 m-6); a `READ ME FIRST.txt` that J2 keeps counts in no field, so a drive with no start file logs `replaced=3 deferred=0` (T7.0b O-2) (T7.0 V-4, the record's first inner conflict: _Was:_ "logs `launcher-replace-deferred`", an event the event list below did not have; the deferral is now a field of `launchers`, and no `launcher-replace-deferred` line is written). **What a deferral loses**: until the new version's reconcile installs its own start files from its bundle at its next start (§6.3), the drive starts with the old ones: release 1's frozen rules (rule 1, its counter, rules 2–3) keep working with any version, but the newer start files' rules (per-computer counts after a confirmation, the in-flight record on macOS and Linux, the fallback through the apply, the `blocked` and `restored` lines, a progress line per try) are absent. **Every later apply replaces the bash start files by rename, never by writing over them in place** (T7.8a review 1 m-4 (c); the owner, 2026-12-05): release 1's bash files rest on a running `bash` reading the old file through its open descriptor, which holds only for a rename; written in place (`cp -f` over the name), a waiting stand-in ran 18 of the new file's 20 lines from its old offset (ext4 and drvfs). A release-1 bash file is still being read while an apply could replace it only on the fall-through path and under `--check`, so the window is small; the duty is for ever | W-21; spike 10b DD2 | Scripts; the rename of the bash files R1 (the duty) |
| Artifact versions from names | Windows `HilbertRaum-<v>-portable.exe`; macOS `HilbertRaum-<v>-mac-arm64.app.zip` (a root `*.app` is `unknown`); Linux `HilbertRaum-<v>.AppImage`. Root globs as R1's start files use them (F-18) | F-18 | R1 (the globs) |
| The new app's start | first the apply creates `updates/applying/done` inside its lock block (R1 removes a folder that holds it, §5.4, L2-4; an instance that finds `done` skips the wait, finishes by existence the terminal removals that `done` precedes in the terminal state it ended (the step files in every one; `updates/staging/<to>/` only when `step-result` shows a T-done, since the other ends keep staging, B.5; T7.0b O-12), and goes to the final line, its lines `started` then `start`: R1 removes a folder holding `done` at a drive-aware start before it offers "Continue the update" (§5.4), so only a start file's `resume` meets one, no app that handed off is still exiting, and a new app already running would hold the root exe for the whole budget, so a wait there would start nothing (T7.0b O-1, the orchestrator 2026-12-01; _Was:_ "goes straight to the final line", beside the paragraph below B.5 that made every run wait first)). **cmd, the final line**: after the lock block returns, at the script's top level, outside the `call :main` lock block (inside a `call`ed label `(goto)` only returns from the call), on one line:<br>`(goto) 2>nul & cd /d "<root>\" & rmdir /s /q "<root>\updates\applying" & set "HILBERTRAUM_DRIVE_ROOT=<root>\" & set "HILBERTRAUM_MANIFESTS_DIR=<root>\model-manifests" & start "" "<root>\<artifact>"`<br>with `<root>` and `<artifact>` expanded from the apply's own variables when the line is parsed (`cd /d "<root>\"` keeps the backslash, so a Kit at a drive root changes to the root, not to the drive's current folder; T7.2 D1, its review m-5; _Was:_ `cd /d "<root>"`). **Recorded limit** (T7.2 review m-4): `(goto)` ends the script's `setlocal`, so the rest of the line runs with the host's delayed-expansion setting; on a host with `DelayedExpansion=1` a root holding `^` with `!`, or `!<a defined variable>!`, fails the line's `cd` and `rmdir` after `done` (nothing starts; R1 removes the folder at its next start, since it holds `done`): §5.6 W-7 (e)'s class. **`<artifact>`** (T7.0 V-8), in every terminal state alike (T-done, T-refused, T-io-error, T-aborted, T-nothing): the one root artifact of this system that the start file's root glob finds once the terminal state's moves are done (`win32` and `linux`: the artifact itself; `darwin`: `<root>/Start HilbertRaum.command`, opened only when the root holds exactly one `darwin` artifact and that file exists); with none or two (a rollback that could not finish, a two-app root the apply found, a drive without this system's app), the line removes the folder and starts nothing (cmd: the final line up to its `rmdir`, without the two `set`s and the `start`; bash: the final shell's `rm -rf` and no `exec` or `open`), the `start` line logs `version=none`, and the next start goes through rules 2–3 (_Was:_ stated for T-nothing only). The `cd /d` and both `set`s stand **after** the `(goto)`: its implicit `endlocal` restores the variables **and the current directory** the script's `setlocal` saved (the spawn's cwd `updates\applying`); with the `cd /d` before the line an empty `applying\` stayed (3 of 3) and the new exe started inside it (spike 10b part 2, v6). **The self-delete first, the start last** (spike 10b DD1): with `LockBatchFilesWhenInUse` = 1 cmd holds the running script through an inheritable handle and `start` hands it to the started process, so in the old order (start first) the new exe's stub held `apply.cmd` for its whole session and `rmdir /s /q` removed everything but `apply.cmd` (0 of the 18 runs that reached the line); `(goto)` closes cmd's own handle, and removing first, then starting, removed the folder in 34 of 34 runs (NTFS and exFAT, two roots, F-6, Kit-path and resumed applies, no console window). At `LockBatchFilesWhenInUse` = 0 this exact text (v7) removed the folder in 12 of 12 runs and delivered both variables 12 of 12 (NTFS and exFAT, two roots; spike 10b part 2). A non-terminal end (`timeout`) leaves the script before this line. **v7 at value 1: T7.2's test row** (its lock-relevant order was measured there as v5, 34 of 34; the line belongs to the replaceable scripts). **bash, the final step** (spike 4a DD3, Δ-39): after `done`, `cd "<root>"`, then the apply replaces itself with a fresh shell that holds no descriptor on `apply.sh` (bash's script descriptor is close-on-exec):<br>`exec "$BASH" -c 'rm -rf "$1"; exec "$2"' apply-final "<root>/updates/applying" "<root>/<artifact>"`<br>on Linux, and on macOS the same with `open "$2"` in place of `exec "$2"` and `"<root>/Start HilbertRaum.command"` as `$2`; with `HILBERTRAUM_DRIVE_ROOT` and `HILBERTRAUM_MANIFESTS_DIR` set as the bash start files set them (`<root>` with no trailing `/`, and `<root>/model-manifests`; §5.6 "The order"; T7.0b O-13, _Was:_ "set as above") and `APPIMAGE`, `APPDIR`, `OWD`, `ARGV0` and the old image's `$APPDIR` entries in `PATH`, `XDG_DATA_DIRS`, `GSETTINGS_SCHEMA_DIR` removed (`rm -rf`: Finder's `._*` and `.DS_Store` may lie in the folder). Measured: the earlier text, an `rm -rf` from inside `applying/` and then the start, left an empty `updates/applying/` on FUSE exFAT (14 of 14) and drvfs (10 of 10), because bash holds `apply.sh` open and these file systems keep an open file's entry, and started the new app in a deleted folder (ext4, 22 of 22: `process.cwd()` throws, `OWD` unset) or in the left-over one (20 of 20); this form removed the folder 5 of 5 on ext4, FUSE exFAT and drvfs, with the new app's cwd and `OWD` the root. R1's removal rule (§5.4) stays the backstop: an empty folder holds no script, so it is "dead". The kernel exFAT driver is expected to behave like ext4 (P11a's spike 4b); macOS pending spike 3. T1.11 S10-2 is closed by spike 10b (§10.6). **Every later apply that starts an app sets `HILBERTRAUM_DRIVE_ROOT` and `HILBERTRAUM_MANIFESTS_DIR` as release 1's start files set them** (T7.8a review 1 m-4 (b); the owner, 2026-12-05): an apply can start release 1's app (T-refused, T-io-error, T-aborted, T-nothing, `back`, `fallback`), release 1 reads both, and without the second it lists the models bundled in the app, not the drive's; release 1's scripts set both (`apply.cmd`'s final line, `apply.sh`'s final step) | W-21 (CE-1, GAP-1); spike 10b DD1; spike 4a DD3; T1.11 S10-2 (closed) | Scripts; the rule below is R1's; the two variables R1 (the duty) |
| **CE-1 rule** | no journal state starts a start file, an app or a resume while `updates/applying/` exists; every terminal state (T-done, T-refused, T-io-error, T-aborted, and the scripts' T-nothing) creates `done`, then removes `applying/` and only then starts an app, on both systems (bash: the final shell's `rm -rf`, then `open` or `exec`; cmd: the final line above, removal before `start`); `timeout` is not terminal and starts nothing | W-21 (CE-1, duty 1); spike 10b; spike 4a | R1 (R1's rule 1 and R1's removal rule depend on it) |
| Name tables | the member names, their systems and their root (`install_as`) names are constants committed in the two scripts of that version and held equal to the release tooling's data by a test row (below; the scripts travel in the same signed file; T7.0 fix round 1, lens 1 minor 10, _Was:_ "the member names, their systems, their roles and their `install_as` names are constants the release tooling writes into the two scripts of that version"); `staged.txt` gives presence and size only; the draft check (§9.3) refuses a release whose scripts' table differs from the payload's `install_as` values (L1-13, L2-27). **The form the draft check reads** (T5.3, 2026-11-28): one comment line per member that has an `install_as`, `rem hilbertraum-name-table: <member>=<install_as>` in `apply.cmd` (`REM` and `::` read alike) and `# hilbertraum-name-table: <member>=<install_as>` in `apply.sh`, each script's lines together equal to the payload's whole `install_as` map; a line that holds `hilbertraum-name-table:` in any other form, or with the other script's comment sign, is refused (T5.3 review, m-2); the check reads comment lines, not what the scripts do; comment lines change nothing the scripts do, so P7's scripts carry them beside their own constants, written by the release tooling from the same data (CF-63). **As set by T7.0 (V-2)**: no tool writes into the scripts (`make-payload`, `sign-release` and `build-hrupdate` read them as bytes, and the signer's rebuild must give the same bytes), so the constants are committed text that **a test row holds equal** to the release tooling's data. The name-table lines stand at column 0 (never indented inside `apply.sh`'s body function), three in each script (`read-me-first.txt=READ ME FIRST.txt`, `start-hilbertraum.cmd=Start HilbertRaum.cmd`, `start-hilbertraum.command=Start HilbertRaum.command`), and the mark `hilbertraum-name-table:` stands in no other line, a comment about it included. The constants the scripts act on are twelve lines at column 0, in this order, `set "<NAME>=<value>"` in `apply.cmd` and `<NAME>='<value>'` in `apply.sh`: `HRA_APP_PRE` = `HilbertRaum-`; `HRA_APP_SUF_win32` = `-portable.exe`; `HRA_APP_SUF_darwin` = `-mac-arm64.app.zip`; `HRA_APP_SUF_linux` = `.AppImage` (an app member is `<PRE><to><SUF_os>`, its root name the same); `HRA_START_win32` = `start-hilbertraum.cmd`, `HRA_ROOT_win32` = `Start HilbertRaum.cmd`; `HRA_START_darwin` = `start-hilbertraum.command`, `HRA_ROOT_darwin` = `Start HilbertRaum.command`; `HRA_START_linux` = `start-hilbertraum.sh`, `HRA_ROOT_linux` = `start-hilbertraum.sh`; `HRA_DOC` = `read-me-first.txt`, `HRA_DOC_ROOT` = `READ ME FIRST.txt` (every system's). No other line of either script assigns a name starting `HRA_APP_`, `HRA_START_`, `HRA_ROOT_` or `HRA_DOC`. Roles are not constants: the family of a name says what it is (app, start file, document), and release 1 never reads `role` (§2.4). **The row** (T7.13, in `release-tooling-builder.test.ts`, beside the name-table rows it re-points): it reads both scripts' twelve lines and requires each name once, the two scripts' values equal, `HRA_APP_PRE` + `<v>` + `HRA_APP_SUF_<os>` equal to `make-payload.mjs`'s `APP_MEMBER_NAMES[<os>](<v>)` for a sample version, each `START_MEMBERS` entry's `name` and `root` equal to `HRA_START_<group>` and `HRA_ROOT_<group>` (`HRA_DOC`, `HRA_DOC_ROOT` for the entry without a group), and `nameTableOf` over each script equal to the members whose root name differs from their member name. A rename in `make-payload.mjs` (or in `drive-release.ts`'s `START_FILE_NAMES`, which `make-payload` checks against) turns the row red until the scripts follow | L1-13, L2-27; T5.3; T7.0 V-2 | Scripts |
| A cut script does nothing | `apply.cmd`'s first line is `@goto :whole`; its last two lines are the label `:whole` and the jump to the real start, so a copy cut short ends at "label not found" before it runs a line (measured by lens 2: a missing label ends the script); `apply.sh`'s whole body is one function called on the last line (L1-15, L2-2) | L1-15, L2-2 | Scripts |
| cmd rules | ASCII only, CR LF (P7 adds `launchers/apply/*.cmd text eol=crlf` to `.gitattributes`); the head is `setlocal enableextensions disabledelayedexpansion` (L2-26 (b)), then `set "COPYCMD="`; only built-ins (`ren`, `move /y`, `if exist`, `set`, `>`/`>>`, `rmdir`, `for`, `call`, `start` of the GUI artifact): no console program at all (no `ping`, `timeout`, `tasklist`, `find`, `chcp`, `wmic`, PowerShell), since each opens a visible window from the detached cmd (spike 10 item 7: 4 windows for 3 `ping`s and a `chcp`); the delay is a `for /l` loop; every output line puts its redirection first (`>>"file" echo …`); a write whose result matters is read with `\|\|` on its line or `if exist` afterwards, never `if errorlevel` (a failed redirection leaves ERRORLEVEL unchanged, spike 1b); no pipeline; every wait and every retry is a `for /l` loop inside one parsed block wherever its body allows, not a `goto` loop: cmd re-reads the script file at every `goto`, and a script that something holds or replaces at that moment runs other lines or ends (spike 10b P2-5; T1.11 P3-5); never `start` a `.cmd` (it runs `%ComSpec% /K`: a window that never closes, and with a missing `ComSpec` the script ends there); with `LockBatchFilesWhenInUse` = 1, `>`/`>>` onto a locked script and `del` of it fail with errorlevel 0, and `ren`/`move /y` with errorlevel 1: only `if exist` judges them (spike 10b DD5 (e)); `(goto)` ends the script's `setlocal`, which restores its variables and its current directory, so whatever the commands after it need (variables, `cd /d`) is done on the same line after it (spike 10b DD5 (f)); nothing may query the Restart Manager about a running apply script (`RmGetList` makes it exit 1 within 46–132 ms at value 0: a test-harness rule for P7's kill-point matrix and T11.8; spike 10b DD5 (g)); a resume started by a start file inherits the start file's starting environment unfiltered (rule 1's `(goto)` drops what the start file set inside its `setlocal`, spike 10b DD3), so the `COPYCMD` rule is required; files cmd writes are in the ANSI code page (start files: OEM), so no line another script or the app parses carries a path; `for /f` only over a file of this section, never over a program's output (one exception: the `dir` listing the script itself writes into `%TEMP%\hilbertraum-dir-<token>.tmp` for "Synced folders", the one file it writes outside the drive; `dir` is a built-in, and `DIRCMD` is cleared at the head beside `COPYCMD`); never `pause`, never parse JSON, never hash (C12); a field read from `handoff.txt`, `journal.txt` or `staged.txt` is compared and tested as a `for` variable, assigned to an environment variable only after it passed its test (a usable version, decimal digits, a closed word; the two-token form, "Reading `handoff.txt`"), and a key is only ever compared with the known key names, never used to build a variable name (T7.0 fix round 1, lens 2 m-5); **no path or file name is expanded with `%…%` inside a `for` body**: cmd then substitutes `%<letter>` of any active `for` variable, a calling label's loop included, in the expanded text (a root holding `%a` or `%f` broke the swap and skipped the wait), so a path stands only in a `for` set and the body uses the `for` variable, whose value is never scanned again (T7.2 review M-1); the head also clears every variable the script tests before it assigns it, and `RANDOM`, `DATE` and `TIME`, so cmd's own values come back (an inherited `RANDOM` holding `&` ran a command; T7.2 review m-2, m-3). **A later `apply.cmd` never reads its standard input** (T7.8a review 1 n-1; the owner, 2026-12-05): release 1's rule 1 starts the resume with the console as its standard input (measured: a `set /p` in a stand-in `apply.cmd` was still waiting after the start file had ended), where the hand-off's spawn has none; a command that asks a question would wait for ever while it holds the lock, and every later start would end `lock-busy` | W-21; spike 10 DD6 | Scripts; no read of standard input R1 (the duty) |
| bash rules | a POSIX-sh preamble re-execs the script under bash when bash exists (the lookup may start it with `/bin/sh`); bash 3.2 syntax; closes every descriptor above 2 (required: it releases the old AppImage's mount, §5.4; spike 4a), right after its options are set (next row); `LC_ALL=C` and `TZ=UTC` on each `ps` command, never exported ("Lock, bash"; _Was:_ "before any `ps`"); `sync` after each journal step; gives the installed AppImage and start files their execute bit (`chmod +x`: the reader ignores ustar's mode and Node creates files without it; L2-26 (c)) **before** their move or rename into the root: the staged Linux member before its move in, as each `<name>.new` before its rename (a kill between the move in and a later `chmod` left a 644 AppImage that the resume, skipping the move by version, never repaired; T7.3 review M-2); a resume that finds the Linux artifact of `to` at the root without its bit (an earlier kill, a `chmod` that failed) gives it the bit before the final step, so T-done starts it (T7.0c STOP-1, the orchestrator 2026-12-01) | W-21; L2-26 | Scripts |
| A staged member's size | (T7.0 V-11.) **In J1**, before the journal opens, a forward apply checks for each system whose root holds an artifact (the systems `from-<os>` will not name `none`) that `staged.txt` lists that system's app member of `to`, that the file `updates/staging/<to>/files/<member>` exists, and that its size equals the listed size, as text (§4.6; a listed size with a leading zero never equals it, so it is `member=size`, T7.0b O-8); a missing `staged.txt`, a member it does not list, a missing file or another size → **T-refused** (`incomplete <v> <token>`; `result code=incomplete os=<os> member=<missing or size>`), nothing written but the line, nothing moved. **In J3**, the same size test right before each move in from staging; a failure there → **T-io-error** (`io-error step=in os=<os>`), with the rollback of B.5. So `incomplete` covers a staged app that is missing or damaged on the drive as well as one the update file never carried (owner 2026-11-30, O-1 (a): the notice's copy, PR-7b's T7.6, is written for both and tells the buyer to import the update file again). With two failing systems the line names the first in the move order. The start files' members: "Start files" | T7.0 V-11; §4.6; L2-16 | Scripts |
| J5's records | (T7.0 V-3, V-11.) A forward apply only, each write through its `.tmp` name and a rename, each judged by existence (a `<name>.tmp` an earlier run left is deleted first, since a read-only one would refuse the write yet pass the existence test, and one that still exists after that delete makes the record `not-written`; T7.3. Then the `.tmp` is written, then moved over the final name with `move /y` / `mv -f`; the record is written when its `.tmp` was written (it exists after its write) and, after the move, `<name>.tmp` no longer exists and `<name>` exists, so an older `<name>` never counts for a `.tmp` that was never written (T7.3); otherwise it is `not-recorded … reason=not-written`, the `.tmp` is deleted, and an older `<name>` that could not be replaced stays as it is; T7.0b fix round 1, the orchestrator 2026-12-01); **a record that cannot be written does not stop the apply**: it logs `not-recorded` and goes on to the result line, `step-result` and J6 (a swap that is done is never undone for a record). (1) `updates/applied/` is made when it is missing (`mkdir`, judged by `if exist`). (2) **`updates/applied/<to>.json`**: one line, ASCII, JSON by construction because every value in it passed the version test (1 to 64 characters of `[0-9A-Za-z.+-]`) or is `none` or `unknown`: `{"format":1,"version":"<to>","from":{"win32":"<from-win32>","darwin":"<from-darwin>","linux":"<from-linux>"}}`, then CR LF from cmd (`>"…\<to>.json.tmp" echo {…}`) or LF from bash (`printf '%s\n'`), no byte-order mark, no space; the `from` values are `journal.txt`'s. Its reader is the new version (P8): JSON as §2.3 reads it, the line end being JSON whitespace, an unknown key ignored; release 1 never reads it. (3) **`updates/applied/<to>.dsse.json`**: a byte copy of `updates/staging/<to>/hilbertraum-release.dsse.json` (`copy /y` / `cp -f` to `.tmp`, its size compared as text with the source's, then the rename). **When the kept envelope is missing** (a "Continue the update" can hand off without it; "Restart and update" never does, §5.4 "Order"): no copy, `not-recorded what=applied-dsse reason=missing`, and an `applied/<to>.dsse.json` an earlier apply of the same version left stays as it is; the new version's re-verification (§6.9) and "Copy details for support" (§5.9: `not checked`) then have no envelope for this install. (4) The result line (`applied`). `back` and `fallback` write no record, only their line (B.5 J5); a result line that cannot be appended logs `not-recorded what=result-line` in every mode (T7.3 review m-8, T7.2 review m-6). A record of zero bytes after its write is `not-written` (a full drive makes the name and refuses the data; T7.3 review m-2) | T7.0 V-3, V-11; §6.9, §6.10 | Scripts |
| `apply.sh`: preamble, options, signals, `PATH` | (T7.0 V-12; the record had none.) **The preamble**, POSIX sh, outside the body function, in this order: (0) `PATH` as below (first, so the preamble's own `uname` and `command -v bash` never search the current folder, which is `updates/applying/` on the drive; lens 1 minor 6 (b)); (1) the arguments and folder check ("Arguments"): anything else exits 0 having written nothing; (2) the system: `uname -s` `Darwin` is `darwin`, `Linux` is `linux`, anything else (a BSD, Git Bash's `MINGW…`, Cygwin's `CYGWIN…`) exits 0 having written nothing: only release 1's app on macOS and Linux spawns `apply.sh`, and a start file run on another system must not move a drive's apps with tools that behave otherwise; (3) not under bash (tested by what the environment cannot fake: a subshell's `eval` of an array assignment, with a call of the bash-only builtin `shopt`, fails, since zsh, mksh and ksh93 also take an array assignment (T7.3 re-check); an inherited `$BASH_VERSION` let `dash` go on and stop at a syntax error, T7.3 review m-6; _Was:_ `$BASH_VERSION` empty; macOS's `/bin/sh`, which is bash in posix mode, counts as bash and goes on; lens 1 minor 6 (a)): `exec` the first of `/bin/bash`, `/usr/bin/bash` and the `bash` that `command -v` finds through `PATH` when that is an absolute path, as `exec <bash> "$0" "$@"`; **the re-exec happens at most once**: the exec'd bash carries a marker in its environment and, when the test fails again, goes on in that bash (it is a bash: a `BASH_ENV` file of the user's that disables `shopt` or `eval` made the test fail for ever and the script re-exec itself without end; T7.3 re-check 2, N-4; a marker inherited from the user's own environment makes a non-bash shell stop at a syntax error with nothing written, the improbable case); (4) **no bash at all**: append one `update.log` line, an empty line and then `apply <os> no-bash t=<UTC>` (`date -u +%Y-%m-%dT%H:%M:%SZ`, as the start files' `hr_log`; lens 1 minor 6 (d)), when `date` runs (without one, no line: the `update.log` script forms), and exit 0 **without creating `started`**, so R1's acknowledgement wait ends in its `helper-blocked` notice ("the update couldn't start on this computer", with "Try again on this computer" within the cap, §5.4) and `applying/` stays for a computer that has bash; rule 1's resumes on this computer do nothing until its three markers are used. **The body** (one function, called on the last line) begins with, in this order: `set +o errexit +o nounset +o noglob +o noclobber +o allexport +o xtrace +o verbose +o pipefail +o keyword` (`keyword` added: an inherited one made the body take its assignment arguments as bare names, so a run created `started`, logged a line with no writer and no event and left `applying/` as it was; T7.4b Fable review 2, R2-m4; the owner, 2026-12-05; _Was:_ the list without it); `unset POSIXLY_CORRECT` then `set +o posix`; `shopt -u failglob nullglob dotglob nocaseglob nocasematch extglob` (each exists in bash 3.2); `unset CDPATH GLOBIGNORE`; `IFS` set to space, TAB and LF; **then** the descriptors above 2 closed (`/dev/fd/*`, `exec <fd>>&-`, as spike 4a did: bash has read the whole function, so closing its own script descriptor does not stop it), so an inherited `noglob`, `nounset` or `errexit` cannot skip or stop that loop (T7.0 fix round 1, lens 2 m-3; _Was:_ the descriptors first). A resume a start file began inherits the user's environment (`SHELLOPTS`, `BASHOPTS`, `POSIXLY_CORRECT` included, CE-5), so the body sets every option itself. **Why no `errexit` or `nounset`**: every step is judged by the existence of its files, never by an exit code (§5.5 "Move order"), so a failing command must not end the run between two steps; `rm -rf` takes only `"${D:?}/${x:?}"` forms. **Signals**: `trap '' HUP` (a resume started from a terminal survives its close; R1's spawn is its own session already); `INT` and `TERM` keep their default: the process ends and the journal resumes from its state; `QUIT` is ignored once the script runs under bash, in every start form, the hand-off's spawn included, because bash ignores it itself (bash's manual: "In all cases, Bash ignores SIGQUIT"; measured under bash 5.2, `SigIgn` `0x4` started plainly, T7.Da review m-1; Bash 3.2 not run), so a `QUIT` does not end the apply (harmless: the journal holds the state either way); no `EXIT` trap. _Was:_ "`INT`, `TERM` and `QUIT` keep their default". **`PATH`** (set in the preamble's step (0)): inherited, minus every empty and every relative entry (an empty entry or `.` would search the current folder, which is `updates/applying/` on the drive) and minus the old image's `$APPDIR` entries (above), then `/usr/bin:/bin:/usr/sbin:/sbin` appended after the inherited entries, always, so `sysctl` and `ps` are found under a short user `PATH` and a harness's stub folder stays first (lens 1 minor 6 (c); _Was:_ the four folders only "when nothing is left"). Every program (`mv`, `cp`, `rm`, `mkdir`, `ps`, `sleep`, `sync`, `chmod`, `date`, `uname`, `sysctl`, `open`, `wc` (`wc -c`, a staged member's size), `dirname` (the root from the script's own path); the last two T7.3's; `sleep` for the lock's 1 s re-check, the wait and the journal's reads, re-check N-3) is found through that `PATH`, never by an absolute path, and run as `command <name>` (a resume a start file began can inherit exported shell functions named like `mv` or `rm`; release 1's own spawn drops `BASH_FUNC_*`, the start file's does not; lens 2 m-3), so a harness's absolute stub folder first on `PATH` parks a move or stands in for `open` on a CI runner (T7.10); the preamble's `cd` and `pwd` run as `command cd` and `command pwd`; an exported function named like another builtin (`set`, `read`, `printf`, `exec`, `local`, …) on a resume a start file began still changes the run: a recorded limit, the user's own environment (the hand-off drops `BASH_FUNC_*`; T7.3 review m-5); `LC_ALL` and `TZ` are set per `ps` command only ("Lock, bash") | T7.0 V-12; W-21; spike 4a; CE-5 | Scripts |
| `update.log` events | `<writer> <os> <event> [<field>…] <time>` with `<writer>` `apply-<version>` or `apply` ("The apply's own version"), `<os>` the system the script runs on, and the events of the table below (T7.0 V-4; _Was:_ "`started`, `lock-busy`, `waited` (`attempts=` or `s=`), `journal`, `moved` (`os=`, `dir=out` or `in`), `launchers`, `result` (`code=`, `nothing-to-resume` included), `timeout`, `io-error`, `aborted`, `start` (`os=`)", without the fields' order or `not-recorded` and `no-bash`) | F-11; T7.0 V-4 | Scripts |

**The apply's `update.log` events** (T7.0 V-4). Fields in the order given, each `key=value` with a
value of `[0-9A-Za-z._+-]` (a version, a count, a word of the closed list given); no path, no file
name, no free text; an empty line before each line (G0); a failure ignored (§5.3).

| Event | When | Fields, in order |
|---|---|---|
| `started` | every instance, after the arguments check and `started`'s creation, before the lock; its writer token is the run's own version as the reads of `handoff.txt` and `journal.txt` decide it (§5.3, §5.5 "Reading `handoff.txt`", each file with its three reads), so both reads come before this line (T7.0b review m-1) | `by=app` (started with `<pid>`) or `by=start-file` (`resume`) |
| `lock-busy` | a live holder found ("Markers on the lock") | `marker=` `launch-1`…`launch-3`, `finish-1`…`finish-3` or `none` |
| `waited` | J1's wait ended with every artifact free (also after 0 attempts; bash logs `s=0` when it does not wait: another computer's or boot's `handoff.txt`, no process to wait for) | cmd `attempts=<n>`; bash `s=<seconds>` |
| `timeout` | J1's wait ran out (with `last-result.txt`'s `timeout` line; with no usable own version, writer `apply` and no `last-result.txt` line, the folder staying J1) | cmd `attempts=<n>`; bash `s=<seconds>` |
| `journal` | J2: `journal.txt` renamed into place and read back (logged only once the read-back gives its seven keys; T7.0c STOP-3) | `mode=<forward, back or fallback>` `to=<version>` |
| `moved` | each move done, rollback moves included | `os=<win32, darwin or linux>` `dir=<out or in>` `version=<the artifact's version, or unknown>` |
| `launchers` | `step-launchers` created (J2 or J4) | `replaced=<0-4>` (every name whose member now stands at the root, an installed one included) `deferred=<0-4>` `unsaved=<0-4>` (a copy to `previous/` that failed) |
| `io-error` | the step that failed for good, before the rollback | `step=<journal, unconfirmed, prune, out or in>`, then `os=<os>` for `prune`, `out` and `in` (`journal`: T7.3 Q4) |
| `aborted` | T-aborted's cause | `reason=<confirmed, mode, journal or synced>` (`synced`: "Synced folders") |
| `not-recorded` | a J5 record not written (J5 goes on); `result-line` in every mode | `what=<applied-json, applied-dsse or result-line>` `reason=<missing or not-written>` (`missing`: the kept envelope is absent) |
| `result` | once in every terminal state, before `done`; in T-done it is written with J5's `last-result.txt` line, before `step-result`, so a resume that finds `step-result` (J6) writes neither again (T7.0b O-4) | `code=<applied, went-back, fallback, incomplete, io-error, synced-folder, aborted or nothing-to-resume>` (`synced-folder` for T-aborted `reason=synced`, which writes that line; the other T-aborted ends log `aborted`; T7.0d R-1, the orchestrator 2026-12-01); with `incomplete` also `os=<os>` `member=<missing or size>`, naming the first failing system in the move order |
| `start` | right before the final line (cmd) or final step (bash) | `os=<os>` `version=<the started artifact's version, unknown, or none when nothing starts>` |
| `no-bash` | the preamble found no bash (writer `apply`) | none |

**The journal states (table B.5).** `<v>` is the apply's own version: `handoff.txt`'s `version` until the
journal opens, `journal.txt`'s `version` from J2 on (§5.5 "The apply's own version"); `to` and `from-<os>`
come from `journal.txt` (T7.0 V-1; _Was:_ "`<v>` is `handoff.txt`'s `version` (the apply's own)").

| State | What is on disk | Who may resume it | Next |
|---|---|---|---|
| **J0 handed off** | `applying/` with `handoff.txt` and the copied scripts; no `started` | R1 rule 1; "Continue the update" (R1 or later); the version's own start (W-21 duty 6) | J1 |
| **J1 acknowledged** | J0 + `started`; no `journal.txt` | any instance that takes the lock | the wait (both systems), then, the first that applies: no usable own version → **T-nothing** ("Nothing to resume"); a `mode` the apply does not know, or `back` or `fallback` without a usable `to` → **T-aborted** (`reason=mode`); `fallback` with any `confirmed/<v>_*` present (any entry at such a name, a folder or a link included, counts, as the start files' `if exist "…\confirmed\%UV%_*"` reads it; T7.0c fix round 1) → **T-aborted** (`reason=confirmed`); the drive in a cloud-synced folder ("Synced folders") → **T-aborted** (`reason=synced`), the staged update kept; forward with a carried system whose app member staging lacks, or holds missing or of another size than `staged.txt` lists → **T-refused** ("A staged member's size"); else write `journal.txt` → J2; a `journal.txt` that cannot be written (through `journal.tmp` and a rename, judged by existence as J5's records are) is **T-io-error** with nothing moved, `io-error step=journal`, as J2's `unconfirmed.txt` is; the written journal is read back through the scripts' own reader before the first move and must give its seven keys, else the same end (a full drive makes the name and refuses the data; T7.3 review m-2, T7.2 review m-8), and the journal counts as written, with its `journal` line logged, only once that read-back gives the seven keys (T7.0c STOP-3) (an apply that ended there without a terminal state would have deleted the markers on taking the lock, so the start files' bound would never fall through; T7.3 Q4, the orchestrator 2026-12-01). Wait exhausted → `timeout` (stays J1) (T7.0 V-1, V-11; _Was:_ only the `confirmed` and "staging lacks" exits) |
| **J2 journal open** | J1 + `journal.txt` | the lock holder | forward: write `unconfirmed.txt` (`<to> <token>`, through `unconfirmed.tmp`) unless any `confirmed/<to>_*` exists (CE-D5), read it back; failure → **T-io-error** with nothing moved. Forward, a drive with none of the three start files at the root: install the listed ones (§5.5 "Start files", sub-steps (3) and (4)), `step-launchers` (a kill inside that install leaves some start files at the root, so the resume's condition is false and it goes on to J3; J4 then replaces all four names, `READ ME FIRST.txt` included: harmless; T7.3 review m-4). Then J3 |
| **J3 swapping** | J2 + some systems moved (root and `previous/` mixed, per the move order) | the lock holder, after a resume, on either system | a forward resume first writes `unconfirmed.txt` again when it is missing **or its first line is not a valid `<version> <token>` line (§5.3) whose version is `to` byte for byte** (a line `1.1.0` alone, or `1.1.0-rc.1 <token>`, is rewritten; T7.0c review m-11; the line is kept when its first field is `to` byte for byte and a second field, the token, is present, further fields ignored, as §5.3's grammar and the start files' count read it; a twin may also rewrite a line its own reader finds damaged, bash a byte outside 0x20–0x7E or TAB, a line over 1,024 bytes or a token outside §5.1's form, since a rewrite only refreshes the marker; T7.3 fix round 2, Q-1), and no `confirmed/<to>_*` exists (L1-16, L2-5; a drive from an earlier update holds one naming the root's version, which a kill between `journal.txt`'s and `unconfirmed.txt`'s renames left in place, so the new version was never counted for the fallback; T7.3 review M-1); each move done or skipped by version; a move that fails for good → **T-io-error**; all systems at `to` → J4, or J5 when `step-launchers` was written in J2 (below the table) |
| **J4 swapped** | every moved system's root holds exactly `to`; no `step-saved`, no `step-launchers` | the lock holder | forward: the root's listed start files copied to `previous/` (§5.5 "Start files" (1)), `step-saved` → J4 saved; `back` and `fallback`: `step-launchers` → J5 |
| **J4 saved** (forward) | J4 + `step-saved`; no `step-launchers`; at most one `<name>.new` at the root | the lock holder | each listed start file copied to `<name>.new` and renamed over its name, or deferred ("Start files" (3), (4)); `step-launchers` → J5 (T7.0 V-9: _Was:_ J4 → "start files replaced, `step-launchers`" in one state) |
| **J5 start files done** | J4 + `step-launchers` | the lock holder | forward: `applied/<to>.json`, `applied/<to>.dsse.json` (a copy of `updates/staging/<to>/hilbertraum-release.dsse.json`; §5.5 "J5's records": a record that cannot be written, or a missing kept envelope, is logged and skipped); append the result line (`applied` forward, `went-back` back, `fallback` fallback; version `<v>`); `back` and `fallback`: remove `confirmed/<v>_*`, `unconfirmed.txt` when it names `<v>`, and `launch-count.txt` (a folder or a link standing at one of these names is left as it stands, never deleted through, and J5 goes on: J5 has no failure end, and the folder rule never empties a folder; T7.0c review m-12); then `step-result` → J6 |
| **J6 recorded** | J5 + `step-result` | the lock holder | create `done`; forward: remove `updates/staging/<to>/` whole (the unused members of other systems included, L1-12); the start → **T-done** |
| **timeout** (not terminal) | the state the run found (J1, or the journal's state on a resume from J2 on, the paragraph below) + a `timeout <v> <token>` line when the run knows a usable own version (else the `update.log` line only); both systems wait before their first move or start (T7.0b S-a; _Was:_ "J1 + a `timeout <v> <token>` line (both systems wait in J1)") | the next start (rule 1, "Continue the update") | the state it found |
| **T-done** | `applying/` gone; root at `to`; the line written | — | the new version starts (forward) or the target starts (`back`, `fallback`) |
| **T-refused** | `applying/` gone; nothing moved; `incomplete <v> <token>` | — | the root's version starts and shows the notice |
| **T-io-error** | `applying/` gone; moves made so far reversed by version (`to` out, each `from-<os>` back in), `unconfirmed.txt` removed when it names `to`; `io-error <v> <token>`. **The rollback exactly** (T7.0), per system in the move order: (1) when the root holds `to`, **the system's `from-<os>` is not `to`, and the source no longer holds the system's `to`** (forward: `staging/<to>/files/` lacks the member; `back` and `fallback`: `previous/` lacks the artifact of `to`; existence says which run moved it, which also covers `from-<os>` `unknown`, T7.3 review m-3), it goes back to its source (a system whose root already carried `to` when the journal opened had nothing moved, and "moves made so far reversed" leaves it as it is: moved to staging, its root would stay empty, since `previous/` never receives `to`; T7.3 Q3, the orchestrator 2026-12-01; _Was:_ "(1) when the root holds `to`, it goes back to its source") (forward: `updates/staging/<to>/files/` under its member name; `back` and `fallback`: `updates/previous/`); (2) then, only when the root holds no artifact of the system, every artifact of it in `previous/` that carries the system's `from-<os>` moves back in (`unknown`: every artifact of the system there but `to`). A root that still holds an artifact of the system gets nothing moved in, so a rollback never makes two root artifacts out of one (a stale artifact that `prune` could not delete stays in `previous/`). Each rollback move is a `moved` line; one that fails leaves what it leaves, and the final line starts the root's one artifact, or nothing (§5.5 "The new app's start") | — | the root's version starts and shows the notice |
| **T-aborted** | `applying/` gone; nothing moved (by this run), no line (but `reason=synced`: `synced-folder <v> <token>`, §5.8, and the staged update kept) | — | the root's version starts (W-21 duty 5, CE-D1; also a direction the apply cannot read, `reason=mode`, and a journal that exists but cannot be read, `reason=journal`, §5.3 "An open journal", where rules 2 and 3 then repair the root and the root's one artifact, or nothing, starts; and a drive in a cloud-synced folder, `reason=synced`, "Synced folders") |
| **T-nothing** | `applying/` gone; nothing moved, no line (§5.5 "Nothing to resume"; T1.11 P3-5) | — | the root's one artifact of this system starts; none or two: nothing starts |

**A resume never takes its position from a step file alone** (T7.0 fix round 1, lens 2 M-2). With
`journal.txt` present (and usable, §5.3 "An open journal") it first runs the move order for every system
the journal names, each move done or skipped by version (J3); only when every such system is at `to` do
`step-saved`, `step-launchers` and `step-result` say which of J4, J4 saved, J5 and J6 follows. So a
`step-launchers` written in J2 (a drive that had no start file) skips only the start-file steps: such a
drive goes from the swap straight to J5. Read as the position, that file would end a forward apply
killed in J3 as T-done with the system's app still in `previous/` and its new app deleted with staging.
**Every run that holds the lock runs J1's wait before its first move or start, whatever state it finds**
(a resume from J2 on, a `reason=journal` end and a T-nothing end included; the one exception is an
instance that finds `done`, §5.5 "The new app's start", T7.0b O-1), so a run never moves an
artifact or starts an app while the app that handed off is still exiting (CE-D6's class); its `waited`
line (or `timeout`) precedes every other line but `started` (T7.0 fix round 2, re-check N-6; _Was:_ the
wait named in J1 only).

Every terminal state (T-done, T-refused, T-io-error, T-aborted, T-nothing) creates `done` before its
start and removal, so a removal cut short leaves a folder R1 recognises and removes (§5.4, L2-4).
A version that starts with its own `applying/` present (killed after the swap, then a bare start)
continues it through its own resume (the F-6 path), and removes `applying/` itself only in J6, when
every system the journal names is at `to` (W-21 duty 6, CE-D10). A reverse apply that finds its swap
already done (J4 or later) never moves anything back in (CE-D4).

### 5.6 The start files (table B.6; F-7)

_Status: as built in P7's first half (PR-7a): `launchers/Start HilbertRaum.cmd` (T7.4a, `3a88094b`),
`launchers/start-hilbertraum.sh` and `launchers/Start HilbertRaum.command` (T7.4b, `99f05403`), each
written from this section and run against the goldens `tests/fixtures/updates/start-file-cases/`
(T7.0b's rows, written from this record before any start file carried the rules; T7.0e's addendum,
from the record alone; T7.0e's rounds 2 to 5, which added the gaps the start files' reviews found, by
writers who had read the files and the reviews, their expected values still this record's, as the
folder's `PROVENANCE.md` says) through the same harness; `launcher-frozen-text.test.ts` reads this section and holds every fenced block below,
and the head, root and `chmod` lines it quotes, byte for byte against the three files. F-7's reviews
and its written conditions: §1.6._

**The order** in release 1's three start files, after the root and the two variables are set (both
unchanged from today: cmd `HILBERTRAUM_DRIVE_ROOT=%~dp0`, with its trailing `\`, and
`HILBERTRAUM_MANIFESTS_DIR=%~dp0model-manifests`; bash `HILBERTRAUM_DRIVE_ROOT` = the start file's folder
as `CDPATH='' command cd "$(command dirname "$0")" && command pwd` prints it, with no trailing `/`, and
`HILBERTRAUM_MANIFESTS_DIR` = that folder + `/model-manifests`; T7.0b O-11). The bash root line is one of
the two lines of today's code release 1 changes outside its update blocks (the other is the `.command`'s
unpack notice, below the fall-through block; comments aside: seven comment lines of today's text
changed too, one of them the `.command`'s only non-ASCII character made ASCII; T7.4b Fable review 2,
R2-n1), to `apply.sh`'s own form: with an exported
`CDPATH` holding a relative folder, `cd` printed the folder it found, the root held two lines, and the file
ended in "Could not find the HilbertRaum AppImage" with nothing started; an exported `cd` function did the
same (T7.4b Fable review m-2; the owner, 2026-12-04; _Was:_ `DIR="$(cd "$(dirname "$0")" && pwd)"`):
(0) `/check` (`--check` in bash): today's flow, unchanged (the refusals for no app and two apps print
and exit 1 without a pause; else the report and exit 0), with rule 1, the counter and rule 2 skipped and
nothing started, moved or written; the `Update log :` lines follow the `App        :` line (L1-22);
(1) rule 1; (2) the counter; (3) rule 2; (4) rule 3, the #235 refusal; (5) start the root's
app as today. The `.cmd`'s head is `setlocal enableextensions disabledelayedexpansion`, then
`set "COPYCMD="` (W-7 (c)).

**How the order stands in the files** (T7.0 V-6, V-7; every block below was run by T7.0's probes on
scratch roots under cmd and Git Bash, after fix round 1 37 cmd cases, 26 `start-hilbertraum.sh` cases
and 14 `Start HilbertRaum.command` cases with a stub `ditto`, and by lens 2 on 180 hostile-root cases
per twin (cmd, and bash 5.2 under WSL); the `.command`'s macOS-only parts are the macos leg's).
`/check` is not a branch of its own: each step that `/check` skips is guarded by the switch, so
today's count, refusals and report serve both, and with `/check` the file runs today's flow. In this
order: the head and today's `CHECK` and the two variables (in both bash files the line right after
`set -euo pipefail` is `set +o noglob +o noclobber +o keyword; shopt -u failglob nullglob nocaseglob dotglob
2>/dev/null || true`, so an exported `failglob`, `noclobber` or `noglob` cannot stop the file or the
count: measured by lens 2 under WSL and by T7.0 under Git Bash, a dead start file at every start
without it; T7.0 fix round 1, lens 2 m-2; and an exported `keyword` (`SHELLOPTS`) cannot make bash take
`export HILBERTRAUM_DRIVE_ROOT="$DIR"` as a bare `export`, which started the app without its two
variables on every path that logs nothing (on a Mac, the cache copy then cannot find its drive) and
ended every path that logs at `hr_log` with no app (T7.4b Fable review 2, R2-m4; the owner, 2026-12-05;
_Was:_ `set +o noglob +o noclobber;`); and the line after it is `unset POSIXLY_CORRECT; set +o posix`,
as in `apply.sh`'s body: an inherited `POSIXLY_CORRECT` starts bash in POSIX mode, where a redirection
error on a special builtin ends the shell, so rule 1's marker line `: >` on a drive where the marker
cannot be made ended the file with no fall-through, no log line and no app (measured in WSL, bash 5.2;
the owner, 2026-12-04, T7.0e STOP-R1); **rule 1** (below, with its `/check` guard);
**the fall-through** (below); **the `unconfirmed.txt` read** (below); today's count of the root's apps
(`.cmd` `:27-32`, `.sh` `:26-33`, `.command` `:35-50`); **the counter** (below); the same count again
(the counter may have moved apps); **rule 2** (below); the same count again (`.cmd`; the bash files set
`APP` themselves); today's "no app" refusal; today's #235 refusal with **rule 3's additions** (below);
today's `/check` report with **its `Update log :` lines** (below); **step (5)** (below; bash: today's
`chmod +x "$APP" 2>/dev/null || true` and `exec`, so a `chmod` that fails, as on a read-only mount,
never stops the `exec` under `set -e` (T7.0e STOP-R2), or the `.command`'s unpack branch and start,
unchanged but for the unpack notice's form, below the fall-through block). **No label, and no `goto` or `call` that names a label or a
file,** stand in release 1's `Start HilbertRaum.cmd` (cmd finds a label by reading the file again, and
a file that an apply replaced by rename is read at the old offset, spike 10b part 2): the file is read
once, front to back, every branch an `if` (T7.0 V-6). Its only `goto` and `call` name nothing: rule 1's
`(goto) 2>nul` ends the start file's batch context before the resume starts, and the in-flight probe's
`(call )` does nothing (T7.4a review m-5; _Was:_ "No `goto`, no `call` and no label"). Three cmd facts the text rests on (T7.0's probes):
a substring such as `%RNN:~12,-13%` of a variable that is not defined breaks the whole line's parse,
even behind `if defined` (so every name variable a substring is taken from starts as `-`); a redirection
in front of `for` is refused (`2>nul (for …)` is the form); and a bare `2>nul >>"…" echo …` still prints
cmd's error when the folder is missing (the group form is used, §5.3).

**Recorded limits of the start files' text** (T7.0 fix round 1, lens 2 m-8; no behaviour change): under
console code page 65001 the `.cmd`'s character test passes a lone non-ASCII byte as U+FFFD (§5.5 "Reading
`handoff.txt`", T7.0b re-check N-1); for the start files it is harmless, since such a `UV` names no file
and nothing from the file is expanded before the test (the re-check ran the review's 27 injection and
boundary inputs under 65001: nothing injected). The
bash start files' reads and writes under `updates/` follow a link at `updates/`, `previous/`,
`confirmed/`, `unconfirmed.txt`, `applying/` (rule 1 writes its marker and starts the resume through
it; the apply script then exits having written nothing, §5.5 "Arguments", so three starts use the three markers
and the fourth falls through), `applying/apply.sh` (tested by `-f`
and run through the link: the resume opens the link's target), `applying/launch-<n>` (a dangling link
there: its target is made, or, where it cannot be made, rule 1 ends at `marker-not-created` at every
start and never tries the next marker), `launch-count.txt`, `last-result.txt` and `update.log` (only
the counter's test of `applying` and `/check`'s `cat` test for one), unlike release
1's app (§4.5 "Links under `updates/`"), and a FIFO at `update.log`, `launch-count.txt` or
`last-result.txt` makes the start wait at its open for ever, with no app (measured for all three):
accepted, since a drive someone else wrote already supplies the start file itself, and exFAT holds
neither links nor FIFOs (T7.4b Fable review m-5; review 2, R2-m2; _Was:_ the five names without the
FIFO; then `applying/apply.sh` "(read by `-f`, not run)", without `applying/` and the markers, and the
FIFO "measured for the first two"). A root
or `previous/` artifact that is a link is counted and started by the bash files (`[ -f ]` and `[ -d ]`
follow it), where the app's own globs do not count it (§5.7, the row Which systems "have a root artifact"):
nobody's state, the bash twin of the `.cmd`'s hidden exe (T7.4a Fable review N-2; T7.4b review 2,
R2-n3). `/check` prints `update.log` as it is, any size and any byte
(terminal control bytes included; "Copy details for support" replaces bytes outside 0x20–0x7E): a limit
of a support switch, kept so the twins stay alike. A NUL byte in a first line depends on the bash
version (T7.4b Fable review M-2): bash 4.3 and later drop it from what `read` returns (bash's own NEWS
for 4.3; measured on 5.2), so `2.0.0<NUL> tok` is a valid line for the bash files there; before 4.3 the
byte stays and ends the shell string, so the macOS `/bin/bash` 3.2 should read that line as `2.0.0`
alone, not valid, as the `.cmd` does (read, not run: the macOS leg's NUL rows settle it), and a first
line that begins with a NUL should read as empty there, so the next line is read. Either way the answer is
G0's own for a damaged file, and no writer makes a NUL. _Was:_ "bash's `read` drops NUL bytes, so
`2.0.0<NUL> tok` is a valid line for the bash files and not for the `.cmd`". The bash `unconfirmed.txt`
and `launch-count.txt` reads have no length bound: the CR strip costs the square of the line's length,
so a first line of 1 MiB starts the app after about 30 s and one of 2 MiB or more not within two minutes
(measured under bash 5.2; T7.4b Fable review m-4), the bash twin of the `.cmd`'s content limits below. A
root folder whose name ends in a line feed loses it in the root line's command substitution, so the file
acts on the sibling folder of the name without it (when that is a Kit, on that Kit) or finds no app; and
with no `dirname` on `PATH` the root is the caller's folder; today's file behaves the same in both (T7.4b
Fable review m-2, m-3). The user's own environment, as `apply.sh`'s (§5.5; T7.4b Fable review N-1,
review 2, R2-m4, R2-n4; the owner, 2026-12-05: recorded): an exported `SHELLOPTS` holding `onecmd` or
`noexec` stops the file before it acts (exit 0, nothing started); an exported function named like a
command the files use changes the run in the step that uses it (`export`, `unset` or `command` end the
file before its first rule, `trap` ends rule 1, and with rule 1's bare `cd` failing the marker is made
and no resume starts, so three such starts use the three markers and the fourth falls through; the root
line runs `command cd`); the files use `PATH` as inherited (`apply.sh` cleans it), so an empty or
relative entry finds a program in the caller's working folder first; and a umask without the owner's
write bit makes the first `launch-count.txt` and `update.log` read-only, so the count stays at 1 and
nothing more is logged. Four starts inside the milliseconds of one swap
(three markers present while an apply is between its out-move and its in-move) let a fourth fall through
and rule 2 move the old app back, so the apply ends with two root artifacts (a `known-limitations.md`
line, written in PR-7a). Two bash start files started in the same millisecond at a third count both append a
`fallback` line (33 of 40 script-made pairs; the drive ends right in 40 of 40), so R1 shows
`UPD-FALLBACK-AGAIN` after one real fallback, a second way to the notice "after one real attempt" that
§5.12 item 11 accepts; and one of the two can start the unconfirmed version the other is moving into
`previous/` (with two programs as the versions: 3 of 40 pairs; in 1 more, one start found no file and
started nothing), so which version stays open is the app's single-instance lock's. A person's two
double-clicks are hundreds of milliseconds apart and meet a finished fallback (measured on a fast file
system; how long the fallback takes on a slow stick is not measured). Two starts at once can also take
the same marker at rule 1 (one marker used, two resumes started: 25 of 40 pairs; the apply's own lock
keeps them apart, so "three resumes" is not a hard count) and lose a count at a first count (23 of 40):
both on the safe side (T7.4b Fable review N-2; review 2, R2-m3, R2-n2; _Was:_ "though in 7 pairs one
start started no app", which the script stand-ins' own interpreter caused in most of them). A macOS that no longer ships `/bin/bash` cannot run the `.command`, whose first line names
it (carried to T7.4b and T7.Da; lens 1 minor 12). Three content limits of release 1's `.cmd`, each a
start file that ends with exit 255 and starts nothing, at every start, until the content is gone
(T7.4a Fable review m-1 and m-8; the owner, 2026-12-04: recorded, the text unchanged): a first field
of 8,182 to 8,186 characters in `unconfirmed.txt`, or of 8,170 to 8,186 digits in `launch-count.txt`
(the windows measured), passes the character test and is then expanded into a line over cmd's 8,191
characters ("The input line is too long."); outside those windows a too-long field reads as invalid,
and a line over 8,191 characters is not read by cmd at all (no `UV`; such a count reads as 0, not 3).
An inherited `RANDOM` holding `)` or `"`, or an inherited `DATE` and `TIME` of about 4,000 characters
each, breaks the parse of the fallback block, which cmd parses at every start (`%RANDOM%` stands
outside quotes there); such an environment breaks every batch file that draws a number, and whoever
sets a computer's environment already controls it. No writer makes such a file. A root folder whose
name ends in a space (a name only another system gives) cannot be opened by cmd, so no line of the
start file runs; today's file behaves the same (T7.4a Fable review N-1). Today's root count (a `for`
glob, unchanged) does not list a hidden exe, while `if exist` and the app's globs (§5.7) see one: a Kit
with a hidden root exe is nobody's state, recorded so that a later start file's author knows the two
counts differ (T7.4a Fable review N-2).

**Rule 1, `Start HilbertRaum.cmd`** (frozen text: spike 10 DD2, 11 roots × NTFS and exFAT, ShellExecute
and `explorer.exe`, the read-on probe showing no line read after the `start`; plus spike 10b DD3's
`(goto) 2>nul & ` prefix on the `start`, confirmed at `LockBatchFilesWhenInUse` = 0 on spike 10's whole
matrix, 12 roots × NTFS and exFAT × ShellExecute and `explorer.exe` with the read-on proof: 0 of 136
starts differ from spike 10's results, `%PATH%` failing as before; and at 1, 4 of 4). The
Japanese-locale VM leg (P11a, owner 2026-11-24, Δ-30; T1.11 S10-3) re-runs it.

```
set "N="
if not defined CHECK if exist "%~dp0updates\applying\apply.cmd" (
  if not exist "%~dp0updates\applying\launch-1" (set "N=1") else if not exist "%~dp0updates\applying\launch-2" (set "N=2") else if not exist "%~dp0updates\applying\launch-3" set "N=3"
)
if defined N (
  2>nul (>"%~dp0updates\applying\launch-%N%" type nul)
  if exist "%~dp0updates\applying\launch-%N%" (
    (goto) 2>nul & start "" /min /d "%~dp0updates\applying" "%SystemRoot%\System32\cmd.exe" /d /c .\apply.cmd resume
    exit /b 0
  )
)
```

The marker line's error redirection stands first, here and in the bash block (`2>/dev/null : >`): written after the redirection it was meant to hide, it hid nothing, so a marker that could not be made (a read-only drive) printed the shell's own "Access is denied." or "Permission denied" above table B.7's lines (the owner, 2026-12-04, T7.4a/T7.4b STOP-1; rule 1's measurement on spike 10's roots and media is re-run for the new text before the start files are committed; _Was:_ `  >"%~dp0updates\applying\launch-%N%" type nul` and `: > "$DIR/updates/applying/launch-$N" 2>/dev/null`).

The `/check` guard (T7.0 V-6, for the owner: a change to this frozen text): the second line gains
`if not defined CHECK `, so `/check` never creates a marker or starts a resume; without `/check` the
`if` is true and the block runs as spikes 10 and 10b measured it. Rule 1 cannot be nested inside an
`if not defined CHECK ( … )` block instead: `%N%` in its third statement would be expanded when the
outer block is read, before `N` is set. _Was:_ `if exist "%~dp0updates\applying\apply.cmd" (`.

Why the prefix (spike 10b DD3): with `LockBatchFilesWhenInUse` = 1 the resume inherited the start file's
handle on itself from rule 1's `start`, held it for its whole run, and so could never replace the start
file it was started from (0 of 17) and passed the handle on to the new version's stub; `(goto)` closes
that handle before the `start` (the count unchanged 16 of 16, the start file replaced at the first try 4
of 4, `applying\` gone 4 of 4). Measured side effect: the resume gets the start file's starting
environment, not the variables it set inside its `setlocal` (the apply needs none of them: it finds the
root from its own place and clears `COPYCMD` itself). The golden `r1-resume-gets-the-starting-environment`
holds it: an inherited `COPYCMD` reaches the resume, and none of the three variables the start file sets
does; a copy without the prefix fails it (T7.4a Fable review m-2; T7.0e round 2).

**The fall-through**, right after that block, when `"%~dp0updates\applying\"` exists: one `update.log`
line `r1-launcher win32 launcher-fallthrough reason=<r> code=UPD-LAUNCH-FALLTHROUGH d="%date:"=% %time:"=%"` (_Was:_ `d="%date% %time%"`, §5.3)
with `<r>` = `no-script` (no `apply.cmd`), `marker-not-created` (`N` defined: a read-only drive; a
full drive still makes the empty marker, as it made an empty `launch-count.txt` on the filled stick,
"Write results in the start files"; _Was:_ "a read-only or full drive") or `markers-used` (three markers), then the message `UPD-LAUNCH-FALLTHROUGH` (below), no pause,
and on to the counter. Known limit (W-7 (e), spike 10): under a drive path holding `%<a defined
variable>%`, or `!` with `^` on a host with `DelayedExpansion=1`, no line of any `.cmd` start file runs;
the app, started as the bare exe, finishes the update through "Continue the update". The text
(T7.0 V-6; the message is table B.7's, the line §5.3's form):

```
set "HRR="
if not defined CHECK if exist "%~dp0updates\applying\*" set "HRR=markers-used"
if defined HRR if not exist "%~dp0updates\applying\apply.cmd" set "HRR=no-script"
if defined HRR if defined N set "HRR=marker-not-created"
if defined HRR (
  2>nul (>>"%~dp0updates\update.log" echo(
  )
  2>nul (>>"%~dp0updates\update.log" echo r1-launcher win32 launcher-fallthrough reason=%HRR% code=UPD-LAUNCH-FALLTHROUGH d="%date:"=% %time:"=%")
  echo.
  echo   The update in progress could not continue from here.
  echo   Your workspace is unchanged. See READ ME FIRST.txt on the drive.
  echo.
)
```

**The `unconfirmed.txt` read** (T7.0 V-6), once, for the counter and rule 2 (rule 2 runs while
`applying/` may exist, so the read does not test it). `UV` is set only from a valid first non-empty
line: two or more fields, the first 1 to 64 characters of `[0-9A-Za-z.+-]`. `eol=` a space makes no line
a comment (a first `;` is read and fails the test; cmd's default would skip that line and read the next,
which G0 forbids); the character test runs a second `for /f` over the `for` variable with the allowed
characters as delimiters, so nothing from the file is ever expanded with `%…%` before it passed (a `"`,
`&` or `%` in the file stays text, T7.0's probe). **The test asks for two tokens and requires the second
to be empty**: with one token a field that begins with the sentinel `?` would pass (measured by lens 1:
`?a"&echo.>inj-uv.txt&"` then ran its `echo` at the next line and ended the file with a syntax error at
every start; T7.0 fix round 1, lens 1 B-1, re-run by T7.0 on 37 cases: no command ran, `?1.2.0` and a
`launch-count.txt` `?1` read as invalid; _Was:_ `for /f "delims=…" %%x in ("%%a?") do if "%%x"=="?"`).
The length test uses `UVX`, which is always defined.
cmd does not test G0's byte rule or its 1,024-byte limit on the rest of the line (a line damaged only
there is read; the confirming app removes such a file as damaged, §5.7):

```
set "UV="
set "HRSEEN="
if not defined CHECK if exist "%~dp0updates\unconfirmed.txt" 2>nul (for /f "usebackq tokens=1,2 eol= " %%a in ("%~dp0updates\unconfirmed.txt") do if not defined HRSEEN (
  set "HRSEEN=1"
  if not "%%b"=="" for /f "tokens=1,2 delims=0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.+-" %%x in ("%%a?") do if "%%x"=="?" if "%%y"=="" set "UV=%%a"
))
set "UVX=-%UV%"
if not "%UVX:~65%"=="" set "UV="
```

**Rule 1, `start-hilbertraum.sh` and `Start HilbertRaum.command`** (from W-7; `$DIR` is the root as both
files set it today). `start-hilbertraum.sh`'s text is measured (spike 4a DD4, Δ-39: WSL2 Ubuntu 24.04,
the packaged static-runtime AppImage, two roots, the start file run as a terminal's session leader, by
a shell inside a terminal and with no terminal: 6 of 6); the `.command`'s is **provisional until P11a's
spike 3** (macOS). What spike 4a showed on Linux, against the acceptance lists of lens 1 and L2-20: the
detached child outlives the app's exit and the AppImage's mount going away (52 of 52); the `/bin/sh`
path with no bash (dash) still reaches `started` (the spike's script; release 1's `apply.sh` logs `no-bash` and stops before it, §5.5); a `noexec` exFAT mount still runs `<sh> ./apply.sh`
(though no AppImage starts from it, §11.3); the old mount is released after the app exits once
`apply.sh` closes its inherited descriptors, and a still-mounted image moves; the probe's
`ps -o comm=` was exactly its executable's name (a helper process or `AppRun` never matched), and a
zombie is caught by the `stat` test (§5.5); Node's `boot` was within 1 s of `btime` at rest. Rule 1 as
first tabled failed when the start file leads a terminal's session (a terminal or file manager that
runs the file itself): its `exit 0` hung up its process group before `nohup` had run (0 of 4 resumes),
and the app a resume started died at the terminal's next hangup even with `nohup` (0 of 2). The
`trap '' HUP` line fixes the first, `setsid` the second (6 of 6); without `setsid` (the `else` branch,
and macOS, which has no `setsid(1)`) the resume survives, but the app it starts stays in the terminal's
session. Still open: on Linux kernel exFAT (`showexec`), a real terminal emulator's window close, the
real app's `comm`, and `boot` after a sleep and a clock step (P11a's spike 4b); on macOS the closing of
the Terminal window (`nohup` in the start file's process group is the whole protection there), `comm`,
`stat` and `kern.boottime` (spike 3).

`start-hilbertraum.sh`:

```
N=""
if [ "$CHECK" = 0 ] && [ -f "$DIR/updates/applying/apply.sh" ]; then
  for n in 1 2 3; do
    if [ ! -e "$DIR/updates/applying/launch-$n" ]; then N="$n"; break; fi
  done
fi
if [ -n "$N" ] && 2>/dev/null : > "$DIR/updates/applying/launch-$N" && [ -e "$DIR/updates/applying/launch-$N" ]; then
  SH=/bin/sh
  for c in /bin/bash /usr/bin/bash; do if [ -f "$c" ] && [ -x "$c" ]; then SH="$c"; break; fi; done
  trap '' HUP
  if command -v setsid >/dev/null 2>&1; then
    (cd "$DIR/updates/applying" && setsid nohup "$SH" ./apply.sh resume </dev/null >/dev/null 2>&1 &)
  else
    (cd "$DIR/updates/applying" && nohup "$SH" ./apply.sh resume </dev/null >/dev/null 2>&1 &)
  fi
  exit 0
fi
```

`Start HilbertRaum.command` (**provisional until P11a's spike 3**): the same block, with these two
lines in place of the six from `trap '' HUP` to `fi`:

```
  trap '' HUP
  (cd "$DIR/updates/applying" && nohup "$SH" ./apply.sh resume </dev/null >/dev/null 2>&1 &)
```

Each is followed by the same fall-through
(`r1-launcher <os> launcher-fallthrough reason=<r> code=… t=<UTC>`, the message, on to the counter).
bash reads the whole `if … fi` compound before it runs it, so, as in the `.cmd`, no line after the block
is read once the resume is started. Both bash files' first `if` carries the same `/check` guard as the
`.cmd` (`[ "$CHECK" = 0 ] && `; T7.0 V-6, for the owner; _Was:_ `if [ -f "$DIR/updates/applying/apply.sh" ]; then`).
**What stays after the start file ends** (T7.4b Fable review 2, R2-m1; the owner, 2026-12-05: recorded,
the line as spike 4a measured it): the start file's own process ends at once, but the subshell that
`( … &)` puts in the background stays as the resume's parent until the resume ends. It keeps the start
file's command line, the caller's session, `updates/applying` as its working folder and the start
file's standard output and standard error (the line's redirections are the resume's alone). On Linux,
where `apply.sh` ends by `exec` of the app, it stays as the app's parent until the app ends. So a reader
of the start file's output to its end waits for the apply and, on Linux, for the app, as it already does
for a plain start, whose `exec` hands that output to the app; and `ps` shows a process named like the
start file while the app runs, which a later start file's in-flight record or host-lock test must allow
for. With `exec` in front of `setsid nohup` (and `nohup`) none would stay (measured in one of spike 4a's
three ways of starting); not taken.

**The bash texts** (T7.0 V-6; `<os>` is `linux` in `start-hilbertraum.sh` and `darwin` in the `.command`).
A log function, defined before rule 1 (its frame is the one-write form of the `update.log` script forms: one `date` write, every `%` of the line doubled; with no `date` at all, exit 127, `printf` writes the line with an empty `t=`; T7.4b Q-1, the orchestrator 2026-12-04; _Was:_ the two-write `printf '\nr1-launcher <os> %s t=%s\n' …` form, whose frames interleaved):

```
hr_log() {
  local hr_l="r1-launcher <os> $1" hr_rc=0
  date -u "+%n${hr_l//[%]/%%} t=%Y-%m-%dT%H:%M:%SZ" 2>/dev/null >> "$DIR/updates/update.log" || hr_rc=$?
  if [ "$hr_rc" = 127 ]; then printf '\n%s\n' "$hr_l t=" 2>/dev/null >> "$DIR/updates/update.log" || true; fi
}
```

The fall-through, right after rule 1:

```
if [ "$CHECK" = 0 ] && [ -d "$DIR/updates/applying" ]; then
  HRR=markers-used
  if [ ! -f "$DIR/updates/applying/apply.sh" ]; then HRR=no-script; fi
  if [ -n "$N" ]; then HRR=marker-not-created; fi
  hr_log "launcher-fallthrough reason=$HRR code=UPD-LAUNCH-FALLTHROUGH"
  (
    echo
    echo "  The update in progress could not continue from here."
    echo "  Your workspace is unchanged. See READ ME FIRST.txt on the drive."
    echo
  ) 2>/dev/null || true
fi
```

**Every message before the start stands in `( … ) 2>/dev/null || true`** (here and in the counter's
messages (i) and (iii) below), so a message that cannot be written costs only the message (T7.4b Fable
review M-1; the owner, 2026-12-04; _Was:_ the bare `echo`s). Measured under bash 5.2 with the bare
`echo`s: with standard output closed, a full device or a pipe nobody reads, `set -e` ended the file at
the first `echo` (exit 1, or 141 for the pipe), the state's `update.log` line already written and **no
app started**, 20 of 20 runs in the four states that print; and those states do not pass by themselves,
so the same start failed at every double-click. A file manager hands the start file whatever output the
session has; a terminal can be written until it hangs up. The subshell takes the pipe's `SIGPIPE` too,
which a ` || true` after each `echo` would not (16 of 16 starts with the output closed or full on a
copy with ` || true`; the dead pipe still ended bash). The `.cmd` never had the fault: a failed `echo`
does not end a batch file. The `.command`'s first-run unpack notice, today's one-line
`echo "  First run for this version: unpacking the app (about 400 MB, one time)..."` before the unpack,
takes the same form, `( echo "…" ) 2>/dev/null || true` with the line's text unchanged: on a first start
of a version with no unpack cache yet and an output that cannot be written, it ended the file with no app,
0 of 12 starts (T7.4b round 5 F-1; the owner, 2026-12-04; a Mac double-click goes through Terminal, which
can be written, so it met only a start with an output nobody can write).

The `unconfirmed.txt` read (the same rule as the `.cmd`'s: one trailing CR removed, the fields split
with globbing off, so a `*` or `$(…)` in the file stays text; the character list is spelled out, never
a range, so no locale widens it):

```
UV=""
if [ "$CHECK" = 0 ] && [ -f "$DIR/updates/unconfirmed.txt" ]; then
  HRL=""
  while IFS= read -r HRL || [ -n "$HRL" ]; do
    HRL="${HRL%$'\r'}"
    set -f; set -- $HRL; set +f
    if [ "$#" -eq 0 ]; then continue; fi
    if [ "$#" -ge 2 ] && [ "${#1}" -le 64 ]; then
      case "$1" in *[!0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.+-]*) ;; *) UV="$1" ;; esac
    fi
    break
  done 2>/dev/null < "$DIR/updates/unconfirmed.txt" || true
fi
```

Under the files' `set -euo pipefail` every new command that may fail ends in `|| true` or stands in an
`if` or `&&` list, the messages before the start inside their `( … ) 2>/dev/null || true`; none of them
runs `$(( ))` on text from a file (a leading `0` is octal there, a word a variable). The two exceptions
are rule 3's two added lines and the `--check` report's two added `echo` lines, which stand inside
today's refusal and today's report after today's own `echo`s: an output that cannot be written ends
that refusal or report at its first `echo`, as today, so the `launcher-two-apps` line after the
refusal's message is not written; the refusal (nothing started; exit 1, or 141 under a pipe nobody
reads, as today) stands either way (T7.4b Fable review M-1; review 2, R2-n1). _Was:_ the same sentence
without the messages' form and the exception, which the bare `echo`s made untrue; then "The one
exception is rule 3's two added lines" and "(nothing started, exit 1)".

**The counter** (frozen in release 1; F-7, W-7 (d), (d0), T7.11):

| Value | Exact value |
|---|---|
| When it acts | all of: `updates/applying/` absent (no entry of any kind at the name: cmd `if not exist "…\updates\applying"` without a trailing `\`, bash `! -e` and `! -L`); `updates/unconfirmed.txt` has a valid first line whose version (`UV`) is 1 to 64 characters of `[0-9A-Za-z.+-]` (any other version: the counter does nothing; the app removes the file, §5.7; T7.0 V-6: _Was:_ "consists only of `[0-9A-Za-z.+-]`", no length); the root holds exactly one artifact of this system, and it **carries `UV`** (§4.4: on Windows the name equals `HilbertRaum-<UV>-portable.exe` after an ASCII fold of the fixed parts, `if /i`, and its version part equals `UV` byte for byte, the substring `:~12,-13`; on Linux `HilbertRaum-<UV>.AppImage` and on macOS a zip `HilbertRaum-<UV>-mac-arm64.app.zip`, byte for byte; a root `*.app` carries nothing, so the `.command`'s counter acts only on a root with no `*.app` and one zip). Otherwise this system is not on the unconfirmed version: no count, no message, no pause (L2-28) |
| In flight, Windows | the root artifact (`%APP%`, the full path today's start file finds with its root glob) is held: an instance of this drive's app is running or starting → no count (`counter-skip reason=in-flight version=<UV>`; T7.0 V-4 adds the version), go on. Frozen text, the probe spike 1b measured inside an `if exist` guard:<br>`set "INFLIGHT="`<br>`if exist "%APP%" (`<br>`  2>nul (>>"%APP%" (call )) \|\| set "INFLIGHT=1"`<br>`)`<br>The failure is read **only** with `\|\|` on the same line: a failed redirection leaves ERRORLEVEL unchanged, so `if errorlevel 1` after it reads 0 while the exe is held (spike 1b). The `if exist` guard means the probe can never create a 0-byte `HilbertRaum-…-portable.exe` (which `>>` does when the file is absent; two root artifacts would then end in rule 3 for ever; spike 1b surprise d, L2-19); with no file it reads "not in flight", and the counter only acts on a root that holds this one artifact anyway. A read-only drive and an exe held by a scanner read "in flight", so no count: the intended, safe side. **Measured** (spike 1b, T1.1b; Electron 43.8.10, electron-builder 26.18.0, stub builds A and B, NTFS and exFAT USB 3, Norton on): the line fails from the stub's process creation to the stub's exit in 2,457 of 2,457 samples over 18 starts, two never-seen first starts that Norton sandboxed for 71.7 s and 77.9 s included; the stub's mapped image refuses a write-open even while Norton holds the process with no handle (0.6–35 s), and the stub's own handle shares read only; it succeeds only before the stub's process exists (21–143 ms after the start request) and after the stub's exit; it changed neither the exe's hash nor its `LastWriteTime`, and all 18 starts reached their window. A rename or DELETE-open test is **not** equivalent: it passes while a new stub has not opened its exe (0.57–1.08 s on known builds, up to 9.8 s on a never-seen one). Residual (known limitation, T7.D): two start files whose probes both run before the first one's stub process exists (≤ 0.15 s under Norton) both count, one extra count at most; no launcher lock is added for it (frozen surface for a sub-second race in a state release 1's start files rarely meet). **What the evidence covers** (T1.11 P3-1): from the stub's process creation on, the probe reads "held" because Windows refuses a write-open of a file mapped as a running image (and then because of the stub's own share-read handle), whatever the antivirus; the 16 known-build starts show the same. The time **before** the process exists is the antivirus's and was measured for Norton only (≤ 0.15 s: Norton lets the process be created, then holds it). Defender, SmartScreen and Smart App Control judge a new exe before or during its process creation, and while no process and no handle exist the probe reads "free", so impatient starts in that time count. **PC D row pending** (P11a, T11.3a): `run-inflight.ps1` from the click, a never-seen build, started through the start file; pass = no "free" sample after the stub's creation, and the time before it reported; the freeze holds on the condition that this run can still reopen this text before the M1 commit. Not measured either: a USB 2 root. T1.11 S1-2 is closed by spike 1b DD1, with that condition |
| In flight, macOS and Linux | no probe in release 1 (CC-20); later start files keep `updates/starting-<os>` |
| The apply's own start | Windows and Linux: never counted, the apply starts the artifact. macOS: the apply opens `Start HilbertRaum.command` (which unpacks the zip, §5.5), so when release 1's `.command` is still at the root (a deferred replacement) that start is counted once; pending spike 3, which decides the macOS final step with this in view (T1.12 review R-2, V-3) |
| Count | `n` = `launch-count.txt`'s count for `UV` (§5.3) + 1, at most 3, rewritten as `<n> <UV>`; a failed write means no count, read with `\|\|` on the writing line (`2>nul (>"%~dp0updates\launch-count.txt" echo %N% %UV%) \|\| set "NOCOUNT=1"`; bash `printf '%s %s\n' "$N" "$UV" 2>/dev/null > "$f"` as an `if` condition), never with `if errorlevel`; log `counter n=<n> version=<UV>`, or, when the write failed, `counter-skip reason=not-written version=<UV>` and no count. **The count is read without arithmetic on file text** (T7.0 V-6): the first non-empty line's first field counts only when its second field equals `UV` byte for byte and the first is all decimal digits; its leading zeros are stripped (cmd `for /f "tokens=* delims=0"`, bash `${1#"${1%%[!0]*}"}`), and the rest compared as text: empty (zero) gives `n` = 1, `1` gives 2, anything else (2, 3, 08, 10, a 30-digit count) gives 3; a count that is not decimal, a line with one field or another version reads as 0. `set /a` and `$(( ))` never see the file's text (cmd reads a leading `0` as octal and a word as a variable name). An unreadable `launch-count.txt` (held by a process that shares writing and not reading) reads as 0 and is rewritten as `1 <UV>`, unlike G0's read-error rule: accepted, since the count only starts again (the safe side) and no scanner is known to hold a file so (T7.4a review m-9). _Was:_ the write's form `>"%~dp0updates\launch-count.txt" echo %N% %UV% \|\| set "NOCOUNT=1"`, which still prints cmd's error on a read-only drive (§5.3) |
| Write results in the start files | every frozen start-file line that must know whether a write succeeded reads it with `\|\|` on that same line or with `if exist` afterwards, never with `if errorlevel` or `%errorlevel%` (a failed redirection leaves ERRORLEVEL unchanged; spike 1b). Rule 1 (`if exist` on the marker), rule 2 and the counter fallback's moves (`if exist` on source and target) and the fallback line (`\|\|`) follow it; `update.log` writes ignore failure. **What cmd's `\|\|` reads** (T7.4a Fable review M-1; measured 2026-12-04 on the exFAT stick `E:` filled to its last cluster; the owner, 2026-12-04: recorded, the lines unchanged): a refused open (a read-only drive, an access rule, a file held without write sharing), not a write that fails after the open. On a full drive the redirection creates or empties its file, the `echo` fails with "There is not enough space on the disk.", and neither `\|\|` fires nor ERRORLEVEL changes. So a first count on a full drive leaves `launch-count.txt` empty and logs `counter n=1`; an empty file reads as 0, so every later start on that drive counts 1 again and the counter never falls back there (the safe side). A fallback on a full drive with `last-result.txt` absent leaves an empty `last-result.txt` and moves the versions all the same, so the previous version starts with no `UPD-FALLBACK` notice and no `fallback` line for F-20 to count. A file that already exists is written: a rewritten `launch-count.txt` reuses its own cluster, and an append to `last-result.txt` fits its last cluster's free bytes (both measured). **The bash files' forms see the failure** (T7.4b Fable review m-1; measured 2026-12-04 under bash 5.2 on both twins, on a 256 KiB `tmpfs` filled to its last page, where a new empty file is still made): a first count logs `counter-skip reason=not-written` and leaves an empty `launch-count.txt` (the `.cmd` logs `counter n=1`), so here too a count that starts from nothing never reaches 2; a fallback whose `last-result.txt` is absent ends with `counter-stop reason=not-written`, nothing moved, an empty `last-result.txt` left (the `.cmd` moves without its line); a `last-result.txt` whose last page has room for part of the line keeps the torn part, `fallback <UV> <part of the token>` with no line end, which is a valid line by §5.3: a `fallback` line with nothing moved, the same end as a failed move (2) at (ii). Not measured: Bash 3.2's `printf` (if it does not report a failed write, the `.command` behaves on a full drive as the `.cmd` does; P11a's spike 3 runs the same two states on a small full disk image), exFAT, APFS and ext4 (a file system that reports "no space" only when the file is closed would not be seen: bash does not read that close). _Was:_ "The bash files' `printf … >` as an `if` condition was not measured on a full drive" |
| At `n` = 3 (i) | any `updates/confirmed/<UV>_*` exists (a link counts, dangling or not, in all three start files as in the apply scripts: the bash test is `[ -e ] || [ -L ]`; the owner, 2026-12-04, T7.4b S-a) → message `UPD-LAUNCH-CANT-START`, log `counter-stop reason=confirmed version=<UV> code=UPD-LAUNCH-CANT-START`, on to rule 2 (T7.11, CE-F5) |
| At `n` = 3 (ii) | else, when `updates/previous/` holds exactly one artifact of this system, it does not carry `UV`, and `updates/previous/` holds no entry at the root artifact's own name (`if exist` / `[ -e ]`, which answers by the file system's own case rule; else (iii): a previous version whose name differs from the root's only in letter case would be overwritten by move (2), measured by lens 2 on NTFS and WSL's case-blind mount; T7.0 fix round 1, lens 2 m-1) → **the counter fallback**: (1) append `fallback <UV> <token>` to `last-result.txt` (after an empty line, G0; the token `%RANDOM%%RANDOM%%RANDOM%` / `$RANDOM$RANDOM$RANDOM`; a failure, read with `\|\|` on the appending line, ends here, nothing moved, logged `counter-stop reason=not-written version=<UV>`); (2) move the root artifact into `previous/`, judged by `if exist` on source and target: when it stays at the root or does not arrive, the fallback ends there (no (3), no (4); logged `counter-stop reason=move-failed version=<UV>`; the `fallback` line already appended stays, the app `UV` starts, and the next start counts again; T7.0 V-6); (3) move the other one from `previous/` to the root, judged by `if exist` on source and target: when it did not move, the fallback ends there (logged `counter-stop reason=move-failed version=<UV>`), `unconfirmed.txt` and `launch-count.txt` stay, and rule 2 finishes the move in this start or a later one by `pick=other` (the root then holds no artifact of this system). The file keeps naming `UV` while `UV`'s artifact lies in `previous/`: release 1's app does not call it stale then (§5.7, re-check N-1), so rule 2 keeps picking the other one until a later forward apply prunes `previous/` or rewrites the file; (4) only after (3) was seen done: delete `unconfirmed.txt` and `launch-count.txt`; log `counter-fallback version=<UV>`; prints nothing; on to rule 2 (T7.0 fix round 1, lens 2 M-4 and lens 1 minor 2: _Was:_ (4) after (3) whatever (3) gave, so with (3) failed the next start had no `UV` and `pick=first` could move the failed version back with no counter left; measured by lens 2 on cmd and bash, re-run by T7.0). This is how "never a version newer than the root's" is kept without comparing versions in cmd: the counter restores only away from the version `unconfirmed.txt` names, and only a forward apply writes that file, naming a version it installed over the one it moved into `previous/` |
| At `n` = 3 (iii) | else → message `UPD-LAUNCH-NOTHING-TO-RESTORE`, log `counter-stop reason=nothing-to-restore version=<UV> code=UPD-LAUNCH-NOTHING-TO-RESTORE`, on to rule 2 |
| Pause | cmd: `pause` after `UPD-LAUNCH-NOTHING-TO-RESTORE` and after `UPD-LAUNCH-CANT-START`, then the start; the message and its `pause` stand inside step (5)'s block, right before its `start` ("Every path ends in one parsed block", below; the log line is written at the counter); none after the fall-through (the app that starts next offers "Continue the update"); the bash files never wait (Terminal keeps its window) (owner 2026-11-24, Δ-31) |

**The counter fallback restores this system only** (T7.8a review 1 n-4; what the rows above do, no new
rule). Moves (2) and (3) take this system's root artifact and its one artifact in `previous/`, and (4)
then deletes `unconfirmed.txt` and `launch-count.txt`. On a Kit that carries other systems their root
artifacts stay on `UV`, with no `unconfirmed.txt` left to count them against, `previous/` holds this
system's `UV` beside the other systems' older versions, and the `fallback <UV>` line is the last outcome
line every system's app reads. The drive is then split by system: this one runs the previous version,
the others `UV`. A later forward apply copes with such a drive (§5.5 "Move order, per system", (a): a
stale copy of `to` left by an earlier fallback), and release 1's counter acts only where release 1's
start files still stand after an update (§5.11).

**The counter, `Start HilbertRaum.cmd`** (frozen text, T7.0 V-6; after the first count of the root's
apps). `RNN` holds the root name while it carries `UV` (always defined, `-` otherwise, so its substring
is safe to parse); `RN` is set while the counter goes on; `CMSG` tells step (5) which message to print.
The in-flight probe is §5.6's frozen text, inside `if defined RN ( … )`:

```
set "CMSG="
set "RNN=-"
if defined UV if not exist "%~dp0updates\applying" if "%APP_COUNT%"=="1" for %%f in ("%APP%") do if /i "%%~nxf"=="HilbertRaum-%UV%-portable.exe" set "RNN=%%~nxf"
set "RN="
if not "%RNN%"=="-" if "%RNN:~12,-13%"=="%UV%" set "RN=1"
if defined RN (
  set "INFLIGHT="
  if exist "%APP%" (
    2>nul (>>"%APP%" (call )) || set "INFLIGHT=1"
  )
)
if defined RN if defined INFLIGHT (
  2>nul (>>"%~dp0updates\update.log" echo(
  )
  2>nul (>>"%~dp0updates\update.log" echo r1-launcher win32 counter-skip reason=in-flight version=%UV% d="%date:"=% %time:"=%")
  set "RN="
)
set "LC="
set "HRSEEN="
if defined RN if exist "%~dp0updates\launch-count.txt" 2>nul (for /f "usebackq tokens=1,2 eol= " %%a in ("%~dp0updates\launch-count.txt") do if not defined HRSEEN (
  set "HRSEEN=1"
  if "%%b"=="%UV%" for /f "tokens=1,2 delims=0123456789" %%x in ("%%a?") do if "%%x"=="?" if "%%y"=="" for /f "tokens=* delims=0" %%z in ("%%a") do set "LC=%%z"
))
set "N=1"
if "%LC%"=="1" set "N=2"
if defined LC if not "%LC%"=="1" set "N=3"
set "NOCOUNT="
if defined RN (
  2>nul (>"%~dp0updates\launch-count.txt" echo %N% %UV%) || set "NOCOUNT=1"
)
if defined RN if defined NOCOUNT (
  2>nul (>>"%~dp0updates\update.log" echo(
  )
  2>nul (>>"%~dp0updates\update.log" echo r1-launcher win32 counter-skip reason=not-written version=%UV% d="%date:"=% %time:"=%")
  set "RN="
)
if defined RN (
  2>nul (>>"%~dp0updates\update.log" echo(
  )
  2>nul (>>"%~dp0updates\update.log" echo r1-launcher win32 counter n=%N% version=%UV% d="%date:"=% %time:"=%")
)
if defined RN if not "%N%"=="3" set "RN="
if defined RN if exist "%~dp0updates\confirmed\%UV%_*" (
  set "CMSG=CANTSTART"
  2>nul (>>"%~dp0updates\update.log" echo(
  )
  2>nul (>>"%~dp0updates\update.log" echo r1-launcher win32 counter-stop reason=confirmed version=%UV% code=UPD-LAUNCH-CANT-START d="%date:"=% %time:"=%")
  set "RN="
)
set "PC=0"
set "PF="
set "PFN="
if defined RN for %%f in ("%~dp0updates\previous\HilbertRaum-*-portable.exe") do (
  set /a PC+=1
  set "PF=%%f"
  set "PFN=%%~nxf"
)
set "PCN=-"
if defined RN if "%PC%"=="1" for %%f in ("%PF%") do if /i "%%~nxf"=="HilbertRaum-%UV%-portable.exe" set "PCN=%%~nxf"
set "PCU="
if not "%PCN%"=="-" if "%PCN:~12,-13%"=="%UV%" set "PCU=1"
if defined RN if not "%PC%"=="1" set "CMSG=NOTHING"
if defined RN if defined PCU set "CMSG=NOTHING"
if defined RN if exist "%~dp0updates\previous\%RNN%" set "CMSG=NOTHING"
if defined RN if defined CMSG (
  2>nul (>>"%~dp0updates\update.log" echo(
  )
  2>nul (>>"%~dp0updates\update.log" echo r1-launcher win32 counter-stop reason=nothing-to-restore version=%UV% code=UPD-LAUNCH-NOTHING-TO-RESTORE d="%date:"=% %time:"=%")
  set "RN="
)
set "HRW="
if defined RN (
  2>nul (>>"%~dp0updates\last-result.txt" echo(
  )
  2>nul (>>"%~dp0updates\last-result.txt" echo fallback %UV% %RANDOM%%RANDOM%%RANDOM%) || set "HRW=not-written"
)
if defined HRW set "RN="
if defined RN >nul 2>nul move /y "%APP%" "%~dp0updates\previous\%RNN%"
if defined RN if exist "%APP%" set "HRW=move-failed"
if defined RN if not exist "%~dp0updates\previous\%RNN%" set "HRW=move-failed"
if defined HRW set "RN="
if defined RN >nul 2>nul move /y "%PF%" "%~dp0%PFN%"
if defined RN if exist "%PF%" set "HRW=move-failed"
if defined RN if not exist "%~dp0%PFN%" set "HRW=move-failed"
if defined HRW set "RN="
if defined HRW (
  2>nul (>>"%~dp0updates\update.log" echo(
  )
  2>nul (>>"%~dp0updates\update.log" echo r1-launcher win32 counter-stop reason=%HRW% version=%UV% d="%date:"=% %time:"=%")
)
if defined RN (
  2>nul del /f /q "%~dp0updates\unconfirmed.txt"
  2>nul del /f /q "%~dp0updates\launch-count.txt"
  2>nul (>>"%~dp0updates\update.log" echo(
  )
  2>nul (>>"%~dp0updates\update.log" echo r1-launcher win32 counter-fallback version=%UV% d="%date:"=% %time:"=%")
)
```

Why it is safe to expand: `UV`, `RNN` and `PCN` hold only version characters and the fixed parts once
their tests passed; `APP`, `PF` and `PFN` (names any file can carry: `&`, `%`, `!`, `^`, parentheses) are
only expanded inside double quotes, which no Windows file name can hold, and cmd expands `%…%` once.

**The counter, `start-hilbertraum.sh`** (frozen text, T7.0 V-6; after the first count). The
`.command`'s follows it in full:

```
RN=""
if [ -n "$UV" ] && [ ! -e "$DIR/updates/applying" ] && [ ! -L "$DIR/updates/applying" ] && [ "$APP_COUNT" -eq 1 ] && [ "${APP##*/}" = "HilbertRaum-$UV.AppImage" ]; then RN=1; fi
if [ -n "$RN" ]; then
  LC=""
  if [ -f "$DIR/updates/launch-count.txt" ]; then
    HRL=""
    while IFS= read -r HRL || [ -n "$HRL" ]; do
      HRL="${HRL%$'\r'}"
      set -f; set -- $HRL; set +f
      if [ "$#" -eq 0 ]; then continue; fi
      if [ "$#" -ge 2 ] && [ "$2" = "$UV" ]; then
        case "$1" in *[!0123456789]*) ;; *) LC="${1#"${1%%[!0]*}"}" ;; esac
      fi
      break
    done 2>/dev/null < "$DIR/updates/launch-count.txt" || true
  fi
  case "$LC" in '') N=1 ;; 1) N=2 ;; *) N=3 ;; esac
  if printf '%s %s\n' "$N" "$UV" 2>/dev/null > "$DIR/updates/launch-count.txt"; then
    hr_log "counter n=$N version=$UV"
  else
    hr_log "counter-skip reason=not-written version=$UV"
    RN=""
  fi
fi
if [ -n "$RN" ] && [ "$N" = 3 ]; then
  HRC=""
  for f in "$DIR/updates/confirmed/$UV"_*; do if [ -e "$f" ] || [ -L "$f" ]; then HRC=1; break; fi; done
  PC=0
  PF=""
  for f in "$DIR"/updates/previous/HilbertRaum-*.AppImage; do
    if [ -f "$f" ]; then PC=$((PC + 1)); PF="$f"; fi
  done
  if [ -n "$HRC" ]; then
    hr_log "counter-stop reason=confirmed version=$UV code=UPD-LAUNCH-CANT-START"
    (
      echo
      echo "  This version of HilbertRaum did not open properly after three tries,"
      echo "  but it has opened before. Use the computer where it opened."
      echo "  Your workspace is unchanged. See READ ME FIRST.txt on the drive."
      echo
    ) 2>/dev/null || true
  elif [ "$PC" -ne 1 ] || [ "${PF##*/}" = "HilbertRaum-$UV.AppImage" ] || [ -e "$DIR/updates/previous/${APP##*/}" ]; then
    hr_log "counter-stop reason=nothing-to-restore version=$UV code=UPD-LAUNCH-NOTHING-TO-RESTORE"
    (
      echo
      echo "  HilbertRaum did not open properly after three tries, and no earlier"
      echo "  version on this drive can be started instead."
      echo "  Your workspace is unchanged. See READ ME FIRST.txt on the drive."
      echo
    ) 2>/dev/null || true
  elif printf '\nfallback %s %s\n' "$UV" "$RANDOM$RANDOM$RANDOM" 2>/dev/null >> "$DIR/updates/last-result.txt"; then
    mv -f "$APP" "$DIR/updates/previous/" 2>/dev/null || true
    if [ ! -e "$APP" ] && [ -e "$DIR/updates/previous/${APP##*/}" ]; then
      mv -f "$PF" "$DIR/" 2>/dev/null || true
      if [ ! -e "$PF" ] && [ -e "$DIR/${PF##*/}" ]; then
        rm -f "$DIR/updates/unconfirmed.txt" "$DIR/updates/launch-count.txt" 2>/dev/null || true
        hr_log "counter-fallback version=$UV"
      else
        hr_log "counter-stop reason=move-failed version=$UV"
      fi
    else
      hr_log "counter-stop reason=move-failed version=$UV"
    fi
  else
    hr_log "counter-stop reason=not-written version=$UV"
  fi
fi
```

**The counter, `Start HilbertRaum.command`** (frozen text, **provisional until P11a's spike 3**, as its
rule 1 is; T7.0 fix round 1, lens 2 B-1 and lens 1 M-3: _Was:_ three differences from the `.sh` text,
whose literal reading tested the empty `$APP` after the zip's move and so could leave two `darwin`
artifacts). A root `*.app` carries nothing, so the counter acts only on a root with no `*.app` and one
zip; the zip is what moves, and the test after its move names `"$ZIP"`; the other one, `"$PF"`, may be a
`*.app` folder, which `mv -f` moves whole:

```
RN=""
if [ -n "$UV" ] && [ ! -e "$DIR/updates/applying" ] && [ ! -L "$DIR/updates/applying" ] && [ "$APP_COUNT" -eq 0 ] && [ "$ZIP_COUNT" -eq 1 ] && [ "${ZIP##*/}" = "HilbertRaum-$UV-mac-arm64.app.zip" ]; then RN=1; fi
if [ -n "$RN" ]; then
  LC=""
  if [ -f "$DIR/updates/launch-count.txt" ]; then
    HRL=""
    while IFS= read -r HRL || [ -n "$HRL" ]; do
      HRL="${HRL%$'\r'}"
      set -f; set -- $HRL; set +f
      if [ "$#" -eq 0 ]; then continue; fi
      if [ "$#" -ge 2 ] && [ "$2" = "$UV" ]; then
        case "$1" in *[!0123456789]*) ;; *) LC="${1#"${1%%[!0]*}"}" ;; esac
      fi
      break
    done 2>/dev/null < "$DIR/updates/launch-count.txt" || true
  fi
  case "$LC" in '') N=1 ;; 1) N=2 ;; *) N=3 ;; esac
  if printf '%s %s\n' "$N" "$UV" 2>/dev/null > "$DIR/updates/launch-count.txt"; then
    hr_log "counter n=$N version=$UV"
  else
    hr_log "counter-skip reason=not-written version=$UV"
    RN=""
  fi
fi
if [ -n "$RN" ] && [ "$N" = 3 ]; then
  HRC=""
  for f in "$DIR/updates/confirmed/$UV"_*; do if [ -e "$f" ] || [ -L "$f" ]; then HRC=1; break; fi; done
  PC=0
  PF=""
  for f in "$DIR"/updates/previous/*.app; do
    if [ -d "$f" ]; then PC=$((PC + 1)); PF="$f"; fi
  done
  for f in "$DIR"/updates/previous/HilbertRaum-*-mac-arm64.app.zip; do
    if [ -f "$f" ]; then PC=$((PC + 1)); PF="$f"; fi
  done
  if [ -n "$HRC" ]; then
    hr_log "counter-stop reason=confirmed version=$UV code=UPD-LAUNCH-CANT-START"
    (
      echo
      echo "  This version of HilbertRaum did not open properly after three tries,"
      echo "  but it has opened before. Use the computer where it opened."
      echo "  Your workspace is unchanged. See READ ME FIRST.txt on the drive."
      echo
    ) 2>/dev/null || true
  elif [ "$PC" -ne 1 ] || [ "${PF##*/}" = "HilbertRaum-$UV-mac-arm64.app.zip" ] || [ -e "$DIR/updates/previous/${ZIP##*/}" ]; then
    hr_log "counter-stop reason=nothing-to-restore version=$UV code=UPD-LAUNCH-NOTHING-TO-RESTORE"
    (
      echo
      echo "  HilbertRaum did not open properly after three tries, and no earlier"
      echo "  version on this drive can be started instead."
      echo "  Your workspace is unchanged. See READ ME FIRST.txt on the drive."
      echo
    ) 2>/dev/null || true
  elif printf '\nfallback %s %s\n' "$UV" "$RANDOM$RANDOM$RANDOM" 2>/dev/null >> "$DIR/updates/last-result.txt"; then
    mv -f "$ZIP" "$DIR/updates/previous/" 2>/dev/null || true
    if [ ! -e "$ZIP" ] && [ -e "$DIR/updates/previous/${ZIP##*/}" ]; then
      mv -f "$PF" "$DIR/" 2>/dev/null || true
      if [ ! -e "$PF" ] && [ -e "$DIR/${PF##*/}" ]; then
        rm -f "$DIR/updates/unconfirmed.txt" "$DIR/updates/launch-count.txt" 2>/dev/null || true
        hr_log "counter-fallback version=$UV"
      else
        hr_log "counter-stop reason=move-failed version=$UV"
      fi
    else
      hr_log "counter-stop reason=move-failed version=$UV"
    fi
  else
    hr_log "counter-stop reason=not-written version=$UV"
  fi
fi
```

The bash files print the counter's messages where they decide them (they never wait, so nothing reads
on after a pause), the `.cmd` in step (5). **A condition of F-7's freeze** (lens 1 M-3): the macOS CI
leg runs a row over `"${HRL%$'\r'}"` and the zero-strip `"${1#"${1%%[!0]*}"}"` under the runner's
Bash 3.2 (a `launch-count.txt` the `.cmd` wrote, `<n> <UV>` CR LF, must count on a Mac); both ran here
under Git Bash 5 and WSL's bash 5.2 only (named in T7.4b's brief).

**Step (5), `Start HilbertRaum.cmd`** (frozen text, T7.0 V-6; today's last two lines become this
block, "Every path ends in one parsed block"):

```
(
  if "%CMSG%"=="CANTSTART" (
    echo.
    echo   This version of HilbertRaum did not open properly after three tries,
    echo   but it has opened before. Use the computer where it opened.
    echo   Your workspace is unchanged. See READ ME FIRST.txt on the drive.
    echo.
    pause
  )
  if "%CMSG%"=="NOTHING" (
    echo.
    echo   HilbertRaum did not open properly after three tries, and no earlier
    echo   version on this drive can be started instead.
    echo   Your workspace is unchanged. See READ ME FIRST.txt on the drive.
    echo.
    pause
  )
  start "" "%APP%"
  exit /b 0
)
```

**Rule 2** (frozen): the root has no artifact of this system and `updates/previous/` holds one or more
(by the system's root glob applied to `updates/previous/`): the one to restore is the only one; with two
or more, the only one whose name does not carry `unconfirmed.txt`'s version (§4.4); and when there is no
`unconfirmed.txt`, or no single one outside its version, **the first one the start file's glob lists**:
cmd's `for %%f in ("%~dp0updates\previous\HilbertRaum-*-portable.exe")` (NTFS lists in name order, exFAT
in directory order), bash's `for f in "$DIR"/updates/previous/<glob>` (sorted by the shell). Never "no
restore" (owner 2026-11-24, after the protocol model found that an empty root then has no way back, T1.8
stage 3). Either pick yields an app that starts: `previous/` holds only versions that ran on this drive,
and a version marked failed is never there as the unique alternative, because the counter and the
fallback pick away from `unconfirmed.txt`'s version first. The same rule holds in later start files. It
is moved to the root (`move /y`, judged by
`if exist` on source and target); if the move fails (a read-only drive mid-swap), the start file starts
it where it lies in `updates/previous/`, with `HILBERTRAUM_DRIVE_ROOT` and `HILBERTRAUM_MANIFESTS_DIR`
set as for a root start (W-7 (d0)). Log `launcher-restore` or `launcher-restore-in-place`. It prints
nothing and writes no `last-result.txt` line (later start files write `restored`, W-7).

**Rule 2 as text** (T7.0 V-7). "Carries `unconfirmed.txt`'s version" is the counter's test (`UV`, read
above; with no valid `UV` there is no "outside" pick). The log line names how the pick was made:
`pick=only` (one there), `pick=other` (the only one not carrying `UV`) or `pick=first` (the first the
glob lists). **The glob's order**: cmd lists NTFS in name order and exFAT in directory order (on exFAT
the order a later reader sees is the folder's, not the names'); bash sorts by the buyer's locale (the
start files set none). On macOS the `.command` lists `previous/*.app` folders first, then
`previous/HilbertRaum-*-mac-arm64.app.zip` files, the order its #235 refusal lists the root's; a `*.app`
never carries `UV`. On Windows two names that differ only in case cannot stand in one folder, so at most
one entry passes the case-blind test, and its version part is then checked byte for byte outside the
loop (`PCN`). Either pick yields an app that ran on this drive (above). `Start HilbertRaum.cmd`, after
the second count:

```
set "RP="
set "RPN="
set "RPHOW="
set "PC=0"
set "NC=0"
set "PCN=-"
set "NCF="
set "NCFN="
if not defined CHECK if "%APP_COUNT%"=="0" for %%f in ("%~dp0updates\previous\HilbertRaum-*-portable.exe") do (
  set /a PC+=1
  if not defined RP (
    set "RP=%%f"
    set "RPN=%%~nxf"
  )
  if defined UV (
    if /i "%%~nxf"=="HilbertRaum-%UV%-portable.exe" (
      set "PCN=%%~nxf"
    ) else (
      set /a NC+=1
      set "NCF=%%f"
      set "NCFN=%%~nxf"
    )
  )
)
if not "%PCN%"=="-" if not "%PCN:~12,-13%"=="%UV%" if "%NC%"=="0" (
  set "NCF=%~dp0updates\previous\%PCN%"
  set "NCFN=%PCN%"
)
if not "%PCN%"=="-" if not "%PCN:~12,-13%"=="%UV%" set /a NC+=1
if defined RP set "RPHOW=first"
if defined RP if "%PC%"=="1" set "RPHOW=only"
if defined RP if not "%PC%"=="1" if "%NC%"=="1" (
  set "RP=%NCF%"
  set "RPN=%NCFN%"
  set "RPHOW=other"
)
if defined RP >nul 2>nul move /y "%RP%" "%~dp0%RPN%"
set "RPOK="
if defined RP if not exist "%RP%" if exist "%~dp0%RPN%" set "RPOK=1"
if defined RPOK (
  2>nul (>>"%~dp0updates\update.log" echo(
  )
  2>nul (>>"%~dp0updates\update.log" echo r1-launcher win32 launcher-restore pick=%RPHOW% d="%date:"=% %time:"=%")
)
if defined RP if not defined RPOK (
  2>nul (>>"%~dp0updates\update.log" echo(
  )
  2>nul (>>"%~dp0updates\update.log" echo r1-launcher win32 launcher-restore-in-place pick=%RPHOW% d="%date:"=% %time:"=%")
  set "HILBERTRAUM_DRIVE_ROOT=%~dp0"
  set "HILBERTRAUM_MANIFESTS_DIR=%~dp0model-manifests"
  start "" "%RP%"
  exit /b 0
)
```

then the third count (today's lines again), which finds the restored app. `start-hilbertraum.sh`, after
its second count (the bash files set `APP` themselves, so they count no third time):

```
if [ "$CHECK" = 0 ] && [ "$APP_COUNT" -eq 0 ]; then
  RP=""
  PC=0
  NC=0
  NCF=""
  for f in "$DIR"/updates/previous/HilbertRaum-*.AppImage; do
    if [ -f "$f" ]; then
      PC=$((PC + 1))
      if [ -z "$RP" ]; then RP="$f"; fi
      if [ -n "$UV" ] && [ "${f##*/}" != "HilbertRaum-$UV.AppImage" ]; then NC=$((NC + 1)); NCF="$f"; fi
    fi
  done
  if [ -n "$RP" ]; then
    RPHOW=first
    if [ "$PC" -eq 1 ]; then RPHOW=only; elif [ "$NC" -eq 1 ]; then RP="$NCF"; RPHOW=other; fi
    mv -f "$RP" "$DIR/" 2>/dev/null || true
    if [ ! -e "$RP" ] && [ -e "$DIR/${RP##*/}" ]; then
      hr_log "launcher-restore pick=$RPHOW"
      APP="$DIR/${RP##*/}"
    else
      hr_log "launcher-restore-in-place pick=$RPHOW"
      APP="$RP"
    fi
    APP_COUNT=1
  fi
fi
```

**Rule 2, `Start HilbertRaum.command`** (frozen text, **provisional until P11a's spike 3**; after its
second count, which recounts both `*.app` folders and zips as today's `:35-50`; T7.0 fix round 1, lens 2
B-1 and lens 1 M-3: _Was:_ a paragraph of differences whose literal reading dropped the `--check`
guard). The picked entry is then the app to start: a folder as `APP`, a zip as `ZIP`, so the unpack
branch and its start run on it unchanged:

```
if [ "$CHECK" = 0 ] && [ "$APP_COUNT" -eq 0 ] && [ "$ZIP_COUNT" -eq 0 ]; then
  RP=""
  PC=0
  NC=0
  NCF=""
  for f in "$DIR"/updates/previous/*.app; do
    if [ -d "$f" ]; then
      PC=$((PC + 1))
      if [ -z "$RP" ]; then RP="$f"; fi
      if [ -n "$UV" ]; then NC=$((NC + 1)); NCF="$f"; fi
    fi
  done
  for f in "$DIR"/updates/previous/HilbertRaum-*-mac-arm64.app.zip; do
    if [ -f "$f" ]; then
      PC=$((PC + 1))
      if [ -z "$RP" ]; then RP="$f"; fi
      if [ -n "$UV" ] && [ "${f##*/}" != "HilbertRaum-$UV-mac-arm64.app.zip" ]; then NC=$((NC + 1)); NCF="$f"; fi
    fi
  done
  if [ -n "$RP" ]; then
    RPHOW=first
    if [ "$PC" -eq 1 ]; then RPHOW=only; elif [ "$NC" -eq 1 ]; then RP="$NCF"; RPHOW=other; fi
    mv -f "$RP" "$DIR/" 2>/dev/null || true
    if [ ! -e "$RP" ] && [ -e "$DIR/${RP##*/}" ]; then
      hr_log "launcher-restore pick=$RPHOW"
      RP="$DIR/${RP##*/}"
    else
      hr_log "launcher-restore-in-place pick=$RPHOW"
    fi
    if [ -d "$RP" ]; then APP="$RP"; APP_COUNT=1; else ZIP="$RP"; ZIP_COUNT=1; fi
  fi
fi
```

Run by T7.0 under Git Bash with a stub `ditto` (fix round 1): `--check` on a root with no app and a zip
in `previous/` moves nothing; a zip move that fails leaves one root artifact (`counter-stop
reason=move-failed`); a second move that fails restores by `pick=other` at the next start.

**Rule 3** (frozen): two or more root artifacts of this system → today's #235 refusal, unchanged, then
two added lines (UX-20, below), `pause` (as today), exit 1; log `launcher-two-apps`.

**Rule 3's additions and the `/check` lines as text** (T7.0 V-6). In the `.cmd`'s #235 block, after
today's `echo.` that follows the troubleshooting line and before today's `if not defined CHECK pause`:

```
  echo   If this appeared after an update, do not delete anything yet.
  echo   See READ ME FIRST.txt on the drive.
  echo.
  if not defined CHECK 2>nul (>>"%~dp0updates\update.log" echo(
  )
  if not defined CHECK 2>nul (>>"%~dp0updates\update.log" echo r1-launcher win32 launcher-two-apps count=%APP_COUNT% d="%date:"=% %time:"=%")
```

In the bash files, after today's last `echo` of the block and before its `exit 1`: the same two lines
(`echo "  …"`), `echo`, and `if [ "$CHECK" = 0 ]; then hr_log "launcher-two-apps count=<n>"; fi` with
`<n>` `$APP_COUNT` (`.sh`) or `$((APP_COUNT + ZIP_COUNT))` (`.command`). With `/check` the log line is not
written ("writes nothing"). In the `.cmd`'s `/check` report, after its `App        :` line (inside the
report's `setlocal enabledelayedexpansion`, so a `!` in the root does not break the path):

```
if defined CHECK if exist "!HILBERTRAUM_DRIVE_ROOT!updates\update.log" echo   Update log :
if defined CHECK if exist "!HILBERTRAUM_DRIVE_ROOT!updates\update.log" type "!HILBERTRAUM_DRIVE_ROOT!updates\update.log"
if defined CHECK if not exist "!HILBERTRAUM_DRIVE_ROOT!updates\update.log" echo   Update log : none on this drive
```

and in the bash files, after their `App        :` line (or the `.command`'s `fi` that closes it):

```
  if [ -f "$DIR/updates/update.log" ] && [ ! -L "$DIR/updates/update.log" ]; then
    echo "  Update log :"
    cat "$DIR/updates/update.log" 2>/dev/null || true
  else
    echo "  Update log : none on this drive"
  fi
```

(a link at the name is not followed: `cat` of a link to a device would never end).

**The start files' `update.log` events** (T7.0 V-4): writer `r1-launcher`, `<os>` `win32` (`.cmd`),
`linux` (`.sh`) or `darwin` (`.command`), the fields in the order given, then cmd's `d="%date:"=% %time:"=%"` or
bash's `t=<UTC>` (§5.3). No line is written with `/check`, none on a start that finds no `updates/`
folder, and none on a plain start (the app logs its own `startup`).

| Event | When | Fields, in order |
|---|---|---|
| `launcher-fallthrough` | rule 1 fell through | `reason=<no-script, marker-not-created or markers-used>` `code=UPD-LAUNCH-FALLTHROUGH` |
| `counter-skip` | the counter acts but does not count | `reason=<in-flight (Windows only) or not-written>` `version=<UV>` |
| `counter` | a count written | `n=<1, 2 or 3>` `version=<UV>` |
| `counter-stop` | at `n` = 3, no fallback, or a fallback cut short | `reason=<confirmed, nothing-to-restore, not-written or move-failed>` `version=<UV>`, then `code=UPD-LAUNCH-CANT-START` (`confirmed`) or `code=UPD-LAUNCH-NOTHING-TO-RESTORE` (`nothing-to-restore`) |
| `counter-fallback` | the counter fallback's moves done | `version=<UV>` |
| `launcher-restore` | rule 2 moved an app to the root | `pick=<only, other or first>` |
| `launcher-restore-in-place` | rule 2's move failed; the app starts in `previous/` | `pick=<only, other or first>` |
| `launcher-two-apps` | rule 3 | `count=<n>` (the root's apps of this system) |

_Was:_ the events named in the rows above without their fields (the fall-through's line was the only
one given whole); `counter-skip reason=not-written` and `counter-stop reason=not-written` and
`reason=move-failed` are new values of named events.

**Every path ends in one parsed block** (frozen in release 1's `Start HilbertRaum.cmd`; T1.11 P3-7,
plan-rule change 22). At `LockBatchFilesWhenInUse` = 0 a running start file that is replaced by
rename reads on in the new file at its old byte offset (spike 10b part 2, 12 of 12), so release 1's
`.cmd` never reads a line of itself after a moment in which an apply may replace it. The rule for
T7.4a: **every `pause` and every `start` in the file stands inside one parenthesised block that cmd
parses whole before it runs it, and that block's last command is `exit /b <code>`; every path ends
with `exit /b`, and no path reads a line after the block it ends in.** Exactly:
- rule 1: the block above (`start`, then `exit /b 0`), unchanged;
- the start of the root's app, step (5): today's two lines `start "" "%APP%"` and `endlocal` (the
  last two of the file) become

  ```
  (
    start "" "%APP%"
    exit /b 0
  )
  ```

  (`exit /b` ends the `setlocal` as `endlocal` did);
- rule 2's start in place (its move failed): the same block, with the artifact's path in
  `updates\previous\` and the two variables set inside it before the `start`;
- the counter's messages (i) and (iii) and their `pause`: printed inside the block of step (5), before
  its `start`. The counter sets which one (a variable it sets before
  that block is parsed), and the block prints it with `if "%<variable>%"=="<value>" ( … )`; table B.7's
  character rule keeps the lines safe inside a block. The output and its order do not change: after
  counter (i) or (iii) neither rule 2 nor rule 3 acts, since the counter acts only on a root that holds
  exactly one artifact of this system, rule 2 only on none and rule 3 only on two or more;
- the refusals (no app; rule 3's two apps): today's `if … ( … )` blocks already end with `pause` (when
  not `/check`) and `exit /b 1`; rule 3's two added lines go inside that block, before its `pause`;
- `/check` and the fall-through message: no `pause` and no `start`, so they read on line by line as
  today; `/check` ends with `exit /b 0`.

What holds the rule (T7.4a Fable review M-2; T7.0e round 2): three golden rows replace the start file by
one rename while it waits at a `pause` (counter (i)'s message before step (5)'s start, rule 3's refusal,
the "no app" refusal) and pass only when no line of the replacement runs; a copy without step (5)'s
block, or without its `exit /b 0`, fails them. Rule 1's block and rule 2's start in place hold no
`pause`, so spike 10b part 2 stays their evidence.

The bash files need no such rule: the apply replaces them by rename (§5.5), and a running `bash` keeps
reading the old file through its open descriptor. That rename is every later apply's duty (§5.5 "Start
files", R1 (the duty)): written in place, a running `bash` reads the new file's lines from its old offset
(T7.8a review 1 m-4 (c)).

**Where the three files differ beyond their texts** (T7.8a review 1 n-3: read side by side and probed
on copies; no rule changes). Every golden case that names two or three of them expects one end for
all, and they read alike what each other leaves on the drive. Four differences the rows above imply
without stating them:
- **What a resume inherits.** The `.cmd`'s resume gets the start file's starting environment, none of
  the variables the file sets ("Why the prefix", above); a resume one of the bash files starts inherits
  `HILBERTRAUM_DRIVE_ROOT` and `HILBERTRAUM_MANIFESTS_DIR`, both exported, while a hand-off's spawn
  drops every `HILBERTRAUM_*` name (§5.4). So a later `apply.sh` meets them in one start form and not in
  the other, and reads neither (the root comes from its own place, §5.5 "Arguments").
- **`SIGHUP` inherited as ignored.** A resume a bash file starts inherits `SIGHUP` ignored (rule 1's
  `trap '' HUP`; a shell cannot reset a signal that was ignored when it started); what the hand-off's
  spawn (PR-7b's) hands on is not measured, and `apply.sh` ignores `SIGHUP` itself anyway (`trap ''
  HUP`, §5.5's preamble row), so whatever it is, the start forms do not differ in effect. `SIGQUIT` is no difference between them: bash ignores it itself in
  every start (T7.Da review m-1, bash 5.2 with `/bin/sh` dash: `SigIgn` `0x5` in a bash resume of
  either rule-1 form and `0x4` started plainly; under dash `0x1` and `0x0`; Bash 3.2 not run). _Was:_
  "Two signals ignored. A resume a bash file starts begins with `SIGHUP` and `SIGQUIT` ignored
  (measured: `SigIgn` `0x5`) … so §5.5's '`INT`, `TERM` and `QUIT` keep their default' does not hold
  for `QUIT` there", which read the measured `0x5` as inherited.
- **`/check` and a link at `updates/update.log`.** The bash files' `--check` prints the log only when
  that name is no link (above); the `.cmd`'s `/check` has no such test, so its `type` reads through a
  file link at that name, on a file system that holds one (not run: the box cannot make a file link).
  It is the class of a drive someone else wrote (§11.3).
- **An empty `updates/applying/`.** No golden case holds one, though §5.4 and §5.5 name it as a measured
  leftover. On NTFS each of the `.cmd`'s `if exist` tests reads an empty folder as present (probed), so
  the `.cmd` falls through with `reason=no-script`, as the bash files do; exFAT not run.

**The lines release 1's start files print** (table B.7). ASCII English, two spaces of indent, at most
76 characters per line, no `(`, `)`, `&`, `|`, `<`, `>`, `^`, `%`, `!` or `"` (so a line is safe inside a
cmd block), an empty line before and after each message, each message ending with
`See READ ME FIRST.txt on the drive.`; the same text in all three files; English only, with the
German steps in `READ ME FIRST.txt`'s UPDATES block (T7.D) (owner 2026-11-24, Δ-31; C10).

| Code (logged) | When | Exact lines |
|---|---|---|
| `UPD-LAUNCH-FALLTHROUGH` | rule 1 fell through | `  The update in progress could not continue from here.`<br>`  Your workspace is unchanged. See READ ME FIRST.txt on the drive.` |
| `UPD-LAUNCH-NOTHING-TO-RESTORE` | counter (iii) | `  HilbertRaum did not open properly after three tries, and no earlier`<br>`  version on this drive can be started instead.`<br>`  Your workspace is unchanged. See READ ME FIRST.txt on the drive.` |
| `UPD-LAUNCH-CANT-START` | counter (i) | `  This version of HilbertRaum did not open properly after three tries,`<br>`  but it has opened before. Use the computer where it opened.`<br>`  Your workspace is unchanged. See READ ME FIRST.txt on the drive.` |
| (no code) | rule 3, after today's refusal text | `  If this appeared after an update, do not delete anything yet.`<br>`  See READ ME FIRST.txt on the drive.` |
| (no code) | `/check`, after today's `  App        : …` line | `  Update log :` followed by `updates/update.log` verbatim (cmd `type`, bash `cat`), or `  Update log : none on this drive` |

Every other line the three files print is today's text at `95e05214`, unchanged (`Start HilbertRaum.cmd`
`:35-39`, `:47-54`, `:62-68`; the `.command` `:53-57`, `:66-76`, `:81-91`, `:100-103`, `:129`,
`:140-150`, `:156-160`, `:179-188`, `:207-211`, `:222-226`, `:240-244`; `start-hilbertraum.sh` `:36-39`,
`:46-55`, `:60-66`).

### 5.7 Confirmation and the offers at a start (table B.8; F-22, F-19)

| Value | Exact value | Source | Frozen since |
|---|---|---|---|
| When an app confirms | when its first window shows ("window up", not the process start), per system, before anything else changes (W-26) | F-22 | R1 (T7.5a) |
| `applying/` exists | after §5.4's rule for a finished or dead `applying/` (a folder it removes counts as absent): nothing recorded and nothing removed: no `confirmed/` file, no count reset, no `drive-release.json` write, and neither `unconfirmed.txt` nor `launch-count.txt` deleted, stale or not (a forward apply writes `unconfirmed.txt` in J2 before the new version is at the root; L1-16, L2-5); "Continue the update" is offered | F-22 (PA-241); L1-16, L2-5 | R1 |
| `unconfirmed.txt` names this app's version `V` | create `updates/confirmed/V_<os>` (empty); delete `updates/launch-count.txt` and every `updates/launch-count-*.txt`; when every system with a root artifact has its `confirmed/V_<that os>`, delete `unconfirmed.txt`; when this start created `confirmed/V_<os>` newly, show `UPD-UPDATED` once; log `confirmed version=V` | F-22, W-26 (C-6); L1-20 | R1 |
| `unconfirmed.txt` is stale | only while `updates/applying/` is absent: when no root artifact of any system carries its version (§4.4), no root `*.app` exists, and `updates/previous/` holds no artifact that carries its version (by the same root globs and case rule applied to `previous/`, §5.7 "Which systems 'have a root artifact'"), delete it and `launch-count.txt` (owner 2026-11-30, T7.0 re-check N-1: _Was:_ without the `previous/` condition, so after a counter fallback whose move back failed, release 1 started in place from `previous/` deleted the file and the next start's rule 2 took `pick=first`, which could move the failed version back with no counter left; built by T7.5a, PR-7b); a damaged `unconfirmed.txt` (§5.3) is deleted the same way, after a read that succeeded; log `unconfirmed-stale` | F-22; L1-16, L2-5, L2-11 | R1 |
| Which systems "have a root artifact" | by R1's root globs: `win32` `HilbertRaum-*-portable.exe`; `darwin` a `*.app` folder or `HilbertRaum-*-mac-arm64.app.zip`; `linux` `HilbertRaum-*.AppImage`; with §4.4's case rule (`win32` after an ASCII case fold, `darwin` and `linux` byte for byte; T6.2, CF-33), its star (line ends included) and its two exceptions (a hidden Windows file counts, a link does not; T6.9 lens 1) | F-18 | R1 |
| A write that fails | nothing changes; the next start tries again | F-22 | R1 |
| R1 and `drive-release.json` | R1 never writes it, so R1's confirmation writes no `app_version` (F-13); a later version writes it after its own confirmation (§6.9) | F-13 | R1 |
| "Restart and update" offered | a staged update (table A: a valid `staged.json` and every listed file present) whose version passes F-4 for the running version, is not named by the last valid `last-result.txt` line with a code outside `applied`, `cleared`, while `updates/applying/` is absent. A `helper-blocked` line with another `os`, or a `boot` more than 300 s from this computer's, does not count as naming it (another computer, or a restart since, gets the offer again; L2-14; owner 2026-11-24, §5.12 question 5). Nor does a `helper-blocked` line of this computer and boot while the failed-hand-off count is 1 or 2 (§5.4 (d)): the offer is then labelled "Try again on this computer" and is the button of the `helper-blocked` notice (V-2, owner 2026-11-24, §5.12 question 9); at 3, nothing is offered on this computer until a restart, another computer or a re-import. This is the one limit of §5.4: at most three hand-offs per computer and boot, whichever record counts them | F-19, W-51; L2-14; V-2 | R1 |
| A re-import clears the mark | when a commit stages version `v` (table A) and the last valid `last-result.txt` line names `v` with a code outside `applied`, `cleared`, R1 appends `cleared <v> <token>` (the plan's "clears that version's mark" in a file nothing deletes; the model writes the same line) | W-5, F-20 | R1 |
| An import while `applying/` exists | refused before the file is read: `UPD-IN-PROGRESS`, with "Continue the update" offered | F-5, F-19 | R1 |
| Older than the drive | a root artifact of this system whose name carries a version newer than the running one (F-4 order; a root `*.app` never counts) → `UPD-OLDER-THAN-DRIVE` with Quit as the action, writing nothing; checked at a drive-aware start before `ensureWorkspaceDirs` and `workspace.init()`, on `second-instance`, on `activate` and before unlock | F-19, W-51 | R1 |
| One notice at a time | priority: a hand-off or apply failure (`helper-blocked`, `io-error`, `timeout`) > an outcome (`fallback`, `blocked`, `restored`, `incomplete`, `went-back`, an unknown code) and the sweep's `UPD-FILE-DAMAGED-ON-DRIVE` > an offer ("Continue the update", "Restart and update", older than the drive) > `UPD-POLICY-UNREADABLE` > a reminder (G-37 (a)); each shown notice is logged `r1-app <os> notice code=<UPD-…> t=<…>` (L1-20; the `notice` line is PR-7b's, R-7). A run's own answer (a refusal, a warning, the confirmation) is shown with the run, not in this slot. `UPD-FILE-DAMAGED-ON-DRIVE` ranks with the outcomes: it says what became of the staged update, and none of the offers can then name it; `UPD-POLICY-UNREADABLE` (shown in Settings → Updates only, with Diagnostics' line) ranks above the reminders, which a click hides for 6 months (T6.0c, review row 17 (iv); _Was:_ neither code ranked). The order is applied per place: a place (Home, Settings → Updates, the unlock screen) shows the first notice of the order that may show there, so `UPD-POLICY-UNREADABLE`, which Home never shows, never hides a reminder on Home (T6.0c fix round 1, lens m9). The order between an outcome and the sweep's notice inside their one rank is PR-7b's (its re-check list, (h)) | W-51 (a); L1-20 | R1 |

### 5.8 Outcome codes and reference codes (table B.9; F-20, G-37)

**`last-result.txt` codes.** The version field is always the apply's own version (`handoff.txt`'s
`version`), also for `fallback` and `went-back`, so "don't offer again" names the version that failed or
was left.

| Code | Writer | Release 1 shows | Offer again? |
|---|---|---|---|
| `applied` | a forward apply, in J5 | nothing (the new version shows `UPD-UPDATED` at its confirmation) | yes (success) |
| `cleared` | R1's app, at a re-import of a marked version (§5.7) | nothing | yes (success) |
| `fallback` | a later version's fallback apply (J5); R1's counter fallback (§5.6) | `UPD-FALLBACK`; `UPD-FALLBACK-AGAIN` when the `fallback` and `blocked` lines naming that version number two or more in the 65,536 bytes R1 reads (F-20) | no |
| `went-back` | a reverse ("Go back") apply, in J5 | `UPD-WENT-BACK` | no |
| `incomplete` | a forward apply (T-refused) | `UPD-INCOMPLETE` | no |
| `timeout` | an apply whose wait ran out (not terminal) | `UPD-TIMEOUT` | no |
| `io-error` | an apply after its rollback (T-io-error) | `UPD-IO-ERROR` | no |
| `synced-folder` | an apply that found the drive in a cloud-synced folder (T-aborted `reason=synced`, J1; §5.5 "Synced folders"; the owner, 2026-12-01) | `UPD-SYNCED-FOLDER` (PR-7b: the same message as the app's own up-front refusal, A1: the folder is kept in sync with an online storage service, nothing was changed, move the whole HilbertRaum folder to a USB drive or an unsynced folder) | yes (the update stays staged; "Restart and update" refuses with the same message while the folder is synced) |
| `helper-blocked` | R1's app (a failed spawn, no acknowledgement, the `finish-<n>` cap), with `os=<os> boot=<boot>` | `UPD-HELPER-BLOCKED`, with the button "Try again on this computer": "Continue the update" while `applying/` exists, "Restart and update" when the failed spawn removed it; neither after the cap (§5.4) | on this computer and boot only through "Try again on this computer", within the cap (V-2, owner 2026-11-24, Δ-41); on another computer or after a restart, yes (§5.7; owner 2026-11-24) |
| `blocked` | a later start file, when starting the app returns access-denied or a code-integrity error | `UPD-BLOCKED` | no |
| `restored` | a later start file's rule 2 after a confirmed update | `UPD-RESTORED` | no |
| any other code | a later writer | `UPD-UNKNOWN-RESULT` (the generic copy with `{code}`) | no |

**Reference codes** (G-37 (a), W-51 (b)). Each frozen update message has one code, never reused for
another message: `UPD-` followed by upper-case words of `[A-Z0-9]` joined by `-`, at most 32 characters.
The app shows it as the muted last line "Reference: UPD-…" inside "Details for support"; `update.log`
records it as `code=UPD-…` (P6 and P7 register `code` as a closed list of this table's codes, §5.3,
CF-41); the project page has one anchor per code. Each message has two copy keys,
`<prefix>.text` (the message) and `<prefix>.help` (its in-app "What you can do" paragraph, G-37 (c));
their texts are copy deck part 2's (T1.10; the English sources of the outcome codes are in the plan's
working papers). The start files' three codes have no copy key: their text is §5.6's.

| Code | Message | Copy key prefix |
|---|---|---|
| `UPD-UPDATED` | "Updated to version {n}", once, at the confirmation | `updates.outcome.updated` |
| `UPD-FALLBACK` | the new version didn't start; the previous one is back; "Try again" | `updates.outcome.fallback` |
| `UPD-FALLBACK-AGAIN` | the second `fallback` of one version: security settings may be the cause | `updates.outcome.fallbackAgain` |
| `UPD-WENT-BACK` | back on the version the user chose | `updates.outcome.wentBack` |
| `UPD-INCOMPLETE` | the update file lacks a system this drive carries | `updates.outcome.incomplete` |
| `UPD-TIMEOUT` | the previous version didn't close in time | `updates.outcome.timeout` |
| `UPD-IO-ERROR` | the drive couldn't be written during the update | `updates.outcome.ioError` |
| `UPD-HELPER-BLOCKED` | the update couldn't start on this computer | `updates.outcome.helperBlocked` |
| `UPD-BLOCKED` | this computer's security settings stopped the new version | `updates.outcome.blocked` |
| `UPD-RESTORED` | the newer version's files were missing; the previous version started | `updates.outcome.restored` |
| `UPD-UNKNOWN-RESULT` | the last update attempt didn't finish (code `{code}`) | `updates.outcome.unknownResult` |
| `UPD-RESTART` | the restart dialog (what happens, how long, don't unplug) | `updates.restart.dialog` |
| `UPD-RESTART-TASK-RUNNING` | text recognition or a translation is running or waiting | `updates.restart.taskRunning` |
| `UPD-RESTART-UNSAVED` | changes that couldn't be saved | `updates.restart.unsaved` |
| `UPD-FILE-DAMAGED-ON-DRIVE` | the staged update was damaged on the drive (found by the re-hash before the restart or by the start-up sweep, §4.5) | `updates.restart.damagedOnDrive` |
| `UPD-NOT-DRIVE-APP` | this copy isn't the drive's app: start HilbertRaum on the drive to install this update (§5.4) | `updates.restart.notDriveApp` |
| `UPD-DRIVE-READ-ONLY` | the drive can't be written (pre-check at the import and the restart) | `updates.drive.readOnly` |
| `UPD-DRIVE-FULL` | the drive is full (pre-check at the import and the restart) | `updates.drive.full` |
| `UPD-READY` | a staged update: "Restart and update" and "Don't install this update" | `updates.offer.ready` |
| `UPD-CONTINUE` | an update in progress: "Continue the update" | `updates.offer.continue` |
| `UPD-IN-PROGRESS` | an import while an update is in progress; also the answer of `updates:discardStaged` then, which the UI never offers in that state (§3.5; T6.0: _Was:_ "an import while an update is in progress") | `updates.import.inProgress` |
| `UPD-OLDER-THAN-DRIVE` | this drive was updated to version {n}; start it on the drive | `updates.offer.olderThanDrive` |
| `UPD-POLICY-MANAGED` | updates are managed by your organization (`readUpdatePolicy`'s `install: managed`, §8.1) | `updates.policy.managed` |
| `UPD-POLICY-INVALID` | the update policy on this drive has an invalid value (`install: invalid`) | `updates.policy.invalid` |
| `UPD-POLICY-UNREADABLE` | the policy file is unreadable (the import stays allowed; `file: unreadable`: missing on a prepared drive, or damaged; a root with neither `policy.json` nor `drive.json` reads `none` and shows nothing) | `updates.policy.unreadable` |
| `UPD-NOT-AN-UPDATE` | not an update file, or a file signed for another product (§2.3's `payloadType`, §2.4's `product`; owner 2026-11-26: _Was:_ "not an update file") | `updates.import.notAnUpdate` |
| `UPD-NOT-GENUINE` | the signature doesn't verify: no signature verifies under an embedded key, and some entry's `keyid` names one (the exact rule: §2.3, "No signature verifies") | `updates.import.notGenuine` |
| `UPD-TOO-NEW` | `UpdateTooNew`: a newer format or container, over a cap, the `HRUPDATE` prefix, or a signed payload release 1 cannot read (the exact rules: §2.3, §2.4, §4.3) | `updates.import.tooNew` |
| `UPD-UNKNOWN-SIGNER` | signed with a newer key: install the in-between update first | `updates.import.unknownSigner` |
| `UPD-NEEDS-IN-BETWEEN` | `min_upgrade_from` above the running version | `updates.import.needsInBetween` |
| `UPD-SAME-OR-OLDER` | the same or an older version than this one, or below the drive's version (F-4) | `updates.import.sameOrOlder` |
| `UPD-ABOVE-MAX-VERSION` | above `updates.max_version` (`updateInstallVerdict`'s `above-max`) | `updates.import.aboveMaxVersion` |
| `UPD-OS-TOO-OLD` | this computer is below the update's OS floor (G-24) | `updates.import.osTooOld` |
| `UPD-CANT-CHECK-LINUX-FLOOR` | this update's Linux requirement can't be checked: its `linux` floor doesn't parse, or, on Linux when the update names a `linux` floor, this computer's glibc version can't be read (G-24, fail closed; the exact rule: §2.4, "A floor that breaks it", "This system's floor") | `updates.import.cantCheckLinuxFloor` |
| `UPD-WRONG-CHANNEL` | not a release for this drive (G-22) | `updates.import.wrongChannel` |
| `UPD-FOR-NEWER-HILBERTRAUM` | a signed HilbertRaum file of another kind (G-30) | `updates.import.forNewerHilbertRaum` |
| `UPD-DOWNLOAD-INCOMPLETE` | the file ends before a listed member (F-16) | `updates.import.downloadIncomplete` |
| `UPD-FILE-DAMAGED` | the file's container or a member's hash doesn't match its signed list (§4.7), or the update file's signed part can't be read (member 0's envelope, §2.3; owner 2026-11-26: _Was:_ "the file's container or a member's hash doesn't match its signed list (§4.7)") | `updates.import.damaged` |
| `UPD-FILE-TOO-BIG-FOR-DRIVE` | the drive can't hold a file this large (`EFBIG`: FAT32 and a member of 4 GiB or more) | `updates.import.fileTooBigForDrive` |
| `UPD-CANT-READ-FILE` | the update file couldn't be read (its stick or share went away, a read error; L1-5) | `updates.import.cantReadFile` |
| `UPD-CANT-WRITE-DRIVE` | the drive couldn't be written for the update (any write, move or remove error while it was copied but a full drive and a too-large file, L1-5; and, before anything is written, `updates/` or a folder under it that exists and is not a real folder, or the probe's name still occupied, §4.5 "Links under `updates/`", table A.1; T6.0 fix 1, _Was (T6.0):_ "a folder under `updates/` that is a link or no folder"; T6.0: _Was:_ "the drive couldn't be written while the update was copied (any write, move or remove error but a full drive and a too-large file; L1-5)") | `updates.import.cantWriteDrive` |
| `UPD-PATH-TOO-LONG` | on Windows the drive's folder is too deep for the update: move the HilbertRaum folder closer to the top of the drive (L2-18) | `updates.import.pathTooLong` |
| `UPD-NO-HELPER` | no apply script for this system in the file | `updates.import.noHelper` |
| `UPD-NOT-AVAILABLE` | updates are not available in this build: an empty key set, or a `keys.json` whose set does not read, which embeds none (the exact rule: §2.3, "The key set"; §2.7) | `updates.import.notAvailable` |
| `UPD-NOT-A-DRIVE` | this copy isn't running from a prepared drive (F-21) | `updates.import.notADrive` |
| `UPD-MAC-CACHE-COPY` | the macOS copy started from its cache: start HilbertRaum on the drive (F-21) | `updates.import.macCacheCopy` |
| `UPD-OLD-FILE` | the confirmation for a file whose `issued` is more than 365 days before this computer's clock (§2.4, "`issued` old") | `updates.import.oldFile` |
| `UPD-ISSUED-IN-FUTURE` | the warning for an `issued` more than 24 hours ahead of this computer's clock (§2.4, "`issued` in the future") | `updates.import.issuedInFuture` |
| `UPD-OTHER-SYSTEM-FLOOR` | the warning about the drive's other systems' OS floors | `updates.import.otherSystemFloor` |
| `UPD-AGE-REMINDER` | the age reminder (G-29) | `updates.reminder.age` |
| `UPD-SUPPORT-ENDED` | the end-of-support notice | `updates.reminder.supportEnded` |
| `UPD-SUPPORT-ENDED-LONG-AGO` | the reworded notice past `max(build date, support end)` + 3 years | `updates.reminder.supportEndedLongAgo` |
| `UPD-LAUNCH-FALLTHROUGH` | start file: rule 1 fell through (§5.6) | — |
| `UPD-LAUNCH-NOTHING-TO-RESTORE` | start file: the counter may not restore (§5.6) | — |
| `UPD-LAUNCH-CANT-START` | start file: the counter found a confirmation (§5.6) | — |

The import verdicts come from table A (§4.7). A later revision of the record may add codes, never
rename or reuse one. For the verdicts of the envelope, the payload and the version rule, each meaning
above is a one-line summary: the exact rule is the row of §2.3, §2.4 or §2.5 that gives it (§2.10
names the stage each comes from; T4.5 m-10).

### 5.9 "Copy details for support" (table B.10; F-14, W-16)

The copied text, frozen in release 1: ASCII English, LF, the first line `HilbertRaum support details`,
then one `<label>: <value>` line per field in this order. No path, no host or user name is written by
release 1's writers. The block also carries lines of `update.log` and `last-result.txt` as they stand
on the drive: each is read one byte per character and passes the log redaction, which removes this
computer's account names, the registered folders' own spellings (the drive root, the app-data, home
and temp folders, the app's own folders), a profile path's account segment, a network path's server
and share and a mounted volume's name, then the byte rule, which makes it ASCII, then the log
redaction once more ("The channel's values", the block's form). It is a best effort (`log-redact.ts`):
the rest of a path, a path outside a profile on another drive, a relative path and a file name stay;
a path right after a byte outside ASCII is not hidden; a name that itself holds a character outside
ASCII (an account name, a registered folder's spelling) is matched only in code page 1252's bytes,
never in UTF-8 or another code page, though a generic shape still hides a profile's account segment,
a share and a volume name; a name is hidden only up to a byte 0xA0 (§11.3); a network path's server
and share stay right after any character other than white space, a quote, a backtick, `(`, `[`, `{`,
`=`, `,`, `;`, `|` or a JSON escape (`\n`, `\r`, `\t`), unless the path starts the line
(`log-redact.ts`'s `UNC_START`: they stay after `from:`, `from>`, `fromm`, `from7`, `from-` and
`from.`, and are hidden after `from ` and `from=`), after `//` with no quote before it, in a URL of a
scheme other than `file:` (`smb:`, `nfs:`, `afp:`, …), as an NFS source `server:/export` and in a GVFS
path, and a server named alone stays; a share's words after its first stay, quoted or not
(`\\fileserver\Projekte 2026\kit\x.txt` reads `\\<server>\<share> 2026\kit\x.txt`), while a `file:` URL
with `%20` is hidden whole (`file://fileserver/Projekte%202026/x.txt` reads
`file://<server>/<share>/x.txt`); this computer's account name stays inside a longer token
(`<account>-PC`, `<account>.local`, `<account>_backup`, `<account>1`, right after `<`); this computer's
own name stays where a line holds it outside a network path (`host=DESKTOP-AB12CD`: no host name is
among the redaction's roots, the orchestrator's ruling G6 of T6.9b), and so does an account name
shorter than three characters, or one of `log-redact.ts`'s common words (`ACCOUNT_STOPLIST`: `admin`,
`owner`, `user`, `test` and others), as a bare word (`run by Li on the kit`, `owner=Owner`), while a
profile path's account segment is still hidden (`D:\Users\jo\x` reads `D:\Users\<user>\x`) (T6.9b
lens 5 L-1, lens 2 m-3; _Was:_ unstated); when a word of
a volume name or of a profile's account segment of several words is this computer's account name,
that word reads `<user>` and the words after it stay, quoted or not (`/Volumes/<account> Backup/x`
reads `/Volumes/<user> Backup/x`, `/Volumes/My <account> Backup/x` reads
`/Volumes/<volume> <user> Backup/x`, `C:\Users\<account> Smith\x` reads `C:\Users\<user> Smith\x`);
an unquoted volume name that ends the line, or is followed by a blank and more words, keeps its words
after the first (`/Volumes/My Backup` reads `/Volumes/<volume> Backup`, `/Volumes/My Backup is missing`
reads `/Volumes/<volume> Backup is missing`), while a separator after it hides it whole
(`/Volumes/My Backup/x` reads `/Volumes/<volume>/x`), as quotes around it do (`"/Volumes/My Backup"`
reads `"/Volumes/<volume>"`); and a volume name of more than five words keeps its words after the
first (`log-redact.ts`'s `MORE_WORDS` takes at most four further words:
`/Volumes/My Backup Two Three Four Five Six/x` reads `/Volumes/<volume> Backup Two Three Four Five Six/x`)
(V8's "The cost that stays"; T6.10a fix round 1, review M1 (b); _Was:_ "a share and a volume name; and
a name is hidden only up to a byte 0xA0 (§11.3)."; T6.10a fix round 2, re-check point 2, _Was:_ "and
of an unquoted volume name only its first word is hidden"; re-check, separate list, _Was:_ "right
after `:` or `>`", and no share's words). A row runs the
whole block through the log redaction and asserts it comes back unchanged (W-16). (T6.0c fix round 1,
lens M4, the orchestrator's ruling 8 (ii); fix round 2, re-check choice 1; fix round 3, re-check 2 N6;
_Was:_ "then one `<label>: <value>` line per field in this order; no path, no host or
user name. It is run through the log redaction, and a row asserts it comes back unchanged (W-16).")
The values this table left open, and the values it gains on a root that is no prepared drive and where
a file cannot be read, are in "The channel's values" below (T6.0c); each row of this table that gained
a value says so.

| Label | Value |
|---|---|
| `Reference` | the `UPD-*` code of the notice the button sits on, else `none` |
| `App version` | the running version |
| `System` | `<os> <process.getSystemVersion()> <process.arch>` |
| `Apps on the drive` | `<os>=<version>` for each root artifact (R1's globs, §5.7), joined by `, `; a root `*.app` is `darwin=unknown`; none: `none`. T6.0c: a name whose version part is no version is `<os>=unknown` too; the entries are sorted by their text in code-unit order; at most the first 16 entries in that order, then `, +<n> more` (`<n>` the entries left, in decimal; fix round 1, lens m7); a root that cannot be listed is `not read`; `not checked` while a run or a discard goes, or the start step's sweep (V7; fix round 1, lens M5; the sweep as built, T6.10a: _Was:_ a run or a discard only) (_Was:_ the order, an unusable version part, a bound, an unlisted root and a run going unstated) |
| `Start files` | `Start HilbertRaum.cmd=<s>, Start HilbertRaum.command=<s>, start-hilbertraum.sh=<s>, READ ME FIRST.txt=<s>`, `<s>` = `same`, `different` or `missing` against the payload of `updates/applied/<running version>.dsse.json`, or `not checked` when that file is absent or does not verify (§2.3), and also when its payload or any one of its `files[]` entries does not read as §2.4 reads them: `readPayloadFiles` then gives no list, so the whole line is `not checked` (T4.2 review m-5). Release 1 reads `install_as` here only (§2.4); on release 1 itself, before any update, the value is always `not checked` (L1-28). T6.0c: a start file the payload lists no entry for is `<name>=not listed`; the whole line is `not checked` also when the verified payload's `version` is not the running version byte for byte (fix round 1, lens m2) (_Was:_ unstated) |
| `Drive release record` | `drive-release.json`'s `app_version`, `absent` or `unreadable` (from `readDriveRelease`'s four kinds, §8.5; P6 builds the copy); T6.0c: `not checked` while a run or a discard goes, or the start step's sweep (V7; fix round 1, lens M5; _Was:_ unstated; the sweep as built, T6.10a: _Was:_ a run or a discard only) |
| `Support end` | `config/kit-support.txt`'s `YYYY-MM`, `absent` or `unreadable` (from `readKitSupport`: `unreadable` for a failed read and for a damaged stamp, §8.4) |
| `Update policy` | `allowed`, `managed`, `max <version>`, `invalid value` or `unreadable` (from `readUpdatePolicy`'s `install`, `maxVersion` and `file`, §8.1; P6 builds the copy) |
| `Staged update` | the staged version or `none`; T6.0c: the staged version while the service holds one; `none` only when this start's sweep proved the staged state (`planSweep`'s answer) and no run or discard of this process has set the staged update to null since (a run that answers `staged` and a discard that answers `discarded` prove that one version's folder only, so neither gives `none`); else `not checked`: a start that found no real `updates/` (missing, no real folder, or a read that proved nothing), so no sweep ran, while `updates/` is a real folder at the call; a start that found `updates/applying/`; a sweep whose reads have not ended, proved nothing somewhere or failed; a run or a discard of this process that set the staged update to null, whatever it answered, so after a discard the row reads `not checked` until the next start (or a run that stages a version, which the row then shows) ("The channel's values" below; fix round 1, lens M1; fix round 2, re-check M1, N1; fix round 3, re-check 2 N7; _Was:_ unstated) |
| `Update in progress` | `no`, or `yes version=<v> launches=<0-3> hand-offs=<0-3> started=<yes or no>` (from `handoff.txt`, `launch-<n>`, `finish-<n>`, `started`). T6.0c: `version=unknown` when `handoff.txt` is missing, cannot be read or names no usable `version` as the apply reads it (§5.5 "Reading `handoff.txt`"); `launches`, `hand-offs` and `started` are `unknown` when `applying/` is no real folder, and each of them when one of its stats fails other than with `ENOENT` (fix round 1, lens M2, M3) (_Was:_ unstated) |
| `Unconfirmed` | `unconfirmed.txt`'s version, `damaged` or `none` |
| `Last update results` | `none`, or the last 3 valid `last-result.txt` lines, each on its own line indented by two spaces |
| `Update log (last 40 lines)` | `none`, or the last 40 non-empty lines of `update.log`, each indented by two spaces, every byte outside 0x20–0x7E replaced by `?`; a line over 1,024 bytes (after G0's trimming) is kept, as the fixed placeholder `[line of <n> bytes not shown]` with its length and never its bytes, and counts as one of the 40 (§5.3; T3.7's review, F11-3); so is a line in which a byte 0x00 stands directly between two bytes of 0x20–0x7E after G0's trimming (a UTF-16 line, as Windows PowerShell 5.1's `>>` appends one; T6.10a fix round 1, review M1 (a); _Was:_ a line over 1,024 bytes only). T6.0c (CF-40): when none of the 40 is the newest `r1-app` `startup` line, that line is put first, above the 40, in the same form, so the field holds at most 41 lines (_Was:_ the last 40 alone) |
| `Free space` | decimal bytes, then ` bytes`; T6.0c: `unknown` when the drive's free space cannot be read (_Was:_ unstated) |
| `Drive writable` | `yes` or `no` (§5.4's probe); T6.0c: `no` carries the probe's refusal, `no code=<UPD-…>`; `not checked (no updates folder)` when `updates/` is missing and `not read` when it is no real folder (the folder row of "The channel's values" decides first); `not checked` when the probe does not run for another reason: a run, a discard or the start-step sweep going (fix round 1, lens m1; fix round 2, re-check N2), or `updates/` found no real folder by the test made right before the probe (V7; T6.9b lens 5 L-2, the value unchanged; _Was:_ the three reasons only) (_Was:_ `yes` or `no` only) |

**The channel's values** (T6.0c, 2026-12-08; F-14, W-16; V1 to V8 of the PR-6b resume check, CF-38,
CF-40, CF-47, CF-51; Δ-100 R-4; T6.10a builds them). The channel's id, argument, answer and clipboard
writer: §3.5's `updates:supportDetails` row. User-visible: every value below is in the copied text.

| Value | Exact value | Source | Frozen since |
|---|---|---|---|
| The block's form | `HilbertRaum support details`, then the fifteen fields in table B.10's order. A field of one value is `<label>: <value>`. A field of lines (`Last update results`, `Update log (last 40 lines)`) is `<label>:` alone on its line, then its lines, each after two spaces; with no line it is `<label>: <value>` with its one value (`none`, `not read` or `not a prepared drive`). Every line ends in LF, the last one included. Every value passes one byte rule before it is written, whatever file or call it came from: a byte outside 0x20–0x7E becomes `?` (a TAB too), so the block is ASCII; for every value but a line from the drive it is the last step. A line from the drive (`update.log`, `last-result.txt`) is read one byte per character (latin1, as `last-result.ts` reads its lines) and passes three steps (V8): the redaction, then the byte rule, which makes each byte the redaction leaves outside 0x20–0x7E one `?`, then the redaction once more, which reads ASCII and writes ASCII (its placeholders), so the block stays ASCII (T6.0c fix round 2, re-check choice 1; fix round 3, re-check 2 N6). As built (T6.10a, `616af85a`): the builder takes the roots as an argument and calls `redactLogText(line, roots)` itself over the drive's lines only; the service's fifth method hands it `logRedactionRoots()`, read at the call (the same function and roots as `redactLogText(line, logRedactionRoots())`). The block has no size cap of its own: it holds at most 44 drive lines of at most 1,024 bytes each before the redaction, which can make a line longer (each network path's server and share become `<server>` and `<share>`), so a hostile `update.log` gave a block of 129,862 bytes, its log lines about 3.2 times their length, measured in plain Node through the real builder (T6.9b lens 2 n-3; _Was:_ unstated) | B.10; W-16 | R1 |
| Where it is built (V7) | in main, by the update service's fifth method, which waits for the start step as every method does (§3.5 "The service and its start"), from a builder in a new module, `main/services/updates/support-details.ts`; the renderer builds nothing. The bound main keeps, whoever calls (T6.0c fix round 1, lens M5): **one block at a time**: a call made while a block is being built waits for it and answers that block with its own `Reference`; **the drive is read for a block at most once per 250 ms** by the monotonic clock: a call inside that time answers the last block's fields with its own `Reference`. The policy and the support end are the reads `status` uses (§3.5: at most once per 250 ms, and the reads held for a run or a discard while one goes). With them the service keeps `findUpdates`' answer for `updates/` (missing, a real folder, or no real folder), taken by the same read, and hands it to the builder, which makes no read of its own for it but one: right before the probe of `Drive writable` writes, the service tests `updates/` again as a real folder (`testRealFolder`, §4.5's test), and the field reads `not checked` unless that test answers `real`, so a link put in place of `updates/` after the folder read (up to 250 ms old, or the reads held for a run) never takes the probe's write elsewhere. Two things stay a damage limit, not a boundary, as §4.5 says: the moment between that test and the probe, and the builder's file reads under `updates/`, which still rest on the folder read (each file is still read only as a regular file at its name, and its lines still pass the line rules and the redaction) (T6.9b lens 5 L-2; _Was:_ "which makes no read of its own for it"). `status`'s `updatesFolder` folds a missing `updates/` into `real` (§3.5), so the "missing" of the folder row below cannot come from it; `status`'s `updatesFolder` does not change (an addition to `service.ts`, a PR-6a module, named in T6.10a's brief; T6.0c fix round 2, re-check N4). **While a run or a discard goes, or the start step's sweep**, the builder makes no other synchronous read of the drive: `Apps on the drive` and `Drive release record` read `not checked` (and `Drive writable`, whose probe does not run then); otherwise `rootApps`' one listing and `readDriveRelease` (at most 1,048,576 bytes) are its only synchronous reads (the sweep as built, T6.10a: it writes under `updates/` while it goes; _Was:_ a run or a discard only). Its own file reads are awaited `fs.promises` calls, each bounded (the last 65,536 bytes of an append-only file and the first 65,536 bytes of any other text file, G0; the kept envelope up to its 4 MiB cap). **Every file the builder opens** is opened once, read-only, with `O_NOFOLLOW` and `O_NONBLOCK` on macOS and Linux, and checked on its descriptor as `last-result.ts` checks its file: a regular file with one name, the same file the `lstat` saw; a file that fails the check counts as anything but a regular file at its name (each row says what that gives). The window between the `lstat` and the open stays, as §4.5 says: "a damage limit, not a boundary" (fix round 1, lens m3). The start files are hashed by awaited reads of at most 1 MiB at a time, a file only when its size equals its entry's (the `Start files` row). It has two long synchronous steps. The first is `verifyEnvelope` for the `Start files` field, with the import's recorded bound (CF-47; §4.5 "The verification's cost": up to about 1 s on a hostile file at the caps on the reference computer, several times that on a slow one, 14 to 23 ms for a genuine file), and only when `updates/applied/<running version>.dsse.json` exists, which on release 1 before any update it never does. The second is the log redaction of the drive's lines, made only for the lines the block shows: the at most 41 lines of `Update log (last 40 lines)` (the window's other lines are read only for CF-40's test) and the at most 3 of `Last update results`, each at most 1,024 bytes. Measured in plain Node 24.23 on the development computer (Windows 11), the costliest lines found take about 3 ms each, so the field holds the main process up to about 125 ms there, several times that on a slow computer: the real builder over a window whose 41 shown lines are all of that kind (1,024 bytes of `=/`; CF-40's line among them) took 126 ms, and 570 lines of the app's own form 3 ms (T6.9b lens 2 m-1; _Was:_ "Its one long synchronous step is `verifyEnvelope` for the `Start files` field", while the builder redacted every line of the 65,536-byte window: 210 to 242 ms for 32,768 one-character lines and 195 ms for 64 lines of `=/`, measured the same way). **The kept envelope is verified once for the bytes it has**: the verdict and the file list are kept with the file's SHA-256, and a later call verifies again only when the bytes differ. No worker. As built (T6.10a, `616af85a`): every file the builder opens goes through one helper of `last-result.ts`, `readCheckedFile` (the `lstat`, the open, the descriptor's same-file check, the close), with `readWindow` for the bounded reads; `readLastValidLine` goes through it too, with the same calls in the same order. The block's fields are kept with the monotonic time their reads began; a clock that answers NaN or throws reads as NaN, which is never younger than 250 ms, so each call then reads the drive and builds again, and the policy and the support end come from a fresh read for that call when `status`'s reads throw (Q12). The two synchronous reads (`rootApps`, `readDriveRelease`) are made first, with no await between them and the test of a run, a discard or the start step's sweep; that test counts the sweep too | CF-47; §4.5; §3.5; resume check V7 | R1 |
| `Reference` (V2) | the call's `reference` when it equals, byte for byte, one of `SUPPORT_REFERENCE_CODES`, else `none` (§3.5). The sheet and Settings → Updates pass none; a notice passes its own code. `SUPPORT_REFERENCE_CODES` is one constant in a new module, `apps/desktop/src/shared/updates/support-reference.ts`: the codes of table B.9 this build can show on a notice that carries the button (§3.7 "The notices that carry 'Copy details for support'"): every code of `ImportRefusalCode` (P4's refusals of the envelope, the payload and the version rule, `UPD-NOT-AVAILABLE` among them, and P6's twelve), `UPD-ISSUED-IN-FUTURE`, `UPD-OTHER-SYSTEM-FLOOR`, `UPD-OLD-FILE`, `UPD-FILE-DAMAGED-ON-DRIVE`, `UPD-POLICY-UNREADABLE`, `UPD-AGE-REMINDER`, `UPD-SUPPORT-ENDED` and `UPD-SUPPORT-ENDED-LONG-AGO`; never `UPD-MAC-CACHE-COPY`. The renderer's notices pass their own code and main compares with this constant; a build that gains a notice with the button gains its code here (PR-7b) (T6.0c fix round 1, lens m6) | B.10; §3.7; resume check V2 | R1 |
| A root that is no prepared drive (V5) | with `drive.kind: 'none'` (`isPreparedDrive` false, or a failure state with no layout): `Reference`, `App version` and `System` as anywhere; each of the other twelve fields reads `not a prepared drive`. Nothing under the root is read or written (F-21), and no probe runs | F-21; W-58; resume check V5 | R1 |
| `updates/` missing, or no real folder | **This row decides first**: the fields' own rows apply only when `updates/` is a real folder (T6.0c fix round 2, re-check N2). `updates/` is found as the service finds it (the listing rule, §4.5 "Links under `updates/`"; `findUpdates`' answer, handed to the builder, V7) and is never made. Missing: `Staged update`, `Unconfirmed`, `Last update results` and `Update log (last 40 lines)` read `none`, `Update in progress` `no`, `Start files` `not checked`, and `Drive writable` `not checked (no updates folder)`, so the block says that `updates/` is missing (fix round 1, lens m1). For support: the app makes `updates/` when it writes its `startup` line (§8.2), so on a prepared drive this app has started from, a missing `updates/` means that line could not be written. There but no real folder (`status`'s `updatesFolder: not-real`): those seven fields read `not read`, and nothing under it is read. `Apps on the drive`, `Drive release record`, `Support end`, `Update policy` and `Free space` do not depend on it. As built (T6.10a, `616af85a`), a limit: a root whose own listing answers `ENOENT`, a drive that dropped out, reads as `updates/` missing; the other fields of the same block show it. Measured on Windows (a prepared drive with a staged update, its root removed after the start): `Apps on the drive: not read`, `Start files: not checked`, `Drive release record: absent`, `Support end: absent`, `Update policy: allowed` (`readUpdatePolicy` answers `unreadable` only while `config/drive.json` is there), `Staged update: none`, `Update in progress: no`, `Unconfirmed: none`, `Last update results: none`, `Update log (last 40 lines): none`, `Free space: unknown`, `Drive writable: not checked (no updates folder)` | §4.5; §3.5 `updates:status` | R1 |
| `App version`, `System` | `App version`: the service's `runningVersion` (`0.0.0` in a build whose own version does not parse, §3.5). `System`: `process.platform`, then `process.getSystemVersion()` from the service's host (`update-service-deps.ts`; never named in `index.ts`, the R12 pin), then the app's own architecture, `process.arch` of main (an x64 build on an arm64 Windows reads `x64`), which the service's fifth method reads and passes to the builder as an argument: no field is added to a PR-6a type (`UpdateHost` has `platform` and `osVersion()` only; fix round 1, lens m13 (a)); one space apart; a part that cannot be read is `unknown` | B.10 | R1 |
| `Drive release record`, `Support end`, `Update policy` | `Support end` and `Update policy` from the reads `status` uses (V7); `Drive release record` by `readDriveRelease` at the call, `not checked` while a run or a discard goes, or the start step's sweep (V7; fix round 1, lens M5; the sweep as built, T6.10a: _Was:_ a run or a discard only). `Drive release record`: `readDriveRelease`'s `record` with a valid `app_version` gives that version (up to 64 bytes); a `record` without one, and `absent`, give `absent`; `unreadable` and `damaged` give `unreadable` (the `startup` line's `release` reading, §5.3, without its 24-byte cap). `Support end`: `readKitSupport`'s month, `absent`, or `unreadable` for its `unreadable` and `damaged`. `Update policy`, from `readUpdatePolicy`, the first that applies: `install: managed` → `managed`; `install: invalid` → `invalid value`; `file: unreadable` → `unreadable`; a `maxVersion` → `max <version>`; else `allowed` | B.10; §8.1; §8.5 | R1 |
| `Staged update` | only when `updates/` is a real folder (the row above decides first: a missing `updates/` reads `none`, one that is no real folder `not read`). The staged version when the service holds one (`status`'s `staged` at the call); `none` only when the service's field (below) is set; `not checked` in every other case. **The sweep's reads**: `planSweep` also answers whether its reads proved the staged state, in one more field on `SweepPlan` (`staging.ts`), main-only: the shared `SweepFacts` (`import-types.ts`) does not change, so no renderer type moves. The answer is false when a read proved nothing: the `lstat` of `updates/applying/` answered anything but `ENOENT`; the listing of `updates/` failed, whatever its code, `ENOENT` too (a drive that drops out answers `ENOENT`, §4.5; `staging.ts`'s `findIn` answers `absent` both for that and for a `staging/` its listing found missing, so the answer tells the two apart; T6.0c fix round 3, re-check 2 N7 (b)); `updates/staging/` was neither found missing nor a real folder; its listing failed; an entry's `lstat` failed; an entry's containment test answered neither `real` nor `not-real`; or `judgeStaged` answered `unknown` (a read of its `staged.json`, a stat under it or a real-folder test that proved nothing). Two things prove something: a missing `updates/staging/`, only when a listing of `updates/` that succeeded found it missing (nothing is staged there), and a link under `updates/staging/` (a link is never a staged update). **The service's field**: one new field in `service.ts`, set only by the start step's sweep, when `planSweep`'s answer is true (where the sweep takes the plan's `staged`); cleared whenever the service sets `staged` to null after that, whatever the call then answers (§3.5 `updates:status`, `staged`): a sweep that then fails, a data pass of the staged version, a commit that ends refused, and every discard that sets `staged` to null: one answered `discarded`, one of the staged version answered `not-staged` and one refused `UPD-CANT-WRITE-DRIVE`. Nothing else sets it: a run that answers `staged` and a discard that answers `discarded` prove that one version's folder was written or is gone, not that `updates/staging/` holds no other staged update (the commit leaves another version's entry whole when its test of that entry proves nothing, §4.5 "The commit"; the sweep keeps a lower survivor a later writer left, §3.5 `staged`), so neither ever gives `none` (T6.0c fix round 3, re-check 2 N7 (a), the orchestrator's ruling). So `none` means: this start's sweep proved nothing staged, and no run or discard of this process has set `staged` to null since. While `staged` holds a version the row shows it; the field matters only when `staged` is null. So `not checked` stands for: a start that found no real `updates/` (missing, no real folder, or a listing or a stat that proved nothing: no sweep runs for the process, §4.5 "The start step"), while `updates/` is a real folder at the call; a start that found `updates/applying/` (§4.5 "The start step" (2): no sweep runs, and `staged` stays null for the process); a sweep whose reads have not ended, whose reads proved nothing somewhere, or that failed; and a run or a discard of this process that set `staged` to null, whatever it answered: after a discard the row reads `not checked` until the next start, or until a run stages a version, which the row then shows (fix round 3, re-check 2 N7 (c)). Both fields are additions to PR-6a modules, named in T6.10a's brief; `status`'s `staged` does not change (PR-6a's rows on the plan compare picked fields, `updates-staging.test.ts` and `updates-artifact-names.test.ts`, so the new field breaks none). Rows: a start that finds `applying/` beside a whole `updates/staging/<v>/` gives `not checked`; a sweep that throws gives `not checked`; a whole staged 1.1.0 whose `staged.json` open fails `EIO` at the start gives `not checked`; a listing of `updates/staging/` that fails gives `not checked`; a missing `updates/staging/` that a listing of `updates/` that succeeded found missing gives `none`; a listing of `updates/` that fails `ENOENT` in the sweep, with `updates/` a real folder at the call, gives `not checked` (N7 (b)); a staged 1.1.0 and an import of 1.2.0 whose commit ends refused give `not checked`; a staged 1.1.0, an import of 1.2.0 that answers `staged` (the row then reads `1.2.0`), then a discard of 1.2.0 that answers `discarded` give `not checked`; a start whose sweep proved nothing staged (`updates/staging/` a real, empty folder), with no run or discard since, gives `none` (T6.0c fix round 1, lens M1; fix round 2, re-check M1, N1, N2; fix round 3, re-check 2 N7) | §3.5 `updates:status`; §4.5 "The start step" | R1 |
| `Update in progress` (V6) | `yes …` when `updates/applying/` is there by one `lstat` that does not answer `ENOENT` (as `status`'s `inProgress`), else `no`. When `applying/` is a real folder (§4.5's test): `version` comes from `handoff.txt`, a regular file by `lstat` at its name, never through a link (V7's descriptor check), its first 65,536 bytes, read as the apply reads it (§5.5 "Reading `handoff.txt`"), not by G0's damaged-line rule: the first line whose first field is `version` decides, whatever bytes it holds and however long it is; its value is printed only when the line holds exactly two fields and the value is usable by the scripts' test (§5.3: 1 to 64 characters of `[0-9A-Za-z.+-]`, a digit first, no `..`, no `.` at the end), else `version=unknown`, and a later `version` line is never read. A missing file, a link or anything else at the name, a read that fails, and a file with no `version` line also give `version=unknown`. `version=unknown` says only that `handoff.txt` names no usable version: with no `journal.txt` that is the scripts' "nothing to resume" (§5.5), and with a journal the apply's version is `journal.txt`'s (§5.5 "The apply's own version"), which this field does not read (B.10: from `handoff.txt`). Rows from PR-7a's golden `journal-states/handoff.json`: the cases `handoff-first-version-line-empty`, `handoff-first-version-line-not-usable`, `handoff-first-version-line-third-field`, `handoff-first-version-line-damaged` and `handoff-version-third-field` give `version=unknown`; `handoff-first-version-line-wins` and `handoff-tabs-and-outer-blanks` give `version=1.1.0`. Limits that stay: the app reads the first 65,536 bytes and the scripts the whole file, and on a line with a NUL byte the twins differ (§5.5) (T6.0c fix round 1, lens M2). `launches` and `hand-offs` count `launch-1` to `launch-3` and `finish-1` to `finish-3` by `lstat` (any entry at the name counts); `started` is `yes` when `started` is there by the same test, else `no`. When one of a part's stats fails other than with `ENOENT`, that part is `unknown` (a count is no fail-safe reading; the fail-safe reading stays for the `yes` itself, as for `inProgress`). Row: a real `applying/` whose `launch-2` stat answers `EIO` gives `launches=unknown`, the other two parts as read (fix round 1, lens M3). When `applying/` is there but no real folder: `yes version=unknown launches=unknown hand-offs=unknown started=unknown`, and nothing under it is read. As built (T6.10a, `616af85a`): the real-folder test of `applying/` (and of `applied/` for `Start files`) is `staging.ts`'s `testRealFolder(ctx, path)`, which calls §4.5's own test with a fresh memo | §5.2; §5.3 `handoff.txt`; §5.5; resume check V6 | R1 |
| `Unconfirmed` | `updates/unconfirmed.txt` by §5.3's rule, after G0: a regular file by `lstat` at its name, never through a link (V7's descriptor check), its first 65,536 bytes; G0's two rules skip a line first: a line holding a byte outside 0x20–0x7E and TAB, and a line over 1,024 bytes after the trimming (fix round 1, lens m4; PR-7b's confirmation reader, T7.5a, reads the file by the same words: its re-check list, (g)); the first remaining line that is not empty decides: two or more fields, the first a SemVer 2.0.0 version of at most 64 bytes and the second a token of at most 64 bytes (§5.1) → that version; any other line, a file with no such line, or anything but a regular file at the name → `damaged`; no file, or a read that fails (G0: absent for that read) → `none`. This is the app's reading: the start files' counter reads the file's first non-empty line without G0's damaged-line rule (§5.6 "The `unconfirmed.txt` read"), so a damaged first line followed by a valid one reads as that version here and not there | §5.3; G0; §5.6 | R1 |
| `Last update results` | read by `readLastValidLines(path, fs, platform, count)`, a new export of `last-result.ts` beside `readLastValidLine`, which T6.10a adds: it shares that module's one line rule (`parseLine`), its one window read (the last 65,536 bytes, the first partial line dropped) and its file checks (a regular file at one name, never through a link), and `readLastValidLine`'s answers do not change. It gives the last `count` valid lines in file order, oldest first, each as G0's trimming left it; the copy asks for 3 and writes each by the byte rule, or `none` when there is none. One row holds that the two readers never disagree about "valid": over `updates/import/last-result.json`'s cases and PR-7a's script lines (`journal-states/`, `start-file-cases/`), the last line of `readLastValidLines(…, 3)` is the line `readLastValidLine` gives, and the one is empty exactly when the other is null. As built (T6.10a, `616af85a`): `readLastValidLines` answers pairs, oldest first, `{ text, line }`: `text` as G0's trimming left it, `line` the three fields `readLastValidLine` gives; the builder writes `text` by the three steps | §5.3 `last-result.txt`; resume check §3.3 item 3 | R1 |
| `Update log (last 40 lines)` and CF-40 | `updates/update.log` read as an append-only file (G0: the last 65,536 bytes, the first partial line dropped), a regular file at one name, never through a link; empty lines skipped (every writer puts one before its line, §5.1); the last 40 lines in file order, each by B.10's rule. Every writer's line counts the same: `r1-app`, `r1-launcher`, `apply-<version>` and `apply`, a later app's, a cmd line that ends `d="…"` with the code page's bytes (each such byte `?`), a bash line with an empty `t=`. **CF-40**: the builder also finds, in the same window, the newest line whose first field is `r1-app` and whose third is `startup` (G0's split); a line the F-11 reading calls `torn` (a byte outside 0x20–0x7E and TAB before any ` d="`, golden `a9`: a `startup` line cut by an unplug, then zero bytes) or `long` (over 1,024 bytes) is never that line: the newest whole one is taken (fix round 1, lens m5). When it is not among the 40, it is written first, above them, in the same form. For the reader of the block: in a field of 41 lines the first is that pulled-up `startup` line, and lines the copy does not show lie between it and the second. A later app's `startup` line, older or newer than release 1's, is never taken for it and is copied only as one of the 40 (§5.3 "Not written"). Rows: release 1's `startup` line then 40 `unlock` lines give 41 lines, the `startup` line first; a later app's `startup` line on either side of release 1's, both pushed out by 40 lines, gives release 1's; no `r1-app` `startup` line in the window gives the 40 alone; one line of each writer, a `d="…"` line and an empty `t=` (resume check §3.3). As built (T6.10a, `616af85a`): an `update.log` that cannot be read, or anything but a regular file at its name, reads `none` (G0: absent for that read), as `last-result.txt` does for `Last update results` (_Was:_ unstated). T6.10a fix round 1 (review M1 (a), `e2cafe03`): a line in which a byte 0x00 stands directly between two bytes of 0x20–0x7E, after G0's trimming, is copied as a line over 1,024 bytes is: the fixed placeholder `[line of <n> bytes not shown]`, `<n>` its length after G0's trimming, with none of its bytes, never passed through the redaction (V8), counted as one of the 40, and never CF-40's `startup` line, as no placeholder is (the builder sets `r1Startup: false` for it; T6.10a fix round 2, re-check, separate list; _Was:_ "(it is torn)"). Such a line is UTF-16 (what Windows PowerShell 5.1's `>>` appends): a zero byte stands beside each of its ASCII characters, so no redaction pattern reads a name or a path in it, and the three steps alone would copy it whole with a `?` beside each character, an account name included. The test is made before any pass, beside the length test. Zero bytes that stand between no two such bytes leave the line to the three steps, each zero byte `?`: golden `a9`'s, all at the line's end (its `copied` text does not change), and a zero byte between a byte outside ASCII and a printable one (`J`, 0xF6, 0x00, `rg` reads `J??rg`). `last-result.txt` needs nothing: G0 skips a line holding a byte outside 0x20–0x7E and TAB. Rows: the UTF-16LE line `r1-app win32 note C:\Users\<account>\x` (70 bytes) reads `[line of 70 bytes not shown]`, one of the 40 below a pulled-up `startup` line, unchanged under the account name `bytes`; a line of golden `a9`'s form and a zero byte beside a byte outside ASCII on either side pass the three steps (_Was:_ unstated: such a line passed the three steps) | §5.3; §8.2; CF-38, CF-40 | R1 |
| `Free space` | an awaited `statfs` of the drive root: `bavail` × `bsize` (a `bsize` of 0 counts as 1 MiB, as staging counts it, §4.5), at most 2^53 − 1, as a decimal integer, then ` bytes`; `unknown` when `statfs` fails | B.10; §4.5 | R1 |
| `Drive writable` (V4) | **(a), the orchestrator's ruling** (2026-12-08, T6.0c V4): staging's own probe, `probeDrive` (table A.1, §5.4), exported from `staging.ts` unchanged and called on `updates/` as found above: `yes` when it answers no refusal; for a refusal `no code=<its code>`, one of `UPD-DRIVE-READ-ONLY`, `UPD-DRIVE-FULL` and `UPD-CANT-WRITE-DRIVE`, so the three are told apart (the last is a leftover at the probe's own name, on a drive that may take writes; fix round 1, lens m1). It runs only on a prepared drive whose `updates/` is a real folder, and only while no run, no discard and no start-step sweep goes. The folder row above decides first (`not checked (no updates folder)` when `updates/` is missing, `not read` when it is no real folder), and V5 on a root that is no prepared drive; what is left, a run, a discard or the start-step sweep going, gives `not checked` (fix round 2, re-check N2), and so does `updates/` that the service's test right before the probe finds no real folder (V7; T6.9b lens 5 L-2; _Was:_ a run, a discard or the sweep only). It never makes `updates/`. While it runs it counts as a run (§3.5's `busy` row), so the import's own probe never meets it. "Read-only" then means: nothing written to `workspace/`, `config/` or anywhere outside `updates/`, no folder made, and nothing left behind: the one write is the probe file, which the probe removes (a removal that fails after its retries leaves the file, and the next probe removes it by its name, table A.1). The probe's name is the one place the call writes or removes; the call appends no `update.log` line and calls no audit hook (fix round 1, lens m13 (c)). On Windows its retries can hold this one field up to about 36 s: its three retried steps (the removal of a leftover at its name, its open and its final removal) take up to about 12 s each (T6.9b lens 2 n-2; _Was:_ "up to about 24 s"). **(b), rejected:** a check that writes nothing, `fs.promises.access` of `updates/` for writing. On Windows it answers `yes` for every folder (Node's check there reads only a file's read-only attribute, never a folder's), so a write-protected stick, a removable-storage policy, an access rule or a security program that refuses writes all read `yes`. On macOS and Linux it sees a read-only mount and the folder's permissions, but not a full drive, a write the device or its driver refuses only when it is made, or a security program that blocks writes. (b) would change B.10's "(§5.4's probe)". Never a second probe | B.10; table A.1; §5.4; resume check V4 | R1 |
| `Start files` | `updates/applied/` is tested as a real folder first (§4.5's test, as for `applying/`; else `not checked`). `updates/applied/<running version>.dsse.json` is read only when it is a regular file at its name by `lstat` (never through a link; V7's descriptor check) of at most the envelope's 4 MiB cap (§2.3); it is verified by `verifyEnvelope` with the embedded keys, and `readPayloadFiles` takes only that verification's own result, in the same turn (CF-51). `readPayloadFiles` reads without the version rule or any other check, so the payload's `version` must equal the running version byte for byte, else the whole line is `not checked`. Each start file is then looked up at the drive root by its `install_as` name; of two entries with one `install_as`, the first in `files[]`'s order decides. `missing` when nothing is at the name; a regular file's size is compared first, and it is hashed only when its size equals the entry's: `same` when its SHA-256 matches too; `different` otherwise (a size that differs, a link or a folder at the name included, never followed) (T6.0c fix round 1, lens m2). In a build that embeds no key the field is `not checked`. As built (T6.10a, `616af85a`): a start file whose read fails makes the whole line `not checked` (_Was:_ unstated) | B.10; CF-47, CF-51; §2.3; §4.5 | R1 |
| The redaction (V8) | **(ii), the orchestrator's ruling 8** (2026-12-08, reopened by T6.0c fix round 1, lens M4): the builder (never the service's other methods, never the renderer; lens m13 (b)) passes each line that comes from the drive through the one log redaction, `redactLogText(line, logRedactionRoots())` (`main/services/log-redact.ts`: the roots `index.ts` registered at its top, with the drive root `initBackend` added), before it is placed: each `update.log` line of its field (the CF-40 line included) and each `last-result.txt` line, read one byte per character (latin1, as `last-result.ts:96` reads its lines), in three passes: the redaction, then the byte rule, then the redaction once more (T6.0c fix round 3, re-check 2 N6, the orchestrator's ruling; fix round 2, re-check choice 1, had the first two). The first pass sees each byte of a name or a path that holds one outside ASCII, never the byte rule's `?`, which none of its patterns takes as part of a name or as a path's start. The byte rule then makes each byte the first pass leaves outside 0x20–0x7E one `?`. The last pass sees that `?` where the first saw the byte itself: the account's token rule takes no letter or digit on either side (`log-redact.ts:320`), and a root ends only where its last segment ends (`:73`), which a byte outside ASCII continues (0xA0 apart). So an ASCII account name right before or after a byte that reads as a letter or a digit (latin1 0xC0 to 0xFF among them, 0xD7 and 0xF7 apart: every UTF-8 lead byte but 0xD7), and a root right before a byte outside ASCII, which the first pass leaves, are hidden by the last, since `?` is no letter, no digit and ends a segment. So the three hide what either order of two hides. The redaction is idempotent (`log-redact.ts:33-34`) and the last pass reads and writes ASCII, so W-16's "comes back unchanged" holds for the drive's lines of every block. A conforming line comes back as it is: the golden `copied` texts are expected not to change (on a line the first pass leaves alone, the last pass gives what fix round 1's order gave; the first re-check measured golden `a9` and a `d="…"` line in both orders, the second re-check a `d="…"` line with a code-page byte and a torn line with zero bytes in all three forms, not the golden file); T6.10a measures the golden `copied` texts under the three passes, test-first, before it builds on them (fix round 3, re-check 2 N6). The fixed placeholder of a line over 1,024 bytes, and of a UTF-16 line (a byte 0x00 directly between two bytes of 0x20–0x7E, the `Update log` row; T6.10a fix round 1, review M1 (a); _Was:_ of a line over 1,024 bytes only), carries none of the line's bytes and is not passed. Nothing else of the block passes through it: the first line, the labels and every other value (the closed values of this table, `none`, `yes`, `no code=<UPD-…>`, `max <version>` and `not checked` among them, the system token, and the versions the app itself reads and tests). This is no second redactor: the function and its roots are the same, only its input is narrower. Rows: (a) a block built from conforming inputs (PR-7a's script lines, the app's golden `update.log` lines and `accept[].copied` of `readers/f11-update-log/vectors.json`, `last-result.json`'s lines, `handoff.txt` by §5.5's reading) comes back byte for byte under roots that name a drive root, an app-data folder, a home, a temp folder and the app's folders, with the first line, the labels and the closed values unchanged under every account name (`max`, `support`, `update`, `darwin`, `free`, `none` and `yes` among those the row runs) and the drive's lines unchanged under an account name that is no word of them; W-16's row runs `redactLogText` over the whole finished block, under roots whose account name is no word of the block, and asserts it comes back unchanged; (b) hostile inputs, under an account name that is no word of the block's first line, labels or closed values: `update.log` lines of every writer and `last-result.txt` lines whose extra fields hold a Windows profile path, a macOS and a Linux home path, a network share path, a path under the drive root and the account name as a bare word; an `update.log` line with a profile path whose account segment holds a byte outside ASCII (fix round 2, re-check choice 1); an `update.log` line with the account name as a bare word right before a UTF-8 byte (`note <account>`, then U+2019's three bytes, then `s kit`, which reads `note <user>???s kit`; fix round 3, re-check 2 N6); a `d="…"` field with bytes 0x80–0xFF; a line over 1,024 bytes (the placeholder); a `handoff.txt` `version` that holds a path (`version=unknown`). The copy then holds, of these planted inputs, none of this computer's account names, none of the registered roots' spellings, no account segment of a profile path, no server or share name of a network path and no volume name (T6.10a fix round 2, re-check point 2; _Was:_ "The copy then holds none of"); the row lists what stays (the tail of each planted path) as its expected text, byte for byte; every line stays within 0x20–0x7E. The cost that stays, for the drive's lines only: an account name that equals a word of such a line, in any letter case (`darwin` in every `r1-app darwin …` line), turns that word into `<user>` there; a path right after a byte outside ASCII is not hidden; a name that itself holds a character outside ASCII (an account name, a registered folder's spelling) is matched only in code page 1252's bytes, never in UTF-8 or another code page (drive root `E:\Büro Kit`: a UTF-8 line keeps `E:\B??ro Kit\…`, a code-page-850 line `E:\B?ro Kit\…`; the account `Jörg` as a bare word in UTF-8 stays `J??rg`), though a generic shape still hides a profile's account segment, a share and a volume name; and a name is hidden only up to a byte 0xA0, which the patterns read as a no-break space (`á` in code page 850, the second byte of UTF-8 `à`: `C:\Users\Tam`, 0xA0, `s\Documents` reads `C:\Users\<user>?s\Documents`). These stay in every order of the passes (§11.3; fix round 2, re-check choice 1; fix round 3, re-check 2 N6). Also stay, measured under the three passes by T6.10a fix round 1's row and fix round 2's (review M1 (b); the re-check of fix round 1, point 2 and its separate list; the builder's rows' roots, a Windows set whose account is `<account>`; each line copied as it is unless shown): a network path's server and share right after any character other than white space, a quote, a backtick, `(`, `[`, `{`, `=`, `,`, `;`, `\|` or a JSON escape (`\n`, `\r`, `\t`), unless the path starts the line (`log-redact.ts`'s `UNC_START`): `src:\\fileserver\projects\kit\x.txt`, `copy>\\fileserver\projects\kit\x.txt`, and the same path after `from:`, `from>`, `fromm`, `from7`, `from-` and `from.` (`from7\\fileserver\projects\kit\x.txt`), while after `from ` and `from=` it reads `\\<server>\<share>\kit\x.txt`; after `//` with no quote before it (`//fileserver/projects/kit/x.txt`), in a URL of a scheme other than `file:` (`smb://fileserver/projects/kit/x.txt`, `nfs://fileserver/export/projects/x.txt`, `afp://fileserver/projects/x.txt`), as an NFS source `server:/export` (`fileserver:/export/projects on /mnt/projects` reads `fileserver:/export/projects on /mnt/<volume>`) and in a GVFS path (`/run/user/1000/gvfs/smb-share:server=fileserver,share=projects/x`), and a server named alone (`host \\fileserver`); a share's words after its first, quoted or not (`src \\fileserver\Projekte 2026\kit\x.txt` reads `src \\<server>\<share> 2026\kit\x.txt`, in quotes too), while a `file:` URL with `%20` is hidden whole (`file://fileserver/Projekte%202026/x.txt` reads `file://<server>/<share>/x.txt`); the account name inside a longer token, in any letter case (`host=<account>-PC and DESKTOP-<account>`, `<account>.local <account>.old first.<account>`, `share <account>_backup and old_<account>`, `<account>1 2<account> <account>s`), and right after `<` or right before `>` (in `<`, the name, `>`; after `y>` it reads `<user>`); this computer's own name where a line holds it outside a network path (`host=DESKTOP-AB12CD`, `on Zorbaqs-MacBook-Pro.local`: no host name is among the roots, and none is added, the orchestrator's ruling G6 of T6.9b, so this row's "the function and its roots are the same" stays), and an account name shorter than three characters, or one of `log-redact.ts`'s common words (`ACCOUNT_STOPLIST`: `admin`, `owner`, `user`, `test` and others), as a bare word (under the account `Li`, `run by Li on the kit`; under `Admin`, `run by Admin on the kit` and `USERNAME=Admin`; under `Owner`, `owner=Owner`), while a profile path's account segment is still hidden (`D:\Users\jo\x` reads `D:\Users\<user>\x`) (as measured by T6.9b lens 2 m-3 and lens 5 L-1 through the builder's three passes; both cases are on the owner's `log-redact.ts` follow-up list; _Was:_ unstated); when a word of a volume name or of a profile's account segment of several words is this computer's account name, that word reads `<user>` and the words after it stay, quoted or not (`/Volumes/<account> Backup/x` reads `/Volumes/<user> Backup/x`, in quotes too; `/Volumes/My <account> Backup/x` reads `/Volumes/<volume> <user> Backup/x`; `C:\Users\<account> Smith\x` reads `C:\Users\<user> Smith\x`, in quotes too); an unquoted volume name that ends the line, or is followed by a blank and more words, keeps its words after the first (`/Volumes/My Backup` reads `/Volumes/<volume> Backup`, `/Volumes/My Backup is missing` reads `/Volumes/<volume> Backup is missing`), while a separator after it hides it whole (`/Volumes/My Backup/x` reads `/Volumes/<volume>/x`), as quotes around it do (`"/Volumes/My Backup"` reads `"/Volumes/<volume>"`); and a volume name of more than five words keeps its words after the first (`log-redact.ts`'s `MORE_WORDS` takes at most four further words: `/Volumes/My Backup Two Three Four Five Six/x` reads `/Volumes/<volume> Backup Two Three Four Five Six/x`) (_Was:_ unstated; T6.10a fix round 2: re-check point 2, _Was:_ "and the words of an unquoted volume name after its first (`/Volumes/<account> Backup/x` reads `/Volumes/<user> Backup/x`)"; re-check, separate list, _Was:_ "right after `:` or `>` (`src:\\fileserver\projects\kit\x.txt`, `copy>\\fileserver\projects\kit\x.txt`)", and no share's words). The UTF-16 rule (the `Update log` row) does not take these forms: a UTF-32 line (`a???b???c???`), a UTF-16 line in which no zero byte stands between two bytes of 0x20–0x7E (a Cyrillic-only line shows its low bytes, `??2?0?=?`; a name whose letters each stand beside a byte outside ASCII shows them, `??Z???o???r???…`), and a UTF-16 line of one character (`?Z???`) pass the three steps, each zero byte `?` (T6.10a fix round 2, re-check, separate list; _Was:_ unstated) | W-16; `log-redact.ts`; resume check V8 | R1 |

### 5.10 Other values the protocol tables name (table B.11)

| Value | Exact value | Source | Frozen since |
|---|---|---|---|
| The build-date file | `apps/desktop/src/main/services/updates/build-date.json`, beside `keys.json`; generated by the build, never committed (git-ignored); one JSON object `{"commit_date":"<YYYY-MM-DDTHH:MM:SSZ>"}`, the release commit's committer date in UTC; embedded into the main bundle at build time, and the release guard checks the packed value against the tag (§2.7). Read only by the build that carries it; a later version may change its own. Missing, `null`, or a `commit_date` outside §2.4's `issued` grammar: the age reminder and the support notices stay silent. A file that is no JSON (cut short, empty) instead fails the build in Vite's JSON step, loudly and never with a wrong date, and the next build with the step rewrites it, since its bytes differ (T6.4a review B m-5; _Was:_ "Missing or malformed: the age reminder and the support notices stay silent"). Its bytes (T6.0, the approved shape kept): `{"commit_date":"<YYYY-MM-DDTHH:MM:SSZ>"}` and one LF, ASCII, no space; or `{"commit_date":null}` and one LF for a build that has no release date (next row). Git-ignored by an anchored line, `/apps/desktop/src/main/services/updates/build-date.json` | W-17, W-3; D-6 (Δ-80 row 6) | R1 (its own reading) |
| The build-date step | a Vite plugin, `buildDatePlugin()` in a new `apps/desktop/build-date-plugin.ts` (beside `path-casing.ts`, and in `tsconfig.node.json`'s `include`), in `electron.vite.config.ts`'s main target. It runs in its `buildStart` hook, so for `npm run dev`, `npm run build`, `npm run package` and `package:win` (each of them runs `electron-vite`) and for any direct `electron-vite build`, before the main bundle reads the file; it writes the file only when the bytes differ (a watch build does not set itself off again). The date: `git -C <apps/desktop> show -s --format=%ct HEAD` (the committer time in Unix seconds) written as UTC to the second (`new Date(seconds * 1000).toISOString()` without its milliseconds, then `Z`); git is run by its arguments, without a shell, with a time limit of 30 s per call (four calls: `rev-parse --show-prefix`, `cat-file -e` of the HEAD path below, `status` and `show`, so 120 s at most; a call past its limit gives `null`: T6.4a review B saw a held call end so after 30.1 s, and no row holds it, since one would take 30 s), without the variables a calling git (a hook) may leave that name another repository, work tree, index, object store or command-line configuration (git's own `local_repo_env` with `GIT_CEILING_DIRECTORIES`, `GIT_DISCOVERY_ACROSS_FILESYSTEM` and `GIT_NAMESPACE`: `scripts/release/walk-build.mjs`'s list, T6.11; in any letter case on Windows; the build's own `GIT_CONFIG_GLOBAL`, `GIT_CONFIG_SYSTEM` and `GIT_CONFIG_NOSYSTEM` stay, T6.9 security L-3; _Was:_ "without the `GIT_*` variables that name another repository or another configuration"), and with git's `--no-replace-objects` on every call, so a replace ref never changes the date (T6.4a deviation 1; review B m-2), and with `GIT_NO_LAZY_FETCH=1`, so a partial clone whose HEAD objects are missing never makes git fetch from its remote during the step: the step needs no network (git before 2.45 ignores the variable, a limit; T6.4a re-check minor 1). `null` when git is missing or fails, when the folder is no checkout, when `git -C <apps/desktop> rev-parse --show-prefix` does not print `apps/desktop/` (a source archive unpacked inside another repository's checkout would otherwise take that repository's date), when HEAD's tree does not hold `apps/desktop/build-date-plugin.ts` (the same archive unpacked at that repository's own `apps/desktop`; T6.4a review B M-2), when the output is not a decimal number or names a time past the year 9999 (the file's text cannot hold it; T6.4a deviation 2), or when the tree has tracked changes (changes git is told to hide by `assume-unchanged` or `skip-worktree`, untracked and ignored inputs such as `node_modules` or a stale sub-folder of `out/`, and a file edited after the step ran are not seen, so such a build still gets a date; a release runner's fresh checkout has none of them; T6.4a review B m-1) (`git status --porcelain --untracked-files=no`, run with `core.fsmonitor` off and without optional locks, prints anything: a developer's build, or a scratch copy whose `keys.json` the walk changed, §10.4): such a build has no release date, so its reminder and notices stay silent. `show` runs with `--no-show-signature`, so a machine's `log.showSignature` setting never turns a sound date into null (review B m-3). The prefix and HEAD checks come before `status`, so a folder of another repository is refused before git starts any program its configuration names for `status` (review B m-6); in this repository's own checkout `status` may still start a filter driver that the build machine's own git configuration names (a release runner names none; review B m-6, recorded). A null date is named in one build log line with its condition, without a path or git's text (review B m-4). A file that cannot be written fails the build, so a stale date is never embedded. The write is one plain `writeFileSync`, not atomic: a build cut during it can leave a cut file, which fails the next test run that loads the reader, loudly (the file row), and which the next build with the step rewrites (review B m-5, recorded). The plugin's own throw for a build that starts before its configuration is resolved has no row (review B). `npm run typecheck` and `npm test` need no file (next row) and get no step; no npm `pre` script is added. A release run whose tree a step changed before the build gets `null` and the guard's `date-not-found` (it stops on the safe side); so each of `release.yml`'s three build legs prints `git status --porcelain --untracked-files=no` in a plain step of its own directly before its first build, which shows nothing on a clean tree (`packaging.test.ts` pins the step, its place after the checkout and before every build, and that it has nothing but a name and the command; T6.4a, L1-m-7, review B m-7; _Was:_ "T6.4a's brief adds a CI row that prints `git status --porcelain --untracked-files=no` on each release runner before the build"). _Was (T6.0 fix 1, L1-m-6, L1-m-7):_ without the `rev-parse --show-prefix` condition and the CI row | D-6; W-17 | — (the build tooling's) |
| The build date's reader | `apps/desktop/src/main/services/updates/build-date.ts`, beside `keys.ts`, takes the file through Vite's `import.meta.glob('./build-date.json', { eager: true, import: 'default' })` (typed by a declaration of its own: the main tsconfig carries no Vite client types), which embeds the file's value at build time and gives an empty map when the file is missing: no static import of a file that may not exist, in the typecheck, in vitest or in a build. Its value, `embeddedBuildDate`, is the object's own `commit_date` when that is a string in §2.4's `issued` grammar (`parseIssued` gives a time), else null (missing, `null`, or a value outside the grammar: silent; a file that is no JSON: the file row). It is used by `updates:status`'s `buildDate` (§3.5), which keeps the value in the main bundle. In a test run the file is absent or a developer's leftover, so no row reads it: the computation takes the date as an argument (§8.4). One row instead builds the reader through Vite in a scratch folder and runs the result (a dated file gives that date; a `null` file and no file give null): it holds the glob's key and its form, which the guard cannot see (T6.4a review B M-1; a JSON module's default export and its named `commit_date` export give the same value, so the row does not tell `import: 'default'` from no `import` option, T6.4a re-check note (d)) | D-6; W-17 | R1 (its own reading) |
| The guard's build-date check | `checkBundleBuildDate` in `updates/bundle-check.ts`, beside `checkBundleKeys` (no rewrite), run by the same packed row of `tests/unit/updates-bundle-check.test.ts` and so by the same three `release.yml` steps (no new step and no new `npx` form; #1067, #1068), over every file under `out/main` in the packed `app.asar` (never all of `out/`, CF-48 (1)), through `bundle-check.ts`'s occurrence reader, now exported with the bytes before and after each hit (CF-48 (3)). The expected text is the checkout's release commit date, computed apart from the generator: `git log -1 --format=%cI` (with git's `--no-replace-objects` and `--no-show-signature`, as the step; T6.4a review B m-2, m-3) read as a time and written as UTC to the second (`YYYY-MM-DDTHH:MM:SSZ`). Its checks, the first failure deciding: the expected text is in that grammar, else `expected-unreadable`; it is found exactly once in all those files together, else `date-not-found` (a build with no release date included) or `date-repeated`; that file's name ends `.js`, `.mjs` or `.cjs` in any letter case, else `date-not-in-code`; the byte before it and the byte after its 20 characters are the same quote (`"`, `'` or a backtick), else `date-not-quoted`. No marker: the value keeps the approved shape. Its bounded claim is the key check's (§2.7): the literal is in the bundle, not what the code makes of it. So a build whose reader gives null while the literal is in the bundle passes this check; the reader row's Vite row holds that case instead (T6.4a review B M-1) | D-6; CF-46, CF-48; W-3 | — (replaceable) |
| `drive-release.json`, the reader's types | UTF-8 JSON, one leading byte-order mark removed, one object, at most 1,048,576 bytes (larger is damaged, `too-large`, and never opened; exactly 1,048,576 bytes is read; §8.5's writer records a `files[]` list of the drive's apps, start files and engines, ~150 bytes per file, so 64 KiB would be reached near 430 files; L1-21); `app_version` a SemVer 2.0.0 string, ASCII, at most 64 bytes, compared byte for byte and never trimmed, else `invalid` (counts as absent); `format` a safe integer ≥ 1 (`1.0` reads as 1), logged only, else `invalid`; `highest_version_seen` a SemVer string of at most 64 bytes, reserved (§8.5); own fields only, the last of a duplicate key; every other field, `systems` and `files[]` included, never read by R1. The reader's four kinds and its other rules: §8.5 (as built in P3) | F-13 | R1 |
| `drive-release.json`, every writer | UTF-8 without a byte-order mark, LF, two-space indent; the writer's own fields first, then every kept field in `JSON.parse`'s order; never over 1,048,576 bytes; a later writer's own fields survive a round trip through an IEEE double parser (big integers and wide values in strings, no duplicate keys, no meaning in key order, number spelling or whitespace); an older helper may rewrite `format`, `app_version`, `systems` and `files` in release 1's shape, so a later shape takes new field names; a damaged record is replaced and its unknown fields lost; `app_version` as §8.5 says | F-13 | R1 (later writers keep it) |
| `config/kit-support.txt` | one month `YYYY-MM`; the builder writes the month and one LF (8 bytes); a reader accepts a regular file of at most 64 bytes with one leading byte-order mark or none, the month, then nothing, LF or CR LF (§8.4) | F-13 | R1 |

### 5.11 Cases the tables were checked against

- **A slow first start** (S-P1-13; 39 to 70 s in spikes 1 and 8, T1.11 C-7; spike 1b: a never-seen build
  under Norton took 71.7 s and 77.9 s to the real window, with a HilbertRaum window inside Norton's
  sandbox border for ~22 s that closes by itself; that is the restart copy's and O22's, not a table
  value) during which the buyer double-clicks one to three times. During vB's first start R1's start
  files are in `previous/` (the apply replaced them before it started vB, CE-1), and on Windows and
  Linux the apply's own start is not a start-file start, so R1's counter never sees it; on macOS the
  apply opens the `.command`, so when a deferred replacement left release 1's `.command` at the root
  that start counts once (§5.6, pending spike 3). Later start files skip a start while one is in
  flight (W-7 (d)); a fallback armed anyway re-reads the confirmation after its wait and aborts
  (T-aborted, W-21 duty 5, CE-D1); the confirmation comes at window up. R1's own counter meets such a
  start only when R1's start files sit at the root while `unconfirmed.txt` names the version at the root,
  that is after a forward apply that could not replace them; there its Windows in-flight probe decides,
  and it reads "in flight" for the whole start, sandboxing included (spike 1b, §5.6); on macOS and Linux
  release 1 has no probe (CC-20), a recorded residual of that rare state.
- **Both stub builds** (today's per-build `%TEMP%` folder and #1043's per-start one): no table value
  depends on which one ships. The probe and the Windows wait hold on both (spike 1b: builds A and B);
  `budget 30` covers both (spike 1).
- **The other twin and the other system:** `journal.txt` holds no system-specific value; every move is
  by version; `os` and `boot` (±300 s) only gate the wait; `LC_ALL=C` and `TZ=UTC` on each `ps` command,
  never exported (§5.5 "Lock, bash"); cmd
  ignores the bash lock and bash the cmd one; both read CR LF and LF.
- **A version from 2035** meeting release 1's files: every file R1 writes (`handoff.txt`, `finish-<n>`,
  `launch-<n>`, `launch-count.txt`, its `last-result.txt` lines, `last-result.seen`,
  `confirmed/<v>_<os>`) has a grammar here; every R1 reader ignores unknown keys, fields and lines and
  maps an unknown code to the generic notice (G0, §5.8); R1's rewrite of `handoff.txt` keeps the keys it
  does not know.
- **The staged name** (S-P1-14): table A (§4).

### 5.12 Owner decisions and open values of table B

Decided by the owner on 2026-11-24 (ledger Δ-31), each as recommended:
1. **The running app is not a root artifact** (T1.11 S10-1): "Restart and update" and "Continue the
   update" are refused before the lock with `UPD-NOT-DRIVE-APP`; the import and the staging stay allowed
   (§5.4). The alternative, handing off anyway, would end in a state nobody tested, on a frozen path.
2. **The counter messages wait for a key** on Windows (`pause`); the fall-through does not; bash never
   waits (§5.6). On Windows these lines are the whole UI of that state (UX-18).
3. **English only** in the start files; `READ ME FIRST.txt`'s UPDATES block (T7.D) carries the steps in
   English and German (§5.6, C10).

Decided by the owner on 2026-11-24 after the two reviews, each as recommended:
4. **The confirmation file is `confirmed/<v>_<os>`**, glob `<v>_*` (L1-4, L2-12): `_` is in no SemVer
   string, so a pre-release can never read as its release; the plan's `<v>-<os>` would have needed the
   three exact names in every test and could never see a later system's confirmation.
5. **`helper-blocked` records the computer and its boot** (`os=`, `boot=`; L2-14): another computer or a
   restart is offered the update again ("Restart and update" when the failed hand-off removed
   `applying/`, "Continue the update" when `applying/` stays after a missing acknowledgement, §5.4,
   §5.7), so the notice's own advice ("plug the drive into another computer") works.
6. **The `helper-blocked` notice stays until it is dismissed, at most 60 s**, then the app exits (L1-26).

Decided by the owner and the orchestrator on 2026-11-24 after spike 4a (ledger Δ-39):
7. **G-24's `linux` floor fails closed** (§2.4): a floor that doesn't parse, or a glibc version that
   can't be read when the update names a `linux` floor (the condition: owner 2026-11-26, Δ-76), refuses
   the import before staging with `UPD-CANT-CHECK-LINUX-FLOOR` (§5.8).
8. **Spike 4a's three fixes are adopted as measured**: the wait's zombie test and the bash final step
   (§5.5), and `start-hilbertraum.sh`'s rule 1 with `trap '' HUP` and `setsid` (§5.6); the `.command`'s
   rule 1 gets the `trap '' HUP` line, provisional until P11a's spike 3.

Decided by the owner on 2026-11-24 after the record's independent review (ledger Δ-41):
9. **After a failed spawn that removed `applying/`, the same computer may try again at once** (review
   V-2): its next start offers "Restart and update" labelled "Try again on this computer", so a buyer
   who allow-lists the helper in the antivirus retries without a restart. One limit holds on both
   paths: at most three hand-offs per computer and boot (the owner's "three tries per computer and
   start-up"; the first "Restart and update" plus two "Try again on this computer"), counted by the
   `finish-<n>` markers while `applying/` stays, which now spawn on all three, or, when a failed spawn
   removed them with the folder, by the `helper-blocked` lines at the end of `last-result.txt` (§5.4
   (b)–(d), §5.7; Δ-41). The protocol model's P7 re-run adds the state.

Decided by the owner on 2026-11-30 at P7's entry (ledger Δ-93, A1):
10. **"Restart and update" verifies the staged update again before it runs its apply script** (CF-56,
    with CF-57 and CF-62; T6.9 security L-1's fix 1): `staged.txt` present, the kept envelope verified
    under the embedded keys, `checkPayload` with this computer's inputs, every `staged.json` entry equal
    to the verified payload's, then the re-hash (§5.4 "Order", §4.6 "Who wrote it", §11.3). "Continue the
    update" is unchanged.

Decided by the owner on 2026-11-30 after T7.0's two Fable lenses (orchestrator's disposition,
`impl/p7/T7.0/review-disposition.md`):
11. **T7.0's nine questions, each as recommended** (O-1): the apply's own version at run time (V-1); the
    scripts draw their token once (V-5); rule 1's `/check` guard (V-6); the group write form with
    `%date:"=% %time:"=%` (V-6, §5.3); copy-then-rename with `step-saved` (V-9); `incomplete` for a
    staged app missing or damaged on the drive, its copy telling the buyer to import the update file
    again (V-11); no `started` without bash (V-12); `LC_ALL` and `TZ` per `ps` command (V-12); the
    deferral as a field of `launchers` (V-4). Told with them, each found sound by the lenses: counter
    (ii)(2) ending the fallback on a failed move with the `fallback` line kept (a later start may then show
    `UPD-FALLBACK-AGAIN` after one real attempt), T-aborted `reason=mode`, `io-error step=prune`, and
    `from-<os>` `unknown` for two root artifacts.
12. **After a fallback or "Go back" the newer version's start files stay** (O-2 (A), lens 1 M-2), with
    the later writers' duty of §5.5 "Start files". Plan edit (the orchestrator's): CE-D4 "launchers
    untouched", Δ-93 row 4's sentence.
13. **A1's verification made complete** (O-3, lens 2 M-1): the payload's `version` equals `<v>`;
    `staged.txt`'s lines are exactly `staged.json`'s entries in order; `staged.json` lists this system's
    apply script; the scripts are written into `applying/` from the bytes the re-hash read; and what stays
    outside is said (§5.4 "Order", "`applying/` write order", §11.3).

**Open for PR-7b** (set at PR-7b's re-check, in T7.1's value pass; the owner sees them before T7.1's
brief; not values of PR-7a):

| Value | What is open | Owner of the answer |
|---|---|---|
| A kept envelope that fails the hand-off's verification (A1) | what the user sees: an unknown signer, a payload `checkPayload` refuses, an entry that differs and a missing envelope or `staged.txt` are not damage the re-hash found, so `UPD-FILE-DAMAGED-ON-DRIVE` does not fit them all; a code of its own is a new table-B value with copy (§5.8); and whether that refusal removes `updates/staging/<v>/` as the re-hash's mismatch does | PR-7b's re-check (`impl/p7/recheck-7b.md`), T7.1's value pass, the owner |

**Set by T7.0, PR-7a's value table** (2026-11-30; the entry check's §3.3, V-1 to V-15, and the
record's three inner conflicts; then fix round 1 with the two Fable lenses' points as the orchestrator
ruled them; the rows marked † were the owner's questions, answered by items 11–13 above): V-1 the
apply's own version at run time † (§5.3,
§5.5 "The apply's own version", "Nothing to resume", B.5); V-2 the scripts' constants and their row
(§5.5 "Name tables"); V-3 `applied/<to>.json`'s bytes (§5.5 "J5's records", §6.10); V-4 every script
`update.log` event with its fields (§5.5, §5.6; the deferral now a field of `launchers`); V-5 the
scripts draw their token once † (§5.1); V-6 the counter's text, the `unconfirmed.txt` read, step (5),
rule 3's and `/check`'s lines, and rule 1's `/check` guard † (§5.6); V-7 rule 2's text (§5.6); V-8 the
final start in every terminal state (§5.5); V-9 the start-file replacement's sub-steps and `step-saved` †
(§5.5 "Start files", B.1, B.5); V-10 `unconfirmed.tmp`; V-11 a staged member's size and J5 with no kept
envelope (§5.5; `incomplete` then also covers a damaged staged app †); V-12 `apply.sh`'s preamble,
options, signals and `PATH`, with no `started` when there is no bash † and `LC_ALL`/`TZ` set per `ps`,
never exported † (§5.5); V-13 the marker a busy instance deletes (§5.5); V-14 `from-<os>` with two root
artifacts (§5.3); V-15 the delay and its budgets (§5.5). Fix round 1 added: the two-token character
test (§5.6, §5.5); both `.command` blocks in full, provisional until spike 3 (§5.6); an open journal and
`reason=journal` (§5.3, B.5); a resume's position never from a step file alone (B.5); move order (a) only
while the root holds an artifact not at `to` (§5.5); the counter's second move judged before its deletes,
and no fallback onto a name `previous/` already holds (§5.6); the bash start files' option line (§5.6);
`%date:"=% %time:"=%` (§5.3); "usable" versions start with a digit, hold no `..` and do not end in `.`
(§5.3); `apply.sh`'s `PATH` first, options before descriptors, `command <name>` (§5.5); A1's later
writers' duty (§4.5, §4.6).

Closed: F-7 (d)'s Windows probe and the Windows wait (T1.11 S1-2), by spike 1b (§5.5, §5.6), with
T1.11 P3-1's condition (the PC D row, §5.6 "In flight, Windows"); the method review's pass 3 (T1.11
P3-1 to P3-8) is applied in §5.4–§5.6 and §11.3; the cmd
self-delete (T1.11 S10-2), by spike 10b: the apply's final line removes first and starts last (§5.5),
rule 1's `start` has the `(goto) 2>nul & ` prefix (§5.6), and the start-file replacement retries for at
least 2 s and defers (§5.5); both texts confirmed at `LockBatchFilesWhenInUse` = 0 (spike 10b part 2),
the final line at value 1 being T7.2's test row; the bash hand-off, wait, final step and
`start-hilbertraum.sh`'s rule 1 on Linux, by spike 4a (§5.4–§5.6). Pending: the macOS half (the spawn,
the wait's `comm` and `stat`, the final step's `open`, the `.command`'s rule 1) on P11a's spike 3, and
the Linux legs of P11a's spike 4b (§10.6).

---

## 6. Drive content, engines, first start

_Status: planned (P8), except the parts marked as built on master, and the pre-spawn check's record
in §6.7 and §6.11, as built in P3 (T3.12's two reviews and fix rounds, T3.12a's measurement). Release 1
carries P8, so the precedence of §6.2, the ownership rule of §6.3, the engine-folder rules of §6.6 and
the notice of §6.4 ship in the oldest sold version and freeze there._

### 6.1 What freezes here

- G-3's precedence: app-owned model definitions and skills from the app's own bundle (§6.2);
- the reconcile's ownership rule and the format of its owned-hash table (§6.3);
- the engine pin-folder lookup, and how release 1 treats a `runtime/<family>/<os>@<pin>/` folder a
  later version left behind after "Go back" (§6.6);
- the "new models are available" notice (§6.4);
- the AI engine installer's call of the OS `tar`: its child inherits the full environment today, and
  GNU tar honors `TAR_OPTIONS`; P8 scrubs the environment or records the residual.

### 6.2 Model definitions and skills come from the app (G-3)

- The app reads its **app-owned** model manifests from its own bundle (`extraResources`). The drive's
  `model-manifests/` becomes a mirror plus a user overlay: the start files set
  `HILBERTRAUM_MANIFESTS_DIR` to `<root>/model-manifests`, and the new version reads that folder as the
  overlay, never as the authority for an app-owned id. The model list is then never stale after an
  update, a failed refresh or a copied app.
- **The cost for DIY users:** a user who edited a built-in model entry on the drive loses that edit; to
  keep one, copy it under a new id. The model docs say so.
- **App skills** are bundled too. The new version **leaves the drive's `app-skills/` as the Kit shipped
  it**: release 1 reads it after any "Go back", and nothing but the sell gate reads it otherwise. A
  skill of a new `kind` therefore never reaches release 1 (F-25).
- The start files, the drive docs, `READ ME FIRST.txt` and the notices are bundled as well, as the
  reconcile's source: after a hand-copied app there is no other source.

### 6.3 The reconcile and the ownership rule (W-25)

The new version refreshes the drive's mirror, start files, docs and notices under one rule:
- **Ownership evidence** is a table, built when the update file is built, of the sha256 of every
  released version of each owned file, from every release tag back to v0.1.0. A file whose hash is in
  the table for its path is "ours, unmodified" and may be replaced or removed. Anything else is left
  alone and logged. A file a user put back to an older shipped version on purpose reads as ours and is
  replaced (documented). A drive whose `docs/` mixes versions is reconciled file by file.
- It works for every drive in the field, including drives with no `drive-release.json` and copied apps.
- **A retired app-owned manifest is never removed while its model files are on the drive.** A model is
  retired with `download.withdrawn`, never by deleting its manifest.
- Everything the reconcile writes into the mirror is read by release 1 after any "Go back" and on a
  system still running release 1, so it obeys F-23 (§6.11): a manifest release 1 cannot validate only
  behind `min_app_version`.
- **App-owned chat manifests are refreshed all or nothing**: one file with a graphics-card rank flips
  the whole role to card ranking.
- The drive's `model-manifests/runtime-sources.yaml`, `DRIVE-NOTICES.md` and the kiwix source bundle are
  refreshed **together with the engine install** (§6.5): the sell gate, `fetch-runtime` and the notices
  read the drive's copy, and the license record must match the binaries on the drive.
- **Start files the apply could not replace** (a deferred replacement, counted in the `launchers`
  line's `deferred=`, §5.5; T7.0 re-check N-7, _Was:_ "`launcher-replace-deferred`") are release 1's shipped files, so they read as ours, unmodified, and the new version's next
  start replaces them; until then the drive runs release 1's start-file rules.
- `app-skills/` is not mirrored (§6.2). The previous content set is kept for "Go back" (§6.10).
- Packaged builds only.

### 6.4 New models (G-30, W-74)

New models and changed model definitions reach a Kit with every content-changing app release: the new
version reads them from its bundle and refreshes the mirror. After the update it says once which
models the release added (name, size, and "needs internet to download" while offline); downloads go
through the existing per-model consent. A signed definitions-only or model-pack file is a later
follow-on; release 1 answers such a file with "for a newer HilbertRaum" (§2.4).

### 6.5 The AI engine after an update (G-31 (b), W-30, W-77)

- **The update file carries no AI engine by default.** Nothing engine-related is staged or moved: a
  forward apply has no engine step (U3), and a reverse apply only deletes half-extracted `.new` engine
  folders (§6.10).
- After the update, on the trigger below, the new version offers its engine:
  - **a download**: the existing consent (each archive's size, license and address), the internet
    switch, the audit events of the engine install;
  - **"Install AI engine from a file…"**, on the AI Model screen and in the "After the update" card:
    the user picks the archives they downloaded on another computer from the addresses the consent
    shows. The app copies each picked file onto the drive next to the pin folder, checks its size and
    sha256 against its **bundled** pins, refuses any other file, and installs it exactly as the
    download does. The user's original is never moved or deleted. No network is needed.
- Until its engine is installed, the new version keeps running on release 1's engine (G-35 (a)), so an
  offline Kit loses nothing it had. The card and the buyer notice say that the update also brings a new
  AI engine, which HilbertRaum downloads once when online or installs from a file, and that until then
  it keeps working with the current engine. The release notes say it too, for every release that
  brings a Kit a newer engine than the one it runs: the release that bumps a pin and each one after
  it while a supported Kit may still run an older pin, since a Kit may skip releases
  ([`model-policy.md`](model-policy.md), "Release rules for an engine or definitions change",
  T5.13).
- **The trigger**, per system: a start on a computer of that system when this system has confirmed the
  new version (`updates/confirmed/<version>_<system>` exists, §5.2) **or** no `updates/unconfirmed.txt` names
  the new version, and **never while `updates/applying/` exists**.
- **The escape hatch**: one release may still carry its engine archives in the update file, when an
  engine fix must reach offline Kits. Release 1 stages whatever the payload lists, so this needs no
  frozen change. Because the apply removes the staged update whole at its end (J6, §5.5), that
  release's own apply scripts (replaceable, §5.1) move the staged archives to
  `updates/engines/<version>/` as their first journal move; a reverse or fallback apply never touches
  that folder, and the new version installs offline from it.
- A copy placed by hand into the engine folder stays possible for DIY drives and IT departments
  (documented in [`troubleshooting.md`](troubleshooting.md)); the app cannot verify or version it.

### 6.6 Side by side, and the oldest pin (G-32 (a), G-35 (a))

In §6.6 and §6.7, `<os>` in a folder name is the engine's runtime folder name (`win`, `mac`, `linux`;
`drive-layout.md`, `sidecar.ts`), not §5's system token (`win32`, `darwin`, `linux`).

- The new version installs its engine into a folder of its own, `runtime/<family>/<os>@<pin>/`, with
  its `cpu/` safety net inside (P8 fixes the spelling). It extracts into `<os>@<pin>.new/`, checks it,
  writes the install marker **inside** it, flushes every file, then renames it in one move. The next
  start deletes a `.new` it finds and offers the install again.
- **Release 1's `runtime/<family>/<os>/` is never moved or written while "Go back" is offered.**
  Release 1 reads only that folder (its path is fixed in code; nothing walks `runtime/<family>/`), so
  the sibling folder is invisible to it, and "Go back" and every restore by the start files find
  release 1 on its own engine.
- The new version runs its own folder when it is complete with a marker at its pin, else release 1's.
  "Complete" means the marker parses and every file its own `binaries` map records is a file inside the
  folder (a marker without the map: every required file of that build). Every delete removes the
  marker first.
- **`engine_min` is the lowest engine version the release's code starts, never above the lowest pin a
  supported Kit may run** (G-35 (a); §2.4's `engine_min` row, T5.1 review, F2; _Was:_ "`engine_min` is the
  oldest pin a supported Kit may run"). A release that updates
  release-1 Kits starts every sidecar on the engine it finds until its own is installed, choosing the
  arguments by the marker's version. The release ritual's per-pin-bump gate runs the new version's
  arguments on release 1's pin (§9.3; the rule is in [`model-policy.md`](model-policy.md), "Release
  rules for an engine or definitions change", T5.13; it is a manual check, and the code that chooses
  the arguments by the marker is P8's; the check is owed by every release offered to release-1 Kits
  while an older pin may be installed, not only by the release that bumps). The lasting cost: the day upstream removes a flag release 1's
  pin needs, the release that drops it is a breaking release behind this gate, and the owner decides
  then.
- **The prune**: first `updates/previous/`, then release 1's `runtime/<family>/<os>/` per system, and
  only when `updates/unconfirmed.txt` is gone, every app at the root is the new version, and that
  system's new engine folder is complete with a marker at its pin. A later update's prune, under the
  same conditions, removes every pin folder but its own.
- **Space**: a second engine set per system until the prune, an estimated 150–200 MB per system.
  Release 1's hand-off pre-check does not count it (its margin is the fixed 64 MiB of §5.4, and the new
  version installs its engine only after the update); the space check belongs to the new version's
  engine install (P8). Archives that the escape hatch carries are staged members, so the import's
  free-space formula counts them (§4.5).

### 6.7 Release 1's own engine install, as built (F-24, G-44)

Release 1's own online install, update and reinstall of its engine (into `runtime/<family>/<os>/`) are
**as built on master** (#986, PRs #991 and #1009; [`architecture.md`](architecture.md) "In-app engine
updates — design record" §6):
- every copy is staged before the pause: unpacked, checked against the verified archive's own member
  list, every file hashed into the marker's `binaries` map, flushed, marked last, then swapped per
  family by rename; the old copy is deleted only after the swap;
- the leftover names are `<os>.new` and `<os>.old` and, for the `cpu/` net, `<os>/cpu.new` and
  `<os>/cpu.old` inside the live folder; the start recovery touches only those exact names, so the
  pin folders of §6.6 are a different name it never touches;
- **the pre-spawn check covers every recorded file** (G-44 (a), #1012, PRs #1029 and #1035): before the
  first spawn of a session it checks every file the copy's own marker records, the program first; a
  changed file, or a missing one, refuses an engine's start with the reinstall offer (the knowledge-pack
  tools start on a missing file that is neither their program nor a library); a damaged marker is its
  own verdict, never a fallback to the folder above; what the check is and is not, its tolerance of a
  hash-less marker, its read-error classes, its cache and its measured cost: "The pre-spawn check, as
  built" below (P3);
- **not built, a documented residual** (G-44 (b)): starting a complete copy in place on a drive that
  cannot be written after an interrupted swap. Such a drive starts no engine until it is writable
  again; an encrypted workspace cannot be opened on it either. The same holds for a start whose one
  rename another program refuses at that moment (a scanner's or Explorer's handle): that session has
  no engine, and the next start or engine job heals it (T8.5c R1 F-6; `recoverEngineFolder`,
  `runtime-download.ts`).

P2's review of this install (T8.5c) changed four things, as built in `runtime-download.ts`:
- a start whose recovery cannot read a marker just now (`unreadable`, as opposed to absent or damaged)
  leaves that family's whole layout as it is and logs one content-free line (`heldEngineMarker`); a job
  the user starts reads it again, five times 250 ms apart, and then judges a marker it still cannot read
  as damaged, since that copy cannot be vouched for (`heldAfterRetries`);
- a plain `families` request never replaces a copy whose program is there and whose relation is
  `newer`: it gets the update's answer (`planEngineSteps`), so "a newer engine is never replaced"
  holds for every request except a reinstall;
- on macOS and Linux a tar.gz whose version links fail tar on a drive that holds no links (exFAT) is
  mended as `fetch-runtime.sh` mends it: each listed link becomes a copy of its target, a link that
  leaves the folder is refused, and the member check then judges the result (`mendTarFailure`,
  `judgeMendedTar`, #1045); a stage that holds any symbolic link is never mended (`holdsLink`);
- an engine job leaves a sibling `<os>@<pin>/`, its `.new` and `updates/engines/` byte for byte.

Consumers of the engine folder that the as-built record above did not list (T8.5c review 2's list):
the request gate (`registerEngineIpc.ts`, which admits `reinstall` only for a damaged family and a
plain `families` list as it is); the job's own recovery (`run()`), which moves copies with no spawn
gate and no pause (on NTFS a running program makes the rename fail, which is safe); the graphics probe
(`runtime/gpu.ts`) and the engine health check (`engine-health.ts`), which wait at the spawn gate like
every spawn; and the program resolvers (`runtime/sidecar.ts`, `transcriber/cli.ts`, `zim/tools.ts`),
which run before the spawn gate's wait, so a model start between the swap's two renames reads "no
engine" (up to about 12 s with a held rename; recorded in `runtime/spawn-gate.ts`).

Recorded limits of the install as built (T8.5c dispositions; also in
[`known-limitations.md`](known-limitations.md)):
- "complete" is presence: a copy is trusted for a swap by its own marker's file list, and its bytes are
  checked at the first spawn; files the marker does not record are ignored; no `version`, `backend`,
  `os` or `arch` is compared at the recovery; the flush before the marker is best effort and silent
  (R1 F-7, R2 m-1);
- after a mend, tar's exit code no longer vouches for the bytes: a file of the right size with the wrong
  bytes is recorded as good (the archive's own sha256 was checked before the unpack) (R2 N-3);
- the held check and the recovery read each marker separately, and a failed `stat` of a recorded file
  reads as "missing" (R2 N-1); the leftover guard after the download reads each marker once, so an
  unreadable one there reads as none and that leftover is removed (R2 P-2);
- a named list replaces a copy whose relation is `unknown`, an unreadable marker's included (R1 N-3);
- a marker held through the job's retries refuses only after the full download (R1 N-4); in one layout
  (no install folder, the only whole copy a leftover whose marker stays held) that copy is deleted
  before the download, so a failed download leaves no engine until a later install: kept as built, it
  costs a download, never data (R1 N-5);
- un-marking first can turn a refused copy into an unchecked one when a delete is cut short; with two
  whole leftovers the start deletes an incomplete live folder on the main thread; a killed download
  leaves its partial archive inside `<os>/`; a hand-placed `cpu/` net without a marker is not guarded;
  a file held for a moment while the stage is hashed fails the install after the download (R2 m-2 to
  m-6).

**The pre-spawn check, as built** (W-84, G-44 (a), #1012; `main/services/binary-verifier.ts`; T3.12's
two Fable reviews, both "sound with limits", and its two fix rounds, P3; the owner's ruling on #234,
2026-11-25; the golden `f24-markers/copy-shapes.json`, added beside the locked `vectors.json`):
- **What it is.** It detects a copy that no longer matches its own record: a copy cut short, bit rot, a
  file replaced while the marker is left alone. It is **no defence against whoever can write the engine
  folder**: the record lies beside the files and is not signed, so the same writer can rewrite the
  hashes or the marker ([`security-model.md`](security-model.md), "Re-hash sidecar binaries before
  spawn", "What the check does not cover"). A packaged build enforces it; a developer build skips it
  (`skip-dev`).
- **What it checks.** Before the first spawn of a session it walks up from the program's folder to the
  first marker file (the program's own folder, then the one above, for a `cpu/` net without a marker
  of its own) and covers every key of that marker but a nested net's (`cpu/`, `cpu.new/`, `cpu.old/`),
  the program first. A key that leaves the copy's folder is `mismatch` before anything is read. Each
  recorded file is first looked at with one `stat`: a missing program or library (a name ending `.dll`,
  `.so`, `.so.<n>` or `.dylib`) refuses with **nothing hashed** (`missing`). Then the present files are
  hashed one at a time, stopping at the first difference (`mismatch`).
- **The hash-less tolerance, frozen** (owner: #234 tolerated and documented;
  `REFUSE_HASHLESS_MARKERS_ON_COMMERCIAL_DRIVES` stays `false` for ever, §11.4): a copy with no marker,
  a marker without `binaries` or with an empty map starts with nothing checked (`skip-legacy`), and a
  map that records only the program has the program alone checked, on a Kit too. A marker in the
  program's own folder whose map holds files but not the program, also one whose every key lies under
  a nested net's folder, is `marker-damaged` (T3.12's fix round). The sell gate refuses a Kit without
  full maps at build time (§9.5).
- **Gone files by kind.** Any other recorded file gone is `missing-other`. The engines refuse it as
  damaged files too, at once and with nothing (more) hashed: at the `stat` pass, or at the first read
  that finds a file gone (fix round 2). The knowledge-pack tools, which have no repair in the app,
  **start on `missing-other`** (owner, Q2 (b)), after hashing every present file, so that a changed one
  still wins (`startsOnMissingOther`).
- **Read errors by class** (the fix rounds). `ENOENT` and `ENOTDIR` mean a gone file. **`EIO`** (a worn
  stick, a bad sector; logged by its code) counts as a gone file, by the file's kind, so the engines
  show their damaged-files verdict with "Install again", never "try again in a minute". A name the OS
  refuses (`ERR_INVALID_ARG_VALUE`, `ENAMETOOLONG`, `ELOOP`, `EINVAL`) is `marker-damaged` (fault
  `name-refused`); so is the marker's own `EIO` (fault `drive-read-failed`) and a refused marker name.
  A hold (`EBUSY`, `EPERM`, `EACCES`, `EAGAIN`, `EMFILE`, `ENFILE`) and any code nothing here knows stay
  `unreadable`: no verdict, this attempt refused, the next one reads again. A throw nobody foresaw ends
  the check as `unreadable`, never as a rejected answer kept for the session, and the graphics probe
  then gives no answer, never "no graphics card". On Windows a single name of 256 to 300 characters
  gives `ENOENT` (`ENAMETOOLONG` only beyond 32,767), so there it reads as a gone file, where macOS and
  Linux read it as `marker-damaged` (T3.12's Q2, kept).
- **What is cached** for the session, per resolved program path: `ok`, `skip-*` and `mismatch` stick, and
  so does the knowledge-pack tools' `missing-other` (under its own key); `unreadable`, `missing`, an
  engine's `missing-other` and `marker-damaged` are evicted, so the next spawn or "Check again" reads the
  copy as it is then. The in-app engine installer evicts both entries of every program it puts in place
  (`invalidateBinaryVerification`), and P8's pin folders must do the same (CF-35). A copy whose marker
  changed while the check ran is `unreadable`, not a tamper.
- **The cost, measured** (T3.12a, Δ-60: the real `verifyBinaryBeforeSpawn` on a 52-file, 92.5 MB
  stand-in copy, a fresh process per run, its pages purged first): the first engine spawn of a session
  waits about 2.5 s on a USB 2 stick when the antivirus already knows the files, and 3.0–3.2 s at
  Norton's first look at them on that computer; on a USB 3 stick of about 190 MB/s, about 0.55–0.6 s
  and 1.1–1.2 s the same two ways; about 0.31 s with every page cached (Node's SHA-256 alone); then nothing for the rest
  of the session. The plan's "0.28 s on USB 3" was too low. Not measured: Electron's main process,
  Defender active, Norton offline, b12110 itself (52 files, 94.5 MB, about 2 % more bytes), the
  kiwix-tools and whisper.cpp copies (T11.3a).
- **Its recorded limits** (T3.12's reviews; [`known-limitations.md`](known-limitations.md)): a cached
  `mismatch` outlives a repair made outside the app (a `fetch-runtime` run while the app is open), and
  the session cache outlives a re-plugged stick, so only a restart reads again (R1 m-1, R2 m-3); a hold,
  a lasting deny-read and an unknown code stay "try again", and Windows may report a bad sector as
  `UNKNOWN`, so the `EIO` way out may not reach it there; files the marker does not record (a library
  it lacks, #1025, or one the loader finds in the working directory) are not checked at a start; the
  library test is a closed list of endings, so a later tools copy whose loadable code has another ending
  starts with that file missing (R1 m-5); the cost grows with the copy and shows no progress: a 1 GB
  copy would wait about 26 s on USB 2 in silence (R1 m-6, a follow-up candidate); the "copy changed"
  guard cannot see a reinstall of the same pin across the swap's narrow window (R2 m-2); the
  knowledge-pack tools' refusals have no repair in the app and are latched until the pack set changes or
  the app restarts, and since the fix rounds a passing medium error on their marker or a library is
  latched the same way (R1 m-7, N-3; beside #1013); if a file-system driver ever gave `ELOOP`,
  `ENAMETOOLONG` or `EINVAL` for a healthy file, that copy would be refused with "Install again". The
  rows that need real media or a real antivirus (holds, quarantines, cut-short markers, name case across
  systems, medium read errors and their codes, a write-protected stick, the cost under Defender and on
  macOS and Linux) are T11.3a's.

The five duties a later version keeps for this install (leftover names, links and marker files under
`runtime/`), and the three the pre-spawn check relies on, are in §6.11, "Release rules for the AI
engine".

The frozen marker rules for every later writer are in [`data-contracts.md`](data-contracts.md) (the
engine install marker): `binaries` stays a map of relative path to lower-case SHA-256 hex of every
file, the program first, anything new goes into a new top-level field, the marker stays one line under
64 KiB.

### 6.8 Engine signing and the voice engine

- **Code signing of the AI engines** (G-28): decided by the owner 2026-11-27, (a) refined (_Was:_
  "deferred by the owner, with one deadline: before the release side writes release 1's engine list").
  - **Windows:** every engine file the app runs or loads is signed with an RFC 3161 timestamp inside a
    project-hosted archive trimmed to those files (the same signed llama.cpp bytes in the Vulkan and the
    CPU archive). The signature is added inside the archive the pin names, before any marker is written,
    never in place on a drive. The archives get new sha256 and sizes and go on a files-only release of
    their own (`engines-2`, §9.7). That is T5.14b's, in P11c, once O6's certificate exists; until then
    the Windows entries stay upstream's.
  - **macOS and Linux:**
    - the upstream `kiwix_tools` archives are re-hosted byte for byte on the files-only release
      `engines-1` (upstream sha256 unchanged, project URLs; T5.14). The kiwix source tarballs lie beside
      every hosted kiwix binary (GPL §6(d); not legal advice);
    - the `llama_cpp` entries keep upstream's addresses until T5.14b. Upstream's archives carry
      `llama-connect`, which the project never conveys ([`model-policy.md`](model-policy.md)). So
      T5.14b re-makes them without it, unsigned, beside the signed Windows ones on `engines-2`, before
      the release-1 cut (owner, 2026-11-29, after T5.14's class-A review F1). _Was:_ "the upstream
      `llama_cpp` and `kiwix_tools` archives are re-hosted byte for byte on … `engines-1`". `engines-1`
      first held upstream's three llama archives as well; the owner deleted them on 2026-11-29, before
      any app, Kit or released yaml named them (§9.7).
  - **The marker:** the signing record is a new top-level marker field (T5.14b). The marker's `version`
    keeps the upstream tag, since release 1 orders only `bNNNNN` and dotted tags.
  - **No Developer ID on macOS:** there is no Apple membership (owner, 2026-11-29). The voice engine the
    project builds carries the linker's ad-hoc signature. That a file the app downloads itself is not
    quarantined, so Gatekeeper raises no prompt, is stated, not measured. A Developer ID signature, if
    one comes, comes in a new engine release.
  - **Open until the owner's walk** (T5.14 D19 legs 3 and 4, before the M1 cut): the downloaded Mac
    voice engine starts with no Gatekeeper prompt, and the exec bit of both voice engines on an exFAT
    Kit (#1022's facts).
  - **Per pin bump** (T5.13): the rest of the decision, as rules for each later pin bump, is in
    [`model-policy.md`](model-policy.md), "Release rules for an engine or definitions change",
    "Hosting and signing the engines": each upstream release is vetted before it is signed (known
    vulnerabilities, provenance, a malware scan) and the record kept, the engines are signed on a
    different day from the app, the new marker field is for the signed Windows archives only (a
    project build keeps the ordinary marker, above), each upstream archive's
    members are read against the licence record before the project hosts it, and every engine
    release is copied to the mirror (§9.9). The signing run itself is T5.14b's and is not built.
- **Mac and Linux voice-engine builds hosted by the project** (W-78): whisper.cpp publishes ready-made
  programs for Windows only. So the project builds `whisper-cli` in CI (`.github/workflows/voice-engines.yml`)
  from the pinned source, whisper.cpp `v1.8.6` at commit `23ee03506a91ac3d3f0071b40e66a430eebdfa1d`, for
  macOS arm64 and Linux x64, CPU only and statically linked.
  - **Where they go:** the archives are published on the files-only release `engines-1` (§9.7) and
    added to the bundled `runtime-sources.yaml` **before the release-1 cut**, so release 1's own install
    and reinstall reach Mac and Linux Kits.
  - **Names:** the marker keeps the upstream tag `v1.8.6`. The builds are named "built by HilbertRaum
    from whisper.cpp v1.8.6", and their file names carry `hr<n>`: a second build of the same tag is
    `hr2`, on a new release.
  - **Linux:** the build keeps the documented floor, glibc 2.34. It is made in a container image pinned
    by digest, and the job checks the symbol versions. It keeps ggml's non-native x64 baseline (AVX2,
    FMA, F16C), so a processor without AVX2 cannot run it. OpenMP is off.
  - **What a processor without AVX2 shows** (T5.14's smoke, read in the code at `37ba714c`): the
    program dies of an illegal instruction, a signal exit that `classifyLoadFailure`
    (`engine-load.ts`) does not classify. So the app shows only the generic failure ("Could not
    transcribe that — try again.", or the import's "could not be transcribed"), and the AI Model
    screen records no engine problem. A glibc older than 2.34 is classified and shows "cannot run".
    Classifying the signal exit is a follow-up (P5's exit). _Was (T5.14 D3):_ "the app shows 'the
    voice engine cannot run'".
  - **Measured on Linux** (T5.14's smoke, WSL2 Ubuntu 24.04, the published archive): `fetch-runtime.sh`
    and the app's installer write byte-equal markers; `ldd` names `libc`, `libm` and `ld-linux` only,
    the highest symbol version GLIBC_2.34; a 9.1 s German WAV transcribes correctly through the
    app's transcriber (RTF 0.50 with `ggml-small`, 6 threads, i7-8700) and through the dictation
    handler, and every transient file is gone afterwards. The formats mp3, flac and ogg were not run
    on the project's builds (the owner's walk).
  - **The copy on a drive:** a downloaded copy gets the ordinary install marker.
  - **As built** (T5.14; run 46290418885 of `voice-engines.yml` at `88ad4902`, 2026-11-29; its
    `voice-engines-pins.json` is an asset of `engines-1`):

    | | `whisper-cli-v1.8.6-hr1-macos-arm64.tar.gz` | `whisper-cli-v1.8.6-hr1-linux-x64.tar.gz` |
    |---|---|---|
    | Size | 1,013,231 bytes | 1,505,895 bytes |
    | sha256 | `477ef4fd07649b001eef6f95fa0ec5a2fb37f0fa3f8ca4ffd7a46a6169f0d792` | `e7fb9255b1699a999a795d3c2d2f7f9b8d20c90e1b671b9ec537eb3854d43455` |
    | Built on | `macos-15` (image 20261123.0558.1), Apple clang 17.0.0, cmake 4.5.1, SDK 15.5 | `ubuntu-24.04` in `ubuntu:22.04@sha256:b000e69a50ff940390233025e7a337fb8469b509e2334fa4d018ac30f3e18cdb`, GCC 11.4.0, cmake 3.22.1 |
    | ggml back-ends | BLAS (Apple's Accelerate framework, on the CPU) and CPU | CPU |
    | CPU features | the compiler's default for arm64 macOS (every Apple Silicon Mac) | SSE4.2, F16C, FMA, BMI2, AVX, AVX2; no AVX-512 |
    | Links | `/usr/lib/libSystem.B.dylib`, `/usr/lib/libc++.1.dylib`, Accelerate | `libc`, `libm`, `ld-linux` only (libstdc++ and libgcc static) |
    | Floor | `minos` 12.0 (the app's own macOS floor) | glibc 2.34: the highest symbol version measured is 2.34 |
    | Signature | the linker's ad-hoc signature (`codesign -v` passes) | none |
    | Two builds in fresh folders | byte-identical | byte-identical |

  - **The source archive:** `whisper.cpp-v1.8.6-source.tar.gz` (`git archive` of the commit),
    8,722,754 bytes, sha256 `438b8c68de96bb142af1ef31efcb696ba9303df61a1af05426638329e79e08c5`; the
    same bytes came out of a trial build on another machine.
  - **The source pin, checked:** `git ls-remote https://github.com/ggml-org/whisper.cpp refs/tags/v1.8.6`
    names `23ee03506a91ac3d3f0071b40e66a430eebdfa1d` (a lightweight tag; the orchestrator, 2026-11-29),
    and the published source archive carries the same commit id (`git get-tar-commit-id`, the class-A
    review).
  - **Compiled in besides whisper.cpp and ggml (MIT):** `examples/common-whisper.cpp` brings in
    `stb_vorbis` (MIT or public domain) and `miniaudio` (public domain or MIT-0), the audio decoders
    behind `--help`'s flac, mp3, ogg and wav. Both offer a choice with no notice condition, which the
    project relies on ([`model-policy.md`](model-policy.md); not legal advice). The same holds for
    upstream's Windows build.
  - **What each archive holds:** one top folder with `whisper-cli` (0755) and whisper.cpp's MIT
    `LICENSE` (0644). There are no links and no macOS metadata. Every member has owner 0 and the
    source commit's date. The build unsets `SOURCE_DATE_EPOCH`, because that variable silently turns
    off ggml's non-native x64 defaults, and it sets every x86 option itself.

### 6.9 The first start after an update

The new version's post-update steps, in this order (W-26), none of them while `updates/applying/`
exists (the update is continued first: its own through its resume, §5.5, any other through "Continue
the update", §5.7):
1. **the confirmation**, per system, at the first window, before anything else changes (F-22, §5.7). No
   automatic fallback once any system has confirmed;
2. the reconcile (§6.3);
3. the engine offer for this system (§6.5);
4. "Updated to version {n}", shown once by the confirmation itself, so a fix-line release shows it too;
5. the prune (§6.6) and the macOS cache prune (the apply already removed the staged update whole, §5.5 J6);
6. `highest_version_seen` written (§8.5).

Also:
- **Re-verification**: a resume by the start files swaps by size only, so the new version re-hashes
  every root app and start file against the signed payload, which the apply keeps as
  `updates/applied/<version>.dsse.json`. It names the damaged app ("the macOS app on this drive is
  damaged") and offers a re-import. The running system's own exe is readable while its portable stub
  holds it. A start file whose replacement the apply deferred (§5.5) is the reconcile's to replace
  (§6.3), not damage.
- **Notices** (W-32): a withdrawn or repointed installed model; a missing active model; a user manifest
  whose id the bundle now ships (the bundle shadows it); a model the new engine cannot load or that
  needs a new file, which "must be downloaded again after the update", with its size.
- **The macOS cache prune** (W-31), after a confirmed Mac start, keeping the cache's contract: the cache
  is shared by every start and version, a folder `*.partial.<pid>` is never touched while its process
  runs, and the start file removes only dead partials of its own zip
  ([`drive-layout.md`](drive-layout.md)).
- **`drive-release.json`**: the new version rewrites `app_version` after its confirmation, keeps every
  unknown field and never touches `config/kit-support.txt` (§8.5).

### 6.10 "Go back to version {n}" (W-22)

Offered on the migration-error screen and in Settings by a version that an update installed; it returns
to the version kept in `updates/previous/`.
- It runs the apply in reverse (`handoff.txt` `mode back`, `to` the target, §5.3, §5.5): the apps and
  the previous content set. It **moves no engine**: release 1's engine folder was never moved (§6.6),
  and the reverse apply only deletes half-extracted `.new` folders.
- Before the reverse hand-off the new version rewrites `drive-release.json` `app_version` to the target
  version (no script can: `cmd` parses no JSON, and the only JSON a script writes is the fixed
  one-line record `applied/<to>.json`, JSON by construction, §5.5 "J5's records"; rewriting
  `drive-release.json` while keeping its unknown fields needs a parser; T7.0 V-3, _Was:_ "`cmd` parses
  and writes no JSON"), so release 1's version rule accepts the fix line again. The restored content set never brings back an old `drive-release.json`.
- The restored content set keeps the manifests of models installed under the new version, so release 1
  can still list them. Release 1 has no action that deletes a weight file (its model channels list,
  select, use, verify and download): after a "Go back" the files of a model only the newer version runs
  are freed by hand (T2.7's F-23 review 2, M-4; `registerModelIpc.ts`, `registerDownloadIpc.ts`).
- **Not offered** while `updates/applying/` exists, when `updates/previous/` holds apps of mixed versions
  (it holds at most one app per system, §5.5, and its target is the version every system there
  carries), once the prune has removed `updates/previous/` (§6.6), or once the workspace's version
  number has moved past what the target reads (§7.8). It **is** offered after the new version
  confirmed a good start on this system (this system's confirmation is enough, F-22); what a confirmed
  start stops is the **automatic** fallback (U7, owner 2026-11-24). It uses the same writability check and the same
  questions about unsaved changes and running text recognition as "Restart and update".
- After a "Go back" that stays, the new version's engine folders remain until a later update's prune;
  release 1 ignores them. The version left is not offered again (its `went-back` line, §5.8) until its
  update file is imported again, which appends `cleared` (§5.7).
- The target trusts the keys it embeds: a key that a later release dropped is trusted again after a
  "Go back" to a version that still embeds it (an accepted residual, §11.3; T4.4d m-2).

### 6.11 What release 1 reads that later versions change (F-23, F-24, F-25)

Three old-reader contracts are **as built on master** and freeze as they are. Release 1 is the oldest
reader of every manifest, engine marker, `runtime-sources.yaml` and skill folder a later release puts
on a drive, for ever. P2 (T2.10) froze what release 1 does with each in golden fixture sets, written
from the contract text and locked by `tests/fixtures/golden-fixtures.sha256`; the rules below say
what a later release may change freely and what only behind `min_app_version` or a new key.
- **Model manifests (F-23)**, #847/#848: unknown keys ignored (the goldens hold them at the top level
  and inside `download` and `license_review`); a bad value of a known key
  or a missing required key drops the file with a log line; an unknown `role` or a `min_app_version`
  above the app (exactly `MAJOR.MINOR.PATCH`; anything else, or an app that does not know its version,
  counts as newer; a pre-release app is older than its release) lists the file under "Needs a newer
  HilbertRaum", read for its display fields only, never selectable; a newer manifest still passes the
  safety checks: one without `id` or `display_name`, or whose declared path leaves the drive, is
  dropped, not listed; a `role` that is no string (a number, a block) is a bad value, not a new role;
  one id space: a usable manifest
  always keeps its id over a same-id newer one, and among newer ones the first in walk order wins;
  of two or more usable manifests of one id the first in walk order is the model and every later one
  is dropped with a "duplicate id" log line, whatever either holds; the walk goes depth first and sorts
  each folder's entries, files and folders together, by code unit of the name (`a/z.yaml` before
  `b.yaml`, `B.yaml` before `a.yaml`); `default_for_role` picks among usable manifests, else the
  first usable one of the role; `speculative_decoding` and `disable_prompt_cache` outside chat stay
  rejected; CRLF line ends and a leading byte-order mark are read past
  ([`data-contracts.md`](data-contracts.md), "A manifest for a newer HilbertRaum"); every `.yaml` or
  `.yml` file under `model-manifests/` (any case of the extension, any depth) but `runtime-sources.yaml`
  (or `.yml`) is read as a manifest (`collectManifestFiles`, `models.ts`), so a file that is no manifest is dropped, or listed under "Needs a newer
  HilbertRaum" when it carries `id`, `display_name` and a minimum (goldens `l18-catalog-index`,
  `d14-owned-hashes`); a minimum under any other spelling or place (`minAppVersion`, or
  `min_app_version` inside a block) is an unknown key, and the file is used (goldens
  `a14-min-camel-case`, `a15-min-nested`) (T2.7's F-23 review 1, MJ-4, MJ-6).
- **The AI engine (F-24)**, #516/#842/#843/#873: pins only from the app's bundled
  `runtime-sources.yaml`; the version relation orders two tag shapes of the marker's and the pin's
  `version`, each read with blanks around it trimmed and case-sensitive: a build counter, `b` and one or
  more digits (`b9585`), and a dotted release, an optional `v` and one or more digit runs joined by single
  dots, any number of parts (`v1.8.6`, `3.8.1`, `v1.8`); both tags must have the same shape; parts compare
  as whole numbers (`b10000` above `b9585`, `3.10.0` above `3.8.1`), and a missing trailing part counts as
  zero (`v1.8` is older than `v1.8.6`, `v1.8.6.1` newer); `older` → the update is offered; `newer` →
  never replaced, started anyway; anything else (another shape, `B99999`, a suffix such as `b9585-rc1`, a
  build tag against a dotted pin, no marker that reads) → `unknown`, reported, never updated; a reinstall
  replaces with the pin whatever the relation; the yaml validator is whole-file;
  the install marker is read as one of absent, unreadable, damaged or a marker (#1028); and §6.7.
- **Skills (F-25)**, #846, with W-65: app skills read from the drive's `app-skills/` only; `kind` is the
  closed set `instruction` / `tool`, checked before `compatibility.minAppVersion`, so a new kind is
  invalid whatever version it declares, except W-65's typed case: a skill that fails validation but
  declares a well-formed `minAppVersion` above the app is counted as made for a newer version; a
  `minAppVersion` that is not plain `MAJOR.MINOR.PATCH` (a suffix, a `+build`, a fourth part, a leading
  `v`, `1.0`) makes the skill invalid before the gate is asked, while a leading zero in a part is plain
  and compares as a number (`0.01.66` is `0.1.66`; unlike a manifest's minimum, where it counts as
  newer); the gate's fail-open covers an app version it cannot read only, and
  a pre-release app is older than its own release; frontmatter keys release 1 does not know are
  ignored; `skills.disabled_reason` records why a row is off, and the reconcile re-enables only
  `min_app_version` on a known app version; a vanished or invalid folder marks its row unavailable,
  never deletes it. W-65's typed case as built (T2.14): the verdict needs frontmatter that parses as
  YAML and a well-formed minimum above the app (`failedSkillNeedsNewerApp`, `shared/skill-manifest.ts`);
  a SKILL.md that does not parse, or declares no such minimum, is counted under "could not be read".
  Such a folder gets the discovery code `needsNewerApp`, counted apart in the status
  (`needsNewerAppCount`), and an installed row whose folder now holds one keeps `enabled` and
  `disabled_reason`, is marked unavailable, and shows "Needs newer app", not "Files missing"
  (`SkillRegistry.unavailableReason`, matched by folder). An import of such a package answers
  `needsNewerApp` in the preview and the install, also when the package fails only the file-type or
  depth check; every other structural limit keeps its own reason (`stagePackage`, `installer.ts`).
  P2's fix round (T2.7, `7c427744`) made two reads of a stored row safe: a cached `manifest_json` that
  is no JSON, or lacks or mistypes a member, falls back member by member to release 1's defaults (the
  v1 permission ceiling, no minimum), so no row can fail the list (`storedManifest`, `registry.ts`); and
  a delete removes files only for a `user` row whose `path` is a bare folder name inside `user-skills/`
  (`ownFolderToDelete`, `installer.ts`), else only the row. **G-40 (b):** this reader is the drive's
  `app-skills/` as on master; release 1 carries P8, whose W-24 bundles the app skills (§6.2), so P8
  rewrites this sentence as built (T2.7's F-25 review 2, M-5).

**The golden sets** (`apps/desktop/tests/fixtures/readers/`, each with its `PROVENANCE.md`):

| Set | What it holds | Verdicts | Run by |
|---|---|---|---|
| `f23-manifests/` | 52 single files and two held as base64 (CRLF, a byte-order mark), seven scenario trees (id space both ways round, walk order, two usable files of one id, `default_for_role`), two flat-read probes | accepts / lists / drops / ignores at `0.1.66`, at `0.1.66-beta.1` and at an unknown version; what the scripts do at each | `manifest.test.ts`, `committed-catalog.test.ts`, `script-execution.test.ts` |
| `f24-runtime-sources/` | 19 whole yaml files | accepts (with the families it yields) / drops (the whole file) | `runtime-sources.test.ts` |
| `f24-markers/` | 37 marker vectors of one engine copy (a vector may add a file to the copy), base64 where the repo's byte nets refuse the bytes; ten version-relation rows | per reader: the shared reading, the pre-spawn check, both `fetch-runtime` twins in both modes (the `.sh` twin's own where it differs); the record every writer writes; the relation, the install skip and the twins' choice | `assets.test.ts`, `script-execution.test.ts` |
| `f25-skills/` | 27 skill folders, seven reconcile sequences (and T2.14's `unavailable-reasons.json`) | the parse and the gate, the discovery code, the row a reconcile leaves, at three app versions | `skills-registry.test.ts` |

(Counts at `d1c0f153`. The later-version `skills` rows of the fix round, a row whose cached manifest is
no JSON or lacks members and a row whose `path` or `source` is not release 1's, rest on ordinary rows of
`skills-ipc.test.ts` and `skills-installer.test.ts`, not on a golden; so do the W-65 user-skill
sequences, since the set runs its folders as app skills (T2.7's F-23/F-25 reviews, re-check 1, N-3; R2
m-5).)

A verdict in these sets never changes: a later release adds files and lines only. As built and frozen
(Δ-53, Δ-54, and T2.10's round 3):
- "a map without the program" is damaged at the pre-spawn check and in a Kit build (`fetch-runtime
  --commercial`), but a marker to the shared reading and to the twins outside commercial mode;
- a marker with an empty `binaries` map, or none, is tolerated at the start and fetched again by the
  twins only with `--commercial`; both twins read past a byte-order mark and a marker spread over
  lines, except that the `.sh` twin with `--commercial` finds no recorded hash in a pretty-printed
  marker and fetches the copy again (the `.ps1` twin keeps it);
- the `.sh` twin finds a required file's hash past a `binaries` map nested after the top-level one, so it
  skips that copy in both modes as the `.ps1` twin does; but it takes the recorded names for its
  gone-file check (#998) from the last map on the line, split at commas, so a gone file whose name holds
  a comma, or that only the top-level map records when a nested map follows it, goes unnoticed by it (it
  skips the copy; the `.ps1` twin fetches it again; the app refuses it at the start as `missing`);
- in the yaml, a new `arch` or `backend` value inside a family block is accepted (a build no Kit
  selects, or, listed first for its `os`, that `os`'s default); a new `os` value is refused;
- the scripts skip a `role` that is no string as "needs a newer HilbertRaum", where the app drops the
  file as a bad value: neither uses it, and `--kit` fails on it either way;
- no vector has a nested `binaries` map that records a 64-hex value for a required file: in round 3 the
  `.sh` hash lookup fell back to the top-level map, and the duty below forbids the nested key, so this
  is a gap in the frozen blind spots, not in the contract (T2.10's QA re-check 2);
- in skills (T2.7's fix round, `7c427744`): a new `analysis` mode, tool or permission value with no
  minimum is accepted and its value dropped (`g25-analysis-unknown`, `g25-tool-unknown`,
  `g25-permission-unknown`: an unknown permission value reads as the v1 ceiling); a minimum at the top
  level of the frontmatter is an unknown key and the skill is used (`g25-min-top-level`,
  `g25-min-top-level-snake`); an app row that is off with a `NULL` reason and `installed_at =
  updated_at` is switched on at a known app version, and at one the gate cannot read stays off and
  gets `min_app_version`, to be switched on at the next known one (two sequences).

**Release rules for model manifests (F-23)**, also in [`model-policy.md`](model-policy.md) ("Release
rules for changing a manifest"):
- new keys freely, but no key nested in a block before a top-level key of the same name
  (`id`, `local_path`, `sha256`, `url`, `size_bytes`, `license_url`, `runtime`, `format`, `license`,
  `status`, `withdrawn`, `bundled_on_preconfigured_drive`): release 1's scripts read those flat, first
  match wins (the golden `nested-all-first` shows a nested `id` taken too, T2.10's QA N-2); `id`, `role`
  and `min_app_version` stay top-level keys at column 0, written plain: unquoted, the value on the same
  line, no tag (the scripts' column-0 read does not see a quoted key, a mapping indented whole or a
  flow-style file, and skips a block-scalar `role` or a tagged minimum; T2.7's F-23 review 1, MN-1);
- no byte-order mark: release 1's `.sh` flat read cannot see a key on a first line that starts with one
  (an `id` there prints empty), while the gate reader reads past it (T2.10 round 2);
- nothing but model manifests and `runtime-sources.yaml` under `model-manifests/` with a `.yaml` or
  `.yml` name, at any depth: release 1 reads every other such file as a manifest (MJ-4);
- the minimum only as the top-level `min_app_version`: release 1 ignores any other spelling or place
  and uses the file (MJ-6);
- a new value rule, enum value, role or engine requirement, and `speculative_decoding` or
  `disable_prompt_cache` on a role other than chat, only behind `min_app_version`;
- `min_app_version` is exactly `MAJOR.MINOR.PATCH`: release 1 reads any other value (a pre-release
  minimum, a fourth part, blanks inside quotes) as newer, for ever; a null or empty value is none;
- a newer manifest is still checked for safety: give it `id` and `display_name`, and only paths that
  stay on the drive, or release 1 drops it instead of listing it;
- a changed rule for an existing id only as a second same-id file with `min_app_version`, beside the one
  release 1 uses; never `min_app_version` on the only manifest of an id release 1 runs;
- never make the `default_for_role` manifest unusable for release 1 without flagging a usable
  replacement in the same release, and a new default for a role release 1 runs only behind
  `min_app_version`: of two usable flagged manifests release 1 picks the first in its walk (MN-4);
- never repoint a hash in place; retire a model with `download.withdrawn`, a non-empty string inside
  `download` (release 1 drops a manifest whose `withdrawn` is `true` or a block, so an installed model
  vanishes from its list, and ignores a top-level `withdrawn:`; MN-3), never by deleting a manifest
  whose weights may be on the drive; app-owned chat manifests are refreshed all or nothing (§6.3);
- an app-owned manifest or skill is never renamed or given a new id in place (W-62 (a)):
  `prepare-drive` copies without deleting, so the old and the new file would both stay on a refreshed
  drive as a duplicate id; a retired file leaves a Kit only through §6.3's owned-hash removal. The duty
  rests on the duplicate rule above (the golden scenario `s7-two-usable-one-id`): of two usable files of
  one id, release 1 runs the one whose path comes first in its walk and logs the other on every discovery,
  so a renamed manifest whose new path sorts after the old one is never read by release 1, and one that
  sorts before it silently takes the old one's place; neither is chosen by which file is newer.

**Release rules for the AI engine (F-24).** The marker rules are in [`data-contracts.md`](data-contracts.md)
(the engine install marker, #1028): `binaries` stays a map of relative path (`/`) to lower-case SHA-256
hex of every file of the copy, the program first (a map without the program makes release 1 refuse the
copy at its start); anything new goes into a new top-level field; no key named `version`, `backend`,
`os`, `arch` or `binaries` below the top level; those four stay strings and `version` keeps the
upstream tag shapes; the marker stays one line of UTF-8 JSON, without a byte-order mark or blanks,
with no `{`, `}`, `"`, `,` or `\` inside a key or value, under 64 KiB (the app refuses none of these at a
start, up to its 1 MiB cap; release 1's twins fetch the engine again for a marker over 64 KiB, and the
`.sh` twin with `--commercial` for one spread over lines, the safe direction, frozen per twin, and no
writer writes one; they read past a byte-order mark and past structural characters inside a string; a
comma in a recorded name or a nested `binaries` map hides a gone file from the `.sh` twin's check, as
listed above and in `data-contracts.md`, so a recorded name holds no comma and no `binaries` map is
nested anywhere in the marker). The marker always records the program in `binaries` (Δ-53). In `runtime-sources.yaml`:
families are added as new top-level keys and build fields as new keys; never a new `os` or `arch`
value inside an existing family block (a new `os` value makes release 1 refuse the whole file, and so
run no engine); one block release 1 refuses disables every engine it reads from that file. The
engine folders (§6.6, §6.7): never move, write or delete release 1's `runtime/<family>/<os>/` while
"Go back" to release 1 is offered; a later engine lives beside it; `engine_min` is never above the
oldest pin a supported Kit may run; never move, rewrite or re-sign a recorded file in release 1's
folder (a signing record is a new top-level marker field). **Five more duties release 1's own engine
install relies on** (T8.5c's reviews, F-24's amendment): a later version
1. leaves nothing at the four leftover names (`<os>.new`, `<os>.old`, `<os>/cpu.new`, `<os>/cpu.old`):
   release 1's start recovery acts on exactly those names;
2. puts no link at `<os>`;
3. puts no marker file directly in `runtime/<family>/`;
4. puts no `cpu/…` keys in a main marker;
5. leaves no marker that release 1 would read as damaged in `<os>/` beside a leftover.

**Three more duties the pre-spawn check relies on** (T3.12's two reviews, Δ-61; §6.7 "The pre-spawn
check, as built"; also in [`data-contracts.md`](data-contracts.md)). A later version
1. puts no key into `binaries` that names anything but a file: release 1 counts a recorded folder or
   other non-file as a missing file, so the engines refuse that copy at every start;
2. puts no file under `cpu/`, `cpu.new/` or `cpu.old/` into a main marker, for every family (duty 4
   above, widened): release 1 sets those keys aside as a nested net's, so a main copy's own file there
   would never be checked;
3. records the program under exactly the name release 1 resolves for it (lower case, as
   `llama-server.exe`), and spells every key as the archive spells it: release 1 compares names case
   for case, while a Kit's file system may not (a map that spells the program otherwise is
   `marker-damaged`).

**Release rules for skills (F-25).** The new version bundles its app skills and never rewrites the drive's
`app-skills/` (W-24, §6.2), so release 1 always meets the skills its Kit shipped. A skill of a new
`kind` reaches release 1 only as a user skill; one that declares a well-formed
`compatibility.minAppVersion` (exactly `MAJOR.MINOR.PATCH`) above release 1 is counted as made for a
newer version, any other is invalid there. A `minAppVersion` is always plain `MAJOR.MINOR.PATCH`:
release 1 calls a skill with a suffixed, `+build`, `v`-prefixed or four-part minimum invalid, for ever,
and reads a part with a leading zero as its number. New frontmatter keys
freely. A new `disabled_reason` value is left alone by release 1 (the row stays off); only
`min_app_version` is ever switched back on. Further duties, from the code as built (T2.7's F-23/F-25
reviews, `f23f25-disposition.md`; T2.14's review 2, R2-1 (d)):
- the minimum lives at exactly `compatibility.minAppVersion`, in `---` YAML frontmatter, in one
  spelling: a top-level `minAppVersion` or `min_app_version` is an unknown key and the skill is used,
  and with both spellings inside `compatibility` the camel-case one wins (MJ-6; the both-spellings case
  rests on an ordinary probe, not a golden);
- a new value of a closed set release 1 reads (an `analysis` mode, a tool, a permission value) only
  behind `minAppVersion`: release 1 otherwise accepts the skill and drops the value, so it runs as
  plain instruction text without the mode, tool or permission it was written for (MJ-3);
- a skill a later version wants release 1 to call "made for a newer version" has frontmatter release 1
  can parse and a well-formed minimum; as an import package it stays inside release 1's other limits
  (1 MiB per file, 200 files, 8 MiB in all, an archive stored or deflated, no ZIP64), since only the
  file-type and depth checks give way to `needsNewerApp` (R1 re-check N-1); a known-kind package with a
  minimum above and a `.js` beside it reads "needs a newer version" too (N-2);
- a later version writes a `disabled_reason` whenever it switches a skill off: release 1 reads an app
  row that is off with a `NULL` reason, never written since, as its own version gate's, and switches
  it on at a known app version (R2 M-3);
- the columns release 1 rebuilds from a folder it can read (`title`, `version`, `kind`, `source`,
  `path`, `trusted_level`, `manifest_json`, and `unavailable_at` cleared) are a cache, never the place
  of a decision; among enabled, available rows of one declared id release 1 keeps one on and switches
  the others off as `duplicate`, which it never undoes; it deletes any `user-skills/.skill-import-*` and
  `.skill-backup-*` folder older than an hour at every reconcile; a column a later version adds needs a
  default, and a side table keyed by `install_id` tolerates an orphan, since release 1 deletes a user
  row outright (R2 m-3);
- `manifest_json` keeps `compatibility.minAppVersion` for a skill only the later version bundles, so
  release 1 can show "Needs newer app" instead of "Files missing" for its row (R1 MN-7);
- a later version's reconcile clears `unavailable_at` on a row release 1 marked for a newer-version
  folder, and never reads that mark as "the user's files are gone" (R2-1 (d));
- `skills.path` stays a bare folder name and `skills.source` `app` or `user`: release 1 removes files
  only for such a `user` row, and leaves them for any other (R2 M-2 as fixed);
- a skill is never renamed or given a new id in place (W-62 (a)): of two folders of one id, release 1
  gives the row to the first in sort order whatever their versions (an ordinary row,
  `skills-registry.test.ts`, not a golden; R1 MN-5), and a user skill with a new id comes back off as
  `unconfirmed` (MN-6).

**The scripts (W-62 (b), built in P2).** `fetch-models` and `verify-models` (both twins) skip a manifest
whose `role` their checkout's app does not know or whose `min_app_version` is above the checkout's
`apps/desktop/package.json` version, by the app's exact rule (never a `[version]` cast), each with
one line ("SKIP <id>: needs a newer HilbertRaum (…)"); `fetch-models` adds the count to its summary
line and exits 2 on `--only` of a model only such a manifest carries; `verify-models` prints the count,
judges no file of a skipped manifest (so `--strict` ignores its weight), leaves it out of
`config/checksums.json` (`--generate`), and fails `--kit` on any skip, so a sold Kit is never silently
smaller (the canonical gate refuses the same drive). They read the two keys at column 0, past a CRLF
and a leading byte-order mark; a `role` that is no string they skip as newer (the app drops such a
file; neither uses it). Both twins find a manifest whose extension is in any case (`.YAML`), as the app
does: the `.sh` twins match it case-blind since T2.7's fix round (MJ-5). They never validate a
manifest: one the app drops (a duplicate key, two documents, a merge key, a new enum value with no
minimum, `withdrawn: true`) they verify and plan to fetch, and the gate tool refuses it on a Kit (MN-2).
`committed-catalog.test.ts` holds the scripts'
flat read of every key they read to the YAML parser on every committed manifest; `script-drift.test.ts`
holds their role list to the app's and names the version source.

**Still owed:** the per-pull-request run of release 1's reader snapshot (§10.1) over every committed
manifest, skill and yaml block (T11.7, P11b); a change that makes release 1 drop a file fails it unless
the file carries `min_app_version` (manifests) or is a new kind bundled only (skills).

---

## 7. Workspace guards, the last-writer stamp, migrations

_Status: P2 as built (the vault guard and the start-path fixes from master, reviewed and fixed in P2;
the stamp of §7.4, the old-reader behaviors of §7.6 and the duty list of §7.7 built in P2), and P10
(planned). The goal: release 1 refuses what it cannot read, never damages what a
newer version wrote, says honestly when an upgrade failed, and records what a newer version needs to
know._

### 7.1 Done on master and frozen as built

- **The vault-format guard** (F-9, W-8, #845, PR #880) and **a newer working copy is kept** (W-66, #985,
  PRs #989 and #1007, with #973, #974 and #1001): §7.2.
- **An honest open failure** (#844, PR #871): a workspace that could not be opened answers
  `vault_open_failed` ("… The encrypted workspace on the drive was left as it was …"); "damaged" only for SQLite codes 11 and 26; a failed open
  never rewrites the `.enc`.
- **Why a skill is off** (#846) and **a model for a newer version** (#847): §6.11.

### 7.2 The vault-format guard, as built (F-9)

Recorded in full in [`security-model.md`](security-model.md) (the vault descriptor, the password
change, the working files) and [`data-contracts.md`](data-contracts.md) (the schema stamp). In short:
- a descriptor `version` above 2 (a number or a numeric string) is "newer" before any shape check; a
  known version with an unknown `kdf.algo` is "newer", and so is a key-derivation parameter above
  release 1's upper bounds (T2.9 R1-6; the bounds, lowered in P2's security round, are in §7.7); a
  rekey journal `version` above 1 is "newer" (`readVaultDescriptorChecked`, `vaultFormatVerdict`);
- the frame of `.enc` and of each stage a recovery would swap in: `HRAUMEN` followed by ASCII `2`–`9` is
  "newer", any other eighth byte is damage (`classifyFrameMagic`). **D-1, as built (PR #1030):** the
  stages read are the staged database, the `documents/` and `images/` stages found by scan (not behind
  a store folder that is a link, T2.9 R2-3), and the journal entries the start may act on, inside the
  workspace folder with no link on the way (`stagedRekeyFiles`). An entry outside the folder, or
  reached through a link, is not read for the verdict: a stage there in a newer frame is left with its
  journal at the unlock, and the unlock goes on (`finishOutOfStoreStages`);
- a plaintext working copy or `.recovery` whose header `user_version` exceeds the app's schema version
  is "newer", after three header checks that answer "no database" or "damaged" first (the magic, the
  page size, the schema format number: `probeDatabaseFile`, pinned by `unit/db-probe.test.ts`, "a file
  stamped above this build with %s: the header is judged before the stamp (F-27)");
- at the unlock, an open that SQLite calls damaged on a decrypted file whose stamp reads above this
  build's is "newer", never "damaged" (T2.9 R1-1; `openFailure`); without a higher stamp, a schema this
  SQLite cannot parse is W-68's own answer (§7.6);
- with anything newer, nothing is written, shredded or renamed; the answer is the existing
  `workspace_newer` with its copy (X01, §7.6). "Nothing written" holds after the judgements before it:
  at the unlock the rekey recovery and the #973, #1001 and #1027 checks of stages in doubt run first,
  and may delete or swap stages (T2.9 R2-9).
- **D-2, as built (#1027, PR #1031):** a staged database no journal entry vouches for rolls forward at
  the unlock only while it opens under the data key **and `.enc` does not**. When `.enc` opens under that
  key too, the stage is deleted (`superseded`) and the unlock opens `.enc`; a delete that fails leaves it
  (`left`), and the lock of that session deletes it (`resolveStageInDoubt`, `encOpensUnder`). A stage
  that opens can therefore be deleted: the duty this puts on later writers is in §7.7 ("Never `.enc`
  and a waiting database stage under the same data key").

### 7.3 The vault start path (G-43)

- **(a) A start whose journaled swap fails still serves the update path** (W-82, #1015 and #1024, as
  built on master: PRs #1030 and #1034). The start runs through a guarded runner; on a throw it logs a file
  error as its code and system call only, never its message (#956), and any other error with its message,
  removes the channels the partial start registered, and answers
  `start_failed` with a cause (`drive_not_writable`, `drive_full`, `other`). The update channels join
  that state (§3.5), and `update.log` records the failure's class (§8.2).
- **(b) The rekey journal is acted on only inside the workspace** (W-83, #1014, as built on master: PR
  #1030). A staged entry is acted on at the start only if it ends `.enc.new`, is a full path (on
  Windows with a drive letter or `\\`; T2.7's security round, `fullPathEntry`) and lies inside the
  workspace folder with no link on the way; every other entry is left and counted, and one that is not
  a full path is judged as outside (left for the unlock). An entry outside by its text is never touched
  on the disk, no `stat` and no `realpath` (T2.16 R1 B-4). The journal `version` stays 1. A staged
  database no admitted entry vouches for is left by the start for the unlock, which judges it under the
  data key (D-2, §7.2: `stageInDoubt`, `resolveStageInDoubt`).
- **P2's fix rounds of the start (T2.16; T2.7's security round)**, as built in `workspace-vault.ts`:
  - the workspace folder, the `logs/` folder and the `config/` folder are each tested for a link to a
    folder elsewhere (`folderAtItsName`, `configFolderLinked`). Behind a linked workspace folder the start
    runs no sweep, no stage scan and no rekey recovery; behind a linked `logs/` it removes no rotated log;
    behind a linked `config/` it neither writes nor removes the #875 marker. Each is noted in one
    content-free log line naming the folder kind (`linkedStartFolders`). Two steps still run behind a
    linked workspace folder: the salvage, which can rename a working file to `.recovery` (and shred an
    older `.recovery`) before any password (T2.15 R2 N-1), and the ZIM transient sweep, which removes
    only the app's own `library.<n>.xml` and `meta-<n>/` names (T2.7 security note). The passes after
    the right password run as before: they replay the journal's admitted entries with no key check
    after a database stage in doubt is settled (`recoverPendingRekey`, `applyPendingRekey`; T2.15
    re-check R1 N-3 = R2 N-2);
  - `folderContainment` compares `realpathSync.native` of a folder with the path expected under the base,
    so any reparse point that leads elsewhere reads `outside` (T2.16 R1 B-1);
  - the #911 salvage replays a `-wal` only into a regular file with one name that resolves inside the
    workspace (`replayMayWrite`, T2.16 R1 B-2); a staged entry whose name is a link or has a second name
    is left with its journal (R2 B4); a folder or link at `rekey-journal.json.corrupt` is never
    removed, and the journal goes to the first free `.corrupt-<n>` (R2 A1);
  - every write temp of the vault, and the log's, is created anew after whatever was at its name is
    removed by `lstat`, never through a link (`openWriteTemp`, used by `encryptFile`, `decryptFile`,
    `writeVaultDescriptor`, their async twins and `logging.ts`); the create refuses to open a database
    name that is a link or has a second name (`createMayOpenDatabase`), and on a build that allows no
    plaintext workspace it opens no database it finds: it sets the leftover files aside first
    (`setLeftoversAside`, §7.7 "Nothing of a later version's own under a name release 1 deletes or
    replaces").
- **(c) A documented residual** (G-43 (c)): a spent newer `.recovery` that is older than `.enc` stays on
  the drive unencrypted after a release-1 unlock. It needs a newer version that crashed while locking
  and then a "Go back"; it holds the user's own data on the user's own drive, and the newer version's
  next unlock removes it as spent (`unlockEncryptedVault`'s #985 branch keeps it only until then, or until
  a later failed lock's salvage replaces it). "Older" is judged by file time alone, so a copy or restore tool that
  gives `.enc` a later time makes a fresh newer copy read as spent (T2.9 R2-8).
  [`known-limitations.md`](known-limitations.md) records it, with the other limits of P2's reviews.

### 7.4 The last-writer stamp (G-9 (a), F-10)

As built in P2 (T2.2, in `main/services/db.ts`; CF-3 answered at P2's entry, Δ-P2-3):
- Release 1 creates a key–value table `schema_meta` (`key TEXT PRIMARY KEY, value TEXT NOT NULL`,
  `SCHEMA_META_DDL`) if it is absent and never deletes a key or a table it does not know.
- It writes **exactly one** key of its own, `last_writer`, and overwrites the whole value at every open
  (never "only when it differs"): `<app version>;<applied_through>` (`stampLastWriter`). `<app version>`
  is the app's `package.json` version (`app.getVersion()`, set once by `main/index.ts` before any
  database opens: `setStampAppVersion`); `<applied_through>` is a token without `;` whose meaning the
  migration framework defines (T10.3). Until P10 lands it is the constant `LAST_WRITER_APPLIED_THROUGH`
  (`interim`), which never ships: there is no release before release 1. `applied_through` is never a
  key of its own, and release 1 never sets `application_id`. Every other key name belongs to later
  writers (W-49); where the framework keeps its ledger of applied steps is T10.3's decision.
- The stamp is one transaction of its own after the refusal checks and the migrations, best effort: a
  failure is rolled back and reported as a content-free code (SQLite's code, a Node code,
  `no-app-version`, `stamp-ignored` for a write a trigger skipped, `stamp-in-transaction`), logged by
  the caller, and never fails the open. A stamp that failed at the open is tried once more at the lock,
  before the re-encryption, and at the exit lock (T2.2's fix round); a session that crashed keeps the
  stale value.
- A reader splits the value at the first `;` and reads anything outside the grammar (over 256
  characters, not printable ASCII, a space, an empty field) as "unreadable", never as an error
  (`parseLastWriter`). The value is a hint, never proof of who wrote last (§7.7).
- Every open writes now, so a second open of the same version leaves the file byte for byte only when
  the stamp already holds this build's value (a same-value upsert in WAL mode writes no frame; T2.2 S1).
- **Frozen for every later version:** `schema_meta`'s columns, primary key and constraints never change,
  and no later version puts a trigger on it; later versions add tables of their own. The golden fixture
  `tests/fixtures/schema-meta/` holds the table text, the row shape and the value grammar.
- The unlock line of `update.log` (as built in P3, T3.10; §5.3, §8.2) passes the value found before the
  overwrite (`previous`) through `parseLastWriter` and logs only the parsed, bounded fields (`writer`,
  `applied`): the unlock now opens through `openDatabaseWithStamp` (CF-23's P3 half).

### 7.5 The database version number and the oldest workspace (M-D1, M-D2)

- The workspace database's `user_version` means **"the oldest app that may open this"** (M-D2): today's
  rule, under which 0.1.60 and later refuse a workspace whose number is above their own
  ([`drive-layout.md`](drive-layout.md), "Updating a drive"). It is bumped only for a change an older
  build must not open.
- **v0.1.50**, the first public release, is the oldest workspace a new version must upgrade (M-D1); the
  history fixtures run from it to the latest release, v0.1.66 included.

### 7.6 Old-reader behaviors that only release 1 can provide

Each one ships in the oldest sold version because only that version meets the case. As built in P2,
except W-70 and W-68's startup-line half, as built in P3, and the part of W-68 marked P11b.

The ids C01–C09 and X01–X03 name texts of the app-update copy deck (a working paper outside the repo)
by their catalog keys: C01 `main.workspace.schemaUnreadable`; C02 `common.newerVersionText`; C03 and
C04 `packs.state.newerFormat` and `packs.state.newerFormatTitle`; C05 `packs.addFailed.newerFormat`; C06
and C07 `skills.reconcile.needsNewerApp.one` and `.other`; C08 `analysis.newerExtractorNote`; C09
`main.models.activeUnavailable` (P3); X01 `main.workspace.newer`; X02 `models.newerApp.hint`; X03
`skills.incompatible.title` (the same text as `main.skills.incompatible`).

- **A user skill for a newer version says so** (W-65, T2.14): a skill that fails validation while its
  frontmatter parses and carries a well-formed `compatibility.minAppVersion` above the running version
  is filed as `needsNewerApp` instead of the validator's messages (`failedSkillNeedsNewerApp`,
  `shared/skill-manifest.ts`; `discoverSkillsInDir`, `skills/registry.ts`). Settings → Skills counts such
  folders apart (`SkillReconcileStatus.needsNewerAppCount`) and says so in C06/C07 ("{count} skill on
  this drive was made for a newer version of HilbertRaum and is skipped. To use it, install the update
  in Settings → Updates."); the import preview and the install answer X03's text; an installed row whose
  folder now holds one shows "Needs newer app", not "Files missing" (§6.11). The start's log counts
  them apart from the folders it could not read (`main/index.ts`).
- **A schema this version can't parse says so** (W-68, T2.14): an unlock whose password verified and
  whose decrypted database fails with SQLite's "malformed database schema" (a CORRUPT code), on a file
  whose stamp is not above this build's, answers `workspace_schema_unreadable` with C01 ("Your password
  is correct, but this version of HilbertRaum can’t read the workspace. It was probably last used with
  a newer version. Your workspace is unchanged. …") instead of the damage copy (`sqliteSchemaUnreadable`,
  `db.ts`; `VaultSchemaUnreadableError`, `workspace-vault.ts` `openFailure`; `registerWorkspaceIpc.ts`).
  The decrypted copy is shredded, `.enc` and the descriptor stay byte for byte, the log and audit lines
  carry fixed words only. Unlock only, never the create form. Limits: the plaintext open
  (`openPlaintext`, a developer workspace) opens its database outside `openFailure`, so a malformed
  schema there never reaches C01 (T2.14 decision 6); damage inside a schema row's own text reads the
  same way (the deck's accepted point 1); the classifier's proving row runs on vitest's SQLite, so the
  phase exit's real-app unlock is its proof on Electron's (R1-7). **As built in P3**: release 1's SQLite
  version is in the startup line (`sqlite=`, from `process.versions.sqlite`, T3.2, §5.3), and the unlock
  line records a `workspace_schema_unreadable` refusal (T3.10, §8.2). **Still planned:** that version in
  the frozen register at the Kit tag, and from the first update on a per-pull-request check that runs
  every `CREATE` and `ALTER` text of the database code on exactly that SQLite (P11b).
- **Persisted message values** (W-69, F-26, T2.12): `shared/persisted-messages.ts` holds the keys whose
  English the workspace stores, an append-only alias table (`PERSISTED_ALIASES`, empty today) and the
  parser. The committed fixture `tests/fixtures/display-map/values.json` holds every English value each
  key ever had, oldest first, the seven keys release 1 acts on marked `actedOn`; it is in the golden
  manifest. Release 1's lookup also reads the coded form `hr:<key>?<name>=<value>&…` (whole string,
  percent-encoded values), maps a key it knows, and shows C02 ("This text comes from a newer version of
  HilbertRaum, and this version can’t show it.") for one it does not (`renderer/lib/displayMap.ts`).
  Release 1 originates no code. The grammar and the duties are in §7.7 ("Stored messages").
- **"Go back" leaves release 1 a state it can read** (W-70, as built in P3: T3.11 and its fix round,
  with the owner's rulings of 2026-11-25; T2.7's F-23 review 2, m-1, found the Home half):
  - **The stamp.** With `gpuAutoDisabled` release 1 stores the engine build it was set under:
    `gpuAutoDisabledEngine` = `{ version, backend }` from the install marker of `runtime/llama.cpp/<os>/`,
    or `null` when that is unknown; written before the flag in the same write, and rewritten on every
    set (`createGpuFailureRecorder`, `ownEngineBuild`, `runtime/gpu-failure.ts`). The own build is what
    that folder holds, not what the app pins.
  - **The re-arm.** At every session start (unlock, create, the plaintext start, after a healed "Check
    again"), after the #530 clear, release 1 clears a set flag, with its stamp and `gpuLastError`, when
    its own build differs from the stamp in `version` or `backend`, as exact text, not F-24's order
    (`healEngineLoadState`, `rearmGpuForOtherEngine`, `engine-health.ts`). A wrong re-arm costs one
    failed GPU start, which sets the flag again with this build's stamp.
  - **When the flag stays:** a missing or unreadable stamp, which is every workspace flagged before
    release 1 (owner: kept, so no GPU failure surprises the first start after the update; "Try GPU
    again" still clears it); an unknown own build (no marker the app can read, an `unreadable` one
    included, or a developer binary outside the folder); no engine.
  - **The clears.** "Try GPU again" and the #530 clear also clear the stamp, with no audit event. Every
    clear writes the flag first and the stamp last (the settings store writes key by key, with no
    transaction), so a write cut short leaves at worst a stamp beside a false flag, never a set flag
    without its stamp, which would never re-arm (T3.11's review R1-2).
  - **One Kit on two systems** (owner, 2026-11-25: "the Mac gets its GPU back"): the same engine version
    built for another system is another build (Metal against Vulkan), so a flag set on a Windows or Linux
    computer is re-armed on a Mac and the other way round; back on the first computer the card is tried
    once more, fails, and the workspace falls back to the processor by itself, after every visit to the
    other system. A known limit, pinned by a row; the stamp keeps its two fields and names no system; a
    per-computer flag would be the real fix (a follow-up candidate).
  - **C09.** After unlock, create or the plaintext start, the auto-start names an active model this
    version cannot list with C09 in the notice bar (`main.models.activeUnavailable`: "{model} isn’t
    available in this version of HilbertRaum, so it wasn’t started. Choose another model on the AI Model
    screen.", with "Go to AI Model"), once per unlocked session. "Cannot list" means that no entry of
    `discoverManifests().manifests` has the id (an id listed only under "Needs a newer HilbertRaum"
    included) and that the walk can say so: the id is in the walk's `unsupported` list, or the walk
    reported no error at all (`activeModelUnlisted`, `registerModelIpc.ts`). The auto-start then starts
    nothing, keeps `activeModelId` byte for byte and writes nothing: no settings row, no audit event, no
    `update.log` line.
  - **Not C09:** a listed model whose file is missing or whose role is another, a missing or unreadable
    definitions folder, a stored id that is not a string, and every manual start (today's behaviour:
    `main.models.unknown` for a manual start). The "no errors" rule is the conservative one (T3.11's S-1,
    accepted): the walk does not tell a read error from a parse, validation or duplicate error, so an id
    that no definition names gets no C09 while any other definition on the drive is invalid or a
    duplicate; the `unsupported` clause keeps the "Go back" case. With the auto-start switch off there
    is no notice at all, while Home still shows its no-model state (T3.11's fix round, S-3).
  - **Home.** For such a model Home shows its existing no-model state ("No model selected yet", the badge
    "Needs a model" and "Choose a model") instead of "Getting ready…" and the badge "Starting", from
    `AppStatus.activeModelUnavailable`, worked out once per unlocked session and model id (owner,
    2026-11-25: no new copy).
  - **Recorded limits** (also in [`known-limitations.md`](known-limitations.md)): on the plaintext start
    (developer builds only) C09 may reach no window, since the notice channel is not replayed, while
    Home's state still shows (T3.11's S-3); a C09 banner is dropped, like every `'models'` notice, when the
    chat engine's verdict heals in the same session; the flag carries an engine stamp, still no machine
    stamp. The data contracts are `AppSettings.gpuAutoDisabledEngine: EngineBuildStamp | null`
    (main-owned) and `AppStatus.activeModelUnavailable?: boolean`
    ([`data-contracts.md`](data-contracts.md)); the later-writer duty is in §7.7 ("Settings").
- **A knowledge pack in a newer ZIM format says so** (W-71, T2.14): release 1 reads the ZIM major version
  (a `uint16` at offset 4; `readZimHeader`, `zimFormatTooNew`, `ZIM_MAX_READABLE_MAJOR = 6`,
  `zim/identity.ts`). Above 6 a file is never handed to `kiwix-manage` or `kiwix-serve`: Add refuses it
  with C05 ("This archive uses a newer ZIM format than this version of HilbertRaum can read, so it
  wasn’t added. …"; add reason `newer-format`); a known row whose file is now such an archive is stored
  `unavailable_reason = 'newer_format'` and shows the chip "Newer format" (C03) with C04; a file on the
  drive no row knows gets no row; a chat turn records the outcome `newer-format` ("not searched: newer
  ZIM format"). A restarted `kiwix-serve` resolves the packs again first (T2.14 R1-1); the library file
  is not read again at the hand-off, so a file swapped between the resolve and the serve is not caught
  (R1-2).
- **Extractor versions** (G-34 (a), W-72, T2.13): release 1 re-extracts a bank statement or invoice only
  when its `extractor_version` is `NULL` or **lower** than its own (11 and 13). Equal is current; any
  other value (higher, a real, text) is a newer version's: its rows are served as they are, with C08 as
  the last line of every answer that shows them, never replaced or deleted by an extraction, and nothing
  that hangs off them is deleted by one (`EXTRACTOR_VERDICT_SQL`, `extractorVerdict`, `holdsNewerExtraction`,
  `skills/run.ts`; the document's delete and re-index still remove them, §7.7 "Extractions"). A
  deliberate rollback of a bad extractor ships a higher-numbered one.

### 7.7 Duties of every later writer of workspace data (F-27, W-64)

Release 1 is the oldest version that will ever open a workspace, and after a "Go back" it opens one a
newer version wrote. Its code can never be changed in the field. Each line below is a rule that code
relies on for ever: what release 1 does, and what every later version must therefore do or never do.
The list is frozen at M1 (F-27).
[`data-contracts.md`](data-contracts.md) ("Workspace data: duties of every later writer") holds the
same list in short form.

How to read a line: **Code** names the file and function release 1's behavior lives in, below
`apps/desktop/src/`. **Proof** names the test that pins it, below `apps/desktop/tests/`, by file and
row title. The bracket at the end names the source of the duty: "F-27 review" is the first review of
the list as T2.11 wrote it, "F-27 R1" and "F-27 R2" its two later reviews (each duty against the code;
what the list missed), all P2 working papers outside the repo. "The stamp" is the database's
`PRAGMA user_version`; "the data key" is the key a version-2 descriptor wraps. File names are those of
the workspace database, `hilbertraum.sqlite`.

Not here: the five duties release 1's own engine install relies on (F-24: leftover names, links and
marker files under `runtime/`) are in §6.11 ("Release rules for the AI engine"). The frozen rules of the
`skills` table (F-25: `disabled_reason`, the reconcile, the columns release 1 rebuilds), which are
workspace rows too, are in §6.11, except W-65's line in the group "Knowledge packs and skills" below.

**The database schema and SQLite**

- **Foreign keys onto release 1's tables never refuse a delete.** Release 1 opens the database with
  foreign keys on and deletes its own rows directly: a document with everything derived from it, a
  conversation with its messages, a project, a review, a statement, an invoice. A key that refuses such
  a delete makes it fail for the user, every time. A later version gives every foreign key onto one of
  release 1's tables `ON DELETE CASCADE` (or `SET NULL`), and keeps what must outlive release 1's
  delete in a table with no foreign key onto release 1's rows (see "Extractions").
  Code: `main/services/db.ts` `applyPragmasAndMigrations`; `main/services/ingestion/index.ts`
  `deleteDocument`, `purgeDocumentDerivatives`; `main/services/chat.ts` `deleteConversation`.
  Proof: `integration/document-delete-derivatives.test.ts`, "TEETH: without the ordered cleanup, the
  un-cascaded FK blocks the delete"; `integration/collections.test.ts` (the version-skew cascade rows).
  [W-64]
- **Release 1's own statements keep succeeding.** Release 1 writes its tables with explicit column
  lists, and at every open it creates again any of its tables, columns and indexes that is missing
  (`CREATE TABLE IF NOT EXISTS`, `ensureColumn`). A change to one of its tables can therefore break its
  writes every time: a `NOT NULL` column with no default, a `UNIQUE` index its rows can violate, a
  `CHECK` or `STRICT` typing its values can fail, a trigger that raises. A table of its own that is
  dropped or renamed comes back empty, and so does a column it adds by `ensureColumn`: release 1 reads
  `NULL` there and writes there. A column of a table's first definition does not come back (the table
  is there, so nothing is created): release 1's statements that name it fail with "no such column", and
  when one of its indexes names it, the open's `CREATE INDEX IF NOT EXISTS` fails and every unlock
  answers "Could not open". So does an object of a later version under one of release 1's names in
  another kind: a view left at the name of one of its tables (`CREATE TABLE IF NOT EXISTS` passes over
  it, then `CREATE INDEX` and `ALTER TABLE` fail), or a table, index or trigger at the name of one of
  release 1's of another kind. Below a higher stamp a later version changes release 1's tables only by
  adding columns that are nullable or have a default, adds only tables, indexes and triggers release
  1's writes cannot trip, and names none of them as release 1 names its own. Anything else ships with
  a higher stamp (the line on schema text, below).
  Code: `main/services/db.ts` `SCHEMA`, `ensureColumn`, `applyPragmasAndMigrations`; the `INSERT`
  statements of `main/services/ingestion/index.ts` and `main/services/chat.ts`.
  Proof: `unit/db-user-version.test.ts`, "an existing pre-stamp database (version 0) upgrades in place;
  every later open writes the stamp again, never user_version" (the re-creation); no row yet feeds a
  later version's constraint to release 1's writes, drops a column of a first definition or leaves a
  view at a table's name (the view case was probed on Node 24.13.0's SQLite in the review). [F-27
  review M-4; F-27 R1 m-2, R2 m-6]
- **Times in release 1's columns are `toISOString()` text.** Release 1 writes the times it stores (its
  `created_at`, `updated_at` and other `…_at` columns, all `TEXT`) as `new Date().toISOString()`
  (`2026-11-25T10:00:00.000Z`) and orders and compares stored times as
  text: the turns of a chat ("`messages` rows keep their rowids"), a document's newest statement or
  invoice ("A document's newest row is the newer version's"), the activity log it prunes
  ("`runtime_events` is a short log"), the reset of work left in progress (`updated_at < ?`). A later
  version writes every time in a column release 1 reads in that form: another form sorts out of turn
  in release 1, so a row is reset, served or pruned when it should not be.
  Code: `main/services/chat.ts` (the turn queries, `ORDER BY created_at, rowid`);
  `main/services/skills/run.ts` `latestBankStatementId`; `main/services/audit.ts` `pruneAuditEvents`;
  `main/services/ingestion/index.ts` `reconcileStuckDocuments`. Proof: none for a time in another form.
  [F-27 R1 m-8]
- **Nothing in a schema object release 1 meets that its SQLite lacks.** Release 1 runs every statement
  on the SQLite built into its own runtime (the version is recorded at the Kit tag, §7.6). A trigger,
  generated column, `CHECK` or index expression on a table release 1 reads or writes runs inside
  release 1's own statements, so a function its SQLite lacks fails them. The same holds for a
  collation, a virtual-table module and an FTS5 tokenizer. In an index expression, a partial index's
  `WHERE` or a generated column, SQLite may resolve the name when it loads the schema, and the whole
  database then reads as damaged (the next line). A later version uses none of these.
  Code: `main/services/db.ts` `openReadWriteConnection`. Proof: none yet; the per-pull-request check of
  §7.6 (W-68, P11b) runs the schema texts on that SQLite, and confirms which case fails where. [W-64]
- **Schema text release 1's SQLite cannot parse ships only with a higher stamp.** Release 1 tells a
  newer database from a damaged one by one thing: the stamp is above its own (1). It reads the stamp
  from the file header before SQLite parses anything. Without a higher stamp, a schema its SQLite
  cannot parse fails every read of the schema: release 1's unlock refuses the workspace with
  `workspace_schema_unreadable` and C01 (W-68, §7.6), and its start discards a failed lock's working
  copy as damaged, so that unlock then says "Your workspace is unchanged" under the "changes were lost"
  notice (T2.14 R2-7: the known result of breaking this rule). A later version ships such text (a newer clause in
  a table, an index, a trigger or a generated column) only together with a higher stamp. It raises the
  stamp only for a change release 1 must not open (§7.5): this one, a file-format change (the next
  line), and a change release 1's own statements cannot survive (the line on its own statements,
  above). Above its own stamp release 1 opens nothing.
  Code: `main/services/db.ts` `SCHEMA_VERSION`, `probeDatabaseFile`, `applyPragmasAndMigrations`;
  `main/services/workspace-vault.ts` `openFailure`, `preserveNewerPlaintext`.
  Proof: `integration/workspace-newer.test.ts`, "encrypted: a newer database whose schema this SQLite
  cannot parse is refused as newer, never damaged; every file byte for byte";
  `integration/workspace-vault-format-guard.test.ts`, "a working copy or .recovery a newer build stamped
  is kept, never discarded (#985)"; `integration/workspace-ipc.test.ts`, "an unlock whose schema this
  SQLite cannot parse answers workspace_schema_unreadable with fixed log and audit words (W-68)".
  [W-64, #985; T2.14 R2-1 (e)]
- **A database file release 1's SQLite refuses to open also carries a higher stamp.** The same rule for
  the file format: header byte 19 (the read version) above 2, or any other SQLite-level format change,
  is "newer" to release 1 only through the stamp, and "damaged" without it.
  Code: `main/services/workspace-vault.ts` `openFailure`; `main/services/db.ts` `probeDatabaseFile`.
  Proof: `integration/workspace-newer.test.ts`, "encrypted: a newer database in a file format this
  SQLite refuses (header byte 19 above 2) is refused as newer, never damaged". [F-27 (f)]
- **Three header fields no stamp excuses.** Release 1 judges them before it reads the stamp: the file
  starts with the 16 bytes `SQLite format 3` and a NUL and is at least 100 bytes long (else a working
  copy or a `.recovery` is "no database", and release 1 shreds it as a leftover; a decrypted `.enc`
  without them reads as damaged); its page size is a power of two from 512 to 65,536; its schema format
  number (header byte 47) is at most 4 (else "damaged"). A later version never writes a workspace
  database outside these three.
  Code: `main/services/db.ts` `probeDatabaseFile`. Proof: `unit/db-probe.test.ts` pins "no database"
  (an empty file, noise, the magic alone) and a schema format above 4 as damaged, and "a file stamped
  above this build with %s: the header is judged before the stamp (F-27)" pins all three checks, the
  page size included, on a file stamped above release 1's.
  [W-64: "never a schema format above 4"; T2.11 S-2]
- **`ocr_meta_json` keeps `pageCount` and `textPageCount`.** At every open release 1 looks at each
  document that has `ocr_json`. When the sidecar `ocr_meta_json` does not parse with `pageCount` (a
  whole number above 0) and `textPageCount` (a whole number from 0 to `pageCount`), release 1 writes
  the sidecar again from `ocr_json`, with its own six fields only. It also writes the sidecar whole
  when it runs OCR on the document or re-indexes a photo. A later version keeps both fields valid in
  every such sidecar, and expects a field of its own there to last only until one of those writes.
  Code: `main/services/db.ts` `backfillOcrMeta`; `main/services/ingestion/ocr-meta.ts` `parseOcrMeta`,
  `ocrMetaFromJson`; `main/services/ingestion/index.ts` `setDocumentOcr`, `setPhotoOcrMeta`.
  Proof: `integration/ocr-meta-list.test.ts`, "a sidecar written before #576 (blank pages counted as
  recognized) is re-derived at open". [W-64; F-27 review m-11]
- **`last_writer` is a hint in a fixed shape; `schema_meta` never changes shape.** Release 1 overwrites
  the whole `last_writer` value at every open, best effort, and reads a value as "unreadable" (never an
  error) unless it is at most 256 characters of printable ASCII with no space, with a non-empty field
  on each side of its first `;`. A later version writes it in that shape, keeps data of its own under
  other keys (release 1 never deletes a key it does not know), never changes the table's columns or
  puts a trigger on it (§7.4), and never takes the value as proof that no older version wrote since:
  release 1 writes data also when its stamp could not be written.
  Code: `main/services/db.ts` `stampLastWriter`, `parseLastWriter`, `SCHEMA_META_DDL`.
  Proof: `integration/db-schema-meta.test.ts`, "N3: a later build's richer last_writer is overwritten
  whole by one open, and the open hands back the value it found", "N5: a key and a table this build does
  not know survive two opens, value for value", and the "reading a last_writer value" rows.
  [F-27 (g), F-10]

**The vault, the journal and stages**

- **A new vault format is one release 1 refuses.** Before it writes anything, at every start and
  unlock, release 1 refuses as "newer": a descriptor `version` above 2 (a number or a numeric string),
  a `kdf.algo` it does not know, a rekey journal `version` above 1, and a frame that starts `HRAUMEN`
  plus a digit 2 to 9 at `.enc` or at a staged file (`*.enc.new`). It reads the frame of those files
  only. So: a new key derivation is a new `kdf.algo` value; a new frame for the database is `HRAUMEN2`
  to `HRAUMEN9` (any other eighth byte reads as damage), and after those a higher descriptor version.
  A stage in a new frame locks release 1 out of the whole workspace until it is gone. Below a higher
  descriptor version, release 1 checks the descriptor's shape before its `kdf.algo`: `mode`
  `encrypted`, a `kdf` object, a non-empty `saltB64` and `verifier`, and under version 2 a `dataKey`.
  A new derivation that drops one of them (a key wrapped by a device, no salt) reads as an unreadable
  key file, and the unlock asks for it to be restored: such a change raises the descriptor version.
  Code: `main/services/workspace-vault.ts` `vaultFormatVerdict`, `readVaultDescriptorChecked`,
  `stagedRekeyFiles`; `main/services/security/crypto.ts` `classifyFrameMagic`.
  Proof: `integration/workspace-vault-format-guard.test.ts`, "a vault a newer build wrote is refused at
  startup and at unlock, and left byte for byte (#845)"; no row feeds a new `kdf.algo` without one of
  the shape's fields. [W-64, F-9; F-27 R1 m-1]
- **A workspace keeps `config/workspace.json`, whatever its format.** Release 1 knows that a workspace
  exists by two files only, `config/workspace.json` (in any form: one it can read, one it cannot, one
  in a newer format) and `workspace/hilbertraum.sqlite.enc`, or by a stage or journal it refuses as
  newer (the line above). With none of them it reports no workspace and offers to create one,
  in the same folders: its start deletes `hilbertraum.sqlite.enc.new` (the line on stages, below), and
  its create refuses what a newer version stamped at the database's names (#985), sets aside what else
  it finds there on a build that allows no plaintext workspace (`setLeftoversAside`), and writes its
  own descriptor and `.enc` beside whatever else a later version keeps there. A later
  layout that moves or renames both files (a descriptor per profile, a database split in parts) still
  keeps a file at `config/workspace.json` that release 1 refuses (the line above): otherwise a "Go
  back" offers a second, empty workspace over it.
  Code: `main/services/workspace-vault.ts` `WorkspaceController.vaultExistsOnDisk`, `getState`,
  `createEncryptedVaultOnDisk`. Proof: `integration/workspace-vault.test.ts`, "a working database with
  its -wal and -shm and no key file: the create moves the three aside unchanged and starts an empty
  workspace (F-3)"; no row has a later layout without both files. [F-27 R1 M-3]
- **Stored document and image copies stay `HRAUMEN1` while the descriptor version is 2.** Release 1
  does not read the frame of a stored copy (`documents/<id><ext>.enc`, `images/<id><ext>.enc`) at the
  start or the unlock: it opens the workspace. A copy in another frame then fails wherever release 1
  decrypts it. A re-index, an OCR run or "Re-index all" marks that document failed, with an English
  reason, and takes it out of search; its preview and export fail, and that image session does not
  open. A new frame for stored copies needs a descriptor version above 2.
  One exception, benign: beside a stage in doubt the unlock reads the stored copy under the data key
  (`judgeSidecarStage`, `finishOutOfStoreStages`); a stored copy in a newer frame there throws, and the
  stage is left (T2.11 re-check n-4).
  Code: `main/services/workspace-vault.ts` `vaultFormatVerdict` (what it reads), `decryptFileAsync`;
  `main/services/ingestion/index.ts` `prepareDocument`; `main/services/ingestion/engine-failure.ts`
  `failureRowMessage`. Proof: `integration/workspace-vault-format-guard.test.ts`, the row "a staged
  document copy in a newer frame beside a v2 descriptor, no journal" (a stage is refused); no row yet
  feeds a stored copy in a newer frame. [F-27 review M-2]
- **Key-derivation parameters stay inside what release 1 derives under descriptor version 2.** Release
  1 accepts `scrypt` or `argon2id` only inside its bounds: key length 32; scrypt `N` a power of two from
  1,024 to 2^22, `r` 1 to 32, `p` 1 to 16; argon2id `m` 8 to 2^20 KiB (1 GiB), `t` 1 to 8, `p` 1 to 16.
  Inside them it derives only where its two libraries do. Scrypt runs with `maxmem` 256 MiB and needs
  `N` below 2^(16·`r`): it derives exactly when `N`·`r` is below 2^21 and, with `r` 1, `N` is at most
  2^15 (Node's check under OpenSSL is 128·`r`·(`N` + `p` + 2) bytes at most 256 MiB, which for these
  values is the same region; Electron's BoringSSL counts `N` + `p` + 1 blocks, the same region again).
  So `N` 2^17 with `r` 8, or 2^19 with `r` 3, derives, and 2^18 with `r` 8, 2^20 with `r` 2, or 2^16 and
  above with `r` 1 does not. Argon2id (`@noble/hashes`) needs `m` at least 8·`p` (`m` 8 to 127 with `p`
  16 fails) and a salt of at least 8 bytes (release 1 writes 16). The argon2id upper bounds were lowered
  in P2's security round (owner, 2026-11-25), so a descriptor inside
  them cannot keep an unlock attempt busy for many minutes (the worst case inside them measured about
  55 s of main-thread work on the reviewer's box, longer on a slower laptop; T2.7 security re-check 1);
  every descriptor a published release wrote (argon2id `m` 19,456, `t` 2, `p` 1) is far inside them. A parameter above its upper bound reads as
  "newer", refused before anything is written: a later version that needs more raises the descriptor
  version. One below a lower bound, of another type, or another key length fails the unlock as "Could
  not open", after the start's steps have run; its error names the type only. So does a descriptor
  inside the bounds that release 1 cannot derive with: it is not "newer", and every release-1 unlock of
  it fails as "Could not open" after the start's steps and the unlock's rekey recovery have run
  (nothing is lost, and the newer version still opens it). A later version that wants release 1 to
  open the workspace stays inside the region release 1 derives.
  Code: `main/services/security/crypto.ts` `KDF_UPPER_BOUNDS`, `validateKdfBounds`,
  `kdfParamAboveBounds`, `deriveKey` (the `maxmem` of each call). Proof: `unit/crypto.test.ts` (the
  out-of-bounds table); `unit/crypto-argon2-maxmem.test.ts`; `integration/workspace-vault-format-guard.test.ts`,
  the row "a failed lock’s leftovers beside a v2 descriptor whose argon2id m is above this build’s
  bound". No row derives at a value inside the bounds that release 1 cannot derive: the corners above
  were run on Node 24.13.0 (OpenSSL) in P2's docs round; Electron's BoringSSL region follows from its
  memory check and was not run (a named proof gap). [W-64; T2.9 R1-6 as
  built; T2.7 security L-1; F-27 R1 M-1]
- **No field that matters under descriptor version 2 or journal version 1.** Release 1 builds the
  descriptor anew from its six fields (`version`, `mode`, `kdf`, `saltB64`, `verifier`, `dataKey`), with
  its own default key derivation, at every password change, and a version-1 journal anew from its three
  (`version`, `staged`, `remove`) whenever it settles one. A field it does not know is gone after that.
  A later version never adds one that matters there: it raises the version, which release 1 refuses.
  Code: `main/services/workspace-vault.ts` `buildEnvelopeDescriptor`, `rewrapVaultKey`,
  `settleRekeyJournal`, `writeRekeyJournal`. Proof: `integration/password-change.test.ts`, "a legacy
  scrypt vault silently upgrades to Argon2id under DEFAULT_KDF" (the rebuild), "a descriptor field this
  version does not know is gone after a password change (F-27 (d))" and "a journal it rewrites keeps
  only its three fields: one this version does not know is gone (F-27 (d))". [F-27 (d); T2.11 S-3]
- **A stage counts only once its version-2 descriptor is on the drive.** Under a version-1 descriptor
  release 1 rolls every stage back: it deletes each staged file and the journal. With no descriptor, no
  `.enc` and no journal, its start deletes `hilbertraum.sqlite.enc.new` and that file's `.tmp`. A later
  version never relies on a stage before the version-2 descriptor that wraps the stage's data key is
  written (that write is the commit point).
  Code: `main/services/workspace-vault.ts` `recoverPendingRekey`, `discardPendingRekey`,
  `discardOrphanedStage`. Proof: `integration/password-change.test.ts`, "changePassword — crash at every
  journal cut, every ciphertext class (#241)"; `integration/workspace-vault-format-guard.test.ts`, "a
  create cut short leaves its stage on an empty drive: the start removes it, and a workspace put back
  later opens". [W-64: "never stage before the descriptor exists"]
- **Every stage release 1 can roll forward without a key check is under the data key the descriptor
  wraps.** Under a version-2 descriptor release 1 rolls two kinds of stage forward at the start,
  before any password and with no key check: one a journal entry vouches for (it shreds the file at
  the target name and renames the stage onto it), and one no entry vouches for whose target is gone
  (`.enc` missing for the database stage, the stored copy missing for a document or image stage). A
  later version lists in a journal, and leaves beside a missing target, only stages made under that key.
  Code: `main/services/workspace-vault.ts` `recoverPendingRekey`, `applyPendingRekey`, `stageInDoubt`,
  `sidecarStagesInDoubt`.
  Proof: `integration/password-change.test.ts`, "changePassword — crash at every journal cut, every
  ciphertext class (#241)"; `integration/workspace-vault-format-guard.test.ts`, "a stage whose stored
  copy is gone: the start renames it into place, as before". [F-27 (a)]
- **A journal entry vouches only by a full path inside the workspace folder, with no link on the way.**
  To release 1 a version-1 entry lists a stage only when it ends `.enc.new`, is the stage's full path
  (compared resolved, and case-folded on Windows), and lies inside the workspace folder on the disk:
  no folder between the workspace folder and the file is a symbolic link or a junction, or resolves
  elsewhere. An entry by a relative name, under another drive root or through a link vouches for
  nothing: the stage is then judged as journal-less (the next two lines), and a stage outside the
  folder is acted on only at the unlock, when the open database lists its stored copy. A later version
  writes entries only in that form.
  Code: `main/services/workspace-vault.ts` `planRekeyJournal`, `insideWorkspace`, `folderContainment`,
  `pathKey`, `finishOutOfStoreStages`. Proof: `integration/password-change.test.ts`, "rekey journal —
  entries outside the workspace (#1014)"; `integration/vault-start-links.test.ts`.
  [Δ-P2-2 (D-3), #1014]
- **Never `.enc` and a waiting database stage under the same data key.** At the unlock release 1 judges
  a `hilbertraum.sqlite.enc.new` no entry vouches for, beside an `.enc` that is there. It rolls the
  stage over `.enc` when the stage opens under the data key and `.enc` does not. It deletes the stage
  when both open (it reads `.enc` as the newer copy), and when the stage does not open. A later version
  never writes `.enc` under a data key while a stage made under that key still waits beside it, and
  never makes a stage under the key `.enc` already opens with. Either copy can be the one lost: release
  1's unlock deletes such a stage when no entry vouches for it, with whatever only it holds; and its
  start rolls one a journal entry vouches for over `.enc` with no key check, so a newer `.enc` is lost.
  Code: `main/services/workspace-vault.ts` `stageInDoubt`, `resolveStageInDoubt`, `encOpensUnder`.
  Proof: `integration/workspace-vault-format-guard.test.ts`, "a staged database no rekey journal vouches
  for (#973)"; `integration/vault-recovery-guards.test.ts`, "a password change whose staged database
  cannot be moved into place (#1027)" and "a stale staged copy the unlock cannot delete: the workspace
  opens at .enc, and the lock of that session deletes the stage (#1027)". [Δ-P2-2 (D-2), #1027; F-27 (b)]
- **No file named `*.enc.new` in `documents/` or `images/` that is not a stage, under the data key the
  descriptor wraps, of the stored copy of that name.** One no entry
  vouches for: with its stored copy gone, release 1's start renames it into place; beside a stored
  copy, the unlock swaps it in only when it opens under the data key and the stored copy does not, and
  deletes it otherwise (also when its length differs from the stored copy's, or another name shares its
  file).
  Code: `main/services/workspace-vault.ts` `scannedSidecarStages`, `sidecarStagesInDoubt`,
  `judgeSidecarStage`. Proof: `integration/workspace-vault-format-guard.test.ts`, "staged document and
  image copies no rekey journal vouches for (#1001)". [W-64: "never leave a `*.enc.new` release 1 can
  meet unless …"]
- **`hilbertraum.sqlite.recovery` is a plaintext SQLite copy that a failed lock or a crash left, and
  nothing else.** At the unlock, after the password, release 1 does one of four things with a file at
  that name. Stamped above its own and possibly the freshest copy (not older than `.enc` by file time,
  or `.enc` missing): it refuses the unlock and writes nothing after that (the steps before the
  password check, the rekey recovery among them, may have written; §7.2). Stamped above its own and older than
  `.enc`: it leaves the file, unencrypted, and opens `.enc`. A database it can read that is newer than
  `.enc` (or `.enc` missing): it encrypts the file over `.enc` and shreds it. Anything else (older, or
  no SQLite database): it shreds the file. And a start that keeps a working copy first shreds whatever
  is at the name. A later version keeps the file a plaintext SQLite database, leaves one only after a
  failed lock or a crash (it is the workspace unencrypted on the drive), and puts nothing else there.
  Code: `main/services/workspace-vault.ts` `unlockEncryptedVault`, `recoveryMayBeFreshest`,
  `preserveNewerPlaintext`, `keepOnlyCopy`. Proof: `integration/workspace-vault-format-guard.test.ts`, "a
  .recovery newer than .enc: the unlock refuses it before anything is written, every file byte for
  byte" and "a .recovery older than .enc (a spent leftover): the unlock opens the workspace and leaves
  the copy byte for byte"; `integration/vault-recovery-guards.test.ts`, "`.recovery` guards". [F-27 (c),
  (e); W-64]
- **A session that ended without a lock is lost at any release-1 start.** At every start of an
  encrypted workspace where it sweeps (it runs no sweep behind a workspace folder that is a link),
  release 1 shreds the working file `hilbertraum.sqlite`, its `-wal` and `-shm`, and
  `hilbertraum.sqlite.tmp`. It keeps the working file (as `.recovery`) in two cases only. One: the
  file is newer than `.enc`, has no `-wal` or `-shm` beside it and reads as a database. Two: `.enc` is
  missing and no staged `hilbertraum.sqlite.enc.new` file lies beside it; release 1 then first replays
  the `-wal` into the file, and keeps it when it reads as a database (a damaged one is discarded; a
  `-wal` the replay cannot empty, or may not write, blocks the start with nothing removed; T2.11
  re-check n-1). With a staged file there, the stage is the snapshot and the working file is
  shredded. A live write-ahead log beside an `.enc` is shredded whatever the stamp says. A later version
  cannot promise crash recovery on a drive release 1 may still open.
  Code: `main/services/workspace-vault.ts` `WorkspaceController.runStartSteps`,
  `preserveNewerPlaintext`, `keepOnlyCopy`, `shredStalePlaintext`.
  Proof: `integration/workspace-vault.test.ts`, "CODE-1b: a mid-session crash leftover (live -wal/-shm) is still shredded — the documented power-cut
  trade-off" and "#892: live sidecars beside the session’s working file %s: swept as before, and the
  notice". [W-64]
- **The working database stays in WAL mode, and no session relies on `hilbertraum.sqlite-journal`.**
  Release 1 runs the workspace database in WAL mode (every build since before v0.1.50) and tells a
  clean close from a crash by the `-wal` and `-shm` alone. A rollback journal is no name its start
  knows: the sweep leaves a `hilbertraum.sqlite-journal`, and the salvage can keep a working file
  beside one (no `-wal` or `-shm`) as `.recovery` without it. Its unlock shreds the journal before it decrypts
  `.enc`, since SQLite would play it back into that fresh copy at the open's first read (pages of a
  later session mixed into the snapshot, or "damaged" on an intact `.enc`). The one exception is an
  unlock that has just rolled `.recovery` forward: the copy it decrypts is then that kept working file,
  and SQLite plays the journal back into it at the open. A create on a build that allows no plaintext
  workspace sets the journal aside with the working file, its `-wal` and `-shm` (the line on names,
  below: since P2's docs round, before which SQLite deleted it unshredded at the create's open). A later version runs the working database in WAL mode in every session and
  never relies on a `-journal` surviving a release-1 start or unlock: a session it ends mid-transaction
  in another journal mode is lost in release 1, as the line above says of any session that ended
  without a lock, or comes back without that transaction.
  Code: `main/services/workspace-vault.ts` `unlockEncryptedVault` (the `-journal` shred before the
  decrypt), `cleanSidecars`, `preserveNewerPlaintext`, `setLeftoversAside`; `main/services/db.ts`
  `applyPragmasAndMigrations` (`PRAGMA journal_mode = WAL`).
  Proof: `integration/workspace-vault.test.ts`, "a hot -journal a rollback-mode session left beside an
  intact .enc: the unlock removes it first and opens the snapshot, never damaged (F-27 R1 M-2)" and "a
  torn working file with its own hot -journal, kept as .recovery: the unlock rolls it forward and leaves
  the journal for SQLite to play back (F-27 R1 M-2)" and "a working database with a hot -journal, its
  -wal and -shm, no key file (%s): the create sets all four aside together and deletes nothing".
  [F-27 R1 M-2, m-12; T2.D S-b]

**File names in the workspace**

- **No stored file in `documents/` or `images/` has a name that holds `.parse` or ends `.tmp`.** At
  every start of an encrypted workspace where it sweeps (not behind a workspace folder, or one of the
  two folders, that is a link), before any password, release 1 overwrites and removes every file
  directly in those two folders whose name passes one of the two tests; it uses such names only for
  transients. A later version stores nothing it wants kept under such a name, and adds no readable
  file type whose stored copy (`<id><ext>`, `<id><ext>.enc`) would get one.
  Code: `main/services/workspace-vault.ts` `shredStalePlaintext`; `main/services/ingestion/index.ts`
  `prepareDocument` (the stored copy's name); `main/services/ingestion/parsers/index.ts`
  `supportedExtensions`. Proof: `integration/workspace-vault.test.ts`, "shredStalePlaintext sweeps
  crash-left .parse/.tmp transients under documents/ AND images/, keeping stored copies";
  `integration/repo-hygiene.test.ts`, "no stored copy takes a name the start sweep shreds (app-update
  F-27, W-64)", which fails when a readable file type would give its stored copy such a name. The row
  builds the name `<id><ext>[.enc]` itself: it does not bind the naming in `prepareDocument`, and the
  image copies are outside it. [W-64]
- **The stored-copy columns name only that row's own copy.** Release 1 shreds the file those columns
  lead to when it lies in the store folder, with no check that the file is the row's own. Deleting a
  document shreds the copy its resolver finds (`documents/<stored_name>` when `stored_name` is a bare
  name that starts with the row's id, otherwise the file at the recorded `stored_path`) only when that
  file is inside `documents/`, judged from the workspace folder with no link on the way; else only the
  row goes. In an encrypted workspace a re-index that finds a copy in the store whose name does not end
  `.enc` encrypts it to `<that path>.enc`, points the row there and shreds the file it found; a
  plaintext copy outside the store counts as no copy: the re-index imports the original into the store
  again, or fails as its source missing, and writes or removes nothing outside the store. A row whose id
  is not a bare name fails as its source missing before any store path is built. Deleting an image
  session, or clearing the image history, shreds `images/<stored_name>` only for a bare name inside
  `images/`. Behind a `documents/` or `images/` folder that is a link to a folder elsewhere nothing is
  shredded. And every read that finds the copy elsewhere than the row says rewrites `stored_path` and
  `stored_name`. A later version keeps `documents.stored_name` the bare name `<id><ext>[.enc]` of that
  row's own copy, `stored_path` a path to that same file, `documents.id` a bare name, and
  `image_sessions.stored_name` a bare name in `images/` that only that session uses. It never points a
  row at a shared copy in the store: release 1 would destroy it.
  Code: `main/services/ingestion/stored-copy.ts` `locateStoredCopy`, `resolveStoredCopy`;
  `main/services/ingestion/stored-copy-leaf.ts` `canonicalLeafFor`, `storedCopyLeaf`;
  `main/services/workspace-vault.ts` `storeHoldsFile`; `main/services/ingestion/index.ts`
  `deleteDocument`, `prepareDocument` (the id check, the legacy-migration branch);
  `main/services/vision/history.ts` `storedImageToShred`, `deleteImageSession`, `clearImageSessions`.
  Proof: `integration/stored-copy-portability.test.ts`, "T3: shreds the stored copy after the store dir
  moved (privacy, not disk space)" and "T3c: never shreds a file belonging to a DIFFERENT document";
  `integration/image-history.test.ts`, "shreds the stored image and CASCADE-removes its turns" and "a
  row whose stored_name leads out of the store: the row goes, the file it names stays (F-3)";
  `integration/document-delete-derivatives.test.ts`, "a row whose stored_path names a file outside the
  store: the row goes, the file stays byte for byte (F-3)" and the linked-store rows (N-2);
  `integration/encrypted-documents.test.ts`, "a legacy row whose stored_path names a plaintext file
  outside the store: the re-index leaves that file (F-3)" and "a row whose id leads out of the store:
  the re-index writes nothing outside it and the file there stays (N-3)". [F-27 review M-3; the guard
  in release 1, FU-P2-6, built in P2's security round; S-b; N-2; N-3]
- **A later version removes its own orphans.** Release 1 deletes only the files it knows: a document's
  stored copy when the document is deleted, an image session's when the session is. A file a later
  version keeps for a row in a form release 1 does not know stays behind when release 1 deletes the row.
  Code: `main/services/ingestion/index.ts` `deleteDocument`; `main/services/ingestion/stored-copy.ts`
  `locateStoredCopy`. Proof: none yet (`integration/document-delete-derivatives.test.ts` shows release 1
  shredding its own copy, not that it leaves every other file). [W-64: "stored copies are swept by the
  newer version"]
- **Nothing of a later version's own under a name release 1 deletes or replaces.** Beside the names
  above, in `workspace/`: `hilbertraum.sqlite.enc.tmp` and `hilbertraum.sqlite.tmp` (removed and written
  anew by every lock and every unlock: since P2's security round every write temp is removed by its
  name, a link as the link, and created anew, `openWriteTemp`),
  `hilbertraum.sqlite.enc.new.tmp` and `rekey-journal.json.tmp` (removed at every start and unlock),
  at a create on a build that allows no plaintext workspace, a leftover `hilbertraum.sqlite` with its
  `-wal`, `-shm` and `-journal` moved together to the first suffix free for all four (`.quarantine`, then
  `.quarantine-<n>`, n from 1 to 64) and a `hilbertraum.sqlite.recovery` to the first free
  `hilbertraum.sqlite.recovery.quarantine[-<n>]` (never over anything there; with none free the create
  fails and writes nothing; `setLeftoversAside`),
  `rekey-journal.json` (rewritten or removed as stages settle), `rekey-journal.json.corrupt` (a regular
  file there is replaced by a journal release 1 cannot parse; with something else at that name the
  journal goes to the first free `rekey-journal.json.corrupt-<n>`, n from 1 to 64), and in
  `zim-transient/` every `library.<n>.xml` and `meta-<n>/` (removed at the app's start, at lock, at
  quit and at every session start). In `config/`: `workspace.json.tmp`
  (removed and written anew at every create and password change), `working-copy-lost.json.tmp` (removed and written
  anew when release 1 records a lost session), `working-copy-lost.json` (replaced when release 1 records
  one, and removed once it reads as release 1's own: `"v": 1` with a text `enc`). In `documents/` and
  `images/`: `<stored copy>.tmp`. In `logs/`: `app.log.enc` and its `app.log.enc.tmp` (written anew
  whenever release 1 saves its log, unless the file is in a newer frame), `app.1.log.enc` and its
  `app.1.log.enc.tmp` (replaced when the log rotates, unless in
  a newer frame, and removed when a journal's `remove` list names a file of that name), and a plain
  `app.log` or `app.1.log` (shredded on an encrypted workspace). And `workspace/hilbertraum.sqlite-journal`
  (shredded by an unlock, or set aside by a create: the line on WAL mode, above).
  Code: `main/services/workspace-vault.ts` `openWriteTemp`, `encryptFile`, `decryptFile`,
  `setLeftoversAside`, `recoverPendingRekey`, `clearRekeyJournal`,
  `quarantineName`, `settleRekeyJournal`, `writeVaultDescriptor`, `writeWorkingCopyLostMarker`,
  `removeWorkingCopyLostMarker`, `judgeSidecarStage`, `removeRotatedLog`; `main/services/logging.ts`;
  `main/services/zim/transients.ts` `cleanupZimTransients`.
  Proof: `integration/password-change.test.ts`, "a journal that cannot be parsed is quarantined as
  .corrupt, never deleted; in-store classes still roll forward" and "the rotated log is deleted by the
  v1→v2 change (nothing reads it) and untouched by a v2 re-wrap"; `integration/workspace-vault.test.ts`,
  "the rekey journal's write temp is never written through a link (#1014)";
  `integration/workspace-vault-destruction.test.ts`, "a marker an older build left behind after it
  locked again (another snapshot now) is stale: no notice, and removed"; `unit/zim-transients.test.ts`,
  "removes the actual library build and meta dir in BOTH workspace modes and leaves every neighbour
  byte-identical"; `unit/logging.test.ts`, "rotates the encrypted log to app.1.log.enc once it grows
  past MAX_BYTES" and "shreds a stale plaintext app.log left by an older build on first encrypted
  attach". [F-27 (e); T2.11 re-check n-5]

**Rows release 1 reads, resets and creates again**

- **`documents.status` holds only release 1's seven values.** They are `queued`, `extracting`,
  `chunking`, `embedding`, `indexed`, `failed` and `deleted`. Release 1 reads any other value as
  `failed`, searches and scopes only `indexed` documents, and offers "Try again" on a failed row
  whose reason it cannot name; that re-index removes the document's statements and invoices (see
  "Extractions"). Release 1 never stores `deleted` (it builds that status in memory for a row that is
  gone), but it hides a stored `deleted` row from its lists: such a document is out of search, cannot
  be deleted by the user there, and keeps its stored copy and chunks. A later version keeps a state of
  its own in a column of its own.
  Code: `main/services/ingestion/index.ts` `toStatus`, `listDocuments` (`status != 'deleted'`);
  `main/services/rag/index.ts` and `main/services/skills/scope-documents.ts` (`d.status = 'indexed'`);
  `renderer/screens/documents/format.tsx` `isRetryableFailure`. Proof: none yet for a value release 1
  does not know. [F-27 review M-5 (a); F-27 R2 m-7]
- **Work left in progress is reset by release 1.** Whenever its documents list is read while nothing
  of its own runs, release 1 resets what it finds in progress. A document that is `queued`,
  `extracting`, `chunking` or `embedding` becomes `failed` with the reason "interrupted". A
  `tree_status` of `building` and an `extract_status` of `extracting` become `pending`. A `skill_runs`
  row that is `started` and was created before the app started becomes `failed`. A later version never
  leaves a row in one of these states for work it means to resume itself.
  Code: `main/ipc/registerDocsIpc.ts` (the `listDocuments` handler); `main/services/ingestion/index.ts`
  `reconcileStuckDocuments`, `reconcileStuckTrees`, `reconcileStuckExtracts`;
  `main/services/skills/run.ts` `reconcileStuckSkillRuns`. Proof: `integration/docs-ipc.test.ts`,
  "reconciles a prior-run stuck document and flags a stale-embedding document (M5 + M7)";
  `integration/whole-doc-analysis.test.ts`, "reconcileStuckTrees flips a stale building tree to pending
  (resumable)". [F-27 review M-5 (b)]
- **A document's title keeps its file extension.** On every import and re-index release 1 takes the
  extension of `documents.title` to pick the parser, the MIME type and the stored copy's name. It never
  renames a document itself. A title without its extension, or with another one, makes every release-1
  re-index of that document fail as a type it cannot read, or read it as the wrong type.
  Code: `main/services/ingestion/index.ts` `prepareDocument`; `main/services/ingestion/parsers/index.ts`
  `selectParser`. Proof: `integration/ingestion.test.ts`, "marks an unsupported file type as failed"; no
  row yet renames a title. [F-27 review M-5 (c)]
- **Chunk ids do not survive a release-1 re-index.** Every release-1 re-index of a document ("Re-index",
  OCR, "Re-index for deep index", "Re-index all") deletes its `embeddings`, `chunks`, `tree_nodes` (with their edges),
  `extraction_records` and statements and invoices, sets its `tree_status` and `extract_status` to
  `stale` where one was set (a `NULL` stays `NULL`), and writes the chunks again under new random ids. The text can differ from before: an OCR run
  adds pages, and a re-index whose stored copy is gone imports the original file again. A later
  version's own derived data is not told. So whatever a later version derives from a document's text or
  keys by a chunk, tree node or extraction record id either hangs off `chunks(id)` or `documents(id)`
  with `ON DELETE CASCADE` (it then goes with the re-index), or is keyed to the document and a position
  of its own and checked against `documents.fully_chunked` (release 1 writes the time of every
  successful index there) before it is used; a state column of its own is never the only proof that
  such data is current. A later version that stores its vectors under a new model id makes release 1
  offer this re-index for every document ("Search", below).
  Code: `main/services/ingestion/index.ts` `prepareDocument` (the chunk-replace transaction),
  `finalizeDocument` (`fully_chunked`). Proof: `integration/ingestion.test.ts`, "re-indexes a document,
  replacing its chunks"; `integration/whole-doc-analysis.test.ts`, "re-index tears the tree down
  (stale), and a rebuild reuses the cache despite chunk-id churn"; no row hangs a later table off a
  chunk. [F-27 R1 M-4, R2 M-2]
- **A document release 1 could not have indexed leaves search at any release-1 re-index.** The re-index
  sets the document to `extracting` first and fails it (`failed`, with one of release 1's own reasons)
  for a file above its size limits (1 GiB, 64 MiB for the text formats), a type it has no parser for,
  more than 1,000 chunks, or a parser's cap or timeout. Its stored copy and its old chunks stay, but
  release 1 searches only `indexed` documents, and for a type it cannot read it offers no retry. "Re-index
  all" runs this over every document. A later version that adds a file type or raises a limit knows
  this; when it meets such a row back from release 1 it indexes the document again itself.
  Code: `main/services/ingestion/index.ts` `prepareDocument` (the size check, `selectParser`, the
  over-cap gate, the catch that stores `failed`); `main/services/ingestion/limits.ts`
  `DEFAULT_INGESTION_LIMITS`; `main/services/ingestion/chunker.ts` `MAX_CHUNKS_PER_DOCUMENT`. Proof:
  `integration/ingestion-limits.test.ts`, "M13/C4: re-indexing an over-cap document fails BEFORE
  deleting its existing chunks, and clears fully_chunked"; `integration/ingestion.test.ts`, "marks an
  unsupported file type as failed". [F-27 R2 M-4]
- **A row of a new kind never goes into `messages`.** To release 1 every `messages` row whose `kind`
  is not `'compaction'` is a message of the chat: it lists it and, through the `messages_fts_ai`
  trigger, finds it in chat search; it sends it to the model when its `role` is `user` or `assistant`,
  and lists any other role as `system`, not sent. A regenerate takes the chat's last listed row: when
  that is not an `assistant` row, it deletes nothing and answers after it. The newest `'compaction'`
  row of a chat (by rowid) is the chat's summary: release 1 puts its `content` into the prompt as the
  summary and skips every turn up to its `covers_through_rowid` (`NULL` reads as 0, nothing skipped).
  A later version keeps a tool call, a hidden note or any other new kind of row in a table of its own,
  and writes a `'compaction'` row only as release 1 reads one: plain summary text in `content` that
  covers every turn up to `covers_through_rowid`, newest last.
  Code: `main/services/chat.ts` (every transcript query filters `kind IS NOT 'compaction'` and nothing
  else; `rowToMessage`, `listConversationTurns`, `getLatestCheckpoint`, `deleteLastAssistantMessage`);
  `main/services/db.ts` `MESSAGES_FTS_TRIGGERS`. Proof: `integration/conversation-search.test.ts`
  and `integration/chat-compaction.test.ts` pin the one kind release 1 knows; no row yet feeds another
  kind, role or compaction form. [F-27 review M-6; F-27 R1 m-3, R2 m-5]
- **`messages` rows keep their rowids.** Release 1 orders the turns of a chat by `created_at` and then
  by the table's implicit `rowid`, and a checkpoint names the last row it covers by that rowid
  (`covers_through_rowid`). A later version never renumbers them: no rebuild of `messages` that does
  not copy `rowid`, and no `VACUUM`, which may renumber an implicit rowid (a snapshot by `VACUUM INTO`
  is §7.8's question). Release 1 itself gives one row a new rowid: the answer a failed regenerate puts
  back (the next line).
  Code: `main/services/chat.ts` (the queries ordered by `m.rowid`, and those that read
  `covers_through_rowid`). Proof: `integration/chat-compaction.test.ts` (the checkpoint rows); no row
  yet renumbers a rowid. [F-27 review M-6; F-27 R1 m-11, R2 m-4]
- **What hangs off a chat's last answer does not survive a release-1 regenerate, a failed one
  included.** A regenerate deletes the chat's last answer (the delete cascades) and, when the new answer
  fails, is stopped before its first token, or is cut by a model stop, a lock or a quit, inserts the old
  row again: the same `id` and `created_at`, release 1's 17 columns only, its `result_tables` rows, and a
  new rowid. A successful regenerate removes the row for good. (One with a review on it is refused.) A
  later version keeps what must survive that in a table of its own, keyed by the message `id`, with no
  foreign key onto `messages`, and removes its own orphans; a column of its own on `messages` reads
  `NULL` (or its default) on a row put back; it never names a `messages` row by rowid except as release
  1's checkpoints do.
  Code: `main/services/chat.ts` `deleteLastAssistantMessage`, `restoreMessage`;
  `main/ipc/chat-stream.ts` (the regenerate's restore legs). Proof:
  `integration/regenerate-result-table-restore.test.ts`, "a regenerate whose grounded generation FAILS
  restores the table byte-identically", "a Stop BEFORE the first token restores the table
  byte-identically" and "CONTROL — a SUCCESSFUL regenerate still drops the old table (the answer was
  replaced)"; no row feeds a later version's column or table. [F-27 R2 M-1]
- **A chat's scope narrows only through release 1's fields of `scope_v2_json`.** Release 1 reads
  `collectionIds`, `documentIds`, `packIds`, `includeArchived` and `documentsOff` there and ignores
  every other field. A scope a later version narrows only by a field of its own (tags, folders, an
  exclude list, a date range) is, to release 1, an object with empty lists: the explicit "All
  documents", so release 1 answers that chat from the whole library. Its next scope change stores its
  own fields only, and the later field is gone. A later version resolves a narrowing of its own into
  `documentIds` (or `collectionIds`) as well, or accepts that.
  Code: `main/services/collections.ts` `parseDocumentScope`; `main/services/chat.ts`
  `serializeDocumentScope`. Proof: `integration/zim-regressions.test.ts` (the `documentsOff` parse rows);
  no row feeds a field release 1 does not know. [F-27 R2 M-8]
- **The two built-in collections exist, and "in no collection" does not survive a release-1 open.** At
  every open release 1 creates a collection of `type` `library` and one of `type` `temporary` when
  there is none, and files into the Library every `indexed` document that has no membership and a
  `NULL` `origin_json`. A later version expresses "filed nowhere" in another way. Any `origin_json`
  that is not `NULL`, whatever its shape, keeps a document out of that backfill (it is the backfill's
  test for a generated document): a later version that stores a new kind of origin there gives each such document
  that must be filed a membership row itself, or accepts that release 1 shows it in no collection.
  Code: `main/services/db.ts` `seedCollections` (`d.origin_json IS NULL`). Proof:
  `integration/collections.test.ts`, "seeds exactly one Library and one Temporary, undeletable +
  idempotent on re-open" and "files indexed non-generated unfiled docs into Library; skips generated +
  unindexed". [F-27 review m-12; F-27 R2 re-check 1 n-2]
- **Every place a document is filed is a `document_collections` row.** Release 1's "Delete project
  with its documents" deletes, with its stored copy, every document of that project that has no
  `document_collections` row for another collection (a Library member is never deleted so). A later
  version that files documents by any other means (a table of its own for folders, tags or shared
  spaces, a nested project, a link from a chat) also keeps a membership row release 1 can see for each
  document that must survive that delete.
  Code: `main/services/collections.ts` `projectOnlyDocumentIds`; `main/ipc/registerCollectionsIpc.ts`
  (the delete handler, which runs `deleteDocument` on each). Proof:
  `integration/collections-ipc.test.ts`, "delete-project "withDocuments" never deletes a Library member
  (C2)"; no row files a document by another means. [F-27 R2 M-5, R1 m-6]
- **A new shape of stored JSON is a new column.** Release 1's re-index of a PDF reuses the recognized
  pages in `documents.ocr_json`: a `pages` list whose entries have a whole-number `pageNumber` and a
  text `text`. In another shape it finds no page: in a PDF with a text layer the text of the scanned
  pages is gone from the index without a word; a PDF that is all scan fails the re-index as a scan, so
  it leaves search and "Make searchable" is offered again (T2.11 re-check n-2). The other JSON columns
  it reads tolerantly read as absent in a shape it does not know. And release 1 writes these JSON
  columns whole whenever it writes them, so a field of a later version's there lasts only until then:
  `conversations.scope_v2_json` and `scope_json` (every scope change), `documents.summary_json` (every
  summary), `tree_meta_json` (every deep-index build), `scanned_pages_json` (every PDF re-index),
  `ocr_json` (every OCR run), `pending_destination_json` (cleared when the document is filed),
  `messages.skill_offer_json` and `evidence_reviews.freshness_ack_json`.
  Code: `main/services/ingestion/index.ts` `parseOcr`, `prepareDocument`;
  `main/services/ingestion/parsers/pdf.ts` (the scan check, `PDF_SCAN_DETECTED_MESSAGE`); the writers
  of those columns (`chat.ts`, `collections.ts`, `ingestion/index.ts`, `analysis/tree-build.ts`,
  `analysis/node-vectors.ts`, `evidence-pack/freshness.ts`). Proof:
  `integration/ocr-task.test.ts`, "preview shows the recognized per-page text and re-index reuses it (no
  re-OCR)"; no row yet feeds another shape or a field of a later version's. [F-27 review m-11; F-27 R2
  m-1]
- **A column release 1 reads as a closed set holds only release 1's values.** Release 1 reads any other
  value as its default, acts on it so, and stores its own value over it when the user acts:
  `documents.lifecycle` (anything but `temporary` and `archived` is `permanent`, and only `archived` is
  kept out of search, so a document a later version marks as binned, hidden or expired is searched and
  quoted); `evidence_reviews.status` (anything but `ready` is `draft`: editable, and "Mark ready" stores
  `ready` over it); `evidence_review_items.decision` (`not_reviewed`, which keeps a review from being
  ready), `kind` (`block`), `block_kind` and `evidence_review_links.reviewer_relation` (none),
  `link_origin` (`reviewer`); `conversations.mode` (`chat`); `messages.role` (`system`, above);
  `messages.truncated_cause` (`context`: "raise the context size"); `documents.tree_status` and
  `extract_status` (a value release 1 does not know reads as no tree, or no extraction, in its
  documents list, and its re-index sets any value that is set to `stale`, a `NULL` staying `NULL`);
  `collections.type` (a type release 1 does not know is passed on as it is, and only `library` and
  `temporary` behave specially; whether a collection can be deleted, with its documents, is its
  `builtin` flag, not its type); and every
  `image_sessions` row is an image session ("Clear history" deletes every row and shreds each bare
  `stored_name` in `images/`). A later version puts a new state, kind or cause into a column or table
  of its own; a document that must stay out of release 1's answers is `archived` in
  `documents.lifecycle`, the one value release 1 keeps out of search.
  Code: `main/services/collections.ts` `docLifecycle`, `rowToCollection`, `deleteCollection` (the
  `builtin` check); `main/services/retrieval-scope.ts`
  (the `archived` exclusion); `main/services/evidence-reviews.ts` `normalizeStatus`, `normalizeDecision`,
  `normalizeItemKind`, `normalizeBlockKind`, `normalizeLinkOrigin`, `normalizeRelation`;
  `main/services/chat.ts` `rowToConversation`, `rowToMessage`, `parseTruncationCause`;
  `main/services/ingestion/index.ts` `treeStatusOf`, `extractStatusOf`, `prepareDocument` (the reset to
  `stale`); `main/services/vision/history.ts` `clearImageSessions`. Proof: none feeds a value release 1
  does not know. [F-27 R2 M-7, R1 m-7; R2 re-check 1 n-1; R1 re-check 1 r-1, r-2]
- **`runtime_events` is a short log, not a store.** Whenever release 1 records an event and the table
  would hold more than 5,250 rows, it deletes all but the newest 5,000, ordered by `created_at` as text
  and then rowid, whatever the event type. Its Settings → Diagnostics "Export" writes every kept row's
  `message` and `metadata_json` as stored to a plaintext file the user picks (`activity-log.json`), and
  the list shows an `event_type` it does not know by its raw name. A later version writes `created_at`
  as `toISOString()` does, puts no content, name, path or secret into `message` or `metadata_json`,
  picks type names that read well raw, and keeps nothing there that it needs later (a history it must
  keep, such as §8.6's update events beyond release 1's 5,000 newest, is a table of its own).
  Code: `main/services/audit.ts` `recordEvent`, `pruneAuditEvents`, `AUDIT_MAX_ROWS`,
  `AUDIT_PRUNE_SLACK`; `main/ipc/registerAuditIpc.ts` (the export);
  `renderer/screens/settings/DiagnosticsTab.tsx` `auditLabel`. Proof: `integration/audit.test.ts`,
  "recordEvent prunes back to the ceiling once an insert crosses ceiling + slack"; no row prunes a later
  version's event. [F-27 R1 M-5, R2 M-6]

**Stored messages**

The app stores some of its own messages as text in the workspace: a failed document's reason, the fixed
answers, default titles, the benchmark warnings (§7.6, F-26).

- **A code names only a key release 1 knows, with release 1's placeholders under release 1's names.**
  Release 1 reads a stored string as a code only when the whole string is `hr:<key>`, with an optional
  `?<name>=<value>&…` whose values are percent-encoded as `encodeURIComponent` writes them. It shows the
  message when `<key>` is in its own catalog and every placeholder of that key's English is given under
  release 1's name for it (`ext`, `mbps`, `model`, `tps`, `library` in the five stored messages that
  have one). For any other well-formed code (a key it does not know, a placeholder missing, a parameter
  given twice, a value that does not decode) it shows "This text comes from a newer version of
  HilbertRaum, and this version can’t show it." A later version codes only release 1's keys in that
  form; for any other message, plain English reads better in release 1 than that line.
  Code: `shared/persisted-messages.ts` `CODE_RE`, `codeMessage`; `renderer/lib/displayMap.ts`
  `classifyServerCopy`. Proof: `unit/display-map.test.ts`, "a stored code this version knows reads as
  its key (F-26)", "a stored code this version does not know reads as the newer-version line (F-26,
  C02)", "what is a code is decided on the whole string (F-26)". [F-26; T2.12 R2 m-2, m-3, b-4]
- **Release 1's whole catalog is a frozen namespace.** A code may name any key of release 1's catalog,
  and release 1 shows that key's text for it. A key that is ever coded is never renamed, removed or
  given another meaning.
  Code: `shared/persisted-messages.ts` `codeMessage`. Proof: `unit/display-map.test.ts`, "every key of
  the catalog can be written as a code (F-26)". [T2.12 R2 m-4 = R1 m-3]
- **A plural key is coded with its concrete form, and values are shown as given.** Release 1 looks the
  coded key up as it is: it picks no plural form for a code, so a base key without its form (`.one`,
  `.other`) is a key it does not know. It puts each value into the text unchanged, empty and multi-line
  ones included.
  Code: `shared/persisted-messages.ts` `codeMessage`; `shared/i18n/index.ts` `t`.
  Proof: `unit/display-map.test.ts`, "names any key of this version’s catalog, reads in an English UI,
  and percent-decodes its values". [T2.12 R1 m-4, m-6]
- **The seven messages release 1 acts on are never reworded.** Release 1 does more than show them:
  `main.ingest.pdfScanDetected` (the row is offered "Make searchable", not a retry),
  `main.ingest.imageNeedsOcr` (the photo remedy), `main.ingest.fileTooLarge`,
  `main.ingest.tooManyChunks`, `main.ingest.unsupportedType` (no retry is offered),
  `main.chat.defaultTitle` (the first message renames the chat), `main.benchmark.warnSlowRead` (a fresh
  reading replaces the line). It knows each by its one English value or by its code. A later version
  that needs other words adds a new key.
  Code: `main/services/ingestion/index.ts` (`scanDetected`); `renderer/screens/documents/format.tsx`
  `isRetryableFailure`; `main/services/chat.ts` `maybeSetTitleFromFirstMessage`;
  `main/services/benchmark.ts` `upsertSlowReadWarning`. Proof: `unit/display-map.test.ts`, "the keys
  marked actedOn are exactly the ones release 1 acts on" and "a key release 1 acts on keeps its one
  value". [F-26; T2.12 R2 M-5]
- **The English of a stored message stays readable for ever.** Release 1 knows a stored message by its
  English at the Kit tag. When a later version changes that English, the old value joins the alias
  table in the same change, and no alias is ever removed. That rule keeps release 1's rows readable in
  later versions. The other way round, release 1 shows a later version's reworded English as it is:
  untranslated, under the failure lead, and never acted on. A later version that wants release 1 to
  translate a message stores the code of release 1's key.
  Code: `shared/persisted-messages.ts` `PERSISTED_ALIASES`, `buildPersistedMessageParser`.
  Proof: `unit/display-map.test.ts`, "each history ends with the current English, and its earlier values
  are exactly the key’s aliases"; the fixture `fixtures/display-map/values.json`. [F-26]
- **A key never switches between plain text and a template.** The alias rules refuse an old template
  as the alias of a plain key, and an old plain text as the alias of a template key that has a
  placeholder now. A later version adds a new key instead.
  Code: `shared/persisted-messages.ts` `buildPersistedMessageParser`. Proof: `unit/display-map.test.ts`,
  the alias-refusal tables under "an old value kept in the alias table reads as its key (F-26)".
  [T2.12 re-check 2, R1]
- **A stored message or code fits in 4,096 UTF-16 units.** Release 1 reads a longer string as no stored
  message: it shows it as it is and acts on nothing in it.
  Code: `shared/persisted-messages.ts` `MAX_STORED_LENGTH`. Proof: `unit/display-map.test.ts`, "a stored
  string longer than 4,096 units is no persisted message (F-26)". [F-26; T2.12 R1 M-1]
- **Release 1 originates no code, and versions before it show a code as it is.** A later version stores
  a code only where it accepts that v0.1.66 and older show the raw `hr:…` text.
  Code: none writes one. Proof: `unit/display-map.test.ts`, "this version never writes a code (F-26,
  D-9)". [T2.12 D-9, R2 m-5, b-6]
- **Never a failure release 1 does not know, plain or coded, whose re-index would lose something.** On
  a failed document release 1 offers "Try again" for every reason it cannot name: a code it does not
  know, and any plain text that is none of its own. That re-index runs release 1's own import,
  replaces the reason, and removes what was derived from the document (see "Extractions"). And a
  slow-read warning in a code release 1 does not know stays beside release 1's fresh one.
  Code: `renderer/screens/documents/format.tsx` `isRetryableFailure`; `main/services/benchmark.ts`
  `upsertSlowReadWarning`. Proof: `unit/documents-format.test.ts`, "a failure stored as %s: retry
  offered %s"; `integration/benchmark.test.ts`, "upsertSlowReadWarning owns the slow-read warning in its
  coded form too". [T2.12 b-5; F-27 review M-5]
- **A failed document's reason never reads as one of release 1's old raw failures.** At every engine
  health check release 1 rewrites the reason of failed documents that match its texts from before
  those messages existed: a reason that starts `llama-server exited before becoming healthy` and reads
  as a load failure, eight exact texts of the search model (such as `terminated`, `fetch failed`, `The
  operation timed out.`), a llama-server start failure, and a reason that starts `Embedding request
  failed: HTTP `, `Embedding count mismatch:`, `Embedding dimension mismatch:` or `Embedding response
  mixes indexed and unindexed entries`. A later version stores none of these as a reason of its own.
  Code: `main/services/ingestion/engine-failure.ts` `rewriteEngineFailureRows`,
  `rewriteSearchModelFailureRows`, `LEGACY_SEARCH_MODEL_TEXT`; `main/services/engine-health.ts`.
  Proof: `integration/engine-health.test.ts`, "rewrites failed rows holding the raw loader line, leaves
  others alone, and is idempotent" and "rewrites the raw search-model failures, leaves every other row
  alone, and is idempotent". [F-27 review M-5 (d)]

**Extractions (bank statements and invoices)**

- **The two extractor numbers only rise.** Release 1's are 11 (bank statements) and 13 (invoices). A
  number is never used again for different output, and a deliberate rollback of a bad extractor ships a
  higher number.
  Code: `main/services/skills/tools/bank-statement.ts` `BANK_EXTRACTOR_VERSION`;
  `main/services/skills/tools/invoice.ts` `INVOICE_EXTRACTOR_VERSION`.
  Proof: `unit/skills-bank-statement-tool.test.ts` and `unit/skills-invoice-tool.test.ts` (the pinned
  numbers). [G-34; T2.13 (a)]
- **The stamp is a plain integer, and never `NULL` or a lower number on rows a later version wants
  kept.** Release 1 reads `extractor_version` as one of three. `NULL` or an integer below its own: it
  extracts the document again and replaces every statement or invoice of that document, with what
  hangs off them. An integer equal to its own: it reuses the rows. Anything else (a higher integer, a
  real, text, a blob): it serves the rows as stored, with a one-line note, and never extracts over that
  document.
  Code: `main/services/skills/run.ts` `EXTRACTOR_VERDICT_SQL`, `extractorVerdict`,
  `holdsNewerExtraction`, `runDomainExtractionInner` (the guard). Proof: `integration/skills-run.test.ts`,
  "G-34 (a) — the extractor-version verdict, both tables: NULL or lower re-extracts, equal is current,
  anything else is newer" and "G-34 (a) — no bank extraction ever runs over a newer version’s
  statement"; `integration/skills-invoice.test.ts`, "G-34 (a) — no invoice extraction ever runs over a
  newer version’s invoice". [G-34 (a); T2.13 (e)]
- **Anything that hangs off a statement or invoice needs that row stamped above release 1's number
  first.** A row with release 1's own number is "equal" to release 1: its Extract buttons replace the
  document's rows, and the corrections on them go too.
  Code: `main/services/skills/tool-runs.ts` (the two Extract runs, `replaceExisting`);
  `main/services/skills/run.ts` `deleteBankStatementsForDocument`, `deleteInvoicesForDocument`.
  Proof: none yet for an equal stamp: the rows of `integration/skills-run.test.ts`, "G-34 (a) — no bank
  extraction ever runs over a newer version’s statement", show the guard holding for a newer stamp
  only. [T2.13 (b); R1 M-4]
- **A user's own choice is never kept only in a column release 1 writes.** On a newer version's rows
  release 1 still writes `bank_transactions.category_id`, `bank_statements.categorized_by_model`,
  `bank_transactions.reconciled` and `invoices.totals_reconciled` when the user runs Categorize, asks a
  category question or runs a check. And release 1 never reads `bank_corrections`: a corrected figure
  it should show is written into the row's own column.
  Code: `main/services/doctasks/handlers/categorize.ts`; `main/services/skills/run.ts`
  `persistCategorization`, `runBalanceValidation`; `main/services/skills/invoice-run.ts`
  `runInvoiceTotalsValidation`. Proof: `integration/skills-run.test.ts`, "$name runs on a newer
  version’s statement as stored (no re-extract)"; `integration/skills-analysis-bank.test.ts`, "a category
  question on a newer reading writes labels and changes no amount, row or correction". [T2.13 (c), D-4]
- **Release 1's delete and re-index remove every statement, invoice and correction of the document, at
  any version.** Six actions do it: deleting the document, "Re-index", OCR, "Re-index for deep index",
  "Re-index all", and deleting a project with its documents.
  Code: `main/services/skills/run.ts` `purgeSkillDataForDocument`; `main/services/ingestion/index.ts`
  `purgeDocumentDerivatives` and the chunk-replace transaction of `prepareDocument`.
  Proof: `integration/invoice-audit-ia1.test.ts`; `integration/document-delete-derivatives.test.ts`.
  [T2.13 (d), D-6, R1 M-3]
- **Corrections live where release 1 never deletes them.** A later version keeps a user's corrections
  in a table release 1 does not know, with no foreign key onto release 1's statement or invoice rows (a
  cascading key would make release 1's re-index delete them), keyed by the document and a stable row
  identity. It removes its own orphans after release 1 deletes a document.
  Code: `main/services/skills/run.ts` `purgeSkillDataForDocument` (what release 1 deletes: its own
  tables only). Proof: none yet for a re-index or a delete; `integration/db-schema-meta.test.ts`, "N5: a
  key and a table this build does not know survive two opens, value for value", shows only that such a
  table survives an open. [T2.13 (g'), D-7]
- **Doubt is said only through the values release 1 knows.** Release 1 hedges an invoice answer only on
  exactly `'suspect'` and `'suspect-confirmed'` in `invoices.text_quality`, compared exactly
  (`'SUSPECT'` reads as normal text); any other value reads as normal text. Two sibling columns of
  statements and invoices are read the same closed way. In `date_order_inferred` only `'default'` adds
  the date caveat (`'evidence'` and everything else add none). In `dropped_row_count` a number above 0
  takes back the "whole document" claim, and `NULL` reads as 0.
  Code: `main/services/skills/analysis/invoice.ts` `loadInvoiceMeta`;
  `main/services/skills/analysis/bank-statement.ts` `loadDateOrderInferred`, `loadDroppedRowCount`.
  Proof: `integration/skills-analysis-invoice.test.ts` (the text-quality rows); no row yet feeds a
  value release 1 does not know. [T2.13 (f), R2 M-3; F-27 review m-10]
- **A document's newest row is the newer version's.** Release 1 shows the statement or invoice picked
  by `ORDER BY created_at DESC, id DESC`, compared as text. A later version writes `created_at` in
  release 1's form (`toISOString()`), so its row sorts first, and never leaves an older-version or
  `NULL`-stamped row as the latest beside a newer one: release 1 would serve that older reading for
  good, since its guard keeps it from reading the document again.
  Code: `main/services/skills/run.ts` `latestBankStatementId`; `main/services/skills/invoice-run.ts`
  `latestInvoiceId`. Proof: `integration/skills-analysis-bank.test.ts` and
  `integration/skills-analysis-invoice.test.ts`, the rows of "… a newer version’s … is served as
  stored, C08 its last line (G-34 (a))". [T2.13 (h); R1 M-1 = R2 M-1, R2 N-2]
- **Rows a later version writes pass release 1's row schemas.** These are `TRANSACTION_ROW_SCHEMA` and
  the invoice header, line-item and totals schemas. Every date (`date`, `value_date`, `invoice_date`,
  `due_date`) is `YYYY-MM-DD`. Every currency is exactly three capital letters (the invoice header's
  may be `NULL`). `description` is non-empty, and `vendor`, `recipient` and `invoice_number` are
  non-empty or `NULL`. Amounts are numbers, and `source_page` is an integer of 1 or more. Every integer
  release 1 reads (`row_index`, `source_page`, `dropped_row_count`) stays below 2^53. A statement or
  invoice stays within release 1's row caps (`MAX_TRANSACTIONS`, `MAX_LINE_ITEMS`, 10,000 each). One
  row that fails any of these fails release 1's run-bar tools and its exports for the whole statement
  or invoice.
  Code: `main/services/skills/tools/bank-statement.ts` `TRANSACTION_ROW_SCHEMA`, `MAX_TRANSACTIONS`;
  `main/services/skills/tools/invoice.ts` `HEADER_SCHEMA`, `LINE_ITEM_SCHEMA`, `TOTALS_SCHEMA`,
  `MAX_LINE_ITEMS`. Proof: `unit/skills-transaction-schema-parity.test.ts`;
  `unit/skills-bank-statement-tool.test.ts`; `unit/skills-invoice-tool.test.ts`. [T2.13 (i), R2 M-2]

**Settings**

- **A value under one of release 1's settings keys is one release 1 could have written.** Release 1
  reads each row of a key it knows as stored, with no check (only its own writes are checked): the same
  JSON type, and for `gpuMode`, `theme` and `workspaceMode` one of release 1's values. The exceptions are
  `uiLanguage`, where a language release 1 does not know reads like `system` and the row is kept, and
  `gpuAutoDisabledEngine` (P3), which is read through `engineBuildStampOf`: any other shape reads as no
  stamp (below). "Could
  have written" includes the bounds release 1 applies only when it writes, since it uses a stored
  number as it is: `contextTokens` and `contextTokensOverride` from 2,048 to 131,072; `ragTopKInitial`
  and `ragTopKFinal` from 1 to 200; `ragMaxContextTokens` from 256 to 131,072; `ragMinSimilarity` from
  0 to 1; `localApiPort` from 1,024 to 65,535; a model id of at most 512 characters (`activeModelId`
  stays a manifest id string: release 1 names it in C09 when it cannot list it, §7.6), the GPU engine
  stamp's `version` and `backend` of at most 128 each (below), `gpuLastError` of
  at most 4,096, a list of at most 10,000 texts, and an object of at most 256 KB as JSON. A new
  meaning, or a wider range, is a new key: release 1 ignores a key it does not know and leaves its row.
  Code: `main/services/settings.ts` `getSettings`, `updateSettings`, `RETRIEVAL_TUNING_BOUNDS`.
  Proof: `integration/db-settings.test.ts`, "a uiLanguage only a newer build knows resolves like system
  and its row is kept (downgrade on a shared drive)". `unit/settings-write-gate.test.ts` pins the write
  side only: no row yet reads a stored value outside these bounds. [W-64; F-27 review m-9]
- **A new field in one of the four normalized records lasts only until release 1 writes that record.**
  `lastBenchmark`, `benchmarkHistory`, `modelPlacements` and `gpuProbe` are each built anew from release
  1's own fields when it reads them, and stored that way when it writes them. A field it does not know
  is dropped then, and so is an entry its rules reject (a history entry with no machine identity, a
  placement whose `backend` is not `gpu` or `cpu`).
  Code: `shared/benchmark-schema.ts` `normalizeBenchmarkResult`, `normalizeBenchmarkHistory`,
  `normalizeModelPlacements`, `normalizeGpuProbe`; `main/services/settings.ts` `updateSettings`.
  Proof: `unit/benchmark-schema.test.ts`; `unit/settings-write-gate.test.ts`, "drops an entry with no
  machine identity, and keeps one record per machine" and "drops a record that is not a placement, and
  one filed under the wrong model id". [W-64, which says three: the code has four]
- **`local_api_token` row 1 holds the local API key itself, in release 1's form.** Whenever release 1
  uses the key (a local API request, Settings showing it), it serves the row's `token` as the
  credential when it starts `hr-` and has at least nine more characters, and otherwise writes a new
  random key over the row. A later version that keeps keys in another form (a hash, another prefix,
  more than one key) uses a table of its own and leaves this row to release 1: a key in another form
  is replaced the first time release 1 uses the API, and every client the user set up then fails in the
  later version; and a hash stored there with the `hr-` prefix would be accepted by release 1 as the
  key itself.
  Code: `main/services/local-api/token.ts` `getOrCreateToken`, `isWellFormedToken`;
  `main/services/local-api/lifecycle.ts`; `main/ipc/registerLocalApiIpc.ts`. Proof:
  `unit/local-api-token.test.ts`, "re-mints over a tampered/malformed stored row instead of serving it
  as a credential". [F-27 R2 M-9]
- **A GPU auto-disable carries the engine build it was set under** (W-70, P3). Release 1 keeps a set
  `gpuAutoDisabled` unless `gpuAutoDisabledEngine` names a build other than the one in its own
  `runtime/llama.cpp/<os>/` (`version` or `backend` differs, as exact text); a flag with no stamp it
  can read stays on the processor (§7.6). A later version therefore:
  1. whenever it writes `gpuAutoDisabled: true`, writes `gpuAutoDisabledEngine` in the same step and
     before the flag: `{ "version", "backend" }` copied from the install marker of the engine folder
     that ran (its own `<os>@<pin>/`, or release 1's while it still runs that one), or `null` when it
     does not know; it never leaves an older stamp beside a flag it set;
  2. keeps `gpuAutoDisabled` a JSON boolean, and `gpuAutoDisabledEngine` either `null` or a plain
     object whose `version` and `backend` are non-empty strings of at most 128 characters; anything more
     goes into a new key (release 1 reads only those two fields, ignores others, and drops them when it
     writes the key);
  3. may clear the flag for its own reasons (after an engine install of its own, say); the stamp may
     then stay or be `null` (release 1 does not read it while the flag is false);
  4. keeps the marker's `version` and `backend` as F-24 has them (the stamp is compared with them as
     exact text).
  Code: `main/services/runtime/gpu-failure.ts` `createGpuFailureRecorder`, `ownEngineBuild`;
  `main/services/engine-health.ts` `healEngineLoadState`, `rearmGpuForOtherEngine`;
  `main/services/settings.ts` `engineBuildStampOf`. Proof: `integration/engine-health.test.ts`,
  "healEngineLoadState: a GPU flag set under another engine build is tried again (W-70)";
  `integration/gpu-failure.test.ts`, "createGpuFailureRecorder: the engine build the flag was set under
  (W-70)"; `unit/settings-write-gate.test.ts`, "gpuAutoDisabledEngine accepts only { version, backend }
  …"; `integration/db-settings.test.ts`, "a GPU engine stamp of another shape reads as none …". [W-70;
  T3.11]

**Search**

- **The two keyword indexes keep their names, columns, tokenizer and triggers.** Release 1 creates
  `chunks_fts(text, chunk_id UNINDEXED)` and `messages_fts(content, message_id UNINDEXED)` only when
  they are absent, with FTS5's default tokenizer, and keeps each in step through five triggers (the
  index's name plus `_ai`, `_ad`, `_ad_legacy`, `_au`, `_au_legacy`: `chunks_fts_ai` and so on) and the
  `fts_rowid` column on `chunks` and `messages`. At every open it checks, per table, that all five
  exist and hold their markers: `fts_rowid` in each, and `new.kind` in the messages `ai`, `au` and
  `au_legacy` (that
  guard keeps checkpoint rows out, and release 1's chat search has no filter of its own). If not, it
  drops the five, writes its own and fills `fts_rowid` again. Its triggers insert into those column
  names, its queries read the first column and join on the second, and its query builder is written for
  the default tokenizer. A later version keeps all of it, and gives a trigger of its own on `chunks` or
  `messages` another name (release 1 leaves that one alone).
  Code: `main/services/db.ts` `CHUNKS_FTS_TRIGGERS`, `MESSAGES_FTS_TRIGGERS`, `FTS_STYLE_MARKERS`,
  `ensureFtsRowidSync`, `ensureChunksFts`, `ensureMessagesFts`; `main/services/fts.ts`
  `buildFtsMatchQuery`; `main/services/rag/hybrid.ts`; `main/services/chat.ts` `searchMessages`.
  Proof: `integration/fts-rowid-sync.test.ts`, "a healthy workspace is not rewritten on reopen: a current
  trigger in other bytes still counts as current (#737)" and "opening twice migrates once: triggers
  rewritten, handles backfilled, no duplicate FTS rows, search intact". [W-64]
- **A changed embedding or summary recipe changes the stored model id.** Release 1 searches every
  vector tagged with its active embedding model's id as if its own recipe made it, and reuses a cached
  summary filed under the same content hash and model id as if its own prompt made it. A later version
  that changes how a vector or a summary is made (the prefix, the pooling, the size, the prompt) stores
  the result under another model id, and its vectors in a table of its own: `embeddings` holds one row
  per chunk (`chunk_id` is its primary key), so a vector of a new recipe written there replaces release
  1's. While "Go back" is offered, the rows under release 1's embedding model stay, and the
  `activeEmbeddingModelId` setting stays a model release 1 lists. Otherwise release 1 finds nothing by
  meaning, flags every indexed document as needing a re-index and offers "Re-index all", which runs
  the re-index of "Chunk ids do not survive a release-1 re-index" (and removes every statement, invoice
  and correction, "Extractions") over the whole library. `summary_cache` is a cache release 1 trims:
  each deep-index build deletes its oldest rows beyond 50,000 (by default) by `created_at`, whatever
  their model id; nothing else lives there.
  Code: `main/services/embeddings/index.ts` (the `embedding_model_id` filter of the vector search);
  `main/services/embeddings/resident-cache.ts`; `main/services/analysis/tree-build.ts` (the
  `summary_cache` lookup by `content_hash` and `model_id`); `main/services/analysis/node-vectors.ts`;
  `main/services/ingestion/index.ts` `listDocuments` (`staleEmbeddings`); `main/services/db.ts`
  (`embeddings`); `main/services/analysis/summary-cache.ts` `evictSummaryCache`.
  Proof: `integration/vector-search-resident-iteration.test.ts`, "filters search to the active
  embedding_model_id so a mock→real switch cannot blend spaces (Phase 10)";
  `integration/whole-doc-analysis.test.ts`, "a rebuild over a warm summary_cache costs 0 model calls";
  `unit/summary-cache-eviction.test.ts`, "prunes a cache past the HILBERTRAUM_SUMMARY_CACHE_MAX_ROWS cap
  down to the cap, keeping the NEWEST rows". [W-64; F-27 R1 M-4, R2 M-3, m-3]

**Knowledge packs and skills**

(T2.14's stored values and readers, W-71 and W-65. The other rules of the `skills` table are in §6.11.)

- **`knowledge_packs.unavailable_reason` is release 1's to overwrite.** Release 1 writes `missing`,
  `identity_mismatch` and `newer_format` there, reads a value it does not know as "unavailable, no
  reason" (the panel says "File missing", "The archive file could not be found — is the drive plugged
  in?", the picker "not available") and,
  at the reconcile of every session, replaces whatever is there with its own verdict. A later version
  reads `newer_format`, and any value it does not know, as "judge again", clears it once its own tools
  read the file, and never keeps a meaning of its own only in that column (v0.1.66 already reads
  `newer_format` as "File missing", then clears it and hands the file to its own kiwix tools).
  Code: `main/services/zim/packs.ts` `toStoredReason`, `fromStoredReason`, `reconcile`. Proof:
  `unit/zim-packs.test.ts`, "a known pack whose file is now in a newer format is kept from every tool,
  stored as newer_format, and readable again once the file is" and "an unavailable reason this version
  does not know (a newer version’s) reads as unavailable with no reason, and the next reconcile heals
  it" (the main side only: no renderer row feeds an unknown reason). [T2.14 R2-1 (a), R2-5]
- **The rest of a `knowledge_packs` row is release 1's cache, and `zim/` holds packs only.** At every
  session's reconcile release 1 rewrites `leaf`, `recorded_path`, `size_bytes` and `unavailable_at` from
  the file it finds (path healing), and resets `searchable` to `NULL` whenever `searchable_key` moves;
  that key includes the size and time of release 1's own `kiwix-serve`, so the verdict is judged again
  each time the two versions alternate. It registers, as an enabled pack, every `*.zim` file in the
  drive's `zim/` folder that no row knows, and honours `removed_at` as "never bring back" (its insert
  never touches a row that exists). A later version keeps nothing of its own only in those columns,
  keeps no `*.zim` file in `zim/` that is not a pack, and keeps `removed_at` set on a pack the user
  removed.
  Code: `main/services/zim/packs.ts` `reconcile` (the file walk and the path healing, the
  `searchable_key` reset, the `INSERT … ON CONFLICT(id) DO NOTHING`). Proof: `unit/zim-packs.test.ts`
  (the reconcile rows); no row feeds a later version's column value. [F-27 R2 m-2]
- **A pack release 1's tools cannot read carries a ZIM major above 6.** Release 1 judges a pack file by
  two header fields only: the ZIM magic and the `uint16` major at offset 4, "above 6" its one refusal
  that keeps the row. A known row whose file has another magic reads as "Different archive" ("… remove
  this pack and add the file again"). So a later version registers an archive release 1 cannot read only
  in a format whose major is above 6, and adds no new kind of `knowledge_packs` row.
  Code: `main/services/zim/identity.ts` `readZimHeader`, `zimFormatTooNew`; `main/services/zim/packs.ts`
  `resolvePack`. Proof: `unit/zim-packs.test.ts`, "a newer-format archive never registered gets no row
  from the reconcile, and kiwix-manage never sees it" and "T11 same basename at two locations, …" (the
  header-magic mismatch). [T2.14 R2-1 (b), sheet decision 5]
- **The outcome code `newer-format` is kept for ever.** Release 1 (and v0.1.66) drop a
  `messages.pack_outcomes_json` element whose code they do not know: that pack's line is missing from
  the chat's notice, and the summary counts one less. A later version keeps `newer-format` and its
  catalog key in every build, and accepts that a new code of its own is invisible in release 1.
  Code: `main/services/chat.ts` `PACK_OUTCOME_REASONS`, `parsePackOutcomes`. Proof:
  `integration/chat.test.ts`, "reads back a stored newer-format outcome (W-71)". [T2.14 R2-1 (c)]
- **A skill for a newer version is one release 1 can parse.** Release 1 counts a skill as made for a
  newer version (C06/C07, X03) only when its frontmatter is YAML it parses and declares
  `compatibility.minAppVersion` as plain `MAJOR.MINOR.PATCH` above release 1; any other skill it cannot
  accept is counted under "could not be read … SKILL.md is missing, invalid, or unreadable". An installed
  row whose folder now holds such a skill is marked unavailable, its `enabled` and `disabled_reason`
  left; a later version's reconcile clears `unavailable_at` on it and never reads it as "the user's files
  are gone".
  Code: `shared/skill-manifest.ts` `failedSkillNeedsNewerApp`; `main/services/skills/registry.ts`
  `discoverSkillsInDir`, `reconcileSkills`. Proof: `integration/skills-registry.test.ts`, "an installed
  skill a newer version rewrote keeps its row: unavailable, enabled and reason untouched, counted as
  newer (W-65)"; the golden set `f25-skills/` (§6.11). [T2.14 R2-1 (d), R1-5]

### 7.8 The migration framework (planned, P10)

- **A three-phase open**: repairs per connection, an ordered ladder of migration steps, repairs on every
  open; a registry with a frozen baseline step; a ledger of applied steps; `user_version` as the
  compatible version (W-36). Where the ledger lives (keys in `schema_meta`, or a table of its own) is
  T10.3's decision (CF-3, Δ-P2-3): release 1's frozen part is `schema_meta`'s shape, "upsert its own key
  only" and "never delete a key or a table it does not know" (§7.4). Once T10.3 is in the build, the
  framework writes `last_writer` and gives `<applied_through>` its meaning, replacing the interim
  constant.
- **A migration worker** with progress on the unlock screen; on quit or lock it is stopped and its work
  discarded (W-37; M-D4 is asked in P10).
- **A snapshot by moving the old `.enc`** at the post-migration checkpoint, with a recovery rule
  designed with `.recovery` and the rekey journal; a plaintext workspace uses `VACUUM INTO` (W-38; M-D3,
  the retention, is asked in P10). Never a copy of `config/workspace.json`, which would keep an old
  password valid. `VACUUM INTO` may renumber the implicit rowids of `messages`, which release 1's
  checkpoints name (§7.7, "`messages` rows keep their rowids"): P10 proves that a snapshot put back
  keeps them (T10.7's rowid links) or takes that copy with SQLite's backup API (F-27 R1 m-11, R2 m-4).
- **Tests and fixtures** (W-39): history and chained fixtures from v0.1.50 to the latest release,
  committed as logical SQL text and loaded with an explicit `{ defensive: true }` (spike 7, §10.6); an
  all-paths schema-equality test; a compatibility test against the previous release's reader snapshot;
  a frozen-step hash guard.
- **Frozen** (F-15): released migration step ids and their source hashes.
- "Go back" is hidden once the workspace's version number is above what the target version reads
  (§6.10); this also covers a vault-format change.

### 7.9 Recorded limits of P2's reviews

P2's reviews left these limits as built, each accepted in its task's review disposition (the ids in
brackets are the reviews' own; FU-P2-n are P2's follow-up issue candidates). The user-facing account
is in [`known-limitations.md`](known-limitations.md) ("App updates:
what release 1 does with a newer version's files"). Limits already written beside their rule above
are not repeated: the engine install's (§6.7), G-43 (c) and the salvage behind a linked workspace
(§7.3), W-68's and W-71's (§7.6).

- **The vault guard (T2.9):** an artifact that cannot be read when the format verdict runs counts as
  "not newer", so a newer build's uncommitted stage may be deleted (R1-5, R2-7); the lock, the exit lock
  and the quit never re-read the format: one instance per drive is assumed (R2-5); the two "still swept"
  cases have no newer-stamped row (R2-6); no `.enc` frame, journal or `.recovery` a release itself wrote
  is a fixture yet (P10's history fixtures, R1-9); a damaged only copy whose `-wal` cannot be written back
  blocks the start with "try again" and loses nothing that could be opened (S-c); the lock keeps its
  skip of the pending-`-wal` check for a file the probe calls damaged, unreachable on a full drive (S-d);
  a damaged plaintext copy whose bytes at the stamp's offset read above this build's is kept and refused
  as newer (re-check N-2); with a store folder a user keeps behind a link, a v1 → v2 password change
  stages copies there that its own swap no longer finds (no published release wrote v1; re-check R2 N-1).
- **The start path (T2.15, T2.16):** every file error of the rekey recovery answers #242's "another
  program is holding a recovery file", also where waiting cannot help (R1 A-2); `EROFS` from `open`,
  `utimes` or `ftruncate` counts as `other`, not "not writable" (R1 A-3; a one-line fix candidate); a
  throw in the `whenReady` callback before the guarded runner, and a throw after `ctx` exists, are
  outside the failure state's promises (R1 A-4, A-6); W-82 is proven in three rows, not one (R2 A2); a
  start that blocks instead of throwing has no answer (R2 A3); a journal that cannot be read just now is
  quarantined as if it did not parse (R2 B3); an admitted entry outside the store folders with neither
  file is kept for good (R2 B5); a store folder whose junction leads to a volume with no drive letter
  reads `unknown` and is handled as a real folder (S-4 = R1 N-1); a deferred entry inside by its text but
  behind a directory link is still stat'ed through it, and start-time reads go on through a linked
  workspace folder or a file link at a fixed name, so such a link can make the start reach a network
  path before any password (R1 N-2, S-3, T2.7 security L-3: follow-up FU-P2-2); a link-named stage is
  also left out of the format verdict's frame read and the v1 discard (S-5); an admitted entry whose
  `<stage>.tmp` is a name `rm` cannot remove still blocks with "try again" (R1 B-6, the other half); no
  real UNC share was run, the "no call names it" row uses a path no host answers (R2 B1).
- **The stamp (T2.2):** `previous` reads null for no table, no row and an unreadable object alike, and
  `'unreadable'` covers more causes still (R1-4, R1-5); the stamp names the version, not the build (R1-8);
  it is not written ahead of the migrations, and the shape P10 hands over is T10.3's (R1-7, R2 minors); no
  row fails it at the `COMMIT`; the vault suites run with the stamp unset (one forced run, 880 passed);
  a code from an unlock that then fails, or from a retry that fails at the exit lock or the plaintext
  close, is logged late or never (R2 minors, re-check R2); a crashed session keeps the stale value (R1
  N1-2).
- **Stored messages (T2.12):** `hr:common.labelValue?label=…&value=…` shows free text as the app's own,
  with no failure lead (R1 m-1); a model answer, a review snapshot or a title that is exactly a
  well-formed code shows as that catalog text or C02 (R1 m-2 = R2 m-9), and a typed title
  `hr:main.chat.defaultTitle` is renamed by the next message (R1 m-8); the search snippet, the chat
  export, Copy, the model's history, the evidence-pack export, the review rename prefill and the export
  file names carry a code raw (X-1 to X-5, R2 m-1); two interpolated aliases that overlap are not refused
  (R1 N-2).
- **Extractions (T2.13):** the run bar shows a guarded Extract as an ordinary "done", and a correction
  kept only in `bank_corrections` shows uncorrected under C08 (R1 M-5 = D-10); a guarded Extract on a
  document whose newer row has no usable id says "Extracted 0 transactions." while the run-bar tools say
  "Read the statement first" (damage only; re-check N-1); the `''`/`NULL`-id guard rows exist for the
  bank table only (N-2); R2's minors (a gap between the guard and the delete nothing reaches, odd column
  values that fail a chat turn without writing, labels a plain category question overwrites).
- **Knowledge packs and skills (T2.14):** a known archive renamed while in a newer format reads
  "missing" (S-3 = R1-3); C05 shows only when the whole add fails and its first failed file is the
  newer one (R2-4); an old row whose folder was removed reads "Needs newer app" if a different newer
  skill later lands in a folder of that name (R2-3a); an import that throws between its reconcile and
  the registry's refresh shows a newly marked row as "Files missing" until the next reconcile (R2-3b).
- **F-27's own list (T2.11):** a refused file whose name holds `.parse` is stored as `<id>.parse.enc`,
  which the start's sweep shreds, leaving the failed row without its copy (S-1; follow-up FU-P2-4); the
  image history's stored names are covered in words only (S-6). P2's docs round (F-27 R1 M-2): after a
  roll-forward the journal is left for SQLite, so when that unlock's open fails before SQLite plays it
  back, `.enc` holds the torn copy, and the next unlock shreds the journal and opens that copy without
  it (it needs a later version that broke the WAL duty, §7.7). (The create's set-aside, which left the
  journal for SQLite to delete, takes it along since that round, S-b.)
- **Manifests and skills (T2.7's F-23/F-25 reviews):** an app skill only a later version bundles stays
  an undeletable "Files missing" row after a "Go back" (R2 m-2); the detail view describes a later
  version's skill by release 1's rules, and an unknown stored permission reads as release 1's ceiling
  ("cannot access the network"), on rows release 1 cannot run (R2 m-4, re-check R1-n1); a delete that
  keeps the files says "Skill deleted" with no log line, and after a stat that proves nothing a readable
  folder comes back as a new row, off (R1-n2); the skill export and the loader follow a stored row's
  `path` unchecked, for reads only (R1-n3; follow-up FU-P2-7); the goldens freeze a one-folder reader,
  while release 1 reads its bundle with the drive as overlay once P8 lands (MJ-7, P8's to test).
- **The security round (T2.7):** files set aside at a create stay on the drive, unencrypted, until a
  person deletes them (S-c, owner: keep and document); with a hand-set relative `HILBERTRAUM_DRIVE_ROOT`
  (the launchers always pass a full path) the journal's own entries are relative, so none vouches at the
  start and an interrupted password change waits for the unlock, which judges its stages under the data
  key (S-d, accepted); a copy placed beside an existing workspace can replace it at the next unlock,
  its rows and settings included: the roll-forward trusts a plaintext copy it cannot authenticate; the
  replacement is visible (the whole workspace at once), and the store guard bounds what its rows can
  delete (F-3's remainder, re-checks 1 and 2); a store a user keeps behind a link of their own keeps a deleted document's or
  image's encrypted copy (N-2's cost); the preview, export and OCR decrypt temps are named after the
  document's id with a random suffix, so a crafted id could put that short-lived temp outside the store
  (follow-up FU-P2-8).
- **The scripts (T2.10):** a pretty-printed engine marker is fetched again by the `.sh` twin with
  `--commercial` and kept by the `.ps1` twin (round 2); the `.sh` twin's gone-file check misses a gone
  file whose name holds a comma, or one recorded only in the top-level map when a nested map follows it
  (round 3; the app refuses such a copy at its start as `missing`); no golden vector has a nested
  `binaries` map that records a hash for a required file (QA re-check 2).

---

## 8. Policy keys, `update.log`, the drive-release record

_Status: as built in P3 (PR-3, #1055, merged as `1e54ace6`; the second Fable review of F-8, F-11 and
F-13, T3.7: sound with limits, its points applied in its fix round): the policy keys and their reader
(§8.1), the app's `update.log` writer and its startup, failed-start and unlock lines (§8.2), the
drive version in the Copy report (§8.3), `config/kit-support.txt` (§8.4), the `drive-release.json`
reader and the builders' helper (§8.5), the pins (§8.7). As built in P6's first half (PR-6a): the
support computation and the build date (§8.4, §5.10), the readers' callers at the import (the policy,
`drive-release.json` and the root apps for the payload check; the policy, `updates/applying/` and
`kit-support.txt` for `updates:status`; §3.5, §4.5) and the import's five `update.log` events (§4.5).
As built in P6's second half (PR-6b, `713ddc3e..afe523f2`): the support-end and age notices on screen and
their dismissal (§8.4, T6.4b), "Copy details for support" and its block (§8.3, §5.9, T6.10a), the Copy
report's "Prepared update" row and the "policy file unreadable" line (§8.3) and the audit event
`update_staged` (§8.6, T6.10b) (_Was:_ "Planned: the support-end and age notices on screen and the update
rows of the support details (PR-6b)", and the audit events planned). Planned: the readers' callers at the
hand-off (P7) and P7's events, P7's audit events (§8.6), the in-app writer of `drive-release.json` (P8)
(_Was:_ "PR-3 pending", and the import's callers and events planned). The names, grammars and read contracts below freeze in release 1. Absent
keys and an absent record mean today's behavior._

### 8.1 Policy keys (F-8, G-14 (c) built the simple way, U1 (b))

As built in P3 (T3.1 and its fix round): the reader `readUpdatePolicy` and the verdict
`updateInstallVerdict` in `main/services/policy.ts`, the SemVer 2.0.0 grammar and order in
`main/services/updates/version.ts` (no imports, so P4's release tools load it through type stripping;
P4's T4.2 extends it, CF-28), and the golden `tests/fixtures/readers/f8-policy/`. Both functions answer in
tokens only: `install` is `allowed`, `managed` or `invalid`, `file` is `read`, `none` or `unreadable`,
and the verdict for one version adds `above-max`. Frozen:

| Key | Meaning in release 1 |
|---|---|
| `updates.allow_user_install` | absent or `true` allows; `false` blocks every install ("Updates are managed by your organization", `managed`), whatever `max_version` says; any other value, `null` included, blocks as "the update policy on this drive has an invalid value" (`invalid`) |
| `updates.max_version` | absent: no cap; a strict SemVer 2.0.0 string allows versions up to and including it, in SemVer 2.0.0 order (pre-releases ordered, build metadata ignored); strict means at most 256 characters, ASCII, no `v`, no blanks, no leading zeros; any other value blocks as invalid; an update version that does not parse is above every cap |
| `updates.allow_online_check` | a **reserved name**: the Kit builders write `true` explicitly (U1 (b)); release 1 reads no value of it, junk included, and never ORs it into the network ceiling or the status line; its meaning belongs to the online-check version after release 1, which may refine it |
| `network.allow_update_checks` | unchanged: `false` everywhere, and the sell gate's refusal of `true` stays as it is |

The `updates.max_version` table:

| `allow_user_install` | `max_version` | Result |
|---|---|---|
| `false` | anything | every install blocked (`managed`) |
| absent or `true` | absent | allowed |
| absent or `true` | a version X | versions up to and including X allowed (SemVer 2.0.0 order, pre-releases included); a version above X is `above-max` |
| absent or `true` | a junk value | blocked: the update policy on this drive has an invalid value (`invalid`) |
| a junk value | anything | blocked as invalid |

- **The `updates` block.** A present `updates` that is not an object is invalid; `"updates": {}` means
  every key absent; unknown keys inside it are ignored; key names are exact and case-sensitive, so a
  misspelt key blocks nothing. Precedence: `managed` before `invalid`, both known before the update file
  is read; `above-max` needs the update's version. `maxVersion` is reported only while installs are
  allowed: it is null for `managed` and `invalid` (T3.1's D-1, confirmed).
- **A missing or damaged `policy.json`** keeps the signed import **allowed** and reports
  `file: unreadable`, so an administrator's typo that lifted a block is visible: missing on a prepared
  drive (`config/drive.json` there), or damaged on any root (empty, malformed, a top level that is not an
  object, a folder, a named pipe or anything else but a regular file, a read error, over 1,048,576
  bytes, bytes that are not UTF-8 outside a JSON string, UTF-16 included); a root with neither file
  reports `none` and shows nothing. One leading UTF-8 byte-order mark is skipped (`loadPolicy` still
  reads such a file as malformed); invalid UTF-8 inside a string becomes U+FFFD and the file is read
  (T3.7's review, F8-1); with a duplicate key the last one wins; a link at the name is followed, as
  `loadPolicy` follows it, so a dangling link reads as a missing file and a folder as `unreadable`.
  The read: one `stat` (anything but a regular file is `unreadable`, never opened), then an open that
  adds `O_NONBLOCK` on macOS and Linux, so a named pipe put at the name after the `stat` opens at once
  instead of holding the main process until something writes to it, then a check on the descriptor that
  a regular file was opened (T3.7's review, F8-2; as the drive-release reader opens, §8.5, but without
  `O_NOFOLLOW`, since the link is followed). "Policy file unreadable" in Settings → Updates and in
  Diagnostics (P6) comes from this `file: unreadable`, never from `PolicyStatus.policyFilePresent`,
  which is `true` for a malformed file (CF-29).
- **A junk value blocks while a damaged file allows**, on purpose: a junk value is an administrator's
  edit, shown as invalid, while a damaged file must not block the signed repair. This is a deliberate
  exception to "a damaged policy never fails open" (G-14: a blocked import is a management control, not
  a security boundary, and updates are signed); [`security-model.md`](security-model.md) records it.
  Its cost: a read error of a moment, or an editor's save caught half-written, lifts a block for that one
  read (T3.1's review, R1-2; [`known-limitations.md`](known-limitations.md)).
- **Two readers, two answers for a missing file.** `loadPolicy` (the privacy and network posture) fails
  safe: on a provisioned drive a packaged build's missing or malformed file gives the strict defaults.
  `readUpdatePolicy` is a reader of its own, not a `PrivacyPolicy` field, and answers a missing file the
  opposite way ("allowed, unreadable"), because the `updates` keys are a management control, not a
  ceiling a lost file may loosen. Neither changes the other's answer; the typed `PrivacyPolicy`
  literals are unchanged.
- **When it is read**: from disk at every call, outside `loadPolicy`'s cache (the full audit's F-30,
  §12.4), so an administrator's
  edit counts without a restart, even one that keeps the file's size and time; a developer build and a
  packaged one read it alike. Its callers are P6's import and P7's "Restart and update" and "Continue
  the update" (CF-31 aligns the moments' names); in P3 only the sell gate reads it (§9.5). **Once
  `updates/applying/` exists the policy no longer stops it**: the start files parse nothing and
  resume, and "Continue the update" is not gated, because a half-done swap must finish. The admin
  section says so: block before the hand-off, or remove the staged update.
- **The writers.** A Kit's policy is the DIY posture plus `"updates": {"allow_online_check": true}`,
  written only through `prepare-drive -Kit` (`--kit`), which only `build-commercial-drive` passes at its
  step 1 (`buildPolicyJson({ kit: true })`; `script-drift.test.ts` pins the Kit literal in both twins).
  DIY and developer drives get no `updates` key, and their `policy.json` bytes are unchanged (pinned
  per twin and posture). `network.allow_update_checks` stays `false`; the install keys stay absent
  unless a managed Kit asks for them (a builder switch is a follow-up). On a Kit the old key no longer
  governs a later online check, so the admin section names `updates.allow_online_check`. The sell gate
  requires the Kit's key and refuses a junk install key (T3.8, §9.5).
- **Later-writer duty** (T3.1's review, R1-3): a later writer never widens the `max_version` grammar and
  never changes the types of `allow_user_install` (a boolean) or `updates` (an object): release 1 reads
  any other value as invalid and blocks every install.

### 8.2 `updates/update.log` (F-11, W-14)

A plaintext, content-free log on the drive, readable before unlock, for support:
- append-only lines, ASCII except the opaque time field of a `cmd` line (§5.3); every line starts with a
  writer token (`r1-app`, `r1-launcher`, `lb`, `apply-<version>`) and an OS token; a line written by
  `cmd` carries the raw `%date% %time%` as an opaque field and may carry no ISO time (both are formatted
  by the locale, and `wmic` is gone from current Windows 11). The OS tokens, the line frame and the time
  field: §5.3 (table B.2); the events of the hand-off, the apply and the start files: §5.4–§5.6;
- **content-free by each event's typed fields** (as built in P3, Δ-66): tokens, versions, codes and
  counts, no free text, no placeholders, no paths; the app writes only registered events, each key
  with one token rule or a closed list (§5.3). The app's writer reports an error only by its code (when
  it passes the token rule E) and its bare system call (`bareSyscall`), never by a message: never
  `failureForLog`'s `message`, nor `causeFailure`'s `sqlite` or `kind`, which carry free text. The
  redaction of `app.log` (#975) covers `app.log` only on its way out of the app, never this file, which
  `cmd` and bash write too;
- every message the user is shown is logged with its `UPD-*` reference code (§5.7, §5.8): P6's and P7's
  events, with `code` registered as a closed list (CF-41);
- **the import's lines** (as built in P6's first half, T6.2): `import-refused`, `import-staged`,
  `import-cancelled`, `staging-swept` and `staging-discarded`, registered in `UPDATE_LOG_EVENTS`, written
  by the update service before and after an unlock alike; their keys, their caps and when each is
  written: §4.5 "`update.log` events of the import"; golden `readers/f11-update-log/vectors-import.json`
  (§10.8);
- **the startup line** (T3.2): the app version, the engine pins of the app's own bundled
  `runtime-sources.yaml`, the drive record's `app_version` and `format`, `drive_format_version` and the
  app's SQLite version (W-68), once per start of a prepared drive;
- **a failed start** (T3.2): the app version, the failure's cause, its code and its bare system call,
  written in the guarded start runner's catch (§7.3);
- **the unlock line** (T3.10; CF-23): one line after every unlock attempt, a success and every refusal,
  with the result and only that result's fields (§5.3): the workspace file's own `user_version` (read
  from its header before the migrations, which would make it this build's `SCHEMA_VERSION`) and the
  `last_writer` stamp found before the overwrite, passed through `parseLastWriter`, so only its parsed,
  bounded fields are written; for a refusal its reason as a token, `workspace_schema_unreadable` (W-68,
  T2.14) included. **It is the only durable trace of a refused unlock**: the app log and the audit line
  of a session spent at the unlock screen do not outlive the quit (T2.14 R2-6). It is also the only
  write a refused unlock makes: `workspace/` and `config/` stay byte for byte;
- **how to read the unlock line** (T3.10's review, m-2 and m-5):
  - `result=error` with a `writer` key means that the open finished: inside the vault every failure
    after the stamp is another result, so a step after the open threw. That session ran (the database is
    open, migrated and stamped again), and the next attempt finds the workspace open and writes no line,
    so the log shows one `error` and no `ok` for it;
  - no line is written for an unlock of a workspace that is already open, or for a password that is not
    a string; a create writes none;
  - a stamp stored as a BLOB or a number reads `writer=none`, not `unreadable`;
  - in developer builds only, the plaintext workspace's open writes the same line at the start, after
    the startup line (`ok`, or `workspace_newer` for a newer database left closed). Its newer-database
    line has no `found` key, while an unlock's has one; a plaintext start whose open fails for another
    reason writes no unlock line (its `start-failed` line covers it); and the plaintext header is read
    without its `-wal`, so after a session that ended uncleanly its `user_version` can lag;
- the file so holds the time of every start and of every unlock attempt, wrong passwords included,
  readable without the password. Example lines, from T3.10's real-app run on a scratch drive (a wrong
  password, then the right one):

  ```
  r1-app win32 startup version=0.1.66 llama=b12110 whisper=v1.8.6 kiwix=3.8.1 release=absent drive_format=absent sqlite=3.53.4 t=2026-11-26T00:35:50Z
  r1-app win32 unlock result=wrong_password t=2026-11-26T00:35:52Z
  r1-app win32 unlock result=ok user_version=1 writer=0.1.66 applied=interim t=2026-11-26T00:35:52Z
  ```
- the unlock line's other recorded limits are in [`known-limitations.md`](known-limitations.md): a
  throw inside the unlock handler's own catch would write no line; the refusals before the key
  derivation write a line at no cost, so a hostile renderer could flush the log; and forty attempts push
  the startup line out of the support copy's last 40 lines, so P6's copy takes the newest `startup` line
  on its own (CF-40): the newest line of writer `r1-app` and event `startup`, put above the 40 when it
  is not among them, never a later app's (§5.9; T6.0c, _Was:_ "takes the newest `startup` line on its
  own (CF-40)");
- a write failure is swallowed and counted, so a read-only or full drive never breaks the start; the
  cap is 64 KiB, trimmed by the app to its newest 32 KiB from a line boundary, never while
  `updates/applying/` exists (§5.3);
- `PRIVACY.md` says the file is plaintext, content-free and on the drive.

### 8.3 "Copy details for support" and the Copy report (W-16)

- **The Copy report** in Settings → Diagnostics gains the app version, the drive content version, the last
  update and the staged update (P3 the versions; PR-6b the staged-update row and the "policy file
  unreadable" line, T6.10b, CF-11, R-9; PR-7b the "last update" row, T7.9, which has no data before an
  apply can run, R-6; T6.0c, _Was:_ "P3 the versions, P6 the update rows"). As built in P3 (T3.5): the app
  version was already in the "App & runtime" card and the report; the card gains the row "Version
  recorded on the drive" right under "App version", always shown, and the report the same line right
  after the app-version line. Its value is the record's `app_version` as written (a technical value,
  never translated), "not recorded" when the drive has no valid one (a root that is no prepared drive
  included), or "unknown" when the drive status could not be read. It comes from a main-side field,
  `DriveStatus.driveAppVersion`, which `buildDriveStatus` fills at every call, with no cache, from
  `driveAppVersion(readDriveRelease(root))` on a prepared drive only (§8.5;
  [`data-contracts.md`](data-contracts.md)). The labels are `diag.app.driveVersion` and
  `diag.app.driveVersionNone`, in all ten catalogs. As built in PR-6b (T6.10b, `875866f6`): the card gains
  the row "Prepared update" (`diag.app.stagedUpdate`) right under "Version recorded on the drive", and the
  report the line `Prepared update: <value>` right after the drive-version line. Its value is the staged
  version `updates:status` names (a technical value, never translated) on a prepared drive that holds one;
  "unknown" (`diag.app.unknown`) while the drive check still runs (`drive.sweeping`) and the status names no
  staged version yet (§3.5: `staged` is null until the check's reads have ended), and when the status could
  not be read; "none" (`diag.app.stagedUpdateNone`) when the status names no prepared update otherwise (the
  root is no prepared drive, or its `staged` is null). In the other states in which §3.5's `staged` is null
  while the drive may still hold one (a start-up sweep that threw, a commit that ended refused,
  `updates/applying/` present) the row says "none" and "Copy update details for support" says
  `Staged update: not checked` (a limit; PR-6b exit review L-1; _Was:_ ""none"
  (`diag.app.stagedUpdateNone`) when nothing is staged or the root is no prepared drive, and "unknown"
  (`diag.app.unknown`) when the status could not be read"). Diagnostics reads `updates:status` once,
  when it opens. Under that row, only on a prepared drive whose `drive.policy.file` is `unreadable` (never
  `PolicyStatus.policyFilePresent`, CF-29), stands code 33's text (`updates.policy.unreadable.text`): on the
  card a second value under "Prepared update", in the report a line of its own after the row's line; a
  status that could not be read shows no such line. Both lines are in the report's English half too, which
  the copy adds for a UI language other than English and German (#812) (CF-11; _Was:_ unstated).
- **"Copy details for support"** is a frozen, content-free button on the unlock screen's sheet (§3.4), in
  Settings → Updates and on every update refusal and outcome notice (which notices exactly: §3.7; T6.0c
  fix round 1, lens m6), callable while locked (§3.5). It
  copies: the reference code of the notice it sits on; the app version and OS; the root apps per system
  with their versions; the start files matched against the payload; `drive-release.json`
  `app_version`; `kit-support.txt`; the policy state ("unreadable" included); the staged version;
  `updates/applying/` with its launch and hand-off counts and its start acknowledgement;
  `unconfirmed.txt`; the last 3 valid lines of `last-result.txt`; the last 40 non-empty lines of
  `update.log`; the free space; whether the drive is writable. No path, no host or user name is written
  by release 1's writers; the lines of `update.log` and `last-result.txt` the block carries pass the log
  redaction, the byte rule and the log redaction once more before they are placed, a best effort: the
  rest of a path, a path outside a profile on another drive, a relative path and a file name stay, a
  path right after a byte outside ASCII is not hidden, a name that itself holds a character outside
  ASCII is matched only in code page 1252's bytes (a generic shape still hides a profile's account
  segment, a share and a volume name), and a name is hidden only up to a byte 0xA0 (§5.9, §11.3; T6.0c
  fix round 1, lens M4, fix round 2, re-check choice 1, fix round 3, re-check 2 N6; _Was:_
  "No paths."); this computer's own name outside a network path stays (no host name is added to the
  redaction, the orchestrator's ruling G6 of T6.9b), and so does an account name shorter than three
  characters, or one of `log-redact.ts`'s common words, as a bare word, a profile path's account
  segment still hidden (§5.9 V8; T6.9b lens 5 L-1, lens 2 m-3; _Was:_ unstated). A row still runs the copied text through the log redaction and asserts it comes back
  unchanged. The exact labels, values and order: §5.9 (table B.10). The button, its channel
  `updates:supportDetails` and the block are PR-6b's (T6.10a; §3.5, §5.9; T6.0c).
- A persistent "Last update attempt" line (the outcome and the version) in Settings → Updates and on the
  unlock screen: PR-7b's (T7.9, with the outcome notices; R-6), since no PR-6b run can produce an
  outcome; PR-6b keeps an empty, marked place for it (T6.0c, _Was:_ no owner named).
- It sits beside a named support contact (the Kit's support address on the project page and the
  packaging): `updates.support.contact`, filled from `SUPPORT_CONTACT` (§3.3, O4; T6.0c). The
  contact line shows only on a prepared drive whose `supportEnd.state` is `month`, the announcement
  line's display rule (§8.4); elsewhere the button stands without it, and the "More help" line with the
  two addresses stays (the owner's answer F to the copy deck, 2026-12-08; _Was:_ beside every button).
- The update surfaces' button is labelled "Copy update details for support" (`updates.support.copy`);
  the card "HilbertRaum could not start" keeps its own "Copy details for support"
  (`gate.startFailed.copyDetails`), so the two buttons, which copy different texts, never share a
  label on that card (the owner's answer A to the copy deck, 2026-12-08: CF-22 #13). This record keeps
  calling the update button "Copy details for support" by its function.

### 8.4 Support end and age (G-13 (b), G-29 (a), F-12, W-17)

- **The support end date is per Kit**: `config/kit-support.txt`, one line `YYYY-MM`, written only by the
  Kit builder, once (`config/` is outside the reconcile). A later extension is an owner action, never
  an app write. The plan's reading, which counsel checks (U10): the support period runs per unit placed
  on the market, so a Kit sold later gets a later date; the value comes after counsel, and the builder
  refuses to build a Kit without one.
- **Frozen, as built in P3** (F-13's write-once half; T3.3b; the reader `readKitSupport` in
  `main/services/updates/kit-support.ts`; golden `tests/fixtures/readers/f13-drive-release/kit-support.json`):
  - the file holds one month, `YYYY-MM`: four ASCII digits, a hyphen, two ASCII digits from 01 to 12
    (ISO 8601's calendar month);
  - only the Kit builder writes it, once per Kit; `prepare-drive`, the app and every later version never
    write, rewrite or delete it, and it is byte-identical after an update, a fallback and "Go back";
  - what every reader accepts: a regular file (by `lstat`: a link of any kind, a folder or a pipe at the
    name is damaged, never followed or opened; a `config/` that is itself a link is followed, as for
    `drive-release.json`), at most 64 bytes, holding one leading UTF-8 byte-order mark or none, then the
    month, then nothing, one LF or one CR LF;
  - anything else is damaged (`not-a-file`, `empty`, `too-large`, `not-a-month`) and never guessed at;
    a failed read is `unreadable` with its errno token only; no file (`ENOENT`, `ENOTDIR`) is `absent`.
    `readKitSupport` is synchronous, never throws, caches nothing and logs nothing;
  - the reader checks the form only, never a range: whether the month is past is the support
    computation's (F-12). As built in P6 (T6.4a), `supportNotice` computes from the month the caller
    parsed and only checks that month's form again (the table's "Inputs" row; CF-37; _Was:_ "P6's T6.4a
    computes from the parsed month and adds no parse of its own");
  - the builder's bytes: the month and one LF, 8 bytes, ASCII, no byte-order mark, created exclusively
    (never through or over a link or an existing file). The sell gate accepts only these bytes (§9.5).
- **What the app shows** (as built in P6's second half, PR-6b: T6.4b `dc8d77df`, the line
  `updates.version.supportUntil` in Settings → Updates' card "This version"; `updates:status` carries the
  stamp as `supportEnd` and the build date as `buildDate`, §3.5; _Was:_ "P6's second half, PR-6b: T6.4b;
  PR-6a has no screen, and its `updates:status` carries …"): the date only when the file holds a month.
  "Copy details for support" shows the month, `absent` or `unreadable`, and a damaged stamp as
  `unreadable` (§5.9); a drive without one (a DIY drive) shows no support date, only the age reminder.
- **The writer, as built** (replaceable): `build-commercial-drive -SupportEnd <YYYY-MM>`
  (`--support-end` in the `.sh` twin) is required on every run but `-VerifyOnly`, a dry run included: an
  exact `YYYY-MM`, not before the building computer's current UTC month, with no upper bound. The month
  is echoed in words before step 1 ("kit-support.txt: support ends December 2031 (2031-12)"). Write-once
  as built: the same month in the builder's bytes is kept untouched; another month, a file that is not
  the builder's 8 bytes (a hand edit's CR LF or byte-order mark included), a link or a folder is refused
  (exit 1) before step 1; unsold stock is stamped again by deleting `config/kit-support.txt` on purpose.
  The builders run the helper `scripts/lib/write-kit-support.mjs` as `node --no-warnings`, right before
  the drive record (§8.5). The check at dispatch (the stamp not earlier than the dispatch month plus the
  declared period) is the Kit ritual's (P11c, CF-37), not the builder's.
- **The build date** has one source: the release commit's committer date, written at build time into a
  generated JSON beside `keys.json` and pinned by the release guard (§2.7); never a file's modification
  time, which a copy to exFAT resets. Its name and shape: §5.10 (table B.11).
- **The age reminder**: offline, 6 months after the build date; a dismissal hides it for 6 months, then
  it shows again; on Home and in Settings → Updates (G-29 (a)). It says that newer versions, if there
  are any, are listed at the update address, which it prints as `<G17-ADDRESS>/from/{runningVersion}`
  (§3.3; T6.0c, _Was:_ "at the update address"). The page answers "you're up to date" where the Kit's
  line has nothing newer. Where it shows, the dismissal's key and who reads it: the last rows of the
  table below (T6.0c).
- **The end-of-support notice** is worded so it stays true if the period is later extended: the support
  period stated at purchase ended on the date, HilbertRaum keeps working as it is, and newer versions,
  if there are any, are listed at the address.
- **The clock rules**: both notices say "according to this computer's date"; both stay silent while the
  clock is before the build date. **Past `max(build date, support end)` + 3 years the notice is
  reworded, never suppressed**: a correct clock four years after the support end is exactly when a Kit
  left in a drawer needs it.
- Golden dates (§10.2): the table's last row. **The counting is the owner's rule** (A1, 2026-11-27, F-12
  released from G-13's "counsel first"): support runs through the last day of the stamped month, by the
  computer's local date; the age counts in whole calendar months; the reminder comes 6 months after the
  build date. Counsel's answer (O3) sets the month stamped on each Kit (U10, P11c); a different counting
  is made up for by the stamp, never by this rule. _Was:_ "Golden dates (§10.2): the build date − 1 day,
  both sides of the bound, the build date + 10 and + 30 years. Counsel is asked how the support period is
  counted before F-12 freezes."

**The support computation** (T6.0, 2026-11-27; F-12, the owner's rule A1). The exact values below replace
the bullets above where they leave one open; where the two read differently, the table decides. As built
in P6's first half (T6.4a, `6bee706c` to `db68687f`): `supportNotice` gives the answer of each of the 97
golden dates written before it (`updates/import/f12-support-dates.json`, §10.8; none changed; T6.4a's
review A ran them under four time zones as well). Its one caller is the renderer helper of the row "Who
reads it" below, `renderer/screens/updates/update-reminders.ts` (PR-6b, T6.4b `dc8d77df`; _Was:_ "no
screen calls it yet (T6.4b, PR-6b)").

| Value | Exact value | Source | Frozen since |
|---|---|---|---|
| The function | `supportNotice(input)` in `apps/desktop/src/shared/updates/support.ts`: pure, imports nothing, and takes everything as arguments: it reads no clock, no file and no storage, so the renderer and main may both call it; never throws, for any argument at all: an argument whose reading throws (a getter or a Proxy that throws) gives no notice (T6.4a review A G1; _Was:_ "never throws", with no bound) | W-17, F-12; CF-37 | R1 |
| Inputs | `buildDate`: §5.10's reader's text or null. `supportMonth`: `readKitSupport`'s `month` (`YYYY-MM`), or null for `absent`, `unreadable` and `damaged` (the main-side caller reads and parses the stamp, CF-37; the function reads no file and only checks the month's form again, below; T6.4a review A G4; _Was:_ "the main-side caller reads the stamp and the function parses nothing"). `today`: the computer's local calendar date, `{ year, month, day }` from `getFullYear()`, `getMonth() + 1` and `getDate()` of one `new Date()`, taken by the caller. `dismissed`: at most one date per notice code, an object whose own keys may be `UPD-AGE-REMINDER`, `UPD-SUPPORT-ENDED` and `UPD-SUPPORT-ENDED-LONG-AGO`, each holding the local calendar date that notice was last dismissed on (the same shape as `today`); kept by the renderer under one `localStorage` key on this computer (the rows "The dismissal's key and form" and "Who reads it" below; T6.0c, _Was:_ "kept by the renderer (PR-6b, W-15's allow-list; T6.9b reviews where)"). What does not read counts as null, never as an error: a `buildDate` not in §2.4's `issued` grammar (its first ten characters a real date, a year from 2000 to 9999), a `supportMonth` that is not `YYYY-MM` with a month from 01 to 12 (four ASCII digits, a hyphen, two ASCII digits, nothing before or after; its year is not bounded), a `today` that is no real date (below: then no notice at all), and a `dismissed` entry that is no real date (that entry counts as none); a `dismissed` that is not a plain object (null, a string, a number, an array) counts as no dismissal at all, and an entry under any other key is ignored (T6.0 fix 6; _Was:_ a `dismissed` that is no object unstated). Every field (`buildDate`, `supportMonth`, `today`, `dismissed`, a dismissal entry, and a date's `year`, `month` and `day`) is read as an own property: an inherited one counts as absent. An input that is no object, or is an array, gives no notice (T6.4a review A G2, G3). _Was (T6.0 fix 1, L1-m-3, L1-m-4):_ "`dismissed`: the last dismissal, `{ code, on }` with the notice's code and the local calendar date it was dismissed on (the same shape as `today`), or null", with nothing said of an input that does not read | A1; G-29 (a); CF-37 | R1 |
| Dates | a date is a day of the Gregorian calendar; dates compare by year, then month, then day. A month's last day is the 31st in January, March, May, July, August, October and December, the 30th in April, June, September and November, and in February the 29th in a leap year (a year divisible by 4 and not by 100, or divisible by 400), else the 28th. **N months after a date** is the same day N months later, or that month's last day when it has fewer days: 2026-08-31 + 6 months = 2027-02-28, 2027-08-31 + 6 months = 2028-02-29. A real date here has three integers (JavaScript numbers for which `Number.isInteger` holds: a string, a `Number` object or a BigInt is none; T6.4a review A G5): a year from 1 to 9999, a month from 1 to 12 and a day that month has. A `today` that is no real date gives no notice; a `dismissed` entry whose date is no real date counts as none (T6.0 fix 1, L1-m-3; _Was:_ the year bound unstated) | A1 ("whole calendar months") | R1 |
| The build day | the date part of the build date (its first ten characters, a UTC date), compared with the local `today`; the two can differ by a day around midnight, which moves a threshold by at most that day | §5.10; A1 | R1 |
| The age | in whole months: the largest N ≥ 0 for which N months after the build day is not after `today` | A1 | R1 |
| The support end | the last day of the stamped month: support runs through that day, by the computer's local date; it has ended when `today` is after it | A1; G-13 (b) | R1 |
| The answer | the first that applies: (1) `buildDate` null → no notice (missing or malformed is silent, §5.10); (2) `today` before the build day → no notice (a clock before the build date stays silent); (3) a stamp and an ended support: `today` after the day 36 months after the later of the build day and the support end → `UPD-SUPPORT-ENDED-LONG-AGO`, else `UPD-SUPPORT-ENDED` (past `max(build date, support end)` + 3 years the notice is reworded, never suppressed; an ended support replaces the age reminder, one notice at a time); (4) an age of 6 months or more → `UPD-AGE-REMINDER`; (5) no notice. Then the notice found is hidden when `dismissed` holds a date for its code, that date is not after `today`, and `today` is before 6 months after it: a dismissal hides that notice for 6 months (G-29 (a)) and no other one, so the end of support and its rewording each show even when the notice before them was dismissed, and a notice that comes back (a clock corrected, a stamp read as `unreadable` for a moment) keeps its own dismissal; a dismissal dated after `today` (a clock set back since) hides nothing. _Was (T6.0 fix 1, L1-m-4):_ "hidden when `dismissed` names its code, `dismissed.on` is not after `today`, and `today` is before 6 months after `dismissed.on`" | A1; G-29 (a); W-17 | R1 |
| Parameters | `UPD-AGE-REMINDER`: `ageMonths`; `UPD-SUPPORT-ENDED`: `supportEnd` (the stamp's `YYYY-MM`); `UPD-SUPPORT-ENDED-LONG-AGO`: `supportEnd` and `ageMonths`. The copy says "according to this computer's date" and may show that date (W-17's reworded copy), which the renderer has | W-17 | R1 |
| Golden dates | (§10.2; T6.0b wrote them from this table, before the function existed: `updates/import/f12-support-dates.json`, 97 dates, §10.8; _Was:_ "T6.0b writes them from this table") for one build day and one stamp: the build day − 1 day and the build day itself (no notice); 6 months after it − 1 day (no notice) and on the day (`UPD-AGE-REMINDER`); a build day at a month's end (31 August → 28 February, and 29 February in a leap year); the support end's last day (no end notice) and the day after (`UPD-SUPPORT-ENDED`); 36 months after the later of the two days (`UPD-SUPPORT-ENDED`) and the day after (`UPD-SUPPORT-ENDED-LONG-AGO`); the build day + 10 and + 30 years, with and without a stamp; a dismissal 6 months − 1 day and 6 months back; a dismissal of another code only; dismissals of two codes at once; a dismissal dated after `today`; a stamp whose month ends before the build day (an update installed after the support ended); a `buildDate`, a `supportMonth`, a `today` and a `dismissed` entry that do not read (a build date in 1999, a `today` in year 0 or 10000, month 13, 30 February, 29 February in a year that is not a leap year) | §10.2; W-17 | R1 |
| Where the notices show (T6.0c) | on Home's notice slot and in Settings → Updates (G-29 (a)), never on the unlock screen, one at a time (§5.7). `UPD-AGE-REMINDER` shows on every copy whose build has a date, a root that is no prepared drive and a build without keys included (a standalone download, the Mac cache copy after "Use a workspace on this computer instead"), since it is the only in-product signal for buyers the project cannot email (G-29) and a DIY drive gets it too (G-13 (b)); so its help must hold where no update file can be installed (the copy deck's fix round, review row 7). `UPD-SUPPORT-ENDED` and `UPD-SUPPORT-ENDED-LONG-AGO` need a support month, so they show on a prepared drive only. Their address: §3.3, `/from/{runningVersion}`. _Was:_ unstated beyond "on Home and in Settings → Updates" | G-29 (a); G-13 (b); deck review row 7 | R1 |
| The dismissal's key and form (T6.0c) | the renderer's `localStorage` key `hilbertraum.updates.dismissedReminders` (the `hilbertraum.<area>.<name>` form of `LOCAL_STORAGE_KEYS`; T6.4b adds it there with what it holds and what a lost or foreign value means). Its value is `JSON.stringify` of the `dismissed` object above: own keys among the three codes, each `{ "year": <n>, "month": <n>, "day": <n> }`, the local date of the last "Hide for 6 months" on that code. Read: `JSON.parse` in a `try`, the result passed to `supportNotice` as it is; a missing key, a value that does not parse, a `localStorage` that throws, and a value that is no plain object all count as no dismissal (the function's own rule), and an entry that is no real date counts as none: so a lost or foreign value only shows a reminder again, the safe side (§8.7). Write ("Hide for 6 months" on a reminder): every own entry of the current value is kept as it stands, the three codes' and an entry under any other key alike (the key is shared by every version on this computer, and a later version may keep a fourth entry there), that code's entry is set to `today`, and the whole value is written again; a value that does not parse or is no plain object is replaced (T6.0c fix round 1, lens m10). The click hides the reminder at once; a write that fails keeps it hidden until the window reloads | W-15; §8.7; G-29 (a); deck `updates.reminder.dismiss` | R1 |
| Per computer (T6.0c) | the `localStorage` lives in the browser profile in the user-data folder on this computer (`%APPDATA%\@hilbertraum\desktop` on Windows, §8.7; a developer run's own `-dev` folder, `index.ts`), not on the drive. So a dismissal is kept on this computer only: another computer shows the reminder again, and every HilbertRaum used on this computer (every version and every Kit) shares it, so "Hide for 6 months" on one Kit hides that reminder for another Kit on the same computer too. The deck says so to the user (`updates.reminder.dismiss`'s owner point) | W-15; §8.7 | R1 |
| Who reads it (T6.0c) | one renderer helper, used by Home's notice slot and by Settings → Updates alike: it reads the key, takes `today` from one `new Date()`, and calls `supportNotice` with `updates:status`'s `buildDate`, the support month (`drive.supportEnd.month` on a prepared drive whose `supportEnd.state` is `month`, else null) and the dismissals. Both places therefore show the same notice on the same day, and a dismissal in one hides it in the other | F-12; G-29 (a) | R1 |
| The version card's age (T6.0c, S3) | no row: the card "This version" shows the build date only (`updates.version.date`); the age shows in `UPD-AGE-REMINDER`'s text, from `supportNotice`'s `ageMonths`. `support.ts` is frozen and gives the age only with codes 30 and 32, and a second month count in the renderer would be a second F-12 rule that could disagree with the reminder on the same day. The deck's `updates.version.age.one` and `.other` go | F-12; deck S3, review row 10 | R1 |
| The announcement line (T6.0c, Q5) | `updates.arrive.announce` ("We announce important updates by email. If you didn't buy this drive directly from us, register at {registration} …", the owner's answers C and G to the copy deck, 2026-12-08; _Was:_ "We announce updates by email … your Kit … {registration}") shows in Settings → Updates only on a prepared drive whose `supportEnd.state` is `month`, the drive the Kit builder stamped (§8.4's first bullets). The support contact line (`updates.support.contact`) follows the same rule (§8.3; the owner's answer F). This is a display rule for these two lines, not G-13's "this is a Kit" test, which no longer exists: a DIY drive carries no month and gets the releases page instead (`updates.arrive.listed`, §3.3) | G-13 (b); deck Q5, review row 17 (iii) | R1 |

### 8.5 `config/drive-release.json` (F-13, W-20)

As built in P3 (T3.3a and its fix round, T3.3b): the reader `readDriveRelease` in
`main/services/updates/drive-release.ts`, the helper `scripts/lib/write-drive-release.mjs`, the golden
`tests/fixtures/readers/f13-drive-release/` (whose `read` and `noCache` groups are F-13's; its
`artifacts`, `tree` and `writes` groups follow the replaceable helper and P6's freeze of the root names).

**What release 1 reads, frozen:**
- the reader returns one of four kinds: `absent` (no file: `ENOENT`, `ENOTDIR`); `unreadable` (it is
  there, but the read failed just now: its errno token only, no constraint for that read only, nothing
  cached); `damaged`, with one fault (`not-a-file`, `empty`, `too-large`, `not-json`,
  `not-an-object`); or `record`, holding `appVersion`, `format` and `highestVersionSeen`, each
  `absent`, `invalid` or `valid` with its value;
- only `app_version` reaches a decision (the version rule, §2.5, through `driveAppVersion`): its valid
  value, otherwise null, no constraint. `format` and `highest_version_seen` are returned and never
  acted on: a record with `format` 2 or 99 has its `app_version` read as usual, so a later `format`
  bump never stops release 1, and a breaking layout takes a new file name; `highest_version_seen` is a
  reserved name. What the startup line logs (`release`, `release_format`, §5.3): a valid `app_version`
  and a valid `format`; an invalid field counts as absent, so the line shows `release=absent` and no
  `release_format`, and the log does not tell an invalid field from a missing one;
  `highest_version_seen` is returned and never logged (T3.7's review, F11-1 = F13-1);
- anything but a regular file at the name (a folder, a named pipe, a symbolic link or junction, to a
  record or to nothing) is `damaged not-a-file`, never opened or followed; 0 bytes is `damaged empty`;
  over 1,048,576 bytes is `damaged too-large` and never opened; exactly 1,048,576 bytes is read;
- one leading UTF-8 byte-order mark is removed; a second one, or one after any other byte, makes the
  file no JSON. The text is decoded leniently: bytes that are not UTF-8 inside an unknown field do not
  damage the record; inside `app_version` they make it invalid;
- only own fields count (a field under an own `__proto__` key is no field); with a duplicate key the
  last one counts; keys are compared byte for byte (`Format` and `"app_version "` are unknown), with
  JSON escapes in keys decoded;
- `app_version` and `highest_version_seen` are valid only as SemVer 2.0.0 (T3.1's parse), ASCII, at most
  64 bytes, compared byte for byte and never trimmed; anything else, `null` included, is `invalid`: it
  counts as absent. The startup line shows an invalid `app_version` as `release=absent`, the token of a
  missing field or file, so the log does not tell an invalid field from a missing one;
  `highest_version_seen` is returned and never logged;
- `format` is valid as a safe integer of at least 1 (`1.0` reads as 1); anything else (0, −1, 1.5,
  `1e400`, 2^53 + 1, `"1"`, `null`) is invalid, and the startup line then has no `release_format`, as
  for a missing one;
- no cache: a rewrite of the same size and time is seen at the next read; the reader never throws and
  logs nothing;
- the open (the fix round): one `lstat` first, then an open that adds `O_NOFOLLOW` and `O_NONBLOCK` on
  macOS and Linux, then a check on the descriptor that a regular file was opened, else
  `damaged not-a-file`. What remains of the window between the `lstat` and the open: on Windows a link
  put at the name then is followed to the file it names; on macOS and Linux it fails the open as
  `unreadable` (`ELOOP`), not `damaged`, both no constraint (kept as built); a file cut to 0 bytes then
  reads as `not-json`;
- **a `config/` that is itself a link is followed** (a recorded residual, the #1047 class shared with
  `policy.json` and `drive.json`: whoever can place the link can write the file; pinned by a read
  vector);
- **On a Kit, release 1's app never writes the file: its writer (P8) runs only as the new version of an
  update, which release 1 never is on a sold drive. No later writer may rely on it; release 1's writer
  keeps every duty of §8.5** (T3.7's review, F13-2, frozen in the reviewer's wording; G-40 (b) puts
  P8's in-app writer, §6.9, §6.10, into release 1). P8's T8.2 pins the two triggers with a row: a
  release-1 start with no `unconfirmed.txt` naming its own version writes nothing under `config/`
  (CF-32).

**What every writer keeps:**
- the bytes: UTF-8 without a byte-order mark, LF, a two-space indent; the writer's own fields first
  (`format`, `app_version`, `systems`, `files`), then every other field of an existing record in
  `JSON.parse`'s own-key order (an own `__proto__` and `highest_version_seen` included); never a record
  over 1,048,576 bytes;
- **unknown fields are kept, as far as a double holds them** (T3.3a's review, M1): release 1's helper
  rewrites a record through `JSON.parse` and `JSON.stringify`, so a later writer's own fields must
  survive a round trip through an IEEE double parser: integers beyond ±(2^53 − 1) and wide values go in
  strings; no duplicate keys; no meaning in key order, number spelling, string escapes or whitespace;
  no nesting beyond 64 levels (T3.7's review, F13-4: how deep `JSON.parse` goes is the engine's, so
  golden `R10`'s 400,000 levels admit two answers). A golden `writes` vector pins what the helper does
  to such a record (2^53 + 1 becomes `9007199254740992`, `1e400` `null`, `-0` `0`, `1.0` `1`; a
  duplicate keeps its first place with the last value). The helper decodes leniently and writes UTF-8,
  so a kept string that is not valid UTF-8 is not kept byte for byte (such bytes come back as U+FFFD),
  and a string comes back in `JSON.stringify`'s spelling, not with the escapes it was written with
  (T3.7's review, F13-3);
- **the owned fields**: an older builder's helper may rewrite `format`, `app_version`, `systems` and
  `files` at any time, in release 1's shape and with `format` back to 1, so a later shape takes new
  field names and no later reader infers its own fields from `format`; `format` stays informational;
- **a damaged record is replaced**: the helper writes a fresh one (with one warning line, exit 0), and
  the damaged record's unknown fields are lost; a folder or a link at the name is refused instead;
- `highest_version_seen`: the highest version that confirmed a start on this drive, written only after a
  confirmation (P8 fixes the rule, T8.2); release 1 never acts on it (§2.5), and the helper never writes
  it;
- `app_version` = the version of the apps at the root after the writer's operation: the confirmed new
  version after an update, the target after "Go back", unchanged after an automatic fallback; valid up to
  64 bytes (P4 refuses a longer payload version, CF-36). A writer that did not place the apps itself
  (`prepare-drive`, the Kit builder's last writing step) writes, as built (the kept rule): the one
  version when every root app carries it (one version for all means one app per system, since the
  version is part of the name); otherwise an existing valid value that a root app still carries by its
  exact name, so a re-run never drops a lagging system's floor and the kept value is never ahead of the
  root (a root `*.app` never carries one); otherwise it omits the field, which means no constraint;
- `systems` lists the systems with an app at the root, sorted; `files` lists the path and lower-case
  sha256 of the root app files, the four start files (`Start HilbertRaum.cmd`,
  `Start HilbertRaum.command`, `start-hilbertraum.sh`, `READ ME FIRST.txt`) and every regular file under
  `runtime/`: links are never followed (`runtime/` itself included), `._*` and `.DS_Store` are skipped,
  nothing comes from `config/`, `models/`, `docs/`, `logs/`, `workspace/` or `updates/`, and paths are
  sorted by UTF-16 code unit. The bytes depend on the tree alone, so both builder twins write the same
  record by running the one helper;
- the root names (not frozen here: F-18 is P6's, CF-33): an app carries a version by its exact,
  case-sensitive name, never by a prefix; a folder `*.app` that does not start with a dot is a macOS app
  of no known version; a file named `*.app`, a folder named like an app file and a link are no app. P6
  decides the case rule (the Windows start file's glob matches without case);
- the support end is **not** in this file (§8.4).

**Who writes it**: the node helper `scripts/lib/write-drive-release.mjs`
(`--target <drive root> [--dry-run]`), which loads the app's own reader module through Node's type
stripping (Node 22.18 or later), so the read, the version check, the root-name rule and the serializer
have one definition. It refuses a target that is not a prepared drive, a `config/` that is not a real folder, an existing
record it cannot read just now, and a folder or link at the record's name; it writes through
`drive-release.json.tmp`, a flush and a rename, then reads the record back (exit 1 with "the record was
written but could not be read back as written; check the drive" when that fails); a reader that cannot
be loaded gives one line and exit 1, nothing written. Every line it prints starts with
`drive-release.json`.
- `build-commercial-drive`: as **the last writing step, before the final check**: an un-numbered block
  after `verify-models --generate` (step 6) and before the gate (step 7), inside the verify-only guard,
  right after the support-end stamp (§8.4); the seven step numbers are unchanged. `-VerifyOnly` writes
  neither file; `-DryRun` plans both and writes neither; `-SkipPackage` writes the stamp and a record
  without `app_version`. After apps copied by hand, the record is written again
  (`node --no-warnings scripts/lib/write-drive-release.mjs --target <drive>`) before `-VerifyOnly`, or the
  builder is run again with `-AppArtifact`. Both builder twins run the helpers as `node --no-warnings`
  (Node's type-stripping warning would print a local path), show only the lines that start with the
  helper's file name, and stop the build on a non-zero exit; `node` 22.18 or later on `PATH` is checked
  before step 1;
- `prepare-drive`: at its end when `node` is on `PATH`, on every run (`-Force` or not; unknown fields
  kept); without `node`, or when the helper fails, one line and exit 0; under `-Kit` it leaves the record
  to the builder; it never writes `kit-support.txt`;
- the new version rewrites it after its confirmation and before "Go back" (§6.9, §6.10; P8).

`config/drive.json`'s `drive_format_version` and `config/checksums.json` are written by the drive scripts
(`prepare-drive` writes `drive_format_version`; `verify-models --generate` writes `checksums.json`) and
read by no rule; release 1 only logs `drive_format_version` (§8.2).

### 8.6 Audit events (W-18)

Content-free events in the workspace's audit log: `update_staged`, `update_applied`,
`update_rolled_back`; `update_check` and `update_download_*` are reserved for the online-check version.
An event that happens before unlock goes to `update.log` only. The engine download after an update
records the existing `engine_install_*` events with its own `trigger`.

As built in P6's second half (PR-6b, T6.10b, `875866f6`): `update_staged`, the first of these
(`AuditEventType`; its label `diag.audit.update_staged`, "Update prepared"), once per import that commits.
Its message is the fixed English "An update was prepared on the drive", with no value in it (audit
messages are English and never translated; some other events put an id into theirs), and its metadata
is `{ version }` only: never a path, the update file's name or anything the user
typed. The update service tells its audit hook after it has handed the `import-staged` line to the drive's
`update.log`; the normal start sets the hook as `initBackend`'s last statement
(`main/services/updates/audit-hook.ts`), so a start that throws leaves none, and the failure state never
sets one (CF-59). Writing the event is a write to the workspace, so it is admitted as every other workspace
write in main is (AUD-02): the hook writes it only while `workspaceAdmitsWork(workspace)` holds when the
import commits (unlocked, and no lock tearing down), and otherwise drops it, never queued, so the
recorder's buffer for events while locked never holds it; the `import-staged` line is then the import's
record. So Diagnostics → Activity shows "Update prepared: An update was prepared on the drive" for an import
made while unlocked, and nothing for one made from the unlock screen; the version is in the event's
metadata only, and on screen in Diagnostics' "Prepared update" row (§8.3) (T6.10b rulings 1 and 3; T6.7's
walk; _Was:_ unstated). `update_applied` and `update_rolled_back` are P7's.

### 8.7 Pins on the user's computer (W-15)

The user-data folder is shared by every version and every Kit on one computer, so (as built in P3,
T3.4):
- `appId`, the app scheme and the name the user-data folder derives from are pinned, as spike 8 found
  them (§10.6), and never changed: on Windows the folder is `%APPDATA%\@hilbertraum\desktop`, named by
  the `name` of the app's `package.json`, which carries no `productName`. The pins are
  `packaging.test.ts`'s "the user-data folder's name never moves": (i) `apps/desktop/package.json` is
  named `@hilbertraum/desktop`; (ii) it carries no `productName` and no `build` object, and
  electron-builder's `extraMetadata` sets nothing but `version`; (iii) `src/main` moves none of
  `userData`, `appData` or `sessionData`, except `userData` for a developer run, never renames the app
  (`setName`, `app.name =`), and takes the single-instance lock at module top level after that move;
  (iv) no start file, script, workflow or app source, nor the build config or an npm script, passes
  `--user-data-dir` or `--profile-directory` (in the build config, the npm scripts of both
  `package.json` files and the app source the switch's bare name counts too; three developer tools that
  pass a scratch one on purpose are named: `scripts/verify-mac-build.sh`, `scripts/check-netlog.mjs`,
  `scripts/release/run-hold.ps1`), and no start file sets `APPDATA`, `LOCALAPPDATA`, `USERPROFILE`,
  `XDG_CONFIG_HOME` or `HOME` for the app; (v) `appId` `space.hilbertraum.app`, the scheme
  `hilbertraum`, and `productName` and `executableName` `HilbertRaum` stay;
- **a check on the packaged build asserts the path itself** (T1.11 S8-1; T3.4's Q1): the step "Check
  the packaged app's user-data folder (app-update W-15)" in `release.yml`'s `build-win` leg starts the
  portable exe just built the way a user does (a scratch drive root, no profile switch) and waits for
  `%APPDATA%\@hilbertraum\desktop\lockfile`, which exists only while an instance holds that profile; it
  fails when none appears there within 5 minutes or when the start leaves a lockfile anywhere else. It
  runs on every `v*` tag and every dispatch of the workflow (its first run is a dispatch on the branch
  before PR-3, with the owner's OK), the release job needs it, and P11c's T11.15 runs it on the release
  head; a `packaging.test.ts` row pins its wiring;
- an allow-list pins the renderer's `localStorage` keys (`repo-hygiene.test.ts`): Chromium recreates a
  store it cannot open, so nothing whose loss changes behavior may live there. The list holds four UI
  preferences that fall back to a default when lost (`hilbertraum.uiLanguage`,
  `hilbertraum.chat.listCollapsed`, `hilbertraum.docs.railCollapsed`,
  `hilbertraum.docs.locationsMoreOpen`), and PR-6b adds a fifth, `hilbertraum.updates.dismissedReminders`
  (the reminders' dismissals, §8.4; lost, a reminder only shows again: T6.4b, T6.0c, _Was:_ the four
  alone); nothing is kept in IndexedDB, and no other browser store of
  the profile (CacheStorage, the origin file system, cookies, Web SQL) is used; the screenshot harness
  `renderer/preview/`, which never ships, is left out;
- not a pin of the profile, but added in T3.4's review fix round too: a `repo-hygiene.test.ts` row
  refuses a raw bidirectional-control or line-separator character (U+202A to U+202E, U+2066 to U+2069,
  U+200E, U+200F, U+061C, U+2028, U+2029) in any tracked file of `apps`, `scripts`, `launchers`,
  `docs` and `.github` it reads (an escape stays allowed; T3.8's S-1);
- `portable.unpackDirName: true` joins these pins once #1043's fix reaches the integration branch (an
  open item for the phase running then);
- two checks that [`packaging.md`](packaging.md)'s pre-ship checklist holds as items 14 and 15 (T3.4's
  review, R-14): item 14, the name inside each built `app.asar`, runs on every release (W-15); item 15,
  the portable stub's hold on the drive-root exe, measured by `scripts/release/run-hold.ps1` (moved
  from the spike's working papers with its `lib.ps1` and `T11Native.cs`, every path a parameter), is
  re-run by P11c on every electron-builder, NSIS or Electron major bump.

---

## 9. Release side and ritual

_Status: the release tools are built (P5, branch `feat/updates-release-side`): the payload writer, the
offline signer, the update-file builder, the draft and post-publish check, the toolchain archive, the
`release.yml` changes (§9.3, §9.9), the sell gate's two halves (§9.5, P3 and P5) and the voice-engine
builds with the first files-only release (§9.7). One dry run of the whole chain ran on real CI output
with a throw-away key on 2026-11-30 (T5.8; nothing published). Still planned: release 1 itself and its
release pull requests (P11c, §9.2), the production keys (O2), the fix line's first use (§9.6), and what
later phases replace (P7's apply scripts in place of the fixture ones, P11a's walk, T11.14's reader
snapshot, T5.14b's signed Windows engine files). The owner's step-by-step checklist is
[`packaging.md`](packaging.md) "The release ritual (app-update W-23)" (T5.6); this section says what
each tool checks. The release tools are replaceable; the published assets and the keys are permanent._

### 9.1 The deploy stop and the integration branch

- The whole wave lives on one integration branch, `feat/app-updates` (G-2 (b)). Every phase pull request
  targets it with green CI (`ci-success` is required there through the existing ruleset, G-41);
  `master` reaches it only through sync pull requests. `master` receives the wave once, through one
  final pull request merged with a merge commit.
- Until then `master`'s `BUILD_STATE.md` points at the branch and lists the files release 1 freezes
  (G-42), so other work on `master` asks before it changes them.
- **No version tag before release 1**, on any branch. One exception: a files-only GitHub release whose
  tag does not start with `v` (§9.7).

### 9.2 Release 1 on `master` after the final pull request

After the final merge, release 1's release pull requests land on `master` through CI: the version bump
and its CHANGELOG section; the production `keys.json` (§2.7); the Windows code-signing (Authenticode)
wiring once the certificate exists; the approved `SECURITY.md` "Supported versions" text; then, right
after the tag, the release-1 import-reader snapshot and the release record (also into `kit/<version>`).

Release 1 is tagged on `master`:
- once every system's real-hardware tests passed (G-15 (a): every Kit carries all three systems; a
  failing system holds release 1, never a reduced Kit);
- with the production keys and the Kit's support end date (§8.4) in place;
- with the update walk re-run on `master`'s head and, for a Windows Kit, on the signed artifact;
- and it is published only after the key proof (§2.8) passed on its draft artifacts.

**Versions**: `master` stays at 0.1.66 through the deploy stop. Release 1 is the next minor version;
its patch numbers belong to its fix line (§9.6); the next release from `master` is the minor after it.

### 9.3 The release ritual (W-23)

**The terms used below, defined once** (T5.3 review, record gaps). **Supported** has two meanings that
the tools keep apart: *the list* is `scripts/release/supported-tags.json`, the tags Kits were built from
(a JSON array of `{ "tag": "v<version>", "first_kit_build": "YYYY-MM-DD", "support_end": "YYYY-MM" }`,
`support_end` the latest `kit-support.txt` month of any Kit built from the tag, no tag twice; an entry
past its `support_end` is a warning; T5.3 Q1); *the checks* do not all run over the same releases
(T5.6 review, m-1). With a non-empty list, only the **key-set** check also covers the published stable
releases between the list's tags and the release (a Kit may have updated to one); the **floors**, the
**`min_upgrade_from`** bound and the **reader run** cover the list's scope only (every listed tag for
`kit`, the line's for `fix`), and the published stable releases below the list's oldest tag are covered
by nothing: a warning names them. With an empty list, once release 1 exists, every one of these checks
runs for each published stable release from release 1 on below the release (step 4, "The key sets"). The list is entered in the first release
bump after a Kit batch and may stay `[]` until then; it is kept on the fix branch too, whose bump commits
carry it as `master`'s do (T5.3 re-check). **Release 1**, for the tools, is the lowest `v<version>` tag
other than the release's own whose `keys.json` holds a key (T5.3 Q4). **A release tag** is `v<version>`
in lower case (`release.yml` builds no other). **The kinds** are `kit` (the newest line's release,
offered to every Kit, published as Latest), `fix` (an older Kit line's fix release: stable, never Latest,
§9.6) and `diy` (no envelope; stays flagged pre-release; never Latest). **The floors stated at sale** of
a supported tag are the `requires` of that tag's own published envelope (T5.3 Q3).

1. **The build** (T5.5, T5.7; [`packaging.md`](packaging.md) "The release workflow"). A `v*` tag push
   runs `release.yml` (on any branch), every job on a pinned runner label. The three build legs make the
   apps, an engine zip per system (the Linux one new in P5) with its size printed for G-27's trend, the
   SBOM (`hilbertraum-release-sbom.cdx.json`: `npm sbom` over the lockfile with the pinned npm, plus
   hand-written components for Electron as shipped and the engine pins; an asset of its own, kept out
   of the signed payload, since no two runs give the same bytes) and, per leg, an electron-builder cache
   artifact for §9.9's archive. The `payload` job, which has no tag test and read access only, writes
   the payload with `make-payload.mjs` from a full checkout of the release commit: `files[]` lists every
   member, the apply scripts and the start files included (`--apply launchers/apply`, P7's scripts,
   since T7.13; _Was:_ "the fixture apply scripts until P7"); the
   owner's decisions for the release (`summary`, `requires`, `min_upgrade_from`, `engine_min`) come
   from the committed inputs file `scripts/release/payload-inputs.json`, which the release bump pull
   request sets and which is so bound to the tag (T5.1 Q1; T5.5); `issued` is the commit's committer
   date (§2.4). The inputs file holds release 1's own pin of every engine family as `engine_min`
   today; when a later release pins a newer engine, `engine_min` stays where step 4's bound allows, and
   the `packaging.test.ts` inputs row, which expects `engine_min` to equal `engines`, changes with that
   release (a recorded changed assertion; T5.5 Q3). The `release` job runs on a tag push alone, stops when the tag already has a published
   release (T5.7 M-3), and writes a **draft**, flagged pre-release, holding the apps, the engine zips,
   the SBOM, `SHA256SUMS.txt` and CI's payload as `hilbertraum-release-payload.json`, the file the
   signer takes as `--payload`. CI signs nothing.
2. The owner smoke-tests the draft's artifacts, then runs the signing tool **offline** ("sign what you
   tested"): it rebuilds the payload from the smoke-tested files plus the tag checkout and signs only if
   it is byte-identical to CI's; the tag checkout is a git checkout whose HEAD is the release tag's
   commit (`refs/tags/v<version>`), else it refuses, and the release's key set is that tag's own
   `keys.json`, read from git at the tag, never the working tree (`--keys-of <tag>` names another
   release tag whose set holds the key, the custody case of §2.2; `check-draft` stays the authority that
   every supported tag verifies a signature) (T5.2 review, M-1); the tag is resolved once to its commit
   and used by that commit from then on, and a checkout in which git hides a change (an
   `assume-unchanged` or `skip-worktree` entry) is refused, by the signer and by `make-payload` alike
   (T5.2 re-check, N-5; fix round 1, S1); at the terminal, input typed before a prompt is printed is
   discarded, never taken as an answer, and Ctrl-C ends the tool at any moment it can read input
   (T5.2 re-check, N-1); the signing computer starts the tool with a plain `node` from a clean shell:
   the tool refuses `NODE_OPTIONS`, `NODE_PATH`, `NODE_COMPILE_CACHE`, `OPENSSL_CONF`, `OPENSSL_MODULES`
   and any Node flag but `--no-warnings` and `--experimental-strip-types`, and cannot see what was
   loaded before its own check runs (a limit, T5.2 re-check, N-4); it checks the engine entries against `runtime-sources.yaml` at the tag;
   it refuses a payload in which `requires` is present and no object, or a `win32`, `darwin` or `linux`
   value breaks the floor grammar of §2.4 (its digit and length bounds included), which every
   release-1 Kit would refuse on every system (§2.4; the pre-publish check refuses it too; T4.0's
   review: _Was:_ "a payload whose `requires.linux` is not a string of dot-separated decimal integers,
   which every release-1 Kit would refuse"); it prints the version, the channel and `min_upgrade_from`
   and waits for a typed confirmation. It can add a signature to an existing envelope in a second
   offline session (rotation). Routine releases are signed by the active key alone.
   **As built** (`sign-release.mjs`, T5.2; its header lists the ten checks in order): the inputs file
   is passed explicitly (`--inputs`, no default: the tag checkout's own
   `scripts/release/payload-inputs.json`, the path CI's `payload` job passes); `--running <version>`,
   repeatable, takes a bare SemVer version, never a tag (`v0.2.0` is refused), one for each supported
   tag in scope: every supported tag for a Kit release, the line's supported tags for a fix release
   (none while the list is empty; `check-draft` then runs every published stable release from release
   1 on below the release, so its scope is never smaller; T5.6 re-check, N-3); release 1's
   `checkPayload` runs for each beside `min_upgrade_from` (the owner names them from the list;
   `check-draft` is the authority; T5.6 review, m-8);
   `--add-to <envelope>` is the second session, in which every signature already there must
   verify, alone, under the key its `keyid` names, and the payload must be CI's byte for byte; it
   writes a new file, never over the first, so the ritual puts the two-signature envelope into its own
   folder under the release name, between the signing and the builder, and the builder, the upload
   and `check-draft` all take that one file (`check-draft` refuses an update file whose member 0 is
   not the draft's envelope; T5.6 review, m-6); the
   signer also prints `requires`, `engine_min` and the summary's codes with its `en` text before the
   confirmation, which is the version typed exactly. The tools that run are the tag checkout's own
   (the signer cannot check what tree it runs from: a limit). It does **not** warn about a release that
   raises a floor (`check-draft` refuses that, step 4), and it writes its one file last, as a new file:
   an interrupt during that write can leave a partial file, which the next run refuses to write over
   (delete it and sign again; T5.2 review, record gaps). **At a real terminal** (T5.8's dry run, C3:
   Windows Terminal, Windows PowerShell 5.1, Node 24.13.0): text typed before the prompt was discarded,
   also when all of it was typed before the tool started; text typed across the prompt was refused,
   never taken (a human pause before Enter splits it there: `not confirmed`, exit 1, nothing written);
   Ctrl-C at either prompt or during the checks ended the tool with exit 130 and nothing written (during
   the checks it acts once they end, before any prompt); Ctrl-D at the confirmation cancelled it (exit
   1); Backspace corrected the typed line. Not seen by hand: a Ctrl-C before the tool holds the
   terminal, and one in the same chunk as the passphrase's Enter (rows cover both). The dry run signed
   CI's payload after rebuilding it byte for byte on Windows from a clone at the dispatched commit.
3. The update file builder (in process, the container of §4) writes the full update file and one per
   system set; they are uploaded to the draft with the envelope `hilbertraum-release.dsse.json`. The
   update file's name is outside the `HilbertRaum-*` prefix that the sell gate and the start files scan.
   Member 0 is the signed envelope, so the builder runs only after the owner's offline signing: **the
   owner runs it** (`build-hrupdate.mjs`, T5.4) on any computer of theirs (it needs no key) and uploads
   the update files to the draft release, which keeps CI away from releases (§9.8; owner 2026-11-24).
   **As built** (`build-hrupdate.mjs`, T5.4; T5.7): `--envelope`, `--artifacts`, `--checkout`,
   `--apply`, `--out-dir` and, for a file at or above GitHub's 2 GiB, `--mirror-only`. It writes the
   four files of §9.4 into an existing folder that holds none of their names, each from the payload's
   `files[]`: member 0 the envelope as given, then the members in the order §4.3 records ("The order
   P5's writer writes"); a member `make-payload` does not write (the notices, an engine archive, a
   kiwix source) is refused by name; before a release may carry an engine archive (§6.5's escape
   hatch) these are still missing: a `make-payload` input, a builder flag and the members' rank, the
   size impact on §9.4, P7's move to `updates/engines/<v>/`, and `check-draft`'s rules (T5.4 Q6; with
   T5.13 and P8). It prints each file's size and its headroom below the limit on
   every run, warns from 1.9 GiB and refuses exactly 2 GiB and above without the flag (T5.4 Q3). **What
   it needs from the checkout:** the start files and `READ ME FIRST.txt` under `launchers/`, a
   `keys.json` that holds a key which verifies member 0 (so before the ceremony it builds only in a
   scratch clone with a test key, and an envelope signed only under `--keys-of <older tag>` is refused:
   §2.2), and P6's two goldens (§10.8), against whose form it reads every file back, member by member,
   after reading it through release 1's reader on each system whose app it carries. It decodes the
   envelope and holds its payload to the writer duties but does not verify it under the supported sets
   (`check-draft` does). It checks no clean tree and no tag of the checkout: that it runs in the same
   clean tag checkout the signer used is the ritual's instruction, not a check of the tool (T5.8
   checklist, S-4; T5.6 review, gap 7).
   A mismatch removes every file the run wrote; a killed run can leave a partial file under a release
   name, which no reader takes (it has no end blocks) and which the next run refuses ("holds already":
   delete it and run again; T5.7).
4. **The pre-publish check** (the draft check) verifies the envelope against the key set of **every
   supported released tag**, checks that every asset is there with its hash, that the name table
   written into the two apply scripts matches the payload's `install_as` values (§5.5, "Name tables"),
   and the pre-release flag for the channel. **The key sets it verifies under** are those of every
   published stable `v*` release from the oldest supported tag up to the release, not only the
   listed ones (the published releases below its version; the release's own set is checked on its
   own): a Kit may have updated to an in-between release and embed that release's set; at least
   one signature verifies under each, and the check names the sets it used. **The list** of supported
   tags (`supported-tags.json`, whose tags are those Kits were built from) is read from git at the
   release tag. **Release 1** is the lowest `v*` tag other than the release's own whose `keys.json`
   holds a key; a `v*` tag whose `keys.json` holds a key but whose name is no `v<version>` is refused.
   Once release 1 exists, **an empty list stands for every published stable release from release 1
   on**: every check that runs per supported tag runs for each of them, and the check prints a line that
   says so (no Kit batch built yet, or a list left empty by mistake: either way every Kit that can exist
   is covered). A non-empty list is taken as written, and the check prints a line naming every published
   stable release from release 1 on that lies below the list's oldest tag, the releases it did not
   verify under (a support that ended at its `support_end`, G-25, or a forgotten entry: the tool cannot
   tell which). Both sets hold only what GitHub flags as published stable at the check: when release 1
   itself is not (a pre-release, a draft, or no release: a first keyed tag that was a DIY release, or a
   Kit release changed after its Kits were built, which the tool cannot tell apart), the line already
   printed names it, `release 1 (<tag>) is no published stable release on GitHub (a pre-release, a draft
   or no release): not verified under` (T5.3's second re-check, N-1; built in T5.12). **The kind** is checked against the published releases: a Kit release is above
   Latest's version and above every published stable release; a fix release is below Latest's version
   for an older line (T5.3 review, B-1, M-1, M-2; its re-check, record gap 1 and N-3; _Was:_ only "the
   key set of every supported released tag"; then "once release 1 exists an empty list is refused",
   which refused a second release cut before any Kit batch).
   **As built** (`check-draft.mjs pre`, T5.3, T5.12; its header lists the ten steps in order, the first
   refusal deciding, one line, exit 1; exit 0 is the approval):
   - **The tags first.** The checkout must hold the release tag and every published `v*` tag. Every
     `v*` tag's commit, and the release tag's, is compared with GitHub's (one `gh` GET per tag: 55
     `v*` tags on 2026-11-30, so 55 requests before and again after the publish, about 0.9 s each; the
     dry run's check took 49 to 53 s, and the time grows with every tag). A `v*` tag that exists only
     locally is refused, so the ritual fetches with `git fetch --tags --prune-tags` first (T5.3 fix
     round 1, Q6). A `v*` tag whose name is no `v<version>` is compared too, and is refused when its
     `keys.json` does not read or holds a key (T5.3 re-check 2). A partial clone answers "absent" for
     every tag's `keys.json` and is not refused: the ritual asks for a full clone (T5.8 checklist, S-1;
     a follow-up issue).
   - **The key sets.** "Up to the release" means the published stable releases **below** the release's
     version from the oldest supported tag on: the listed tags and the published releases between
     them. **`check-draft` does not verify under the release's own key set when a supported tag is in
     scope** (`verificationSets`); it does so only when none is (before release 1, or no published
     stable release from release 1 on below the release), and says so in a line. With a supported tag
     in scope the own set is held by the signer, which looks the signing key up in it and reads the
     envelope back under it, and by the builder's read-back under the checkout's `keys.json` (T5.3
     fix round 1, Q2: "verified by its own check"; T5.6 review, m-1; _Was:_ "plus the release's own
     set"). So if the builder is ever given `--keys-of` (§2.2's follow-up), something else must then
     hold the own set. An
     empty list stands for the published stable releases from release 1 on **below the release**; with
     a release tag that is no `v*` tag (the dry run) that set has no upper bound (T5.3 re-check 2). A release cut before any Kit batch, with the list still `[]`, therefore meets release 1's key
     set, `min_upgrade_from` and floors, which a correct release does. A Kit release is not re-flagged,
     made a draft or deleted while its Kits are supported: the stand-for set holds only what GitHub
     flags published stable at the check, so if that happened the list must be entered.
   - **The draft and its files.** For `kit` and `fix` the draft must not be flagged pre-release
     (G-11 (a)), and every asset must be, by name, the file of that size and sha256 in the `--assets`
     folder, which holds no other file. CI's payload on the draft must be the envelope's payload byte
     for byte (T5.7 m-3). **A half-uploaded asset is not seen:** the check reads the draft through
     `gh release view`, which hides an asset still in the state `starter` (an interrupted upload; T5.8
     E7), so its refusal of an asset that is not `uploaded` never meets one; the ritual's API listing
     after an interrupted upload is the only check (T5.6 review, gap 1). A DIY release has no approved folder: pre ignores `--assets` and requires the
     pre-release flag and a draft without an envelope or an update file (T5.3 fix round 1, Q7).
   - **The payload.** The writer duties, with the published releases' versions as the case-twin list
     (the real catch: `make-payload` and the signer see only the checkout's tags); the version is the
     tag's; `min_upgrade_from` is at or below the oldest supported tag in scope; release 1's
     `checkPayload` on every system. **A `version` over 24 bytes is a warning, never a refusal**
     (Δ-81 R9; §5.3): such a version imports, but every `update.log` line then says `version=unknown`
     (the log's 24-byte cap), which leaves support without the version; the record makes no writer duty
     of it.
   - **The floors and the walk apply to `fix` as to `kit`** (T5.3 Q7): a release that raises a floor
     above one stated at sale is refused with no override (it goes to a floor line, G-24 (a), G-25),
     and the tag's commit needs a green `update-walk` run or the owner's typed reason
     (`--walk-waiver`), printed for the release record. No `update-walk.yml` exists before P11a, so
     until then every Kit or fix check needs the waiver (seen in the dry run). **G-25's six-month
     closing of a fix line is the ritual's step, not a refusal here** (T5.3 Q5).
   - **The engine fields**: §2.4's `engine_min` and "Later writers: the engine fields" rows, with
     `--confirm-engine-break <family>` as the owner's confirmation of a breaking release.
   - **The reader run is a stand-in.** No release-1 reader snapshot exists before T11.14, so the check
     runs the update reader of the tree the tool runs from (`readUpdateFile`, with its clock at the
     payload's `issued`) over every `*.hrupdate` on the draft, on every system whose app the file
     carries, staging every member into a temporary folder it removes (at least 0.28 GB at a time in
     the dry run), and says so in its output. Its running versions are the scope's tags, all below
     the release. So **for a `v*` fix release the check does not refuse a version below a fix release
     of its line that is already published** (`1.0.1` cut after `1.0.2` is out is approved: the kind
     check compares a fix release with Latest only); choosing a version above every published release
     of the line is the owner's check in the ritual. Only a run whose release tag is no `v*` tag (the
     dry run), whose set has no upper bound, meets such a release as a running version and is refused
     with `UPD-SAME-OR-OLDER` (T5.3 re-check 2, record gap 5; T5.6 review, m-2; _Was:_ the refusal
     stated for every fix-line release).
   - **The RFC 3161 row and its limits.** Every signed top-level `*.exe` asset must carry, per signer,
     a timestamp token whose imprint is that signature's hash, signed by the certificate the token
     carries, with the time-stamping purpose and `genTime` inside that certificate's validity. Not
     checked: which authority issued the token (any passes), its chain and revocation, the code-signing
     certificate and its chain, `genTime` against the code-signing certificate's validity, and the
     file's Authenticode digest; other assets are not read. An unsigned `.exe` passes with a line
     today; once the certificate exists (O6) a Kit release's unsigned app is to be refused (P11c's,
     with T5.9).
   - **Then** the link block for the buyer email (§3.2: the per-version page under `UPDATE_ADDRESS`,
     with a warning while that is the placeholder), the `make_latest` decision for the kind, and the
     approval.
   - **Not compared by any step:** `SHA256SUMS.txt`'s content, the SBOM's content, an asset left on
     the draft that the payload does not name (it must still be the folder's file), two drafts under
     one tag, and what the owner smoke-tested (the check holds the folder to the draft, the signer the
     files to the payload).
   - **The throw-away-key override** (`--throwaway-keys`, the dry run's): a banner first and last,
     verification under that file's key set alone, refused for every tag that starts with `v`, and a
     passing run ends with **exit code 3**, never 0: it approves nothing. It is documented in the
     tool's help and here, and is absent from the ritual's checklist.
   - Unlike the signer, `check-draft` runs under the environment it is given (no `NODE_OPTIONS`
     refusal); the ritual starts it from a plain `node` (T5.3 re-check).
5. **Publish.** Only stable (Kit) releases carry an envelope (§2.6). A Kit release: pre-release unticked,
   "Set as latest" ticked; an older line's fix release: "Set as latest" unticked; from release 1 on,
   every other release stays flagged pre-release (G-11 (a), decided by the owner 2026-11-27: the
   workflow keeps `prerelease: true`, and the owner unticks it only for a Kit or fix release; _Was:_
   "option (a) is the plan's recommendation; decided in P5"). As built the flag is unticked on the
   **draft**, before step 4, which refuses a Kit or fix draft still flagged pre-release; "Set as latest"
   is a tick box that no draft's API answer shows (whether GitHub's form shows it on a draft or only
   at the click was not seen: the ritual checks it on the first real draft), so step 6 reads its result. The check prints
   the decision per kind (`make_latest: …`).
6. **The post-publish check** (`check-draft.mjs post`, T5.3, T5.12), after every publish, a DIY one
   included (a DIY release published as a full release would become Latest and carry no envelope):
   the tags as in step 4; the release is published with the pre-release flag of its kind; for `kit` and
   `fix` every published asset is the file of that name, size and sha256 in `--assets`, **the folder
   the pre-publish check approved** (a DIY release has none: post refuses `--assets` for it); the
   Latest pointer is this release for `kit`, a newer line's release for `fix`, never a DIY release;
   `releases/latest/download/hilbertraum-release.dsse.json`, fetched anonymously, answers, verifies
   under the key sets of step 4 up to Latest, names Latest's version and the channel `stable`, and is
   Latest's envelope asset; for `fix` the release's own envelope is of its version; every asset,
   fetched anonymously, re-hashes to GitHub's sha256, and each payload member to the payload's. For a
   DIY release that leaves: the flag, the Latest pointer, what Latest serves, and the re-hash; **the
   DIY post check is therefore red until release 1 is Latest**, since before that Latest serves no
   envelope. **Then the mirror step** (§9.9): with `--mirror <base>` every asset is fetched from
   `<base>/<tag>/<asset name>` and compared with GitHub's sha256; without it a Kit or fix release is
   refused and a DIY release gets a line. The owner then runs the archive tool (§9.9) at the tag
   checkout and stores its folder offline and on the mirror.
7. The buyer notice and, for a security release, the advisory (§3.2). The notice uses the address the
   pre-publish check printed; its text and the advisory template are the owner's, drafted outside the
   repository (T5.11).

**The dry run** (T5.8, 2026-11-30; the first run of the chain `make-payload` → `sign-release` →
`build-hrupdate` → `check-draft pre`, which no test row runs end to end): a `workflow_dispatch`
pre-flight of the branch head (18 minutes), then, with a throw-away key in a clone cut off from its
remote, the signing of CI's payload, the four update files, the key proof's two tools, a practice
draft under a tag that does not start with `v` (never published, deleted with its tag), the
pre-publish check to its exit code 3, and the archive tool. Not run, because nothing may be published
or tagged before release 1: the tag push, the `release` job, the publish click, the post-publish check
and the mirror step. Its measured times and sizes are in §9.4, §9.9 and the ritual.

**Per engine-pin bump** (T5.13): every committed manifest's weights load on the new engine; a model it
cannot load moves behind `min_app_version` with a replacement; the new version's arguments run on
release 1's pin (§6.6). The rules as the release owner follows them are in
[`model-policy.md`](model-policy.md), "Release rules for an engine or definitions change" (T5.13;
Δ-91): the reader run every release owes (§6.11 "Still owed"), the pin bump's checks (the three
above, the upstream tag in the marker, each upstream archive's members read against the licence
record before the project hosts or packs it, the licence rows and `DRIVE-NOTICES.md`, what the notes
and the buyer notice say under G-31 (b), and what the escape hatch still lacks, step 3), `engine_min`
and the dropped-family confirmation (§2.4, step 4), an OCR data bump, and G-28's hosting and signing
(§6.8, §9.7). No tool runs the load checks: they are the bump's manual checks. Two of them outlast
the bump: the run of the new code on release 1's pin, and the engine-change text, are owed by every
release offered to release-1 Kits while a supported Kit may still run an older pin (G-35's lasting
cost; a Kit may skip releases). The vetting of an upstream release before it is signed is three
checks (known vulnerabilities, provenance, a malware scan) and a kept record (the G-28 research
report, rule 5 (PA-316)). The points still open are marked `(open: …)` there.

**Per release offered to Kits, the reach of each system** (G-24 (a)): the ritual refuses to offer a
release that raises a system's OS floor (an Electron major that drops an OS version) to the Kit channel
while any supported Kit release stated a lower floor at sale; those Kits stay on a floor line, and on a
multi-system Kit the whole drive stays there.

### 9.4 Which file Kit buyers get (G-36, G-27)

- Kit buyers are offered **one** update file, for all systems, in the buyer notice, on the project page
  and on the release page's Kit line. The per-system files are listed only in the admin section.
- **The names** (owner, 2026-11-29): the full file `HilbertRaum_Update_<version>.hrupdate`; the
  per-system files, one per single system, `HilbertRaum_Update_<version>_windows.hrupdate`,
  `…_mac.hrupdate` and `…_linux.hrupdate` (a Kit that carries two systems takes the full file). The
  underscore keeps every name outside the `HilbertRaum-*` prefix that the start files (on Windows in any
  letter case) and the sell gate match, so a copy left at a drive's root is no app.
- The apply installs only the systems whose app is already at the root: a Windows-only drive never gains
  a Mac or Linux app it did not carry (§5). The import's free-space check counts the whole file.
- Update files stay under GitHub's 2 GiB per-asset limit, with a warning at 1.9 GiB; a larger one is
  hosted on the project's mirror. Today's full update file is about 0.5 GB, without engines.
  **Measured** (T5.8, 2026-11-30, version 0.1.66's apps from CI): the full file 443,179,008 bytes
  (0.44 GB; 9 members after member 0), 1,704,304,640 bytes (1.59 GiB) below the limit; the Windows file
  115,156,992 bytes (0.12 GB), the Mac file 160,757,248 (0.16 GB), the Linux file 167,282,176
  (0.17 GB), 4 members each. The four took about 8 s to build and read back; uploading them with the
  release's other files (1.43 GB in all) took about 16 minutes on the owner's line. Exactly 2 GiB is
  refused without `--mirror-only` (T5.4 Q3).
- **A mirror-only file is checked by no tool after it is built** (T5.7 m-1): `check-draft` reads the
  draft's assets only, and the mirror check walks GitHub's list. When the first file nears 1.9 GiB,
  `check-draft` takes a folder of mirror-only files: before the publish its stand-in reader reads them,
  after it the mirror's copy must have the local file's sha256 (a follow-up issue).

### 9.5 The sell gate (W-33)

A Kit is built only with the builders of its own release tag, from that release's signed assets. **The
Kit ritual's step** (P11c's checklist; T5.10's sheet (g); written out in [`packaging.md`](packaging.md)
"The release ritual", "Building Kits from a release"): at a git checkout of the release tag, `npm ci`
and `npm run build`; then the three apps and `hilbertraum-release.dsse.json` downloaded from that
published release are handed to the builder as `-AppArtifact` and `-ReleaseEnvelope`; every Kit is built
into a fresh target; no Kit is sellable before the key ceremony (O2) and the code-signing certificate
(O6) (Δ-82, D3). The
gate, which both builders call, also:
- takes the release's `.dsse.json`, verifies it with the production keys, and requires every root app's
  sha256 to match it, so a local or walk build can never become a Kit;
- refuses an empty key set;
- requires `drive-release.json` with `app_version` equal to the apps, and `config/kit-support.txt`
  (as built in P3, below);
- requires every root start file and `READ ME FIRST.txt` to match the sha256 the signed payload lists;
- requires the drive's `runtime-sources.yaml` and `DRIVE-NOTICES.md` to equal the copies the gate tool
  carries from its checkout, and the yaml's engine versions to equal the signed payload's `engines`
  (T5.10 review, M-2; _Was:_ "to equal the Kit app's bundled copy, and `DRIVE-NOTICES.md` to be
  generated from it", which a gate tool built from another checkout than the release's could not prove);
- refuses any entry in `updates/` (a Kit ships with no `updates/` folder; a smoke start is made on a copy;
  as built in P3);
- refuses a root app with the read-only attribute, and `prepare-drive` has the same check (W-33,
  Δ-37; as built in P3): release 1's launch counter would never count on such an app (§11.3);
- repeats the timestamp-countersignature check on the Kit's exe; the check at dispatch that
  `kit-support.txt` is not earlier than the dispatch month plus the declared period is the Kit ritual's
  (P11c's checklist, CF-37), since the builder refuses only a past month (§8.4);
- from P8 on: the manifests and pins match the app version, and a pin folder (§6.6) is checked like the
  live one.

**The envelope half's design** (T5.10's blast-radius sheet, the orchestrator's decisions, 2026-11-29;
built in P5, "As built in P5" follows it then):
- **The envelope** is read by the gate from the path the builder passes (`--release-envelope`), a regular
  file within the envelope's size cap, and verified by the app's own reader (`verifyEnvelope` with the
  embedded key set's keys; any one key suffices). An empty embedded set refuses every drive by name ("no
  release keys yet: the key ceremony comes first"), so a gate tool built before the ceremony sells
  nothing, and a fork's gate sells only what the fork's own keys signed. Its payload must be a stable
  release of the Kit's version (`format`, `product`, `kind`, `channel` as the app reads them; `version`
  equal to the version the builder passes, byte for byte; `files[]` through the app's own list reader).
  Not compared at sale: `requires`, `min_upgrade_from`, `issued` and `engine_min` (what older Kits make
  of the release is the draft check's, §9.3); `engines` is compared with the drive's definitions (below). The tool's summary names the embedded keys (their
  count and each key id's first 8 hex digits), so the operator sees which set judged.
- **How a root file finds its payload entry: by its root name, byte for byte** (the entry's `install_as`
  when it is a string, else its `name`), compared with the names the root listing gives and never joined
  into a path, never folded. A Windows app in another letter case is refused by name, and a start file or
  `READ ME FIRST.txt` in another case is no file of that name on every file system (before, the answer
  depended on the build host's file system).
- **The root set:** the one app and the start file of every declared platform and `READ ME FIRST.txt`
  must be present, regular files (a link at the name is refused), and match their payload entry's
  sha256; a start file of a platform the Kit does not declare must match when present and is never
  required; a declared platform for which the payload lists no app is refused. A root file the payload
  does not list gets no new line (the `HilbertRaum-*` and `.app` rules above keep theirs; other root files
  were never policed: a limit). A platform whose app lines already failed gets no hash line.
- **The timestamp:** the Windows app must carry an Authenticode signature whose every signer carries an
  RFC 3161 token as the draft check reads one (§9.3: the token's imprint is that signature's hash, signed
  by the certificate the token carries, with the time-stamping purpose, `genTime` inside its validity). An
  unsigned app is refused, so no Kit is sellable before the code-signing certificate (O6) exists. Not
  checked here either: the authority, its chain and revocation, the code-signing certificate and the
  file's Authenticode digest; the payload hash is what binds the file. The zip and the AppImage carry no
  such signature and are bound by their hash alone. One reader serves both tools.
- **The definitions:** the drive's `model-manifests/runtime-sources.yaml` and `DRIVE-NOTICES.md` must
  equal, byte for byte, the copies the gate tool carries from the checkout it was built from (PA-227),
  which the builders' rule above makes the release tag's; and, since nothing proves that the tool's
  checkout is the release's, **the engine families and versions the drive's yaml declares must equal the
  signed payload's `engines`**, family for family, the same set (T5.10 review, M-2): a Kit built from a
  later checkout of the same version after a pin moved is refused by name. `DRIVE-NOTICES.md` is bound
  to the release only through that checkout (it is generated from the yaml): a limit.
- **A root link** whose name starts `hilbertraum-` or ends `.app`, in any letter case, is refused (CF-42:
  the macOS and Linux start files would follow it).
- The builders take the envelope's path (`-ReleaseEnvelope` / `--release-envelope`) and run without it
  (a rehearsal reaches the gate), but the verdict is refused: by the gate, and by each builder's own
  line when no envelope is given, so a gate tool left in `out/tools` from before T5.10 (which knows no
  envelope) cannot answer SELLABLE (T5.10 review, M-1); with the flag such a tool stops at its unknown
  argument. There is no native pre-flight of the envelope's content. The `.sh` builder refuses the flag
  given twice, as the tool and PowerShell do (review, m-1).
- **A stale gate tool after a key rotation** (review, m-5): a tool not rebuilt after a rotation that
  drops a key judges with its old set; the summary's key ids are the guard. Release 1's Kits cannot meet
  it (release 1 holds one set); the release after the first rotation must close it (a follow-up).

**As built in P5** (T5.10, W-33's envelope half: `commercial-drive.ts`, the tool `assert-commercial-drive.ts`, the
reader `updates/authenticode.ts`, both builders; replaceable tooling, nothing here is frozen). The design above holds as
written. The gate's `checks` gain `releaseEnvelopeVerified`, `releaseFilesMatch`, `readMeFirstPresent`,
`windowsAppTimestamped` and `kitDefinitionsMatch` (24 in all), and its `ok` now also needs every check true, so a
check that fails with no line of its own still fails the drive. As built:
- The gate takes three options: `releaseEnvelope` (the path), `releaseKeys` (a key set in keys.ts's shape; the tool
  hands it `embeddedKeySet`; absent counts as empty) and `kitDefinitions` (the two copies; absent counts as none). The
  envelope check gives one line, the first cause deciding: the key set (empty, or not reading), the path (not given),
  the file (its errno, `not-a-file`, `too-large`), the signature (`UPD-UNKNOWN-SIGNER`, whose way out is the builders
  of the release's own tag; `UPD-NOT-GENUINE`; `UPD-FILE-DAMAGED`; any other code in one form), the payload's
  `format`, `product`, `kind`, `channel`, `version` and `files[]` (two root names that are one name after the A-Z fold
  included), then a version other than the Kit's.
- The release files are read only over a verified envelope and a declared matrix: each declared platform's app entry
  is the payload entry that `rootArtifactOf` gives that system and the payload's version (so a payload that also lists
  an app of another version for that system passes the Kit of its own: T5.10 review m-4); the drive's app must carry
  that root name byte for byte and its sha256 (for the macOS and Linux apps a size that differs is a mismatch without
  a read: review m-3; the Windows app is read whole for its timestamps and hashed, its size not compared first: P5
  exit review B L-2, _Was:_ "on each system"). A start file of a declared platform, one of an undeclared platform that is there (found after the A-Z
  fold, so one in another letter case is refused by name on every file system: review m-2), and `READ ME FIRST.txt`
  are looked up by name in the root listing; a name found only in another letter case, a link and an unlisted entry
  each have their own line. A platform whose app or start-file line already failed gets no line here.
- `READ ME FIRST.txt` must be present and non-empty, as the start files are (its own line, independent of the
  envelope).
- The engines (`kitDefinitionsMatch`, T5.10 review M-2): over a verified envelope and a drive yaml that is the tool's
  copy byte for byte, the gate reads that yaml with the app's validator (`validateRuntimeSources`' families, each its
  trimmed `version`, as `make-payload` names them) and compares them with the payload's `engines`, family key for key,
  text for text: one line per family that differs, that the payload does not name, or that the drive does not
  declare, the drive's families first (in the validator's order), then the payload's others in its order. A line holds
  the family's name and the two versions only (`engine <family>: the drive's definitions pin <v>, the signed release
  names <v>`, `none` for the side that lacks it). A family whose value is no string names nothing (§2.4's reader rule
  (a)); a payload whose `engines` is missing or no object has one line of its own; a yaml the validator refuses
  declares no family. A drive yaml that is not the tool's copy has its own line and no engine line, and without a
  verified envelope the envelope's line alone refuses the drive.
- The timestamp reader is T5.3's, moved unchanged into `updates/authenticode.ts` (node:crypto only, stripping-safe);
  `check-draft.mjs` loads it through `trust-core.mjs` (`core.authenticode`), the gate imports it; main's bundle does
  not. The Windows app is read once for its hash and its timestamps, whether or not the envelope verified. A PE file
  that ends inside its optional header or its data directories, before its security directory's entry, reads as one
  without a certificate table (`signed: false`): the gate names it as unsigned, the draft check prints its line (P5
  exit review B L-1; _Was:_ a cut between the magic and the directory count threw, so the gate tool ended on a stack
  trace with the verdict still not sellable).
- The tool carries keys.json (through keys.ts) and the two definitions from its checkout, both taken in when it is
  built (the definitions as the files' text, through Vite's `import.meta.glob` with `?raw`); nothing reads the
  repository at run time. Its summary names the key set (`release keys: none embedded …` or `<n> embedded (<the
  first 8 hex digits of each id>)`). `--release-envelope` with no value, or given twice, is a usage error (exit 2).
  Of the update modules its bundle takes keys.ts, keys.json, envelope.ts, payload.ts, member-name.ts,
  authenticode.ts, drive-release.ts, kit-support.ts and version.ts only (a source-graph row holds the list).
- The builders check, before step 1 and in every mode, that a given envelope file exists (exit 1); the `.ps1` makes a
  relative path absolute, the `.sh` passes it as given; each hands it to the gate in its one call line. Without it,
  each adds its own line to its NOT SELLABLE list, `no release envelope given: pass -ReleaseEnvelope /
  --release-envelope <path>`, whatever the gate tool answers (T5.10 review M-1; never an empty argument instead, which
  Windows PowerShell 5.1 drops). The `.sh` refuses the flag given twice, in either spelling, before anything runs
  (exit 1, review m-1), as the tool (exit 2) and PowerShell's parameter binder (exit 1) do.

The problems are listed in this order: posture, the Kit key, weights, reviews, user data, notices, engines, source
bundle, OCR, skills, platform matrix, apps (a root link named like an app among them), start files, READ ME
FIRST.txt, definitions (the two files, then the engine families against the signed payload), record, support end,
envelope, release files (the apps, the start files, the read-me), timestamp; the builders' own no-envelope line comes
after their pre-flight's and before the gate's. Limits as built: a root file the payload does not list has no line
(other root files were never policed; an `apply.cmd` or `apply.sh` at the root included); a root **folder** named like
an app file (`HilbertRaum-<v>.AppImage/`, `HilbertRaum-<v>-portable.exe/`) has no line either, and is harmless today:
all three start files take files only (`-f` in the two bash files, cmd's plain `for`) (review, record gap 4); a
junction of a form Node reads as a plain folder (a volume GUID path) is a folder to the root-link rule; a definition
file that is no valid UTF-8 can never match (the tool carries it as text); the definitions' bytes and the keys are the
checkout's the tool was built from, which the builders' rule makes the release tag's (the summary names the keys, not
the definitions): of the yaml, only its engine families and versions are bound to the signed release (review M-2), its
builds' addresses, hashes and folders, its `ocr:` block and `DRIVE-NOTICES.md` through that checkout alone; a signed
payload with an empty `engines`, or one that names no version as a string, beside a yaml the app's validator refuses
or that does not parse passes the engines comparison (the tool's own `runtime-sources.yaml invalid` line refuses that
drive, and the release writer never signs such an `engines`; fix round 1, S1; re-check N-3); a gate tool built before
the builder's own commit but new enough to know `--release-envelope` judges with its own, older checks (nothing tells
the builder its tool is older than itself; only a tree that built between two gate changes can hold one, so no
release 1 Kit built by the ritual meets it; with m-5, one follow-up: a gate revision the builder passes and the tool
must know; re-check N-1); the gate reads each file once, so a change made after it ran is not seen; the Windows app is held in memory twice while its timestamps are
read; the run time with three app hashes is not measured (P11c's Kit ritual times it, D17). The `.sh` twin no longer
takes the last of two envelope flags: it refuses them, as above (review, record gap 5). The rows that only CI runs: a
link at the envelope's or a start file's name where Windows refuses this account a symbolic link, and the builder rows
of the `.sh` leg (Bash 3.2 on `macos-15`).

**As built in P3** (T3.8, the M1 half of W-33, `commercial-drive.ts`; replaceable tooling, nothing here
is frozen). Reviewed (T3.8 review 1, class A: sound with limits, no blocker, no major); its fix round 1
added the refusals of a record holding `highest_version_seen`, an empty folder inside `updates/` and a
`max_version` below the Kit's version, and the escaping of printed names (below). The gate's `checks`
gain `kitUpdatesKey`, `releaseRecordCurrent` and `supportEndStamped` (19 in all), and it:
- requires `policy.json` to hold an own `updates` object whose own `allow_online_check` is `true`, read
  by a private reader of the gate's own (never through `policy.ts`, never fed into the network ceiling),
  so U1 (b) is enforced at sale (T3.1's review R1-1; this answers CF-30 for every Kit built since); and
  refuses a Kit whose `readUpdatePolicy` answers `invalid` (a junk `allow_user_install` or
  `max_version`), since release 1 would block every import on it for good (owner, 2026-11-26), while
  `managed`, a deliberate `false`, passes; a non-object `updates` gets the Kit-key line alone;
- refuses a Kit whose `readUpdatePolicy` answers a valid `max_version` below the Kit's own version (the
  one version its root apps carry, compared with `compareSemver`, so `0.1.59-rc.1` is below `0.1.59` and
  `0.1.100` above it): release 1 would refuse every update on it for good (owner, 2026-11-26, review
  m-8). A cap equal to or above the Kit's version passes; the line says to remove the key or raise it.
  Over apps of no single version the apps' own lines refuse the Kit, and this check waits for them;
- requires `config/drive-release.json` to read as a record whose valid `app_version` equals the one
  version the root's apps carry (`rootArtifactOf`, `chooseAppVersion`'s `single`, §8.5). An absent,
  unreadable or damaged record, one with no valid `app_version` or another version, and apps of no single
  version each get one line that names the way out: write the record again with
  `node --no-warnings scripts/lib/write-drive-release.mjs`, then check again, since `-VerifyOnly` writes
  nothing (a folder or link at the name is deleted first). A record without an app version over no
  versioned app at the root (apps not copied yet, or the macOS and Linux apps named in another case; since P6 a
  Windows app in another case is the Windows app, CF-33, and P5's release files refuse its name) says to fix the apps first,
  since writing it again would give the same record (review m-3). A record that holds
  `highest_version_seen`, in any form, is refused too: a Kit has seen no version, and the helper keeps
  every field it does not own, so the line says to delete the record, then write it again (review m-1: a
  stick reused after a later version ran on it);
- requires `config/kit-support.txt` to read as a month whose bytes are exactly the builder's 8
  (`readKitSupport`, `formatKitSupport`): a hand edit's CR LF or byte-order mark, or a missing line
  feed, is refused; there is no range check (above). Its lines name `build-commercial-drive -SupportEnd`;
- refuses a Kit with any entry in `updates/` ("this drive was started: delete the updates/ folder"),
  an empty folder such as `updates/applying/` included (review m-2: a Kit ships none; elsewhere an empty
  folder passes): `updates` joins `USER_DATA_DIRS` and both builders' own lists; an empty `updates/`
  itself passes, like an empty `logs/`;
- fails `runtimeHashed` (`optionalRuntimesConsistent` for the knowledge-pack tools) for a file in an
  engine folder that the copy's map does not record, found by exactly `installedFileKeys`' walk (never the
  marker, a top-level `cpu/`, `cpu.new/` or `cpu.old/`, macOS `._*`, `.DS_Store` or `__MACOSX/`; a link
  counts only when it resolves to a file; a folder that cannot be listed fails closed), checked only
  over a map that hashes every required file, with the names #729 reported left out. This closes #1025's
  unrecorded library at the moment of sale (T3.12's review, M-2). The line names deleting the file, or
  the engine folder and building again: `fetch-runtime --commercial` skips a copy whose map hashes the
  required files;
- judges the root apps by `rootArtifactOf`, the helper's one classifier (§8.5), and refuses an extracted
  `*.app` folder, a hidden one included (owner, 2026-11-26: a Kit ships the macOS app as its zip; this
  reverses #233's earlier acceptance, since a folder carries no version the record could name), a name
  whose version segment is no version, any other root file named `hilbertraum-*` in any case (the
  Windows start file matches without case, and since P6 the classifier reads a Windows name so too, CF-33, §4.4; P5's
  release files then refuse a name the release did not write), and
  a root app with no write bit (`mode & 0o222`; on Windows the read-only attribute);
- and both `prepare-drive` twins refuse a root app (the three root globs, any case) with no write bit
  before they write anything, in a dry run too: one line per app, exit 1 (W-33, T1.11 P3-3).

Every gate line that prints a name read from the disk or from a marker's map (the user-data, user-skill,
app and engine lines) prints each control, format or separator character as `\u{…}` (review m-10), so a
crafted name cannot drive the builder's console.

The problems are listed in this order: posture, the Kit key, weights, reviews, user data, notices,
engines, source bundle, OCR, skills, platform matrix, apps, start files, record, support end (P5's lines join
this order, above). The `.ps1`
builder hands the gate its own target (`$NodeTarget`, one trim rule); neither builder adds a native
pre-flight line of its own for the record, the stamp, the Kit key, the cap or the engine walk, and their
user-data pre-flight passes an empty folder inside `updates/`, which only the gate refuses.

Limits as built (also in [`known-limitations.md`](known-limitations.md)): every Kit carries the listed
macOS and Linux voice engines (`runtime/whisper.cpp/mac`, `…/linux`), each with its install marker, and
the gate checks them like every other engine. The gate trusts the marker, as for every engine: a
hand-compiled copy without one is refused, but a copy with a hand-written marker that names the pinned
version, back-end and the program's own sha256 is not caught, and `fetch-runtime --commercial` skips it
as installed (the class-A review's F5; an older `drive-layout.md` told DIY builders to write that marker).
So a Kit is built into a fresh target, never from an older master drive (the ritual says so:
[`packaging.md`](packaging.md) "Building Kits from a release"). _Was:_ "A hand-compiled copy has no marker, so
the gate refuses a Kit that carries one in place of the listed build." On a DIY drive the app starts such a copy unchecked
and reports its version as unknown (#1059 stays open for that DIY case; T5.14; _Was:_ "a locally
compiled macOS or Linux voice engine … has no marker, and no gate check looks at it (a follow-up
candidate: a marker for a locally compiled engine)"); the engine walk does not see files under
a top-level `cpu*/` folder of a copy whose family has no such build, a link to a folder, or a dangling
link (no installer records them either); `drive-release.json`'s `files[]` is not checked for freshness
(T5.10 hashes the apps and start files against the payload); "read-only" means the write bits or the
read-only attribute, not an access list that denies writing (§11.3's other case); the gate follows a
link at `updates/` (the app refuses one; exFAT holds no links); and the record is not compared with
`--app-version` on its own line (an artifact of another version gets its own line).

### 9.6 The fix line (G-16, W-54)

- `kit/<version>` is cut at release 1's tag and joins the branch ruleset, with a separate rule for `v*`
  tags.
- Security-only releases are tagged from it with the Kit release's own drive content. A fix is a pull
  request into `kit/<version>` and, where it applies, one into `master`.
- Before a fix release is offered to Kits, the walk "Kit tag → fix tag" passes on every sold system, and
  the first real signed fix file is imported into the real release-1 artifact.
- An AI engine fix can ship on the line (a download after the update, or the escape hatch, §6.5).
- An older line's fix release is published with "Set as latest" unticked.
- **How the line follows Electron majors** (G-25, decided by the owner 2026-11-27: (c) + (a), N = 6;
  _Was:_ "is open"): a rolling kit line under G-26's bounded requirements: it takes Electron majors,
  with no feature changes, each bump walked on three systems; a line closes for fixes 6 months after
  the next Kit release was offered to its Kits, except a floor line, and its tag stays in
  `supported-tags.json`, for verification, until its last `support_end`. The six months are the
  ritual's step; no tool enforces them (§9.3 step 4). **Open with counsel (O3):** whether a line that
  takes Electron majors still counts as "security updates separate from functionality updates" (CRA).
- The walk gate and the floor refusal of §9.3 step 4 apply to a fix release as to a Kit release, and
  the list of supported tags is kept on the kit branch too (§9.3).
- **The owner's ritual for a fix release** (the kit branch's rules as an owner action, O13; the
  hand-edited notes; runner retirements on a kit branch) is [`packaging.md`](packaging.md) "The release
  ritual (app-update W-23)", "A fix release".

### 9.7 A files-only release before release 1

Before release 1, a GitHub release whose tag does not start with `v` (no app, nothing for sale; the
owner publishes it) may host engine files. _Was:_ "the Mac and Linux voice-engine builds (§6.8) and,
under G-28's option (a), the signed Windows engines".

- **The tag** never starts with `v`, because `release.yml` and the three release tools take every `v*`
  tag as an app release. `release.yml` does not run for it.
- **`engines-1`** is the first (the tag is the owner's, 2026-11-29; T5.14). It holds:
  - the two voice-engine builds and their source archive (§6.8);
  - the macOS and Linux `kiwix_tools` archives, re-hosted byte for byte;
  - the five kiwix source tarballs;
  - `voice-engines-pins.json`, the run's record of every file's size and sha256 and of how the voice
    engines were built. It still lists the three upstream llama.cpp archives the owner deleted (below).
- **How the owner publishes it:**
  - create it at the commit of the run that made the files. That is a commit that holds
    `scripts/release/supported-tags.json`, never `master` before PR-F;
  - attach every file of that run's `engine-release` artifact (the voice-engine archives, their source
    archive, the re-hosted files and `voice-engines-pins.json`), after checking each against that pins
    file, but one group: until T5.14b changes the `rehost` job, a run still collects upstream's three
    macOS/Linux llama.cpp archives (`rehost-engines.mjs`'s `REHOSTED_FAMILIES`); they are never
    attached, since they carry `llama-connect` (§6.8; T5.14's re-check N2). P5 exit review B M-1:
    _Was:_ "every file … that the yaml's entries for the new release will name", which left off the
    source archive and the pins file, since no yaml entry names them;
  - publish it once, as a pre-release, so it never becomes Latest. The DIY post check requires the flag
    (§9.3 step 6), and its mirror check follows §9.9.
- **A published engine release is never changed:** no file is added, replaced or deleted. A later build,
  the signed Windows engines and the macOS and Linux llama.cpp archives without `llama-connect` (T5.14b)
  go on a new one (`engines-2`, …), and a later app's yaml points there.
  - **The one exception:** the three upstream llama.cpp archives on `engines-1`, deleted by the owner on
    2026-11-29, before any app, Kit or released yaml named them, because they carry `llama-connect`
    (§6.8). The release's text says so; 12 files remain (anonymous check, 2026-11-29).
  - **Not enforced by GitHub:** `engines-1` is not immutable (the API reports `immutable: false`,
    2026-11-29), so the rule rests on the owner's discipline. Turning the setting on before release 1 is a
    planned owner action (W-56, O10; §9.9), which then covers later engine releases too; the ritual
    uploads everything to the draft before the publish click, so the setting blocks none of its
    steps ([`packaging.md`](packaging.md) "The release ritual", step 11 and "The owner's open
    questions", which keeps one check open).
  - **The kiwix sources travel with the programs:** a later engine release that hosts kiwix programs
    carries their source tarballs beside them.
  - **What a later engine release checks first** (T5.13): [`model-policy.md`](model-policy.md),
    "Release rules for an engine or definitions change".
- **The frozen URLs:** release 1's bundled yaml freezes
  `https://github.com/HilbertraumAI/HilbertRaum/releases/download/engines-1/<file>`. The URLs hold the
  organisation's and the repository's names, and a rename leaves only GitHub's redirect. The mirror
  (§9.9) keeps a copy, but it cannot stand in for a frozen URL.

### 9.8 What only the owner does

Agents never generate, hold or use signing keys, sign, tag, publish or edit releases, merge pull
requests, procure certificates, email buyers, post advisories or make legal statements. Agents draft;
the owner acts.

### 9.9 Duties for the support period

- Immutable releases are on before release 1: a planned owner action (W-56, O10; P11c's publication
  step), not an open call; the repository's setting is off today, and `engines-1` was published
  without it (§9.7). §2.8's binding rests on it: with the setting on, the published asset is the one
  the key proof tested; without it, only the post-publish check, run once, would show an asset changed
  after the click. One point stays open, as a check on a scratch repository: that a published
  release's title and notes can still be edited under the setting, which the withdrawal playbook below
  needs (T5.6 review, m-4; the ritual's step 11). The project's own releases are never deleted (a
  release an attacker published is recorded, then taken down: the GitHub-compromise runbook, T5.11).
- Every published release has a second home outside GitHub (an offline copy and an EU mirror); the plan
  is to keep the domain of §3.3 and both its sub-paths for ten years. **The mirror's layout and its
  check** (O14; T5.12): the mirror holds each release's assets under `<mirror base>/<tag>/<asset name>`,
  the names GitHub gives them; after every publish the post-publish check (§9.3 step 6) takes the
  mirror's base address as an argument (the owner's; the tool names none), fetches every asset of the
  release from it anonymously, capped at the asset's size, and compares its sha256 with GitHub's; a
  missing or different file is refused by name. A Kit or fix release is refused when no mirror is given
  (its second home is not checked); a DIY release gets a line. The files-only engine release is checked
  the same way, as a DIY release under its own tag; that check needs release 1 as Latest, so an engine
  release published before release 1 is checked right after release 1's own post-publish check, before
  any Kit is sold.
- A toolchain archive per Kit tag (the npm cache for the tag's lockfile, the Electron zips, the
  electron-builder cache, the Node installers, the engine archives, the runner image versions), so a Kit
  tag stays rebuildable; Kit branches pin explicit runner labels; a yearly rebuild drill. **The archive
  tool** (`scripts/release/archive-toolchain.mjs`, T5.12; the owner runs it after the publish, at a git
  checkout of the Kit tag with a clean tree, and stores its output in the two homes above): it downloads
  only what the checkout pins to a hash and keeps a file only when it matches that hash: the npm tarballs
  of the lockfile (by their `integrity`), the three Electron zips of the locked version (by the
  `checksums.json` inside the lockfile's own `electron` package and by Electron's `SHASUMS256.txt`, which
  must agree), the Node installers of the version the release run used (by nodejs.org's
  `SHASUMS256.txt`; the owner names the version from the run's log, since `release.yml` asks for "24",
  and the tool names it missing unless a given log shows that exact `x.y.z`; T5.7 m-4), the engine
  archives (by `runtime-sources.yaml`'s sha256); it copies, with their hashes, what no pin covers from
  the files and folders the owner names (the electron-builder cache of **each** build leg of the release run: after its
  last build each leg packs its cache folder into `electron-builder-cache-<win|mac|linux>.tar`, in pax
  form so that file modes and links survive, which a run artifact keeps neither of, and uploads it as a
  run artifact of that name, kept 90 days, so the archive step runs within 90 days of the release run;
  the tool copies each leg's tar as one file, refuses a file of another name for a leg, and names a leg
  not given missing, T5.7 M-4; the release run's logs, from which it records each runner image the logs
  show, with its version and a log that shows it (once per image and version, not once per job: two jobs
  on one image version give one entry; P5 exit review A L-4, _Was:_ "each job's runner image"), read
  from the "Set up job" block's `Runner Image` group in the form GitHub writes it, T5.7 M-2; and the
  walk's test-key build once P11a has one; every copied file's path can be
  restored on Windows and exFAT: each segment 1 to 255 bytes of UTF-8, no control character, none of
  `< > : " / \ | ? *`, no trailing dot or space, no Windows device name, and no two siblings equal
  after the A–Z fold, T5.7 m-5; the downloads' places keep the same fold rule, every download against
  every other, so two addresses whose places are one name after the fold are refused by both
  addresses before any request, P5 exit review A L-3); it writes a git bundle of the tag (the history up to the tag, so a clone with a
  clean tree, R10, can be made from the archive alone; it is kept only when git fetches it whole into an
  empty repository, so a shallow checkout is refused); it records the action refs `release.yml` pins;
  it writes `toolchain-archive.json`, one entry per file (size, sha256, source, the pin it matched or
  "no pin: copied") and every part missing by name. A hash mismatch refuses the run and leaves nothing
  behind. It requests only the addresses its pins name; a host's redirect is followed (GitHub sends its
  release downloads to its file host), and a file is still kept only when it matches its pin. Limits:
  nodejs.org's `SHASUMS256.txt` is fetched from the host of the files it lists, so it proves the Node
  download against that host only; the electron-builder cache and the logs have no pin; the npm that
  `package.json`'s `packageManager` names (installed by `release.yml`'s SBOM step) is pinned by version
  only, so the archive names it missing (a follow-up issue pins it by hash); one `--node-version` stands for the three build
  legs, and a leg whose runner resolved another 24.x is not named (T5.7 re-check N-1; a follow-up issue);
  an empty electron-builder cache tar and one whose leg wrote its cache elsewhere look the same (T5.8's
  pre-flight records each leg's tar size and member count for the ritual to compare; re-check N-2); the
  code of the actions `release.yml` pins is not archived (their refs are recorded); the voice engines' build inputs are
  their source archive on `engines-1` and its mirror, while the container image `voice-engines.yml` pins
  by digest and that workflow's action code are not archived (the engine archives themselves are, by
  their pins; T5.7 m-8). **Its first real run** (T5.8, 2026-11-30, on the pre-flight's artifacts and
  logs): 726 files, 1,346,333,470 bytes, in about 165 s: 690 npm tarballs, the 3 Electron zips, the
  Node `SHASUMS256.txt` and 5 Node files, 20 files the yaml pins, a 69 MB git bundle, the three cache
  tars (16.9, 14.8 and 14.4 MB with 418, 12 and 65 members; none holds an Electron zip:
  [`packaging.md`](packaging.md) "The electron-builder caches" lists what each holds, the figures
  the ritual compares a later run with) and the logs; two parts named missing, as expected (the npm
  pinned by version only; the walk's test-key build, P11a's); the manifest holds no local path. Both
  log forms work; GitHub's raw log archive, unpacked, is the better `--build-logs` (per-job files, so
  the log recorded with each runner image is one job's that ran on it; P5 exit review A L-4, _Was:_
  "each runner image named by its job's log"; every name passed the Windows/exFAT rule). It reaches
  every host the tag's pins name, read from the lockfile and the yaml at the tag, and Electron's and
  Node's download hosts: at this commit `registry.npmjs.org`, `github.com` (whose downloads redirect to
  GitHub's file host), `nodejs.org`, `download.kiwix.org` (the Windows kiwix-tools) and
  `cdn.jsdelivr.net` (the OCR data); the list moves with the pins' addresses (T5.6 review, m-3;
  _Was:_ three hosts named). A failed name lookup ends the run with
  `failed (TypeError)` and nothing left behind, without naming the address or the cause (a follow-up
  issue), so a failure of that form is retried later.
- A withdrawal playbook for a bad release (a valid signature never expires): untick Latest, retitle the
  release "WITHDRAWN: use vX", publish a fix with a higher version, send the advisory and the buyer
  email; dry-run once before release 1.

---

## 10. Test record

_Status: planned. Each phase records here what it proved, as built: so far P4's contract vectors (§10.7)
and the goldens of P6's first half (§10.8)._

### 10.1 Tiers

| Tier | Where | Runs | Proves |
|---|---|---|---|
| Unit | `apps/desktop/tests/unit` | every pull request, every CI leg | pure rules: the PAE, the parser, the version rule, the grammars, the validators, the policy matrix |
| Integration | `apps/desktop/tests/integration` | every pull request, every CI leg | the real file system, the in-process update file reader, SQLite, the vault and the scripts on temporary roots; IPC against real services; an injected fetch for the network; the reader snapshots |
| Renderer | `apps/desktop/tests/renderer` | every pull request | states, copy keys, accessibility roles; all ten catalogs complete |
| Dev-app end to end | the app driven over the Chrome DevTools protocol | per phase, locally | UI → IPC → main on a scratch drive root |
| Packaged walk | `tests/manual/update-walk.test.ts` (`HILBERTRAUM_UPDATE_WALK=1`) | locally from P7; as a workflow on Windows, macOS and Ubuntu from P11a; before each Kit release | the real apps, start files and apply scripts, parked kill points, the fallback, the old version's notices |
| Hardware | the owner, with written step lists | P11a, P11b, P11c | Smart App Control, Gatekeeper, an exFAT unplug, antivirus, timing on the Kit's SSD and on USB 2 |
| Real network | manual, once | the first signed release | GitHub's redirects, the download servers |

**Reader snapshots** (W-53): single-file builds of release 1's readers (envelope, payload, version
rule, update file reader, policy, `drive-release.json`, the descriptor guard, the database open), made
by a committed script from the tag. A per-pull-request suite feeds files the current code writes
through them. P2 creates the recipe with a v0.1.60 snapshot; release 1's import-reader snapshot is made
right after its tag, because the pre-publish check runs it over every Kit update file from the first fix
release on.

**Upgrade coverage**: the tiers above prove what an upgrade must carry over: the app itself (apps, start
files, the swap, the fallback, "Go back"); the workspace database (migrations, the old-reader guards,
data the new version wrote read by release 1 after "Go back"); model manifests; skills; engines;
`policy.json`, `drive.json`, `workspace.json`, `kit-support.txt` and `drive-release.json` byte-identical
after an update, a fallback and "Go back"; the drive docs; the user's computer (the user-data folder,
the Chromium profile, the macOS cache).

### 10.2 Golden contracts and reviews

- Every frozen contract (§1.6) has a golden test. Its expected values live in data fixtures with an
  origin other than the code under test: the DSSE specification's PAE example, the RFC 8032 vectors,
  negative vectors written from the specification without reading the verifier, envelopes signed by an
  independent tool. A committed sha256 manifest locks the fixtures, and `repo-hygiene.test.ts` checks
  it.
- Goldens are split into "the old reader accepts X" and "the current writer emits X".
- Two independent reviews per frozen item, with different lenses; the second lists the item's consumers
  itself before it reads the change's impact notes.
- A deliberate mutation in the production owner of every new row proves the row can fail.
- Committed sha256-locked fixtures are test inputs, not generated files.

### 10.3 The protocol model (W-59)

An executable model of the drive's state machine checks the update protocol: the import, staging, the
hand-off, the apply journal, the start-file rules with their markers and counter, the fallback, the
confirmation, "Go back", the outcome notices and the version rule, under kills, unplugs, moves between
computers and systems, antivirus, blocked helpers, read-only drives, clock jumps, damaged staging,
re-imports and a second update. It is kept with the wave's working papers, outside the repository.
- **Rule**: the protocol tables of §4 and §5 are entered into the model before the owner sees them, and
  every rule family runs to an empty frontier. The model is re-run on every change to F-5–F-7, F-19,
  F-20, F-22, the apply script, "Go back" (W-21, W-22) or the engine-folder rules (W-30, W-67); a new
  counterexample blocks the change until it is fixed or the owner accepts it as a residual. It is an
  extra check, never one of the two reviews.
- **Done for the tables the owner approved on 2026-11-24**: every rule family ran to an empty frontier
  at an adversary budget of 2, after its first counterexample on the tables was fixed (rule 2's pick,
  §5.6) and the forward apply was made to leave one app per system in `updates/previous/` (§5.5).
- **Its known gaps**, so an empty frontier is never read as covering them: the migration and vault schema
  are outside the model; an import cut by an unplug and a new version that shows no window on any
  computer are not produced by it; a second Kit on the same computer is not an event; the file-level
  rules of the engine folders (§6.6, §6.7) are below its abstraction (one atomic "folder + marker"); the
  state "`updates/applying/` holding only the scripts" (§5.5 "Nothing to resume") enters it with P7's
  re-run; on the larger configuration three of its invariants were checked on a sample of the quiet
  states (30,000 of 537,059), and P8's re-run checks them all.
- The model's counterexamples are named CE-n (§12.2); each becomes a walk row in P7.

### 10.4 The update walk (W-35)

- The old and the new version are built from **throw-away copies** of the source (a worktree at the tag
  or the head in the walk's own temporary folder; a tag's copy runs its own `npm ci` from the tag's
  lockfile), with a per-run test public key written into `keys.json` and the version set by
  `-c.extraMetadata.version=<version>-e2e`. One process generates the key pair, builds, signs the new
  version's payload and discards the private key; nothing is uploaded. A new version that never
  confirms is a stub app that exits at once.
- Kill points are **parked**: on Windows an exclusive handle on step k's file, so the script's own retry
  parks there; in bash a harness-side `BASH_ENV` DEBUG trap or a `PATH` stub for `mv`. Every row asserts
  the state in the middle before recovery.
- Runs started by the start files or the scripts are judged by observables that need no test hook
  (`update.log`, `updates/applied/`, the process list, the root tree); data checks run on a second start
  of the bare exe with `--remote-debugging-port`.
- The workflow `update-walk.yml` runs on a push to a `walk/**` branch before the final pull request and
  by `workflow_dispatch` after it. From the first update after release 1 on, the old version is built
  from the Kit tag. Its Windows legs include Windows 11 on ARM (GitHub's `windows-11-arm` runner, the
  x64 portable exe under emulation; owner 2026-11-24).
- No harness queries the Restart Manager about a running apply script: the query breaks it (§5.5, the
  cmd rules).

### 10.5 Real media and real people

- **The test-drive acceptance** (G-45 (a), W-79), in a drive root folder of its own on the project's
  used exFAT test drive (a USB stick prepared and used by older versions), after a full backup the owner
  confirms: **stage A** (P11a) takes a v0.1.56 DIY drive that was really used, runs one session on
  v0.1.66, then moves it to the release-1 candidate by the documented manual path, and proves every user
  file byte-identical; **stage B** (P11b) takes release 1
  to a test-signed new version through the real update path, with "Go back", an engine change, an unplug
  during the swap and a new version that exits at once.
- **The owner's hardware legs**: spike 2 (Smart App Control and the "unsigned from USB" attack-surface
  rule on the signed Windows artifact) in P11c; in P11a spike 3 (macOS), spike 4b (Linux on a real
  stick), a reduced spike 5 (a hard unplug), the browser leg (a large file downloaded from an email link
  in four browsers), the read-only leg, the restart timing on the Kit's SSD and USB 2 (G-39 (a), O22),
  which also runs on a Defender-only PC (PC D: the hand-off's times, the in-flight probe timed from the
  click on a never-seen build, a deep root with `LongPathsEnabled=0`; §5.4, §5.6), and a Windows VM
  with the Japanese system locale for the start files (§5.6); the full spike 5 and spike 6 (timing) in
  P11b.
- **Buyer sessions** (G-38 (a)): five moderated sessions (three on Windows and two on a Mac, one of them
  with a two-system Kit and one on a managed PC) with the notice, the page and a test-signed file on a P7
  build, before the second part of the release-1 copy is approved.

### 10.6 Spike verdicts

The spikes of P1 measure what the design must not guess. Each has a verdict file (question, setup,
method, numbers, verdict) in the wave's working papers, outside the repository. The method review T1.11 read spikes 1, 1b, 8, 9, 10 and 10b and found each "sound with
limits"; its finding ids are in §12.5. Spikes 4a (Linux, in WSL2) and 7 (the history fixture) had no
method review; their rows name their own limits. Each verdict names its Electron version (43.8.10) and is re-run
on an Electron major bump before M1.

**One box** (T1.11 C-4), a limit of every row below: all finished spikes ran on one computer, Windows
11 Insider build 26300 (de-DE), x64, Norton 360 the active antivirus with Defender passive (and, unless
a row says otherwise, every timed file's hash already known to Norton), `LongPathsEnabled=1`, Windows
Terminal the default terminal; spike 4a ran inside WSL2's Ubuntu 24.04 on the same box. Release builds of Windows, an active Defender and the other systems are
covered later, by the walk (§10.4) and the owner's legs (§10.5).

| Spike | Question | Verdict | Supports | Limits (T1.11) | Open legs: owner |
|---|---|---|---|---|---|
| 1 (T1.1) | How long the Windows portable stub holds the drive-root exe after the app quits, on NTFS, exFAT USB 3 and exFAT USB 2, for today's stub and #1043's per-start one; whether a hidden, detached apply that waits, renames and starts is flagged | Holds, bounded: once the app's process is gone the stub releases the exe in 0.22–0.27 s and exits in 0.42–0.62 s (45 runs, both stubs, all three media); a 247 MB workspace locks in ~10 s on exFAT USB 3, before the spawn; 15 of 15 detached applies ran, none flagged | `budget 30` (§5.4); the stub's order behind the Windows wait (§5.5); part of the spawn → `started` time (§5.4) | no active Defender (S1-1); known hashes (S1-4); one start form (S1-5); the order rests on electron-builder's `portable.nsi`, not on the poll (S1-3); a slow PC or a hard-disk `%TEMP%` not measured, and build B leaves its ~480 MB `%TEMP%\ns*.tmp` folder after a killed start or a power loss (S1-8) | the Defender PC, cold starts, the lock on USB 2, the real hand-off's timing: P11a (T11.3a, T11.8, O22); the exFAT and FAT32 VHD leg, the reduced unplug: P11a; the full unplug: P11b (spike 5); the leftover folder: #1043's fix; a slow PC: unowned |
| 1b (T1.1b) | Is the drive-root exe held for the whole start, from the double-click to the window, also while the antivirus sandboxes a never-seen build? (F-7 (d)'s write-open probe against a rename test) | Holds: the write-open probe reads "held" from the stub's process creation to its exit, 2,457 of 2,457 samples over 18 starts (both stubs, NTFS and exFAT USB 3, two never-seen first starts that Norton sandboxed for 71.7 s and 77.9 s); "free" only before the stub's process exists (21–143 ms after the start request); a rename test is no probe ("free" for 0.57–9.8 s while the stub has not opened its exe); a failed cmd redirection leaves ERRORLEVEL unchanged | the in-flight probe and its `if exist` guard (§5.6); the Windows wait by the same probe (§5.5); the `\|\|` / `if exist` rule (§5.6); spike 1's order, 18 of 18 | the time before the stub's process exists measured under Norton only (P3-1); the wait not run inside an apply (P3-4); a read-only root exe silences the counter (P3-3); no USB 2 | PC D's row (Defender, a never-seen build, timed from the click through the start file; it can reopen §5.6's text before the M1 commit) and a USB 2 root: P11a (T11.3a); the probe wait and the first move's retry in a real apply: P7 (T7.2); the two-start race: accepted (§11.3) |
| 4a (T1.6) | The static-runtime AppImage on a stock Ubuntu 24.04 (WSL2) without libfuse2, with and without `APPIMAGE_EXTRACT_AND_RUN=1`; replacing it while it runs on exFAT; this computer's glibc read as the `linux` floor will read it; the detached bash hand-off from the packaged AppImage | Holds: the static runtime (`toolsets.appimage: "1.0.3"`, type2-runtime `dd6cebe`) starts without libfuse2, normally and under extract-and-run (3 of 3 each; the legacy runtime fails 3 of 3), with `APPIMAGE` absolute and `APPDIR` holding the exe in every start; a running image is renamed and replaced in ≤ 14 ms on ext4, FUSE exFAT and drvfs while it keeps reading its own bytes and the new one starts beside it; table B's spawn holds 52 of 52 (its own session, outlives the app and the old mount, renames 67–224 ms after the app's exit; dash only: `started` 1 of 1); glibc reads `"2.39"` from `glibcVersionRuntime`. Three Scripts and rule-1 faults, fixed by measured forms: rule 1 as a terminal's session leader (0 of 4 → 6 of 6), the bash final step (an empty `applying/` on FUSE exFAT and drvfs, a bad cwd → 5 of 5), a zombie's wait (24 s → 63 ms). The static runtime needs fuse3's `fusermount3` (else exit 127), keeps its extract-and-run folder, and no AppImage starts from `noexec` | G-6 (a)'s runtime and F-21's `APPIMAGE` lookup (§3.6); `requires.linux` (§2.4); the macOS and Linux spawn, Linux half (§5.4); the wait's `stat` test, the bash final step and the bash rules (§5.5); `start-hilbertraum.sh`'s rule 1 and the `.command`'s `trap` line, provisional (§5.6) | not method-reviewed (T1.11 read the Windows spikes); the spike's own limits: WSL2 Ubuntu 24.04 only; exFAT through FUSE and drvfs, no kernel exFAT; the probe app, so the real app's `comm` `HilbertRaum` is inferred; a pseudo-terminal, not a terminal emulator's window; `boot` at rest only | kernel exFAT (udisks2's options, `showexec`, the final step with an open `apply.sh`), fuse3 on stock Ubuntu 24.04/25.10 and Fedora desktops, an extract-and-run folder planted by another user, a real terminal's window close, `boot` after a sleep and a clock step, the real app's AppImage, `/bin/sh` that is bash (Fedora): P11a (spike 4b, T11.3a); macOS (`comm`, `stat`, `nohup` and a closed Terminal window, the `.command`'s rule 1): P11a (spike 3); a second instance, a stale lock, `sync` per step: P7 (T7.2); an unplug mid-apply: P11a (the reduced spike 5) |
| 7 (T1.5) | One history fixture from tag v0.1.50 built with that tag's own toolchain: do the full-text-search shadow rows restore under `defensive: true`? | The binary holds: v0.1.50's own toolchain still installs (`npm ci` 25.5 s, 814 MB) and made the fixture (`user_version` 0, 38 tables, two FTS5 tables with 10 shadow tables); HEAD's `openDatabase` opens it with `defensive: true` and migrates it to `user_version` 1 in Node 24.13, Electron 37 and the packaged Electron 43: no release-1 defect. A `.dump` text **fails** under `defensive: true`, at `INSERT INTO sqlite_schema`, not at the shadow rows (through one `exec()` it leaves an empty file that HEAD opens as a fresh workspace with no error); "content tables + `'rebuild'`" gives an empty FTS index that passes `integrity-check`; the logical form (the FTS rows inserted through the virtual table with their rowids) holds under both settings. `node:sqlite`'s `defensive` default differs by runtime (absent on Node 22.21.1, off on 24.13.0, on on 24.22.1 and in Electron 43); a dump that renumbers implicit rowids silently breaks `covers_through_rowid` | no frozen value: the fixture recipe of T10.6a (logical SQL text, every implicit rowid kept, never a shadow table or `writable_schema`, loaded with an explicit `{ defensive: true }` in one `exec()`; accepted by the orchestrator, Δ-40), T10.7's normalisation list (row counts, the rowid links), and an explicit `{ defensive: true }` in `openDatabase` (P2, T2.2) so that tests run as the app does (§7.8) | not method-reviewed; the spike's own limits: one tag, a plaintext workspace only (no `.enc`), NTFS on Windows only; CI's current Node 22.x patch not measured; the logical form does not reproduce the physical FTS segment layout | chained fixtures, the other tags, regeneration that is byte-identical and the `.enc` form: P10 (T10.6b, T10.5); CI's Node 22.x legs and generation and loading on macOS and Linux: P10 (T10.7); the migration time on a large workspace: P10; a later step that touches FTS internals (`'optimize'`, `'merge'`, a tokenizer change) needs a fixture made from a binary: unowned |
| 8 (T1.2) | What `app.getPath('userData')` and the single-instance lock derive from in a packaged build, what changes them, and whether `--user-data-dir` redirects them | Holds: the profile is `%APPDATA%\@hilbertraum\desktop`, named by the `name` of the asar's `package.json` (it has no `productName`); the exe's name, folder and drive letter, `version`, `appId` and electron-builder's `productName` do not move it; the lock (a message window titled with the path, `<userData>\lockfile`, a startup mutex) separates two builds; `--user-data-dir` redirects it; two starts of one build shared the stub's `%TEMP%` folder (#1043, found here) | W-15's pins (§8.7, P3); why the apply waits for the stub (§5.5; the times are spike 1's, S8-6) | the pins check names, not the runtime path, and nothing re-measures per Electron major (S8-1, S8-2); the shared-folder text describes build A, not release 1's build B (S8-3); Windows only | a packaged-build check of the runtime path: built in P3 (T3.4: `release.yml`'s `build-win` step, §8.7), re-run in P11c (T11.15); a cross-version lock row per Electron major: P11c (T11.5c); macOS, Linux and a clean Windows account: P11a (T11.8); a redirected or roaming `%APPDATA%`: a known limitation (P7, T7.D) |
| 9 (T1.3) | Can the in-process strict ustar reader read a ~450 MB update file in one pass, hashing while it writes, in Electron's main process, and at what cost in time, memory, event-loop stalls and free space on NTFS, exFAT USB 3 and USB 2? | Holds (G-5 (c)): 450.6 MB staged in 1.6–2.6 s on NTFS and 15.1–15.9 s on USB 2; one reused 1 MiB buffer keeps the stalls ≤ 43 ms and memory at +6.4–9.8 MB (a read stream: 66–155 ms, +73–89 MB); exFAT allocates about 32 × the write size ahead of the data; a cut file is refused in 31–75 ms, before any write; no file left after 414 refusals; a rename to an `.exe` name costs 240–391 ms on a stick (S-P1-14) | table A's header and end rules (§4.3); the reads, staging under the final name in `.incoming-<v>/`, the free-space formula's last term and the progress rule (§4.5). Not the caps: 4 MiB, 64 signatures and 4,096 members follow F-1 and what a later file carries (S9-1, C-12; §4.3) | no cap was approached (S9-1); the run-ahead measured on one driver (S9-3); every file warm in the cache (S9-9); known hashes and stand-in archives (S9-8); one file size (S9-5) | a cold source and a cold re-hash: P11b (spike 6), P11a (O22); Defender (rename retries, the close scan) and the peak free bytes on macOS and Linux exFAT and the Kit SSD: P11a (T11.3a); a 2 GiB run and the `ENOSPC` and `EFBIG` rows: P6; FAT32: P11a's VHD leg; an unplug while staging: P11a, P11b (spike 5) |
| 10 (T1.4) | Does a detached `cmd.exe` spawned by packaged Electron 43.8.10 outlive the app and its stub, with the exact argument list, environment and working folder, under 12 awkward drive roots and a `subst` letter on NTFS and exFAT; the start file's resume line; the apply lock; a working folder at the path-length limit; a parent inside a job? | Holds: 72 of 72 hand-offs; spawning the `.cmd` itself gives `EINVAL`; rule 1 resumes and counts under 11 of 12 roots (never under a root holding `%PATH%`, a limit of every `.cmd` start file); the handle lock excludes and releases; a working folder of 259 characters or more gives `ENOENT` 2 ms after `spawn()`; inside a kill-on-close job the apply dies with the job (S-P1-11) | the Windows spawn, its environment and the failed-spawn classes (§5.4); rule 1's text (§5.6, with spike 10b's prefix); the cmd lock and the cmd rules (§5.5) | the spike's working folder was the exe's folder, now the resolved drive root (S10-1, §5.4); batch-file locking (S10-2, closed by spike 10b); other system locales (S10-3); `LongPathsEnabled=1` only (S10-6); more root characters, other start forms, UNC roots (S10-7); known hashes (S10-5) | the Japanese-locale VM and a deep root with `LongPathsEnabled=0` (PC D): P11a (T11.3a); Windows 11 on ARM: P11a (T11.1); the extra root characters: P7 (T7.4a); UNC roots: a known limitation (P7, written in PR-7a for the start files and scripts; the app's hand-off, T7.D); the read-only marker failure: P11a (the read-only leg); an exFAT unplug: P11a, P11b (spike 5); the bash half: measured by spike 4a (row 4a); macOS: P11a (spike 3) |
| 10b (T1.4b) | With `LockBatchFilesWhenInUse` = 1, and then at 0 again: does the apply still remove its own `applying\`, can a running start file be replaced, does rule 1's resume still resume and finish? | At 1 the planned self-delete fails (0 of 18: the new exe's stub inherits the running script's handle); removing first and starting last holds (34 of 34 at 1; the final text v7, 12 of 12 at 0); a resume could never replace its own start file at 1 (0 of 17) until rule 1's `(goto) 2>nul & ` prefix (4 of 4 at 1; at 0, 0 of 136 starts differ from spike 10); at 0 a start file replaced by rename reads on in the new file (12 of 12) | the apply's final line and the CE-1 order (§5.5); rule 1's prefix (§5.6); the start-file replacement's retry and deferral (§5.5); every path ending in one parsed block (§5.6); the cmd rules on locked scripts, `(goto)` and the Restart Manager, and the reason for the 10 s acknowledgement (§5.4, §5.5) | the final line measured at 1 by its parts only (pass 3); the value-1 spawn that ran no line is likely, not proven, the harness's query (P3-2); a lone `apply.cmd` held at the `rmdir` (P3-5, now §5.5 "Nothing to resume"); the prefix ends a calling batch file and a `cmd /k` console (P3-6, §11.3); one cmd build (P3-8) | the final line at 1, 40 value-1 spawns, the lone-`apply.cmd` resume: P7 (T7.2); the value and one self-delete run on each walk host and the Smart App Control PC: P11a (T11.8); `DelayedExpansion=1` with the lock on, start files on a network share: unowned |

### 10.7 P4 contract vectors (F-1–F-4)

_Status: as built in P4 (the negative and spec sets T4.4b's, from `d2784a2b`; the positive set T4.4's,
`217ebd07`; the later files and vectors to `1942d717`, each named below); the schema set by T4.0. At
`1942d717` the sets hold 1,047 vectors: `spec/` 97, `negative/` 873, `positive/` 77. All 1,047, as
committed at `8ea9d58c`, gave the same answer under Electron 43.8.10's BoringSSL as on Node's OpenSSL,
measured at P4's exit ("Where they run")._

The goldens of F-1–F-4 (§10.2): public keys, envelopes and the verdicts release 1 gives them for ever,
as data fixtures whose expected values do not come from the code under test.

| Item | Rule |
|---|---|
| Folder | `apps/desktop/tests/fixtures/updates/vectors/`, with three sets: `spec/` (the DSSE specification's PAE example and RFC 8032 §7.1's Ed25519 vectors: public key, message and signature, taken from copies of the two sources kept with the wave's working papers; and the key-set vectors of §2.7), `positive/` (T4.4) and `negative/` (T4.4b). Each set holds `PROVENANCE.md`, its vectors as `vectors.json` or as several `vectors-<part>.json` (a test reads every `vectors*.json` of its set; `spec/` has `pae.json`, `ed25519.json` and `key-set.json` instead) and, for a generated set, its generator `generate.mjs`. As committed: `spec/` holds `pae.json` (5 vectors), `ed25519.json` (5) and `key-set.json` (87); `negative/` holds `vectors-envelope.json` (237), `vectors-payload.json` (480), `vectors-order.json` (66), `vectors-version-rule.json` (57) and `vectors-caps.json` (9) from the first writing (`d2784a2b`, its fix round included), `vectors-edges.json` (20; the adversarial review's golden holes, `f1864cbf`) and `vectors-review2.json` (4; the second review's M-1, m-6 and m-7, `1942d717`); `positive/` holds `vectors-envelope.json` (25), `vectors-payload.json` (38), `vectors-drive.json` (8), `vectors-release.json` (5) and `vectors-largest.json` (1); each set also has its `generate.mjs` and `PROVENANCE.md` |
| Names and the manifest | file names only `[A-Za-z0-9_.@+-]`; every file under `tests/fixtures/updates/` has its line in `tests/fixtures/golden-fixtures.sha256` (a listed path makes its whole top folder golden, §10.2); one task at a time edits the manifest |
| No private key | no file holds a private key, test keys included (C8). A generator makes each pair in memory (`generateKeyPairSync('ed25519')`), signs, writes the public half only (its SPKI, §2.7) and never writes the private half anywhere; RFC 8032's `SECRET KEY` lines are never copied (verification needs none). A repo-hygiene row refuses, in every file under `tests/fixtures/`, whatever its folder or extension, read byte for byte: the start of a PKCS#8 Ed25519 private key, v1 (RFC 5208; DER `302e020100300506032b657004220420`) or v2 (RFC 5958's form, which adds the public key: its DER starts `3051` or `3053`, then version 1 and the same algorithm fields), each as hex in either case or as base64 (v1 `MC4CAQAwBQYDK2VwBCIEI`); a PEM `PRIVATE KEY` armor line; and a JWK private key (a text holding both a `"kty"` key with the value `"OKP"` and a `"d"` key, with any whitespace between the tokens). _Was:_ "in every file under `tests/fixtures/updates/`", v1 only (the security fixes `8da2d9e0`, T4.5 security review L-1). What it cannot catch: a raw 32-byte seed (or a seed followed by its public key), which no text tells from a public key or a hash (the rule that no generator writes one, and the review of each generator, hold that case; the security review found no committed 32-byte value that is the seed of a committed public key, at `f1864cbf`); a key inside a base64 payload (its base64 start is found only where the key's DER begins the encoded bytes, or a multiple of three bytes into them); a key in any other encoding; and a file outside `tests/fixtures/`. A second row refuses a committed `keys.json` that holds one of RFC 8032 §7.1's test keys or any key a committed vector names, compared by id (§2.7, "Test keys"). A test public key is never written into `keys.json`, a build or a doc as a real key |
| A vector | one JSON object with `id` (unique in its set, `[a-z0-9-]`), `why` (one line: what it proves and its source, a record row, a specification line or an RFC section), `keys`, `envelope`, `host` and `expect`. A vector of the version rule alone (§2.5) holds `version` (the candidate) in place of `keys` and `envelope`; its `host` holds only `runningVersion`, `driveAppVersion` and `rootApps`, and its `expect` holds `stage` (`version-rule`), `code`, `params` and `flags` (only `staleDriveVersion` can be true) and nothing else, also for `accepted` |
| `spec/`'s files | `pae.json`: per vector `id`, `why`, `payloadType` (text), `body` and `pae` (base64), from DSSE `protocol.md`'s test vector; `ed25519.json`: per vector `id` (RFC 8032 §7.1's five: `rfc8032-test-1`, `rfc8032-test-2`, `rfc8032-test-3`, `rfc8032-test-1024`, `rfc8032-test-sha-abc`), `why`, `publicKey` (the raw 32 bytes as 64 hex characters), `spki` (§2.7's prefix followed by them, in standard base64 with padding), `keyId` (its id, §2.7), `message` (hex) and `signature` (128 hex characters), from RFC 8032 §7.1, with `spki` and `keyId` computed once by a tool that is neither the key-set parser nor the positive generator, its command recorded in `PROVENANCE.md`; `key-set.json`: the next row |
| `spec/key-set.json` | per vector `id`, `why`, either `keySet` (a `key_set` string, exactly) or `keysJson` (a whole `keys.json` text, standing for its UTF-8 bytes and read as the file readers read them, §2.7; a byte-order mark is written as the JSON escape for U+FEFF (a backslash, then `uFEFF`) at the text's start), and `expect`: `{"valid": true, "ids": [...]}` (the keys' ids, §2.7, in the string's order) or `{"valid": false}`. It holds at least the empty set; one, two and three keys; RFC 8032 TEST 1's key, its id computed by a second tool (neither the parser nor the positive generator) and recorded in `PROVENANCE.md`; and one invalid vector per clause of §2.7's "A set that does not read" that an input can reach (no input is known for a `createPublicKey` throw), one for "The file readers" (a byte-order mark), and, for "A weak key", one one-key set per weak encoding it names (the five `y` values with each sign bit; `y` = p, p + 1 and 2^255 − 1, and one value strictly between: `y` = p + 2 and 2^255 − 2, each sign bit, so "not below p" is never read as a list; T4.4d M-1), a weak key among good ones, and valid controls beside each boundary (owner 2026-11-26, Δ-78; Electron 43.8.10 loads every one of these keys as OpenSSL does, so a control's answer is the parser's, not the library's) |
| `keys` | the key set the verifier is given, as a list of Ed25519 SPKI DER in standard base64 with padding (§2.7), no repeat, at most 16; `[]` is the empty set. In these vectors a key's id is computed from it (§2.7), never stored beside it; the id form itself is held by `spec/key-set.json` and `spec/ed25519.json` |
| `envelope` | member 0's exact bytes, as one base64 string or as `{"parts": [...]}` joined in order, each part `{"base64": …}`, `{"text": …}` (UTF-8) or `{"repeat": <text>, "times": <n>}`, as the reader goldens hold long or unprintable bytes (`readers/f8-policy/vectors.json`); a 4 MiB cap vector stays small that way |
| `host` | `runningVersion` (a version, §5.1); `driveAppVersion` (a version, or null: `driveAppVersion`'s answer); `rootApps` (one `{name, kind, system, version}` per app, as `rootApps` lists them, or null for a root that could not be listed); `maxVersion` (a version, or null: the policy's cap); `os` (`win32`, `darwin` or `linux`); `osVersion` (`process.getSystemVersion()`'s string on `win32` and `darwin`, null on `linux`); `glibc` (`glibcVersionRuntime`'s string or null when absent on `linux`, null elsewhere); `now` (`YYYY-MM-DDTHH:MM:SSZ`, this computer's clock); `uiLanguage` (one of release 1's ten codes, §2.4) |
| `expect` | `stage` (`envelope`, `payload` or `version-rule`: the check that decides; `accepted` has `payload`, or `version-rule` in a vector of the version rule alone; a vector with an `envelope` whose answer is `UPD-SAME-OR-OLDER` has `version-rule`, one whose answer is `UPD-ABOVE-MAX-VERSION` has `payload`); `code` (a code of §2.10, or `accepted`); `params` (every parameter §2.10 lists for that code, exactly, each as §2.10's "The parameters" says: the text as written, never normalised; `{}` for a code without parameters and for `accepted`); `flags` (always all four: `{"staleDriveVersion": …, "issuedInFuture": …, "oldFile": …, "otherSystemFloors": [...]}`, false or empty where the check did not run or found nothing); and for `accepted` also `version`, `issued`, `summary` and `files` as §2.10 says an accepted payload carries them |
| Two failing checks | a check-order vector fails exactly two checks that give different codes; `expect` holds the earlier one's (§4.5) |
| Depth | no vector nests deeper than 10,000 levels inside an ignored key, 10,001 counting the envelope's own object, and none expects a depth refusal (how deep `JSON.parse` goes is the engine's, §2.3). One positive vector, `pos-env-depth-10000-in-ignored-key`, holds 10,000 levels of nesting inside an ignored key of the envelope (10,001 in all): the reader never walks the parsed value as a whole (§2.3). _Was:_ "no vector nests deeper than 10,000 levels" (T4.4 S-b, T4.5 m-3) |
| Independence | the positive set's generator never imports `envelope.ts` (its own PAE over `node:crypto`), so a positive envelope is not the verifier's own output (C14); the negative set is written from the DSSE specification, RFC 8032, this record (§2, §4.3, §4.5, §4.7, §5.8) and the code P3 froze (`version.ts`, `drive-release.ts`), without reading the verifier, its tests or their briefs (Δ-75 row 13) |
| `PROVENANCE.md` | as `tests/fixtures/readers/*/PROVENANCE.md`: who wrote the set, on which date, at which commit and before which code existed; every source with its version (DSSE at commit `75a79b6ed61c63dabf291657e076d120d95a39a1`, RFC 8032, this record's sections at their commit); how each key pair was made and that its private half was never written; the generator's command line and the Node version it ran on; for the negative set, every file its writer opened; each file of the set and which test reads it; and that the set is frozen with F-1–F-4 (a new case is a new vector; a changed vector after release 1 is an owner call, §1.5) |
| The generators | each set's `generate.mjs` (plain Node, no import from the repository) documents how its files were made; **the committed files are the golden**: every key pair is made at run time and its private half never leaves the process, so a new run gives other keys and signatures (only `spec/`'s `pae.json` and `ed25519.json` come out byte for byte the same, from the two sources it reads with `--rfc` and `--dsse`, which are not in the repository). `negative/generate.mjs --out <an empty folder>` writes all seven of its files; its two modes `--only=vectors-edges.json` and `--only=vectors-review2.json` each build every vector as a full run does (so a new id never repeats an earlier one) and write the one file added after the files before it were committed. Every generator refuses a folder that already holds vectors (the positive one wants a folder that does not exist yet), so no run replaces a committed file |
| Where they run | `tests/unit/updates-envelope.test.ts` runs `spec/`'s three files (the PAE, the verification and the key-set parser; their vectors have no envelope) and the envelope stage of every vector with an envelope in `negative/` and `positive/`; `tests/unit/updates-payload.test.ts` runs the whole pipeline over `negative/` and `positive/`: each vector with an envelope through the envelope check and then the payload check, and each vector of the version rule alone (a `version`, no `envelope`) through `checkVersionRule`. `updates-version.test.ts` reads no vector file (_Was:_ "and, for the version rule's vectors, `updates-version.test.ts`"; Δ-75 row 24, T4.5 m-2). Both runners read the sets through one shared reader, `tests/helpers/update-vectors.ts` (Δ-75 row 26): it lists a set's files by name, reads each as a bare array, guards each vector's form and builds member 0's bytes, imports nothing from `src/`, and throws (so the runner fails, never passes on nothing) when a listed set is missing or holds no vector. All of it runs on every CI leg (Node's OpenSSL). Under Electron 43.8.10's BoringSSL: **all 1,047 vectors as committed at `8ea9d58c`** ran once as sets in the main process of P1's packaged probe app (Electron 43.8.10, its Node 24.22.1), routed as these runners route them, and each gave the same answer as on Node 24.13.0's OpenSSL 3.5.4 and the answer its `expect` holds, on both (measured at P4's exit, T4.4c's re-run, twice with the same results; the run's records are evidence kept outside the repository). Before that, every set as it stood at `217ebd07` (990 vectors) had run there the same way (T4.4c), and the adversarial review's own runner had agreed with all 1,019 vectors at `aeda35af` on both libraries (T4.4d). _Was:_ "the 28 vectors added after that (`f1864cbf`, `1942d717`) have not run as sets under Electron; their crypto cases were checked there one by one (…)" (T4.D review M-1). A vector's verdict is the same in both, or the run reports it |
| File shape and routing | every `vectors*.json` (and each `spec/` file) is a bare JSON array, one vector per element. A test reads every `vectors*.json` of the sets it lists and **routes by form**: a vector with an `envelope` runs the envelope check and then the payload check (the version rule inside it), whatever its `expect.stage`; a vector with `version` and no `envelope` runs the version rule alone; `expect.stage` is then compared as part of the answer (routing by stage alone would leave eleven envelope-form `version-rule` vectors unrun). Each listed set must exist and hold at least one vector (T4.4b's Q1, Q4 and its Opus review M2; the orchestrator, 2026-11-26) |

### 10.8 P6's goldens: the update file, the import's cases, F-5, F-12, F-14 (PR-6a)

_Status: as built in P6's first half (PR-6a): written by T6.0b (`006b2062`), before any of P6's code
existed; `case-owners.json` added by T6.2 part 2 (`83600309`), with no expected value in it._

The goldens of F-16's reader side, F-5, F-11's five import events, F-12, F-14 and F-18's staging half
(§10.2), as data fixtures whose expected values do not come from the code under test. Each folder's
`PROVENANCE.md` holds the full record.

| Item | Rule |
|---|---|
| Folder | `apps/desktop/tests/fixtures/updates/`, beside P4's `vectors/`: `golden.hrupdate` (14,336 bytes: member 0 a DSSE envelope signed with Ed25519, then eight small members in an order other than `files[]`'s, then the two zero blocks), `golden-win32-only.hrupdate` (10,240 bytes: the same member 0 byte for byte, with the groups `posix`, `darwin` and `linux` absent whole: a per-system file, §4.8 "Absent groups"), `golden-keys.json` (the one public key both files are signed with, as its SPKI and its id), their generator `golden-generate.mjs` and `PROVENANCE.md`; and `import/`: `cases.json` (the hostile-case table: 372 cases, 288 of one import call, 22 of several calls, 54 of the start step and its sweep, 8 of the discard; none open), `case-owners.json` (which test file runs each case: the reader 213, staging 126, the service 33), `f5-staged.json` (the exact `staged.txt` and `staged.json` of the two golden files, §4.6), `f12-support-dates.json` (97 dates of `supportNotice`, §8.4), `f14-locked-channels.json` (the four channels `registerUpdatesIpc` registers in PR-6a and what each must hold, §3.5), `last-result.json` (31 readings of `last-result.txt` for the `cleared` line, §4.5), `ustar-writer.json` (table A.2's writer bytes for one header) and `PROVENANCE.md`. Beside them, F-11's import events: `tests/fixtures/readers/f11-update-log/vectors-import.json` (108 lines of the five events, valid and refused fields, in the form of `vectors-unlock.json`) |
| Who wrote them, from what | the wave's golden-input writer (Fable 5.2, T6.0b), on 2026-11-27, from this record at `f7dae3ba` and the rulings it asked for (`6a520533` "T6.0 fix 4", `b0265b94` "T6.0 fix 5", `d12e1c6f` "T6.0 fix 6"), before any reader, staging or `updates:*` channel was in the tree, without reading P3's or P4's update modules, their tests, their vector helper or their generators; each expected value is stated from the record row its `why` names. An independent review (Opus 5.5) read every case against the record, built the files a third time from the schema alone and found no wrong value. The golden update files come from one run of `golden-generate.mjs` (plain Node: `node:crypto`, `node:fs` and `node:path` only, no import from the repository) on Node 24.13.0, checked by a reader written for the purpose: the signature verifies, every member's size and sha256 equal its `files[]` entry, every header equals table A.2's writer bytes |
| The update files' bytes | `golden.hrupdate` sha256 `b237ae8defed4c99c1a9f3ba1ff3b551be98bdd4d01d3b8c6d04219dcdb62f1f`, `golden-win32-only.hrupdate` sha256 `8eb69fc67c903f89be29f5dc617bcf3d5f4d51cdd559c6cef1ba9cca1b6f4d91`, each the line it has in `tests/fixtures/golden-fixtures.sha256`, as every other file of the two folders and `vectors-import.json` has its own; the committed files are the golden: the key pair was made in memory, signed once and its private half never written, so a new run of the generator gives another key and another signature (every other byte the same), and the generator refuses a folder that holds anything |
| The hostile cases' files | built at test time from `cases.json`'s declarative text by `tests/helpers/update-bundles.ts` over `tests/helpers/archives.ts` (table A.2's writer, byte by byte, hostile files too), each signed with a key the test makes in memory; the 4 MiB and 4,096-entry cases are built at test time, so no large file is committed. Each case's `size`, `head` and masked sha256 (member 0's data zeroed, so the value does not depend on the key) come from the authoring tool's own builder, a second writing of table A.2 that shares no code with the two helpers; `tests/unit/archives-writer.test.ts` compares the two for every case. P5's builder is never used to make a golden (it is tested against this reader) |
| No private key | as §10.7's row: no file holds a private key; `golden-keys.json`'s key is a test key, never in `keys.json`, a build or a doc as a real key, and `repo-hygiene.test.ts`'s row over the committed `keys.json` (widened by T6.0b to every `.json` under `tests/fixtures/updates/`) fails a `keys.json` that holds it |
| Where they run | the reader's, staging's and the service's cases in `tests/unit/updates-bundle.test.ts`, `tests/unit/updates-staging.test.ts` and `tests/integration/updates-service.test.ts`, each case in exactly the one file `case-owners.json` names (a guard row in each); the golden update files there and in `updates-ipc.test.ts` and `backend-start-failure.test.ts`, with `golden-keys.json`'s key as the key set; `f5-staged.json` by the staging and service rows; `last-result.json` by `updates-last-result.test.ts`; `f12-support-dates.json` by `updates-support.test.ts`; `f14-locked-channels.json` by `updates-ipc.test.ts`, `preload-updates.test.ts`, `backend-start-failure.test.ts` and `ipc-lock-coverage.test.ts`; `vectors-import.json` by `update-log.test.ts`; `ustar-writer.json` and every case's file by `archives-writer.test.ts`. On every CI leg (Node's OpenSSL); the reader and staging also ran in the packaged app's main process (Electron 43.8.10, BoringSSL) in T6.2p's measurements (§4.5), on files of their own |
| Frozen | with F-5, F-12, F-14 (its PR-6a list; final in P7), F-16 and F-18: a new case is a new row or file; a changed golden after release 1 is an owner call (§1.5) |
| PR-6b's additions (T6.10a, `616af85a`) | `import/f14-locked-channels.json` gains the key `pr6b`, `updates:supportDetails` (a recorded golden change, made test-first; its contract line names `pr6a` followed by `pr6b`), and `import/support-block-form.json` is new: the form of the text "Copy details for support" copies (its first line, the fifteen labels in table B.10's order, the two fields of lines, every drive field's value on a root that is no prepared drive), written by T6.10a (Opus 5.5, 2026-12-08) from this record alone, by hand, before the builder existed; each with its line in `golden-fixtures.sha256` and its row in the folder's `PROVENANCE.md`. They run in `updates-ipc.test.ts`, `updates-support-details.test.ts` and `updates-service.test.ts`. Frozen with F-14's fifth channel and its copied text (_Was:_ PR-6a's files only) |

---

## 11. Open items and non-goals

### 11.1 Open owner calls

- **G-17's exact path**: the owner types it; `<G17-ADDRESS>` until then, final by the release-1 tag
  (§3.3).
- **G-18's native readers**: whether native speakers also read the frozen strings in the eight languages
  the owner does not read; decided before the release-1 copy freezes. Where a reader is chosen but not
  found in time, those strings may show in English for that language.
- **G-28**: no longer open: decided by the owner 2026-11-27, (a) refined (§6.8, §9.7).
- **U9, U10 and U11**: answered after counsel. U10's value (the support period) is needed before the
  first Kit is built (§8.4).

### 11.2 Decided in their phases

None of §11.1's calls is decided yet. Decided in P1 by the owner (and, where marked, the orchestrator),
2026-11-24, one line each:
- U7's reading: the automatic fallback stops once any system confirmed a good start; "Go back" stays
  offered on a confirmed system (§6.10).
- Table B's six calls: the drive-app precondition (`UPD-NOT-DRIVE-APP`), the `pause` after the counter's
  messages, English-only start-file lines, `confirmed/<v>_<os>`, `helper-blocked` per computer and boot,
  the notice for at most 60 s (§5.12).
- The protocol tables of §4 and §5, every value; P11a's Defender row can reopen its own row (spike 4a's
  rows are settled, below).
- G-24's `linux` floor fails closed: a floor that doesn't parse, or a glibc that can't be read when the
  update names a `linux` floor (the condition: owner 2026-11-26, Δ-76), refuses the import with
  `UPD-CANT-CHECK-LINUX-FLOOR` (§2.4, §5.12).
- Spike 4a's fixes (with the orchestrator): the wait's zombie test, the bash final step and
  `start-hilbertraum.sh`'s rule 1 as measured; the `.command`'s `trap '' HUP` line provisional until
  P11a's spike 3 (§5.5, §5.6).
- After a failed spawn that removed `applying/`, the same computer may try again at once; on both paths
  at most three hand-offs per computer and boot, whichever record counts them (`finish-<n>` now spawns
  on all three markers; the review's V-2; §5.4, §5.7, §5.12 question 9).
- Who builds the update file: after the offline signing the owner runs the builder on any computer of
  theirs and uploads the files to the draft release (the review's R-10; §9.3 step 3).
- (The orchestrator) member 0's header with the right magic: only a checksum failure is
  `UPD-FILE-DAMAGED`, a wrong type, name or size field `UPD-NOT-AN-UPDATE` (the review's V-1; §4.3,
  §4.7).
- Rule 2's pick when `updates/previous/` holds no unique app: the first one the start file's glob lists
  (§5.6).
- The kill-on-close job: an accepted residual (§5.4, §11.3).
- The method review's majors: a Defender-only PC in the pre-release timing leg (§10.5); batch-file
  locking measured on the spike box (spike 10b, §10.6); a Japanese-system-locale VM leg (§10.5);
  Windows 11 on ARM in the walk (§10.4).
- #1043 (two starts of one build shared the stub's unpack folder): to be fixed on `master` before release 1 (open);
  spike 1 measured both stub builds (§5.11, §10.6).
- Copy deck part 1 and its glossary, with the action labels "Install update from a file…", "Restart and
  update" (a staged update), "Continue the update" (`updates/applying/` exists) and "Go back to version
  {n}".

Decided in P3 by the owner, 2026-11-25 and 2026-11-26, one line each:
- #234's switch stays off for ever ("tolerate, document"): the pre-spawn check is no defence against
  whoever can write the engine folder, and says so (§6.7, §11.4).
- A GPU auto-disable flag without an engine stamp is kept (every workspace flagged before release 1);
  the cross-system re-arm on one Kit is accepted ("the Mac gets its GPU back"; a known limit) (§7.6).
- Home shows its existing "Choose a model" state for an active model release 1 cannot list, beside
  the one-time C09 notice; no new copy (§7.6).
- At sale, an unpacked macOS `.app` at a Kit's root is refused, reversing #233's acceptance, and so is
  a junk update policy key; a deliberate `false` passes (§9.5).
- The cost of the pre-spawn check was measured on a local stand-in copy of the same size (§6.7).

Decided in P4 by the owner, 2026-11-26, one line each:
- T4.0's nine user-visible values, each as recommended, every answer an existing code: another product
  → `UPD-NOT-AN-UPDATE`; an envelope that does not read → `UPD-FILE-DAMAGED`; a signed payload release 1
  can't read, a garbled Windows or macOS floor included → `UPD-TOO-NEW`; another HilbertRaum type from an
  unknown key, and no signature at all → `UPD-UNKNOWN-SIGNER`; `issued` warns above 24 hours ahead,
  asks above 365 days old, and nothing without a readable date; an unreadable Windows or macOS version
  with a floor named → `UPD-OS-TOO-OLD`; `summary` counted in code points; an unreadable glibc refuses
  only a file that names a `linux` floor (§2.3, §2.4, Δ-76).
- The release guard's limit is accepted and documented (it proves the literal, not the expression), and
  the key proof gains the key count (§2.7, §2.8, Δ-77).
- Weak keys are refused by the key-set parser, not left to a crypto library; the key proof's
  second-message step stays as a belt (§2.7, §2.8, Δ-78).

Decided later, each in its own phase: G-10 (where the walk runs, P7), M-D3 and M-D4 (P10), U5 (with the
online check after release 1). Decided at P5's entry by the owner, 2026-11-27: G-11 (a) (the channel
mechanics: `prerelease: true` kept, the owner unticks it only for a release offered to Kits, the
pre-publish check refuses a Kit release still flagged pre-release and the post-publish check reads what
Latest serves, §9.3 steps 5 and 6) and G-25 (c) + (a) with N = 6 (how a fix line follows Electron's
support window, §9.6; counsel's CRA question stays open, O3).

### 11.3 Accepted residuals

- A spent newer `.recovery` older than `.enc` stays unencrypted after a release-1 unlock (G-43 (c), §7.3).
- A drive that cannot be written after an interrupted engine swap starts no engine until it is writable
  (G-44 (b), §6.7).
- The limits P2's reviews recorded for the workspace guards, the readers and the engine install (§6.7,
  §7.9).
- The limits P3's reviews recorded, each beside its rule: the update policy (§8.1), `update.log` (§5.3,
  §8.2), `drive-release.json` (§8.5), the pre-spawn check (§6.7), W-70 (§7.6) and the sell gate (§9.5).
- Spike 4a covers Ubuntu 24.04 in WSL2 only, with exFAT through FUSE and drvfs; the static AppImage
  runtime (and whether fuse3 comes with a stock desktop), the kernel exFAT driver and a real terminal's
  window close stay unproven on Ubuntu 25.10, Fedora and a real stick until spike 4b runs in P11a.
- No AppImage starts from a drive mounted `noexec` (exit 126), so such a drive cannot run HilbertRaum on
  Linux at all, update or not; the apply itself still runs from it (`<sh> ./apply.sh`). The static
  runtime needs fuse3's `fusermount3` and `/dev/fuse` (without them only extract-and-run starts), and
  keeps its extract-and-run folder in `$TMPDIR`, one per version (spike 4a; docs in P7, CF-21).
- **Extract-and-run on a shared `TMPDIR`** (accepted residual of the static runtime; PR-7a exit code
  review M-2, measured on the `linux-appimage` artifact of the release workflow's run `47584316358` at
  `b47ad36c`, WSL Ubuntu 24.04; the owner, 2026-12-06: the docs always show a private `TMPDIR`). The
  runtime names its folder `$TMPDIR/appimage_extracted_<md5 of the image>` and does not check the owner
  or mode of a folder already there: when it cannot write the image's files into one another user made
  first, it stops (`fopen error: Permission denied`, `Failed to extract AppImage`, exit 127, nothing
  started); when that folder lets the user write, it extracts into it and starts the app from it, so on
  a computer with other users and a shared `/tmp` another user can stop such a start or have the app run
  from files they can change. A start through FUSE does not use the folder, and a `TMPDIR` only the user
  can write into avoids both (measured). The folder stays after the app quits (kept in each of the five
  starts measured). `troubleshooting.md` shows extract-and-run only
  with a private `TMPDIR`; `known-limitations.md` "Security & privacy" (both written in PR-7a). _Was:_
  "not measured … measured on the next release workflow run".
- Offline Kits get AI engine updates only from a file (G-31 (b)); every release offered to release-1
  Kits keeps working on release 1's engine where a system has not installed the new one (G-35 (a)).
- An old but genuine update file can move a Kit up to an outdated version, never down (G-19 (b)).
- A stolen key stays trusted on every Kit that never installs the release that drops it, and again on a
  Kit that goes back to a version that still embeds it (§6.10) (K1, §2.1; T4.4d m-2). The compromise
  runbook (K3, P5) is to name both.
- A root exe with the read-only attribute (or on a root the user may not write to) makes §5.6's
  in-flight probe read "in flight" at every start, so R1's counter never counts and a broken new
  version never falls back; the start file logs `counter-skip reason=in-flight`, and the sell gate and
  `prepare-drive` refuse a root artifact without a write bit or with the read-only attribute (as built in
  P3, T3.8; W-33, §9.5; T1.11 P3-3; `known-limitations.md`, written in PR-7a; _Was:_ "T7.D"); a root
  the user may not write to by its access list is not checked.
- Rule 1's `(goto) 2>nul & ` prefix (§5.6) ends a batch file that `call`s the start file (its next line
  does not run, and it exits 0, not its own code) and a console kept open with `cmd /k`, while an
  update is in progress; the resume itself starts. No repo script or test `call`s the start file while
  `updates\applying\` exists (T1.11 P3-6; `repo-hygiene.test.ts`'s CF-17 row, T7.13;
  `known-limitations.md`, written in PR-7a; _Was:_ "T7.D").
- The kill-on-close job: an apply spawned by an app that runs inside a job which kills its processes
  when it closes dies with the job, since a detached spawn from Node never asks to break away. Kit
  starts run in no such job; `updates/applying/` stays, and rule 1 or "Continue the update" resumes it
  (§5.4; owner 2026-11-24, S-P1-11).
- Two start files whose in-flight probes both run before the first one's stub process exists (≤ 0.15 s
  under Norton) both count: one extra count at most; no start-file lock is added (§5.6;
  `known-limitations.md`, written in PR-7a; _Was:_ "T7.D").
- A second Kit on the same computer is not an event release 1's start files see: its running app holds
  its own exe, never this drive's, so starts that the other Kit's app swallows (its single-instance lock
  takes them) are counted here, and three of them fall back (§5.6 "When it acts", "In flight, Windows";
  §10.3 lists the second Kit among the model's gaps; the plan's PA-234; later start files' host-lock test,
  P14; T7.0e review m-5, the orchestrator 2026-12-04; Δ-93 row 4; `known-limitations.md`, written in
  PR-7a).
- A start of the old version whose stub process does not exist yet when the apply's probe reads "free"
  (the ≤ 0.15 s from the start request to the process, under Norton), and exists without a handle when
  the apply's first move runs, is not seen by that move (§5.5 "Wait, Windows"; `known-limitations.md`,
  written in PR-7a; _Was:_ "T7.D"). The time before the process exists was measured under Norton only; P11a's Defender row
  measures it there (§5.6).
- A start file started by hand in the very milliseconds in which the apply replaces it by rename could
  read mixed lines with batch-file locking off (`LockBatchFilesWhenInUse` = 0, as on the spike box); not
  measured (§5.5 "Start files").
- Under a drive path holding `%<a defined variable>%` (or `!` with `^` on a computer with
  `DelayedExpansion=1`) no line of a `.cmd` start file runs; the bare exe finishes an update through
  "Continue the update" (§5.6; `known-limitations.md`, written in PR-7a; _Was:_ "T7.D"). The same under
  a root folder whose name ends in a space (§5.6 "Recorded limits of the start files' text").
- On a full drive release 1's `.cmd` does not see a write that fails after its file was opened: a first
  launch count leaves an empty count, so the counter never falls back on that drive, and a fallback with
  `last-result.txt` absent shows no `UPD-FALLBACK` notice (§5.6 "Write results in the start files").
- Content no writer makes (a first field of about 8,180 characters in `unconfirmed.txt` or
  `launch-count.txt`), or an inherited `RANDOM` holding `)` or `"`, ends release 1's `.cmd` before any
  start, at every start (§5.6 "Recorded limits of the start files' text"). In the bash start files a
  first line of a megabyte or more in those files delays the start by half a minute or more, and a
  FIFO at a file they write makes them wait for ever (same place).
- What macOS's `/bin/bash` 3.2 does with a NUL byte in a first line and with a write that fails on a
  full drive is read, not run, until the macOS leg and P11a's spike 3 (§5.6 "Recorded limits of the
  start files' text", "Write results in the start files").
- On macOS and Linux release 1's counter has no in-flight probe, so a start in flight in the rare state
  where release 1's start files sit at the root while `unconfirmed.txt` names the root's version can be
  counted (§5.6, §5.11); on macOS the apply's own start through the `.command` counts once in that
  state too (§5.6, spike 3 decides). This is CE-D1's macOS and Linux half, kept as a residual (Δ-93
  row 4; `known-limitations.md`, written in PR-7a).
- A forward apply's final removal cut short after T-done (an unplug, or holds on both `handoff.txt`
  and a script) can leave `updates/applying/` holding `handoff.txt` and a script but neither `done` nor
  `journal.txt`. A resume (rule 1, or "Continue the update", §5.4's removal rule keeping a folder that
  holds a script) then runs a J1 forward apply whose root is already at `to` and whose staging is gone:
  T-refused, so `incomplete <to> <token>` follows `applied <to> <token>` and the last valid line names
  the installed version as failed. Improbable: on NTFS (removal in name order: `apply.cmd` before
  `done`) and exFAT (creation order: `handoff.txt` first) the removal's own order does not reach that
  state; ext4's hash order under an unplug can (PR-7a exit code review L-4, reasoned, not run; the
  neighbour of T1.11 P3-5, §5.5 "Nothing to resume"; `known-limitations.md`, written in PR-7a).
- On a drive that cannot be written, an outcome notice shows at every start, since release 1 cannot
  record that it was shown (§5.3, W-51); so does the sweep's `UPD-FILE-DAMAGED-ON-DRIVE`, since the
  damaged staged update it cannot remove is found again at every start (§3.5 "The sweep's notice,
  once"; T6.0 fix 2, N-6; _Was:_ the outcome notice only).
- An update file whose envelope is at the 4 MiB cap and whose 64 signatures verify under none of
  release 1's three keys holds the app's main thread while it is checked, and is then refused: the work
  is bounded (at most 192 signature checks), the time is a measurement, 916 to 945 ms on the reference
  computer, several times that on a slower one; a genuine file took 14 to 23 ms there (§4.5 "The
  verification's cost"; CF-47, decided by T6.0: no worker; T6.0 fix 1, L1-m-13: _Was:_ "holds the
  app's main thread for about a second when a user imports it"). Through the import as built, in the
  packaged app: 866 to 897 ms, and `updates:status` and `updates:cancel` answer only after it (T6.2p).
- A page that calls the import again and again while a check before the file dialog refuses it costs
  at most one policy read and one probe of the drive per call, and adds one `update.log` line per
  change of answer, not per call (§4.5's events), beside the unlock line's limit in §8.2 (T6.0 fix 1,
  L2-M-3).
- An entry at `updates/` or `updates/staging/` that is not a real folder (a link, a junction, a plain
  file) ends the import on that drive until someone removes it by hand: release 1 never removes it
  (§4.5 "Links under `updates/`"; T6.0 fix 1, L2-m-2).
- A drive someone filled under `updates/staging/` with many folders that each look staged (a
  well-formed `staged.json` near its cap, its members present) makes every start read them all again,
  in the background: they survive the sweep, so the import and the discard answer `busy` until the
  reads end, for minutes on a slow stick, at the unlock screen and after a failed start alike, and the
  reads share the drive with the unlock (T6.2p, 2,000 folders, each with a 4.0 MB `staged.json`, on an
  exFAT USB 3 stick: `busy` for 41 s when the folders survive, 96 s when their members are absent and
  they are removed; USB 2 not measured; while the reads go on, the main process's memory grows by up to
  163–210 MB, the reads and their parses before they are collected, and falls back afterwards). The app stays usable meanwhile (the sweep's own reads never hold the main
  process, §4.5 "The start step"; but `status` reads the drive synchronously while such a sweep goes on past the
  10 s wait, up to about 70 ms a call as measured, T6.2p, T6.9 lens 3 m-4), each start's wait ends by itself once its reads are done, the state
  lasts until an import commits (the commit removes every other folder, §4.5) or someone removes the
  folders, it needs write access to the drive, and the screen says that the drive's update folder is being tidied
  (`sweeping`, §3.5) (T6.0 fix 3, P-4).
- Release 1 does not follow a link under `updates/`, but it does not see a mount point there (a bind
  mount, a FUSE mount or a disk image attached there; some need no root), and its checks there are a
  damage limit for a drive someone else could write, not a boundary (§4.5 "Links under `updates/`";
  T6.9 security L-2).
- A staged update found at a start is named by `status` on its valid `staged.json` alone, with no
  signature check: whoever can write the drive can have one **offered**. The offer is unverified; the
  hand-off is not: "Restart and update" verifies the kept envelope again, with `checkPayload` and this
  computer's inputs, compares every `staged.json` entry and `staged.txt` with the verified payload, and
  writes the apply scripts from the bytes it hashed before it runs them (§5.4 "Order"; owner 2026-11-30,
  A1 and O-3), so a staging folder planted before the click is offered but not installed by it. The
  staged app members are not read again after the re-hash and the apply compares their sizes only
  (C12): a program that can write the drive between the click and the apply's moves is outside the
  check. Whoever can write the drive can still have a script run through
  `updates/applying/`: start-file rule 1 and "Continue the update" run what lies there with no check
  (§5.4, §5.6), which gives them no more than writing the root app, which runs with no click at all
  (§4.6 "Who wrote it"; T6.9 security L-1). _Was:_ "… which gives them no more than writing the root
  app, which runs with no click at all. What P7's hand-off verifies first is the owner's question CF-56".
- Staging's order holds for a kill of the app, not for a power cut or a pulled drive before the system
  writes its cache: a just-staged update can be gone at the next start, or a discarded one stand again;
  every direction is safe (§4.5 "The commit"; T6.9 lens 2 m-2). On macOS and Linux a folder open or
  fsync that fails after the last marker's rename refuses a commit whose `staged.json` stands, as an
  error while staging (`UPD-CANT-WRITE-DRIVE`, or `UPD-DRIVE-FULL` for `ENOSPC` and
  `UPD-FILE-TOO-BIG-FOR-DRIVE` for `EFBIG`); when the removal after it fails too, the next start offers
  an update this run answered as refused, of bytes it verified (§4.5 "The commit"; T6.2 review lens A
  m-2).
- A start whose sweep must remove an `.incoming-<v>/` of thousands of members (a file near the 4,096-member
  cap, its import cut by a kill) outlasts the channels' 10 s wait: the import and the discard answer
  `busy`, and `status` `sweeping`, until the removals end (33.6 s for 4,096 members on an exFAT USB 3
  stick), and meanwhile each `updates:status` answer reads the drive synchronously behind the
  removals: the longest such call took 67 ms as measured, and the run's longest stall, which began with
  it, read 67.2 ms by a 1 ms interval and 88.8 ms by the event-loop delay monitor; a genuine drive's
  sweep (up to 400 members) ends inside the wait, in 2.4 to 3.5 s (§4.5 "The start step"; T6.2p
  report-3 Q5).
- A drive that drops out during the start-up sweep and answers again by the one further real-folder
  test that confirms a missing name can lose its staged update (as `no-marker`, or as `member-missing`
  with the damaged-on-drive notice once); the update can be imported again (§4.5 "The start-up sweep";
  T6.2 review lens A m-4, T6.9 lens 2 m-6).
- On exFAT a leftover at the probe's name that another program holds keeps its name until that program
  lets go: the import waits out its retry (about 12 s on Windows) and then answers that the drive is
  read-only (`UPD-DRIVE-READ-ONLY`), a misleading answer for a stuck scanner, never a write through a
  link (table A.1; T6.2's measurement on exFAT).
- On Linux the runtime glibc is read once per process, and a report that could not be read is kept
  too: every update that names a `linux` floor then answers `UPD-CANT-CHECK-LINUX-FLOOR` until the app
  starts again (§3.5 "The service and its start"; T6.3 re-check n-2).
- "Copy details for support" redacts the drive's lines as a best effort (§5.9; T6.0c fix round 1, lens
  M4): release 1's writers write no path, host or user name into `update.log` and `last-result.txt`,
  but another program or a hand can. Each such line is read one byte per character and passes the log
  redaction, then the byte rule that makes it ASCII, then the log redaction once more (`log-redact.ts`;
  fix round 2, re-check choice 1; fix round 3, re-check 2 N6): this computer's account names, the
  registered folders' own spellings, a profile path's account segment, a network path's server and
  share and a mounted volume's name are hidden; the rest of a path, a path outside a profile on
  another drive, a relative path and a file name stay, and a path right after a byte outside ASCII is
  not hidden. A name that itself holds a character outside ASCII (an account name, a registered
  folder's spelling) is matched only in code page 1252's bytes, never in UTF-8 or another code page,
  though a generic shape still hides a profile's account segment, a share and a volume name; and a
  name is hidden only up to a byte 0xA0, which the redaction reads as a no-break space (§5.9 V8).
  An account name that equals a word of such a line, in any letter case, turns that word into `<user>`
  there (`darwin` in every `r1-app darwin …` line); the first line, the labels and the other values
  never pass through the redaction, so B.10's labels hold under every account name. This computer's
  own name stays where a line holds it outside a network path (`host=DESKTOP-AB12CD`): no host name is
  among the redaction's roots, and none is added (the orchestrator's ruling G6 of T6.9b); so does an
  account name shorter than three characters, or one of `log-redact.ts`'s common words
  (`ACCOUNT_STOPLIST`: `admin`, `owner`, `user`, `test` and others), as a bare word, while a profile
  path's account segment is still hidden (§5.9 V8; T6.9b lens 5 L-1, lens 2 m-3; both cases are on the
  owner's `log-redact.ts` follow-up list; _Was:_ unstated). These stay too,
  as measured (§5.9 V8; T6.10a fix round 1, review M1 (b); _Was:_ unstated): a network path's server
  and share right after any character other than white space, a quote, a backtick, `(`, `[`, `{`,
  `=`, `,`, `;`, `|` or a JSON escape, unless the path starts the line (after `from:`, `from>`,
  `fromm`, `from7`, `from-` or `from.`; not after `from ` or `from=`), after `//` with no quote
  before it, in a URL of a scheme other than `file:` (`smb://`, `nfs://`, `afp://`), as an NFS source
  `server:/export` and in a GVFS path, and a server named alone (`\\server`); a share's words after
  its first, quoted or not (`\\fileserver\Projekte 2026\kit\x.txt` reads
  `\\<server>\<share> 2026\kit\x.txt`; a `file:` URL with `%20` is hidden whole); the account name
  inside a longer token (`<account>-PC`, `<account>.local`, `<account>_backup`, `<account>1`, right
  after `<`); when a word of a volume name or of a profile's account segment of several words is
  this computer's account name, that word reads `<user>` and the words after it stay, quoted or not
  (`/Volumes/<account> Backup/x` reads `/Volumes/<user> Backup/x`, `/Volumes/My <account> Backup/x`
  reads `/Volumes/<volume> <user> Backup/x`, `C:\Users\<account> Smith\x` reads
  `C:\Users\<user> Smith\x`); an unquoted volume name that ends the line, or is followed by a blank
  and more words, keeps its words after the first (`/Volumes/My Backup` reads
  `/Volumes/<volume> Backup`), while a separator after it or quotes around it hide it whole; and a
  volume name of more than five words keeps its words after the first (`log-redact.ts`'s
  `MORE_WORDS`) (T6.10a fix round 2: re-check point 2, _Was:_ "and the words of an unquoted volume
  name after its first (`/Volumes/<account> Backup/x` reads `/Volumes/<user> Backup/x`)."; re-check,
  separate list, _Was:_ "right after `:` or `>`", and no share's words). Two more stay, measured by T6.10a
  fix round 2 (its separate list, S1 and S3) and read again by T6.D through `log-redact.ts` as it stands at
  `afe523f2` (_Was:_ unstated): a network path whose share's name, or its first word, is this computer's
  account name keeps its server (`\\fileserver\<account>\kit\x.txt` reads `\\fileserver\<user>\kit\x.txt`,
  `\\fileserver\<account> Docs\kit\x.txt` reads `\\fileserver\<user> Docs\kit\x.txt`), while the account
  name as a later word of the share hides the server and the share's first word
  (`\\fileserver\My <account> Docs\…` reads `\\<server>\<share> <user> Docs\…`); and a profile's account
  segment of several words, unquoted, that ends the line or is followed by a blank and more words keeps
  its words after the first, as such a volume name does (`D:\Users\Anna Schmidt` reads
  `D:\Users\<user> Schmidt`, and `D:\Users\Anna Schmidt is missing` reads
  `D:\Users\<user> Schmidt is missing`), while a separator after it hides it whole
  (`D:\Users\Anna Schmidt\x` reads `D:\Users\<user>\x`). Both are on the owner's `log-redact.ts` follow-up
  list. The UTF-16 rule does not take
  a UTF-32 line (`a???b???c???`), a UTF-16 line in which no zero byte stands between two bytes of
  0x20–0x7E (a Cyrillic-only line shows its low bytes, `??2?0?=?`; a name whose letters each stand
  beside a byte outside ASCII shows them, `??Z???o???r???…`) or a UTF-16 line of one character
  (`?Z???`): they pass the three steps, each zero byte `?` (§5.9 `Update log`, V8; T6.10a fix round 2,
  re-check, separate list; _Was:_ unstated).
- During a first import on a drive with no `updates/` yet, a copy made between the commit and the
  run's end reads `updates/` as missing (`Staged update: none`, the log `none`,
  `Drive writable: not checked (no updates folder)`), and that block is answered for 250 ms; the next
  copy reads the drive again (§5.9 V7 and the folder row: the block takes the drive reads held for the
  run, made while `updates/` was missing; T6.10a review m4, fix round 1; _Was:_ unstated).
- On the card "HilbertRaum could not start" a prepared update shows only as the one plain line under
  the import button ("Prepared update" and its version) after an import of this window prepared it:
  that card has no sheet and no link, so an update prepared in an earlier start shows nowhere there,
  and "Don't install this update" is not offered there; the unlock screen's sheet or Settings →
  Updates of a later start removes it, and the next import's commit replaces it (§4.5). T6.5 ruling
  Q-B's reason for the unlock card ("the link stands right under the banner") does not hold on that
  card; PR-7b's re-check names it, and where "Restart and update" goes on both cards is T7.1's
  (§3.7 "What a screen reader hears, and where the focus goes"; T6.9b lens 4 m-1, F1a; _Was:_
  unstated).
- Before the first unlock of a run the main process speaks this computer's system language
  (`main/services/i18n.ts`: `app.getLocale()` until the workspace's settings can be read), while the unlock
  screen shows the language the app last showed on this computer (the renderer's `hilbertraum.uiLanguage`
  mirror). So an import made there can show the file window's title and filter names, and the prepared
  update's summary, which main picks in its own language (§2.4 `summary`), in another language than the
  page, with no language mark; an import made after an unlock shows all three in the page's language,
  while the summary of an update imported before it stays as main picked it for as long as the window
  keeps it (`staged-facts.ts`: until a reload or a new start, after which the card shows the version
  alone) (the file window's own buttons follow the system's language always: the system draws them;
  T6.7's S4). A fix needs the page's language
  in `updates:importFile`'s argument, which is frozen (§3.5: only `confirmToken` is read), or in the
  import's answer, a PR-6a shape (`import-types.ts`, `service.ts`); a later version may carry it in its own
  answer, whose shapes are its own (T6.8's A9; T6.9b's lens 4 and its disposition, A9; _Was:_ unstated).
- Not measured: an update file that a cloud provider's placeholder or a lease holds (its open on macOS
  or Linux, its reads on any system); such a call waits off the main process, the import stays in its
  state (`checking`, or `copying` in the data pass), a cancel takes effect once the call returns, and
  until then every other import and a discard answer `busy` (§4.5 "The update file's open"; T6.1
  review).

### 11.4 Non-goals

- A background or startup update check (U2); any update identifier, telemetry or analytics.
- TUF, electron-updater, Squirrel, the NSIS installer target, an unpacked app folder (U4).
- Delta updates or patching `app.asar`: the asar-integrity fuse forbids it on Windows and macOS; updates replace whole apps on every system.
- The derived-data rebuild queue and new derived stamps; the embedder swap.
- Changing `userData`, `productName` or `appId`: they are only pinned (§8.7).
- Turning on `REFUSE_HASHLESS_MARKERS_ON_COMMERCIAL_DRIVES`.
- Paid licensing or an entitlement check of any kind: updates are free and unmetered, every release is a
  public GPL build.
- Wiring Authenticode or notarization before the owner has the certificates.
- An `updates/incoming/` folder or a startup scan of any folder for update files: "Install update from a
  file…" covers it.
- A macOS pre-extract by the old version (the update's own scripts may do it).
- Model weights inside the update file: weights stay user downloads; the update file carries manifests
  only.
- A project-owned update host.

### 11.5 Before the first Kit is sold (outside the updater)

The buyer notification channel and the advisories page; `SECURITY.md` "Supported versions" for the Kit
and the reporting runbook; the support end date on the shop page and the packaging; counsel's answers;
for a Windows Kit, a signed release 1; the key proof (§2.8); the second home, the domain, the
succession file and a deputy, a dry run of the withdrawal playbook; the system requirements printed with
the Kit (G-26); release 1 on an Electron major with at least 4 months of upstream support left; and
G-33's manifest change, so that a fresh Kit started offline on a computer without a usable graphics card
recommends a model it carries.

---

## 12. Legends

### 12.1 The §-anchor legend

Cite this record as **`app-updates.md §N`**, or `app-updates.md §N.M` for a numbered subsection; always
with the document's name, since "§6" alone means something else in every other record. The numbers are
stable from the first pull request of the wave: a later section's new material is added as a new
subsection at the end of its section, never by renumbering.

| § | Holds |
|---|---|
| §1 | scope, the owner's decisions and the plan's gates, the frozen-forever rule, the frozen contracts F-1–F-27 |
| §2 | trust: the keys and their custody, the envelope, the payload, the version rule, the channel, the release guard, the key proof, the fork rule |
| §2.10 | the typed verdicts of the envelope and the payload: codes, parameters, flags, the address set |
| §3 | finding and importing an update: no online check, the addresses, the entry points, the locked channels, the refusals before reading |
| §4 | staging and the update file container (protocol table A) |
| §4.1 | how to read table A, and why its caps are set for a 2035 file |
| §4.2 | table A.1: the staging names |
| §4.3 | table A.2: the container (the ustar subset, the `HRUPDATE` prefix, member 0, the `payloadType`, the caps, the end, the header walk) |
| §4.4 | table A.3: the member-name rule (F-18) and the root globs release 1 reads |
| §4.5 | table A.4: staging (the order, the free-space formula, the reads, the `.incoming-<v>` folder, the commit, the sweep, the removals) |
| §4.6 | table A.5: the grammars of `staged.txt` and `staged.json` |
| §4.7 | table A.6: the verdicts of the container and of staging, with their codes |
| §4.8 | the cases table A was checked against |
| §5 | the hand-off, the apply script, the start files, "Continue the update", the outcome codes and notices (protocol table B) |
| §5.1 | how to read table B: "frozen since", the system, version and token spellings, the common text rules G0 |
| §5.2 | table B.1: every file and folder name of the hand-off, the apply and the start files |
| §5.3 | table B.2: the grammars of `handoff.txt`, `journal.txt`, `unconfirmed.txt`, `launch-count.txt`, `last-result.txt`, `last-result.seen`, the `update.log` line frame, and the app's own `update.log` lines (the registered events, the token rules, the trim) |
| §5.4 | table B.3: the hand-off (order, the drive-app precondition, pre-check, the `finish-<n>` cap, the spawn per system, the environment, failed-spawn classes, the removal of a finished or dead `applying/`, the start acknowledgement, `budget`, "Continue the update", the kill-on-close residual) |
| §5.5 | table B.4 and B.5: the apply script (arguments, lock, wait, nothing to resume, move order, the start files' replacement, the new app's start, the CE-1 rule, cmd and bash rules) and the journal states |
| §5.6 | table B.6 and B.7: the start files (rule 1's exact text, the fall-through, the counter, rules 2 and 3, every path ending in one parsed block) and every line they print |
| §5.7 | table B.8: the confirmation (F-22) and the offers at a start (F-19) |
| §5.8 | table B.9: the `last-result.txt` codes and the `UPD-*` reference codes with their copy keys |
| §5.9 | table B.10: the "Copy details for support" fields |
| §5.10 | table B.11: the build-date file, the `drive-release.json` reader's types and every writer's rules, `kit-support.txt`'s form |
| §5.11 | the cases table B was checked against |
| §5.12 | table B's owner decisions and open values |
| §6 | drive content, AI engines, the first start after an update, "Go back" |
| §7 | the workspace guards, the last-writer stamp, the later-writer duties, the migration framework |
| §8 | the policy keys, `update.log`, the support details, the support end and age, `drive-release.json`, the audit events, the pins |
| §9 | the release side and its ritual, the fix line, the sell gate |
| §10 | the test record, the protocol model, the walk, real media, the spike verdicts and their one-box limit |
| §10.7 | the P4 contract vectors: their folder, the vector schema, `PROVENANCE.md`, the no-private-key rule |
| §10.8 | P6's goldens: the golden update files, the import's hostile cases, F-5's bytes, F-12's dates, F-14's list, the import events; who wrote them from what, their sha256 lines, where they run |
| §11 | open items, the calls decided in P1, residuals and non-goals |
| §12 | these legends |
| §12.5 | the model, surprise and method-review ids that §4, §5, §10.6 and §11.3 cite, each with what it found |

### 12.2 The owner-call and code legend

The ids below come from the wave's analysis and implementation plan, working papers kept outside the
repository. A new code comment names this document with the id ("app-updates.md §6", "app-updates
U1"), because the same spellings mean other things elsewhere (§12.4); the citations already on the
branch are resolved by §12.3, and the model, surprise and method-review ids of the protocol tables by
§12.5.

| Family | Meaning | Defined in |
|---|---|---|
| U1–U11 | the owner's calls on the update channel and policy | §1.3 |
| K1–K5 | the owner's calls on the signing keys | §1.3, §2 |
| M-D1–M-D4 | the owner's calls on workspace migrations | §1.3, §7 |
| G-1–G-45 | the plan's gates: decisions the owner took or the plan recommended | §1.4, §11.2 |
| W-1–W-84 | the plan's work items; each one's decided contract is in the section of its subject | the section that names it; the cited ones in §12.3 |
| F-1–F-27 | the frozen contracts | §1.6 |
| `T<phase>.<n>` | a task of the plan (T6.3 is task 3 of phase P6; `T<phase>.D` is its docs task; T1.8 wrote the protocol tables, T1.11 reviewed the spikes' method) | the section of its subject; the cited ones in §12.3 |
| `CE-<n>`, `CE-D<n>`, `CE-F<n>` | a counterexample the protocol model found (CE-D: found by the model's review, CE-F: in the engine model); each is closed by a rule in the cited section | §10.3; the cited ones in §12.3 and §12.5 |
| `S-P1-<n>`, `S-P7-<n>` | a surprise a spike of P1 or a task of P7 found (the wave's surprise register); its disposition is in the row that cites it | §12.5 |
| `S1-<n>`, `S8-<n>`, `S9-<n>`, `S10-<n>`, `C-<n>`, `P3-<n>` | findings of the method review T1.11: per spike, across the spikes (`C-`), and in its third pass over spikes 1b and 10b (`P3-`) | §10.6, §12.5 |
| `P2-<n>` | a finding of spike 10b's own second part (the runs at `LockBatchFilesWhenInUse` = 0; P2-5: the harness's Restart Manager query) | §12.5 |
| `CF-<n>` | a carried fact in the wave's ledger: a fact one phase hands to a later one | — |
| `R-<n>`, `V-<n>` (as "the T1.12 review R-5") | findings and value remarks of this record's independent review (T1.12) | the citing row |
| an id after a task id, such as `R1-2`, `R1 m-1`, `M-2`, `N-4`, `S-1`, `Q2` or `D-1` (as "T3.12's review R1 m-1", "T3.11's S-1") | a finding of that task's reviews (`R1`, `R2`: the first and second reviewer; `B` blocker, `M` major, `m` minor, `N` from a re-check), or a surprise (`S`), question (`Q`) or decision (`D`) of its report, in the wave's working papers; provenance, each closed or recorded by the row that cites it | the citing row |
| a letter in brackets after a gate or call id (`G-19 (b)`, `G-21 (b')`, `U1 (b)`, `G-5 (c)`) | the option chosen in the plan; the decision is as §1.3 and §1.4 word it | §1.3, §1.4 |
| "the orchestrator" | the session that ran the wave for the owner; its calls are marked as its own | §11.2 |
| v5, v6, v7 | successive texts of the cmd apply's final line measured in spike 10b (v7 is §5.5's) | §5.5 |
| `L1-<n>`, `L2-<n>` | findings of the two lens reviews of the protocol tables ("lens 1" and "lens 2" of T1.8); each is closed by the row that cites it | the citing row |
| spike `<n>` `DD<m>` | design delta m of spike n's verdict file | §10.6 |
| plan-rule change `<n>`; T1.8 stage `<n>` | one of the 22 plan rules the protocol tables changed (21: §5.5 "Nothing to resume"; 22: §5.6 "Every path ends in one parsed block"); a step of T1.8 (stage 3: the protocol model's run on the tables, §10.3) | the citing row |
| `GAP-<n>`, `A-<n>`, `B-<n>`, `UX-<n>`, `CC-<n>`, `CC5-<n>` | findings of the plan's own reviews: the end-to-end walk-through's gaps, the lenses A and B of plan review 3 ("lens A"), the UX review of plan review 5, the plan's consistency passes; provenance, each closed by the row that cites it | the citing row |
| `Δ-<n>` | a plan delta in the wave's ledger: a dated change of the plan, with its cause | — |
| `O<n>` | an item of the owner's track (O22: the restart timing on the owner's media, before the M1 cut, P11a) | §10.5 |
| C1–C17 | the plan's constraints (C9: no new dependency class, the update file read in process; C10: the ten-catalog rule for UI strings, which the start files' English-only lines are outside of; C12: the rules of the scripts) | the citing row |
| `PA-<n>` | historical: a plan-review finding id of the wave's implementation plan, a working paper outside the repository; it is provenance, never a contract | — |
| P0–P14 | the wave's phases: P0 decisions and baseline; P1 spikes and this record; P2 workspace and old-reader guards; P3 supportability, policy keys and the drive-release record; P4 trust core; P5 release side; P6 import, staging and the Updates tab; P7 hand-off, apply and start files; P8 drive content and engines; P9 the online check (after release 1); P10 the migration framework; P11a, P11b, P11c the walks and release 1; P12 the wave review; P13 follow-ups; P14 the close | this row |
| M0–M3 | the plan's content tiers: M1 what release 1 freezes for the oldest Kit, M2 drive content and engines, M3 the migration framework, M0 the launch conditions outside the updater; release 1 meets M1, M2 and M3 | §1.2 |

### 12.3 App-update ids already cited on the branch

Found at the record's first version (a search over `apps`, `docs`, `scripts` and
`launchers`, plus one search for gate ids). Each is listed with the section of this record that carries
it and the files that cite it.

| Id | Meaning | § | Cited in |
|---|---|---|---|
| CE-F1 | a marker written last let a quit after the move reinstall over the kept copy; the rule: the marker is written inside the new copy before any move | §6.6, §6.7 | `runtime-download.ts`, `engine-swap.test.ts`, `architecture.md` |
| CE-F10 | an interrupted engine swap on a drive that cannot be written; "start the complete copy where it lies" is not built in release 1 (a residual) | §6.7, §11.3 | `runtime-download.ts`, `architecture.md` |
| F-14 | the update channels callable while locked and after a failed start | §3.5 | `registerStartFailureIpc.ts`, `data-contracts.md` |
| F-24 | the AI engine contract | §6.7, §6.11 | `data-contracts.md` |
| G-28 | code signing of the AI engines, decided ((a) refined, 2026-11-27) | §6.8, §9.7 | `assets.ts`, `assets.test.ts`, `script-execution.test.ts`, `binary-verifier.test.ts`, `data-contracts.md`, `security-model.md`, `runtime-sources.yaml`, `.github/workflows/voice-engines.yml` |
| PA-225 | historical (the review that made #986 a work item) | — | `architecture.md` |
| T6.3 | P6 registers F-14's channels on the start-failure context | §3.5 | `registerStartFailureIpc.ts`, `data-contracts.md` |
| T8.5a | P8's engine download or file install into a folder of its own, reusing `stageEngineInstall` | §6.5, §6.6 | `runtime-download.ts` |
| T8.5c | the two reviews of release 1's own engine swap as built, and its rows owed on real media | §6.7, §10.5 | `architecture.md` |
| W-4 | the import entry points | §3.4 | `WorkspaceGate.tsx` |
| W-5 | staging, which reuses the rename retry of `fs-retry.ts` | §4 | `fs-retry.ts` |
| W-14 | `updates/update.log` | §8.2 | `backend-start.ts`, `data-contracts.md` |
| W-30 | the new version's AI engine in a folder of its own | §6.5, §6.6 | `runtime-download.ts`, `architecture.md`, `data-contracts.md` |
| W-66 | a newer working copy is kept (#985) | §7.1, §7.2 | `db.ts`, `workspace-vault.ts`, `workspace-vault-format-guard.test.ts`, `db-probe.test.ts`, `security-model.md`, `build-log.md` |
| W-67 | release 1's own engine install swaps, never deletes first (#986) | §6.7 | `runtime-download.ts`, `engine-swap.test.ts`, `architecture.md`, `build-log.md` |
| W-82 | a start that fails still serves the update path (#1015, #1024) | §3.5, §7.3 | `registerStartFailureIpc.ts`, `backend-start-failure.test.ts`, `data-contracts.md` |

No U-, K- or M-D- id of this family is cited on the branch yet.

### 12.4 Same spellings, other families

These are **not** app-update ids:
- `F-01`–`F-41`: the full audit of 2026-07-16 (its table in [`architecture.md`](architecture.md)); that audit writes `F-01`–`F-09` padded and `F-10` up unpadded, the same spellings as this record's F-10–F-27, so read an `F-n` by its document;
- `F-1`–`F-8` beside `FA-1`–`FA-4`: the translation audit; "review V F-n" and "review R F-n": security
  review findings in the vault and shutdown code;
- `U1`–`U7`: the skills audit of 2026-07-03 and its phases;
- `W-6`: a sub-point of follow-ups wave 5 (small talk in a documents chat);
- `M-D1` in [`build-log.md`](build-log.md): a finding of the 2026-06-13 audit;
- `PA-4`: a finding of the #808 audit;
- `G-5`, `G-13`, `G-15`, `G-17` near follow-ups waves (for example `skills/registry.ts`,
  `reviewSession.ts`, the engine-swap record): gates of those waves.

### 12.5 Model, surprise and method-review ids in this record

The protocol tables (§4, §5), the spike verdicts (§10.6) and the residuals (§11.3) cite these ids as
provenance. Each is closed by the row that cites it; this table says what each one found.

| Id | What it found | Closed in |
|---|---|---|
| CE-1 | the protocol model: on the normal path no app started (the start file the apply started met `applying/`, resumed, lost the lock and exited) | §5.5, the CE-1 rule |
| CE-D1 | start-file starts during the new version's slow first start armed a fallback that rolled back a version which had confirmed meanwhile | §5.5, J1 (T-aborted) |
| CE-D4 | a reverse apply killed after its swap and resumed moved the newer version back in: two apps at the root | §5.5, after table B.5 |
| CE-D5 | a resumed forward apply of a version that had already confirmed wrote `unconfirmed.txt` again | §5.5, J2 |
| CE-D6 | an old app that hangs in its quit keeps the single-instance lock and swallows the start the apply makes | §5.4, "End of the app"; §5.5, `timeout` |
| CE-D7 | removing `applying/` during a resume, or ending an apply without undoing its moves, left a half-done swap at rest that no rule repairs | §5.4, "After a failed spawn"; §5.5, T-io-error |
| CE-D9 | moving the new version in before the old one out left two apps at the root mid-swap | §5.5, "Move order" |
| CE-D10 | a new version that removed its own half-done `applying/` on a two-system drive left mixed versions at rest | §5.5, after table B.5 |
| CE-F5 | the engine model: release 1's counter fell back from a version that another system had already confirmed | §5.6, the counter (i) |
| S-P1-11 | a detached spawn from Node never breaks away from a kill-on-close job (spike 10) | §5.4, §11.3 |
| S-P1-13 | a never-seen build's first start under Norton took 46 s to the app's process (spike 1; spike 1b: up to 78 s to the window) | §5.11 |
| S-P1-14 | on a stick a rename to an `.exe` name costs about 240 ms with Norton on | §4.5, §4.8 |
| S-P7-1 | with the static AppImage runtime the `.desktop` entry no longer passes `--no-sandbox`, so `AppRun`'s `unshare -Ur true` probe alone decides whether the app starts sandboxed (T7.12; no regression: the old entry always turned the sandbox off) | §3.6 (measured on stock desktops by P11a's spike 4b) |
| S1-1 | no hand-off was timed under an active Defender | §5.4 (the Defender PC, §10.5) |
| S1-2 | the in-flight probe was never sampled during a start | §5.6 (spike 1b) |
| S1-3 | the stub's order (unpack folder gone before the rename) rests on electron-builder's `portable.nsi`, not on the poll | §10.6 (spike 1b, 18 of 18) |
| S1-4, S10-5 | every timed exe's hash was already known to Norton | §10.6 |
| S1-5 | one start form was timed | §10.6 |
| S1-8 | a slow PC or a hard-disk `%TEMP%`; build B's leftover unpack folder after a killed start | §10.6 (#1043's fix) |
| S8-1 | the profile pins check names, not the runtime path | §8.7, §10.6 |
| S8-2 | nothing re-measures the single-instance lock across Electron majors | §10.6 |
| S8-3 | the shared-unpack-folder text described build A, not release 1's build B | §10.6 |
| S8-6 | spike 8's close times are coarse; spike 1's are the ones cited | §5.4, `budget` |
| S9-1 | spike 9's proposed caps contradicted F-1 and were never exercised | §4.3 |
| S9-2 | member names could meet the staging folder's own files | §4.2, §4.4 (`files/`) |
| S9-3 | the free-space formula rested on one driver and a flat per-file term | §4.5 |
| S9-4 | the 1 MiB read is an implementation constant, not a format value | §4.5 |
| S9-5 | one file size (450 MB) was measured | §10.6 |
| S9-6 | a zero-filled partial download of the full length needed its own verdict | §4.7 |
| S9-8 | known hashes and stand-in archives in the staged file | §10.6 |
| S9-9 | the re-hash was measured warm only | §10.6 |
| S10-1 | the proposed working folder was the exe's folder, not the drive root the app resolved | §5.4, `cwd` and the precondition |
| S10-2 | batch-file locking (`LockBatchFilesWhenInUse` = 1) was unmeasured | §5.4, §5.5 (spike 10b) |
| S10-3 | rule 1 was tested under the de-DE system locale only | §5.6 (the Japanese-locale VM, §10.5) |
| S10-6 | the deep-root rows ran with `LongPathsEnabled=1` only | §10.6 (the Defender PC) |
| S10-7 | more root characters, other start forms, UNC roots | §10.6 |
| C-3 | Windows 11 on ARM was covered by no leg | §5.4, §10.4 |
| C-4 | every spike ran on one box | §10.6 |
| C-6 | the 10 s acknowledgement had no measured number | §5.4 |
| C-7 | the worst case of a never-seen first start is O22's to state | §5.11 |
| C-12 | the member-count cap needed a reason from what a later file carries | §4.3 |
| P2-5 | spike 10b: a Restart Manager query about a running apply script breaks it | §5.5, the cmd rules |
| P3-1 | the in-flight probe's time before the stub's process exists was measured under Norton only | §5.6 (the Defender PC's row) |
| P3-2 | the value-1 spawn that ran no line is likely the harness's query, not reproduced at value 1 | §5.4 |
| P3-3 | a read-only root exe silences the counter | §9.5, §11.3 |
| P3-4 | the probe can read "free" while a holder still refuses the move | §5.5, the first move's retry |
| P3-5 | an `applying/` holding only `apply.cmd` is outside release 1's removal rule | §5.5, "Nothing to resume" |
| P3-6 | rule 1's prefix ends a calling batch file and a `cmd /k` console | §11.3 |
| P3-7 | release 1's start file read on after a `pause` or after its last `start` | §5.6, "Every path ends in one parsed block" |
| P3-8 | both addenda ran on one cmd build | §5.12; the walk hosts (§10.6) |
