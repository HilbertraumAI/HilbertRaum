# Packaging — portable build, sidecars & model weights

This documents **how the app is packaged into a portable build**, **where the runtime binaries and
model weights live on the drive**, and that those artifacts are **not** in the git repository.
The pieces: the runtime-side drive layout; the `electron-builder` portable build +
the `prepare-drive`/`verify-models` scripts; the scripted **asset loader**
(`fetch-models` / `fetch-runtime`) that downloads + verifies the weights and sidecar; and the
**plug-and-play launcher, code signing/notarization, and the `build-commercial-drive`
master pipeline** that produces a finished, sellable drive (see the last section).

## Hard rules (recap)
- **Never commit** model weights, sidecar binaries, user data, embeddings, logs, or generated files
  (CLAUDE.md / spec §0). `.gitignore` already excludes `models/`, `*.gguf`, and `runtime/`.
- The app stays **fully usable offline**. Sidecars bind **`127.0.0.1` only** (loopback); nothing the
  app spawns listens on a routable interface.

## Drive layout (spec §6 — canonical detail in [`drive-layout.md`](drive-layout.md))
```
<drive root>/
  runtime/
    llama.cpp/
      win/    llama-server.exe  (+ DLLs — Vulkan full build, incl. all CPU backends)
              .hilbertraum-runtime.json            (install marker: version/backend/os/arch + every file's SHA-256)
        cpu/  llama-server.exe  (+ DLLs — pure-CPU safety net) + .hilbertraum-runtime.json
      mac/    llama-server      (Metal build) + .hilbertraum-runtime.json
      linux/  llama-server      (Vulkan full build) + .hilbertraum-runtime.json
        cpu/  llama-server      (pure-CPU safety net) + .hilbertraum-runtime.json
      win@<pin>/ …      (after an app update only: a newer pin's own folder beside <os>/, app-update P8)
    whisper.cpp/
      {win,mac,linux}/  whisper-cli[.exe]  (audio transcriber) + .hilbertraum-runtime.json
  models/
    chat/        qwen3-4b-instruct-q4.gguf  …
    embeddings/  multilingual-e5-small-q8.gguf
    reranker/    transcriber/               (optional reranker GGUF; whisper GGML .bin)
    vision/      qwen2.5-vl-3b-…q4.gguf + mmproj-…f16.gguf   (optional; the LM GGUF + its mmproj projector — TWO files)
  ocr/           {deu,eng,osd}.traineddata.gz   (OCR language + page-orientation files, sha256-verified)
  model-manifests/   (committed YAML — the only model metadata in git)
  workspace/   config/   logs/
```

- **Sidecar binaries** — prebuilt `llama.cpp` `llama-server` executables, one folder per OS. The OS
  sub-dir (`win`/`mac`/`linux`) and the executable name (`llama-server.exe` on Windows, `llama-server`
  elsewhere) are resolved by `resolveLlamaServerPath(rootPath, platform)` in
  `services/runtime/sidecar.ts`. A `HILBERTRAUM_LLAMA_BIN` env var overrides the path for dev.
  - **In-app engine install (`services/runtime-download.ts`).** The same prebuilt binaries the DIY
    `fetch-runtime` scripts provision at build time can also be fetched **from inside the app** (the
    "Install the AI engine" banner on the AI Model screen) when a drive has model weights but no
    engine — otherwise a started model silently falls back to the demo runtime. The installer is
    **engine-family-generic**: `SIDECAR_FAMILY_SPECS` (`services/assets.ts` — the ONE registry the
    installer and the commercial-drive gate share) lists `llama_cpp` (the `llama-server` chat
    engine), `whisper_cpp` (the `whisper-cli` voice/transcription engine) and the OPTIONAL
    `kiwix_tools` (the knowledge-pack tools, #339 — never part of the default install), and a single
    default install fetches every missing REQUIRED family for the host. **The banner is scoped per concern (ModelsScreen):** it reads
    `EngineStatus.missingFamilies` and shows the strong *"Install the AI engine — models run in demo
    mode"* **warning only when `llama_cpp` (the chat engine) is missing**; when the chat engine is
    present and only `whisper_cpp` is absent it shows a quiet **info** note (*"Add voice dictation
    (optional)"*) instead — chat already answers for real, so the demo-mode alarm would be false. **To
    add a future engine family:** add its `<family>:` block
    to `model-manifests/runtime-sources.yaml` (with a real host build + SHA-256) and one entry to
    `SIDECAR_FAMILY_SPECS` (`{ family, binaryBase, … }`); status, install, flatten and marker then
    cover it. The renderer does **not** generalize: the two engine banners and the knowledge-pack
    tools row are hard-coded per family in `ModelsScreen.tsx`, so a new family also needs its own
    copy and affordance. **The OCR language files are not an engine family** — plain hash-verified
    files, no archive, no marker — and have their own narrow in-app installer
    (`services/ocr-install.ts`, #410; drive-layout.md "OCR language files"). A family with **no build for this computer** (e.g.
    whisper.cpp on an Intel Mac or Linux arm64: the yaml lists upstream's Windows x64 build and, since
    app-update T5.14, the project's macOS arm64 and Linux x64 builds) is
    simply skipped by the in-app installer. **Extraction is bounded** (F-33, full-audit 2026-07-16):
    `extractWithTar` runs under a 5-min deadline + SIGTERM→SIGKILL escalation and threads the job's
    abort signal, so a wedged tar can't pin the job in `extracting` forever, and a cancelled-but-still
    settling `run()` counts as busy. That NARROWS the second-install-into-the-same-dir window to the
    ≤2 s SIGKILL grace (the extractor rejects after signalling the child, not after its exit; a tar
    wedged in uninterruptible I/O can outlive even that) — an accepted residual: rejecting only after
    the child's exit would reintroduce the unbounded wait this fix removes. Since #986 such a late
    tar writes into the staging folder `<os>.new/`, never the install folder.
    **`tar` runs from inside the target and gets `-xmf ./<archive>`, with no `-C`** (#856), on every
    host. Windows' tar (bsdtar) converts the paths on its command line through the ANSI code page,
    so under a Cyrillic or Japanese folder on a Western Windows an absolute archive path failed with
    "Error opening archive" and a `-C` with "could not chdir"; the child's working directory
    reaches tar intact. The installer downloads the archive into the target, so its name is all tar
    needs: ASCII when it comes from the URL (`ARCHIVE_NAME_RULE`), while the fallback name built
    from the yaml's `version` is not checked. The `./` keeps a name starting with `-` from meaning
    stdin and one holding a `:` from meaning GNU tar's `host:file`. `extractWithTar` refuses an
    archive kept anywhere else, since its path would have to go on the command line again.
    **The `-m` leaves the member times alone** (#1100; bsdtar and GNU tar read it alike). On an exFAT
    folder (a Kit's drive) Windows' tar unpacked every file whole but could not set the times exFAT
    rejects (a zip member with no extra field, as in the whisper release zip; a stored NTFS time of
    0, as llama.cpp's `ggml-vulkan.dll` has), printed "Can't restore time" and exited 1, so the
    install failed with "could not be unpacked". The files now carry the time they were unpacked,
    which nothing checks against the archive (the marker records each file's sha256). NTFS restores
    those times, so CI cannot show the failure: the `HILBERTRAUM_EXFAT_DIR` row in
    `engine-download.test.ts` runs the OS's tar into a folder on a real exFAT drive.
    **The in-use guard is per family** (F-32): a `llama_cpp` (re-)install replaces the dir EVERY
    llama-server sidecar runs from (chat + embedder + reranker + vision + translation), so it is
    refused while any of them has a live child; a `whisper_cpp` install is refused mid-transcription/
    dictation. Installs touching only the OTHER family still proceed.
    **Staged swap (#986).** The install never deletes first: each archive is moved into
    `<extract_to>.new/`, extracted and checked there and marked last, then swapped in by rename
    (`<extract_to>` → `.old`, `.new` → `<extract_to>`, the `cpu/` net carried over, `.old` deleted after
    the job); a failure leaves the installed copy as it was. Before anything is touched the job checks
    the drive's free space against the archives' unpacked size, read from the archives themselves
    (`main.engine.notEnoughSpace`). The next start finishes or rolls back an interrupted swap. Design:
    `architecture.md` "In-app engine updates" §6; layout: `drive-layout.md`.
    **After an app update (app-update P8, PR-8b)** a newer pin goes into a pin folder of its own,
    `runtime/<family>/<os>@<pin>/`, by download or from files the user fetched elsewhere, and `<os>/`
    stays for release 1; the app then refreshes the drive's `model-manifests/runtime-sources.yaml` and
    `DRIVE-NOTICES.md` from its bundle. No script writes a pin folder, and the sell gate refuses one
    (`drive-layout.md` "Pin folders"; [`app-updates.md`](app-updates.md) §6.5 to §6.7).
- **Model weights** — GGUF files under `models/`, resolved from each manifest's declared paths
  (`local_path` plus, since #310, any `files:` entries — every one relative to the drive root) via
  `weightPath(rootPath, manifest)` / `manifestFiles(rootPath, manifest)`. They are **git-ignored**;
  a real drive is built by the prepare-drive scripts (and verified against each file's manifest
  `sha256`). The bundled Qwen3 + E5 manifests now carry **real pinned hashes**; a model you add
  yourself starts as a `REPLACE_WITH_REAL_HASH` placeholder until you capture it with
  `verify-models --generate`.
- **A multi-file weight shares one `modelId` across its files (image understanding V1–V5;
  generalised by #310).** A `role: vision` manifest names the language GGUF (top-level
  `local_path`/`sha256`/`download`) **plus** an `mmproj` projector sub-block (its own
  `local_path`/`sha256`/`download`, resolved by `mmprojPath(...)`) — today's only committed
  multi-file case, always exactly two files. The schema is more general: a manifest's optional
  `files:` list (#310) declares any further required files of the same weight (e.g. a GGUF shard
  set's shards 2..N), each with its own path/hash/download. The download topology is **N
  already-atomic single-file `DownloadJob`s under one `modelId`** (DIST-1): each is `.part`-staged
  + verify-before-rename by the existing single-file machinery — no cross-file progress
  aggregation, no two-phase verify. **Install = EVERY declared file present + SHA-256-verified**
  (`computeInstallState`). Vision is **in the `--with-assets` default set** (since 2026-07-01 it is
  in `$DefaultModelIds`/`DEFAULT_MODEL_IDS`), but it is **never auto-recommended in-app** (rank 0);
  a hand-built drive pulls every file with `--only <vision-id>` or `--all-models`. See
  [`model-policy.md`](model-policy.md) "The vision role + mmproj projector" and "Manifest fields
  (required)" for the `files:` shape.

## How the app uses them at runtime
- The **runtime factory** (`createSelectingRuntimeFactory`) and the **embedder factory**
  (`createSelectedEmbedder`) each return the **real** backend (`LlamaRuntime` / `E5Embedder`) only when
  **both** the `llama-server` binary **and** the relevant GGUF weights exist; otherwise they fall back
  to the mock. So with an empty `runtime/` + `models/` (the repo's default, and CI), the app launches
  and every test passes on the mocks — the real backends are a drop-in the moment the files appear.
- Both real backends spawn `llama-server` on a random **loopback** port and talk to it over HTTP
  (`/v1/chat/completions` streaming for chat, `/v1/embeddings` for the embedder). The processes are
  killed on `stop()` and on `will-quit` (no orphaned `llama-server`).

## Acquiring the binaries / weights — scripted or manual
The live path needs artifacts **not in the repo**:
- a `llama.cpp` `llama-server` build for your OS (under `runtime/llama.cpp/<os>/`), and
- the GGUF weights named by the manifests (under `models/...`).

**The `fetch-*` scripts automate this** (below) — `prepare-drive --with-assets`
downloads + SHA-256-verifies the artifacts in one command. By default it fetches a small but
complete **default set** (~10.4 GB) — the default **chat** model (Ministral 3 8B), the **embeddings**
model, the **reranker**, the **Whisper** transcriber model, and the **Qwen2.5-VL** vision model —
plus **both sidecar runtimes** (`llama.cpp`
+ `whisper.cpp`) and the **OCR files** (`deu`/`eng` traineddata + the `osd` page-orientation data, ~8 MB, OS-independent),
so chat, document Q&A, retrieval quality, audio, image understanding, and scanned-PDF/photo OCR
work out of the box. The user
grabs any other models (larger chat models) from the app's AI Model screen on demand; add
`-AllModels`/`--all-models` to provision every model up front (the runtimes + OCR files are fetched either way).
The
whisper.cpp runtime is listed for **Windows x64** (upstream's build) and for **macOS arm64 and Linux
x64** (built by HilbertRaum from the same pinned source, app-update T5.14; `model-policy.md`), so
`--with-assets` fetches it on those computers, and any failure of that step (a download, a hash, a
refused entry) fails the run. On any other computer (an Intel Mac, Linux arm64) the run stops earlier,
at the llama.cpp step ("fetch-runtime (llama.cpp) failed."), because the pin lists no llama.cpp build
for those computers either. The whisper step's note ("lists no whisper.cpp build for this computer")
is reached only on a computer the yaml lists a llama.cpp build for and no whisper.cpp build, and there
is none today; the OCR files are plain verified downloads and are fetched on every OS. You can still drop everything in by hand. Then start a
chat model on the AI Model screen to get real on-device inference and real tokens/sec.

## Portable build (electron-builder)

The app is packaged with **electron-builder** (`apps/desktop/electron-builder.yml`). The primary
target is a **portable Windows `.exe`** that launches from an external drive; macOS (`dir`) and
Linux (`AppImage`) targets are defined for architecture parity (spec rule: keep all three
supported), even though only Windows is produced on the current dev machine.

```bash
npm run package        # electron-vite build + electron-builder (current OS targets)
npm run package:win    # build + a Windows portable .exe specifically
```

**A local package build is not offline, even with every cache present** (measured 2026-11-26,
app-update T4.3). electron-builder's bundled `@electron/get` (3.1.0) fetches Electron's
`SHASUMS256.txt` from the network on every build to check its cached Electron zip; it never takes the
checksums from its cache. For a build that must not touch the network (no network on the box, or a
check that nothing is fetched): after `npm run build`, write a scratch electron-builder config outside
the repo, never committed, that is the app's `electron-builder.yml` as it is plus
`electronDownload.checksums`, mapping the cached zip's name (`electron-v<version>-<platform>-<arch>.zip`)
to its sha256 from the lockfile-pinned `node_modules/electron/checksums.json` (the cached zip must
match it). Then, from `apps/desktop`, `npx electron-builder --win dir --config <that file>` (or the
target needed), with the proxy settings pointed at a dead local port as the guard that nothing is
fetched. The `app.asar` is packed exactly as `npm run package` packs it.

Key config points:
- **`executableName: HilbertRaum`** is pinned at the top level (PR #30). electron-builder derives
  the per-platform executable / AppImage name from the **npm package name**, which in this monorepo
  is the scoped `@hilbertraum/desktop` → `@hilbertraumdesktop`; the `@` is an unsafe path char that
  electron-builder rejects, so the build fails (first seen on the Linux AppImage target, then mac/win
  once the desktop package was renamed to the scoped name). The explicit `executableName` gives every
  platform a path-safe binary name. **Keep it in sync with `productName`** (both are `HilbertRaum`);
  `tests/integration/packaging.test.ts` asserts they match and that the name carries no `@`.
- **Each start of the Windows portable exe unpacks into a folder of its own** (`portable.unpackDirName:
  true`; #1043). The exe is an NSIS stub that unpacks the app and starts it. Unset, every start of
  one build unpacked into the same `%TEMP%\<per-build id>`, and a second start of a running build
  emptied that folder under the first app. electron-builder documents `false` for a per-start
  folder, but 26.18.0 still defines the per-build id for it
  (`app-builder-lib/out/targets/nsis/NsisTarget.js`: `typeof unpackDirName === "string" ||
  !unpackDirName`); only a non-string truthy value leaves `UNPACK_DIR_NAME` undefined, so
  `templates/nsis/portable.nsi` unpacks into the per-start `$PLUGINSDIR\app` (`%TEMP%\ns*.tmp\app`).
  `packaging.test.ts` pins the boolean `true` and re-reads both installed files, so an
  electron-builder bump that changes this mapping goes red. The cost: a stub that is killed leaves
  its `%TEMP%\ns*.tmp` behind, about 1.1 GB once its app has started, and a sign-out, a shut-down or a restart
  of Windows with the app open leaves about 0.5 GB of it each time (measured 2026-12-26;
  `known-limitations.md` "Security & privacy").
- **The Linux AppImage uses electron-builder's static runtime** (`toolsets.appimage: "1.0.3"` in
  `electron-builder.yml`, app-update T7.12, G-6 (a); [`app-updates.md`](app-updates.md) §3.6, F-21).
  Up to v0.1.66 it used the legacy FUSE 2 toolset (no `toolsets` key). Read off the v0.1.62 artifact on
  2026-10-01: its runtime `dlopen`s `libfuse.so.2`, which Ubuntu 22.04 and later do not install by
  default; its `.desktop` entry is `Exec=AppRun --no-sandbox %U`, the legacy toolset's default when
  `linux.executableArgs` is unset; and the generated `AppRun` runs `unshare -Ur true` and adds
  `--no-sandbox` when that fails. **Spike 4a** (app-update T1.6, WSL2 Ubuntu 24.04 without libfuse2,
  a probe app built with the toolset): the runtime is type2-runtime `dd6cebe`, a static-pie ELF of
  944,632 bytes with no `NEEDED` library, and the squashfs is zstd (the legacy image's is gzip); it
  started 3 of 3, normally and under `APPIMAGE_EXTRACT_AND_RUN=1`, where the legacy runtime failed 3
  of 3. It still needs a `fusermount3` (or `fusermount`) program, package `fuse3`, and `/dev/fuse`:
  with no such program on `PATH` it exits 127 ("Error: $FUSERMOUNT_PROG not set") and only
  extract-and-run starts it (measured); a missing `/dev/fuse` was not run, so its message and exit code
  are unknown, and extract-and-run is the way there too. Extract-and-run keeps its folder
  (`$TMPDIR/appimage_extracted_<hash of the image>`, measured with `TMPDIR` set) and reuses it at the
  next start; no AppImage starts from a `noexec` mount (exit 126). **What electron-builder 26.18.0
  makes of the key** (T7.12, read from the installed sources, offline): the toolset is fetched only
  while an AppImage is built, from an archive whose sha256 the installed package pins; the build goes
  through the static path and passes `-comp zstd` to `mksquashfs` (no `compression` key is set); the
  `.desktop` entry is `Exec=AppRun %U`; `AppRun` is byte for byte the legacy one, probe included. So
  `AppRun`'s probe alone now decides `--no-sandbox` (app-update S-P7-1). `linux.executableArgs` and
  `appImage.executableArgs` must stay unset: either replaces that default entry. `packaging.test.ts`
  pins the key and reads the entry and the probe from the installed electron-builder; no test holds the
  compression. The built AppImage is read by hand from the `linux-appimage` artifact of a release
  workflow run (the workflow checks none of it): on the run `47584316358` at `b47ad36c` every value was
  as expected and the file started in WSL both ways ("The `workflow_dispatch` pre-flight" below). Its
  extract-and-run folder is kept and reused, and the runtime does not check who owns one that already
  exists (measured on that file: [`app-updates.md`](app-updates.md) §11.3). User-facing
  side: `troubleshooting.md` "Linux: the AppImage does not start" and `known-limitations.md` "Security
  & privacy".
- **The Linux floor is the AI engine's, not the AppImage's (#530).** Electron runs on Ubuntu
  18.04+, but the pinned llama.cpp Linux builds need glibc 2.34, GCC 12's libstdc++
  and OpenSSL 3, which means Ubuntu 22.04, Debian 12 or Fedora 36 and newer. They also take
  `libgomp.so.1` from the host; desktop images include it, and it is not bundled (owner decision
  2026-10-01). The whisper.cpp Linux build (the project's own since app-update T5.14) keeps that
  floor and needs less: glibc 2.34 alone (measured: its highest symbol version is 2.34), with
  `libstdc++` and `libgcc` linked in and OpenMP off, but an x64 processor with AVX2. The Windows engine builds likewise take the Visual C++ 2015–2022 runtime from the
  host. The app classifies a refused engine and names the cause (`architecture.md` "Engine load
  failures"), and the user-facing minimum is stated in README, `user-guide.md` §1,
  `troubleshooting.md` and `launchers/READ ME FIRST.txt`.
  - **Sidecar environment.** The app sets no `LD_LIBRARY_PATH` of its own, so every sidecar
    inherits the parent's environment. Under the AppImage that includes the `AppRun` export
    `LD_LIBRARY_PATH=$APPDIR/usr/lib` (measured on the v0.1.62 AppImage for the #530
    bundling study).
- **The renderer CSP `<meta>` tags are generated at build time** (BE-2, ocr-audit 2026-07-18):
  the `hilbertraum:csp-meta` transform in `electron.vite.config.ts` rewrites the
  `Content-Security-Policy` meta in `index.html`/`ocr.html` from the single source of truth
  `window-security.ts` `buildMetaCsp(isDev, page)`. The checked-in HTML carries the **dev** policy
  (Vite HMR needs `ws://localhost:*`/`http://localhost:*` in `connect-src`); `electron-vite build`
  bakes the **strict prod** policy — same directives with the localhost entries stripped. The
  transform throws if a page has no CSP meta tag, and `tests/integration/csp-build-output.test.ts`
  asserts the built HTML matches `buildMetaCsp(false, …)` byte-for-byte (CI builds before it
  tests, so the guard runs on every PR). Measured on a packaged Windows build (2026-07-18): the
  `onHeadersReceived` response-header CSP **does attach and enforce on `file://` loads** in both
  windows, so the header is the load-bearing prod policy and the meta is the defence-in-depth
  second layer — see `docs/security-model.md` "Content-Security-Policy". Since #560 the pages load
  from `hilbertraum://app/` instead (next point), where the scheme's handler and the session hook
  each attach the header (measured 2026-10-03).
- **The app's pages are served from `hilbertraum://app/`, and the packaged binary turns the
  `GrantFileProtocolExtraPrivileges` fuse off (#560).** `src/main/app-protocol.ts` serves the
  built `out/renderer` (inside `app.asar`) from an allowlist taken at startup, with a content-type
  table of its own: html, js/mjs, css, svg, woff2, woff and ttf.
  **A new asset type in the renderer build needs a row there**:
  `tests/integration/app-protocol-assets.test.ts` fails the gate when the build emits a file the
  handler would not serve, or when a page or stylesheet references one. The fuse is set in
  `electron-builder.yml` `electronFuses`, which electron-builder flips with `@electron/fuses` before
  signing; `tests/integration/packaging.test.ts` pins the block and checks that the installed
  electron-builder still maps the option (an unmapped name is ignored silently). Since #562 the block
  also sets four more fuses; see "Electron fuses" below.
- **Electron ≥ 37 (Node 22.x)** is required so the packaged main process has `node:sqlite`
  (`electron` is pinned `^43.8.3`). A downgraded/stripped runtime would lose it — do not downgrade.
  Because `electron` is pinned as a **range** and hoisted to the repo-root `node_modules`,
  electron-builder 26 cannot auto-detect it from `apps/desktop` — so `electron-builder.yml` pins
  **`electronVersion`** explicitly (keep it in sync with the `electron` devDependency when bumping).
- **Production `dependencies` ship inside `app.asar`** (`pdfjs-dist` / `mammoth` / `jszip` / `papaparse` /
  `yaml` / `@noble/hashes`), so the `require()`s in the parsers, manifest loader, the vault KDF, and the
  same-format DOCX writer resolve at runtime. **`jszip`** was already in the tree transitively under
  `mammoth`; it is now a **direct dependency** (D77) because `services/export/docx-rewrite.ts`
  imports it to rewrite `<w:t>` nodes (pure-JS, no native addon — the closure is unchanged). electron-builder
  26's collector follows **hoisted/nested** `node_modules` trees
  (e.g. mammoth's transitive deps) **by default** — the old `includeSubNodeModules: true` option was
  removed in eb 26 (it now errors as an unknown property) and is no longer needed. `npmRebuild: false`
  (no native addons).
  **These are externalized, so a missing one only fails at RUNTIME, not in the green gate — after
  packaging, smoke-test importing a PDF, a DOCX, and a CSV, AND creating/unlocking an encrypted
  workspace (exercises `@noble/hashes` argon2id), from the produced `.exe`.**
- **The mermaid chain is not in the tree at all** (since streamdown 2.6, #550). `streamdown` (the
  chat Markdown renderer) used to hard-depend on `mermaid` (~136 MB unpacked incl. cytoscape / the
  d3 suite / dagre-d3-es / roughjs) without ever importing it, and ~40 `files` negations kept that
  chain out of `app.asar` (DEP-3; ≈ 68 MB vs ≈ 204 MB without). 2.6 made mermaid an opt-in plugin
  (`@streamdown/mermaid`, not installed), so the chain and its negations are gone.
  `tests/integration/packaging.test.ts` fails if mermaid re-enters the production graph (adopting
  the plugin is a decision, not an accident), and checks every remaining negation **where
  electron-builder packs each package**: the collector re-hoists the production graph and matches
  the negations against that layout, so a package nested under a negated parent can land at
  `node_modules/<name>` and ship (#548; `tinyexec` did until #536). Negate a package by its own name.
  `tests/helpers/asar-layout.ts` replays the hoisting with electron-builder's own hoister; after a
  package build,
  `HILBERTRAUM_PACKED_ASAR=release/win-unpacked/resources/app.asar npm test -- tests/integration/packaging.test.ts`
  compares it with the real archive, and `release.yml`'s build-win does so on every build it packages (#769).
- **The dev-only screenshot-verify preview harness is excluded from `app.asar`** via a
  `!out/preview/**` negation (CODE-1, full-audit 2026-07-12b): `npm run preview:build`/`screenshot`
  emit it to `out/preview/` and `electron-vite build` clears only `out/main|preload|renderer`, so a
  local package run after a screenshot run would otherwise fold the harness (incl. staged demo
  chats) into the artifact; `tests/integration/packaging.test.ts` pins the negation.
- **The `asarUnpack` list is the tesseract.js worker's require-graph CLOSURE, derived by a
  test**: the OCR engine spawns its Node worker via `worker_threads`, which loads the worker
  script and everything it `require`s through real filesystem reads that cannot see inside the
  asar archive; the engine rewrites `app.asar` → `app.asar.unpacked` in the resolved workerPath,
  and every module on the worker's graph must be unpacked too.
  `tests/integration/asar-unpack-closure.test.ts` resolves the worker entry, walks its literal
  `require()` graph and asserts every resolved module path matches an `asarUnpack` glob — today
  `tesseract.js`, `tesseract.js-core`, `regenerator-runtime`, `is-url`, `bmp-js`,
  `wasm-feature-detect`, `node-fetch` and node-fetch's own deps `whatwg-url`, `tr46`,
  `webidl-conversions` — nested under node-fetch in the source tree but FLATTENED to top level
  inside the asar by electron-builder 26's collector, so the test checks every module at both
  destinations (the PR #269 review caught a source-path-only check passing while those three sat
  packed at top level), and at the one electron-builder's hoister actually gives it (#548). History (#232, PRs #268/#269;
  merged 2026-09-02): with only the two tesseract packages listed, the worker's **hoisted** deps stayed
  inside `app.asar` (measured 2026-07-19 on a real packaged Windows build) and the load failure
  **killed the whole app** while `ocrAvailable` still reported `true` — tesseract.js sets the
  browser-only `worker.onerror`, inert on a Node Worker, so the `'error'` event had no listener
  and Node rethrew it as `uncaughtException`. PR #268 **contained** it: the engine captures the
  raw worker through Node's `process.on('worker')` hook, bounds the start, passes tesseract's
  `errorHandler`, so a load failure rejects the recognition per document and latches the engine
  unavailable; a **packaged build runs an execution probe at startup** (one bounded worker start,
  released on success) and reports OCR unavailable until it passes — photos import without text
  and carry a per-document note, "Make searchable (OCR)" is not offered, the Documents screen
  shows a banner. PR #269 **closed** the gap with the test + globs above; **measured 2026-09-02 on
  a packaged Windows build** (`HilbertRaum-0.1.59-portable`, `win-unpacked`, scratch drive root
  with `deu`+`eng` language files): `OCR execution probe {ok: true, ms: 277}` — worker script,
  hoisted deps, WASM core and both language files load from `app.asar.unpacked`. The
  **interactive recognition smoke** (photo import + "Make searchable (OCR)" on a packaged build;
  BUILD_STATE §5 item 18(c)) is still to be recorded per platform before a kit for that platform
  is certified — the probe proves the load chain, the smoke proves recognition end to end. If the
  probe ever fails again the app degrades as above instead of crashing. Registered as follow-up
  2 in [`architecture.md`](architecture.md) "Dependency remediation — design record (wave DEP-1,
  PR #77)" §5. Dev-mode OCR was never affected (the raster → IPC → recognize pipeline was proven
  end to end on Electron 39); the other runtime-only-failure smokes above (parsers, encrypted
  workspace) still apply. Unpacked files sit outside the asar integrity check (#562, measured), so
  keep this list to the worker closure and nothing else.
- **The OCR rasterizer ships pdf.js's JS image decoders under their own names (#551,
  fix/ocr-pdfjs-in-page).** pdf.js 6 decodes CCITT fax, JBIG2 and JPEG 2000 images only through
  modules it loads at run time as `${wasmUrl}<file name>`. The rasterizer runs pdf.js in-page under
  the OCR page's CSP, which has no `'wasm-unsafe-eval'`, so it forces the **JS** build
  (`useWasm: false`) and the renderer build emits only pdfjs-dist's `*_nowasm_fallback.js` jbig2 and
  openjpeg modules (no `.wasm`) unhashed into `out/renderer/pdfjs-wasm/`, with `ocr.html` passing
  that directory as `wasmUrl`. Without them a black-and-white office scan rendered blank and OCR
  found no text. `tests/integration/ocr-decoder-assets.test.ts` pins both (and that no `.wasm` and
  no separate `pdf.worker-*.mjs` asset ship). Run the recognition smoke on a black-and-white
  (CCITT) scan as well: a JPEG scan decodes without these modules, so it cannot catch their loss.
- **A packaged build that Smart App Control will not start.** SAC refuses fresh unsigned
  `HilbertRaum.exe` builds (CodeIntegrity 3077/3118), though not every time: on 2026-10-03 it ran
  a fresh master build and refused the fuse-flipped #560 build. It runs the repo's
  `node_modules/electron/dist/electron.exe`. Up to #560 the packaged exe was that binary with a
  rewritten resource section: the same code sections and fuse wire (measured on 43.7.7, #551). So a
  copy of `win-unpacked` with that binary copied in as `HilbertRaum.exe` runs the packaged app's
  code against its `app.asar`, with `app.isPackaged` true. **The packaged exe's fuses differ from
  the stock binary's** (wire `000011001` since #564, `001011001` from #562 to #564; the stock
  binary `101100011`), so that copy
  runs the packaged app with Electron's default fuses. That is fine for everything except the
  fuses themselves: no asar integrity check, RunAsNode and `--inspect` still honoured. To
  reproduce the shipped fuses, first add electron-builder's integrity resource to the copy
  (app-builder-lib `addWinAsarIntegrity` with `computeData` over its `resources/`), then flip it
  with `@electron/fuses` and decode the wire (below). A copy with the integrity fuse on but no
  resource refuses to start. Smart App Control's verdict is per file: on 2026-10-03 it ran the
  fresh master and branch builds, and refused every new copy of the stock `electron.exe`,
  byte-identical ones included. A file it has once allowed keeps running, and so do hard links to
  it. Probe first. **Do not compare startup timings across binaries.** On the reference
  desktop any binary whose hash differs from the stock `electron.exe` (the real packaged exe, the
  flipped copy, even the stock binary with one byte appended) shows its first window about
  600–700 ms later than the stock binary, whatever the app code. A timing A/B must run both sides
  on equally modified binaries (`architecture.md` #560 record §7).
- **`model-manifests/` ship as `extraResources`** (beside `app.asar`). Since app-update P8 (PR-8a,
  [`app-updates.md`](app-updates.md) §6.2) the model list reads this bundled copy **first**
  (`resolveBundledManifestsDir`, below) and the drive's `model-manifests/` as an **overlay** for the ids
  the bundle lacks (`resolveManifestSources`: the folder `HILBERTRAUM_MANIFESTS_DIR` names, which the
  launchers set to the drive's copy, else the drive's own folder when the app is the drive's; read through
  `discoverModelManifests`); a drive file of a bundled id is shadowed, never an error (_Was:_ "finds them
  for the model list via `resolveManifestsDir(app.getAppPath())`, which walks up to
  `resources/model-manifests`; `HILBERTRAUM_MANIFESTS_DIR` … overrides that"). The bundle also carries
  `app-skills/` (the app reads its skills only from there), the drive files the post-update reconcile
  writes under `drive-content/`, "Go back"'s `apply/apply.cmd` and `apply/apply.sh`, and the owned-hash
  table `owned-hashes.txt` (§6.2 "The bundled files"). The AI-engine pins (install, repair, the update notice) and the OCR installer's
  second source list (per file, where the drive's list lacks it or pins another file, #841) read
  this bundled copy only, by `resolveBundledManifestsDir`: exactly `<process.resourcesPath>/model-manifests`,
  no walk-up and no override, and none when it is missing (#842). Engine entries added to a drive's
  `runtime-sources.yaml` therefore reach the scripts, never the app. Weights + sidecar binaries + the
  `ocr/` language files are **never** bundled — they live on the prepared drive.
- **`THIRD-PARTY-NOTICES.md` ships as an `extraResource` too** (beside `model-manifests`, LIC-2):
  the aggregated license texts + copyright notices for every npm package that lands in `app.asar`
  or the Vite-compiled bundles (Apache-2.0 NOTICE preservation for pdfjs-dist/tesseract.js, the
  SIL-OFL-1.1 notice for the KaTeX fonts, MIT/BSD/ISC attribution). The committed file is
  **generated** — after any dependency change, regenerate with
  `node scripts/generate-third-party-notices.mjs` and commit the result;
  `tests/integration/third-party-notices.test.ts` runs the generator's own builder
  (`scripts/lib/third-party-notices.mjs`, over the shipped set `scripts/lib/shipped-packages.mjs`
  computes from `package-lock.json` + the `files:` negations) and fails the gate while the committed
  file differs from a regeneration by a single byte (#769), as `drive-notices.test.ts` does for
  `DRIVE-NOTICES.md`. The two builders share their text helpers (`scripts/lib/notice-text.mjs`, #770). Electron's own `LICENSE.electron.txt` /
  `LICENSES.chromium.html` are placed beside the executable by electron-builder itself.
- **The project's own `LICENSE` ships as an `extraResource` too** (as `LICENSE.txt`, LIC-2
  full-audit 2026-07-12b): the root GPL-3.0-or-later text sits outside the `apps/desktop` build
  context, so without this entry the artifact would carry the GPL only as the `package.json` SPDX
  string. `third-party-notices.test.ts` pins the entry.
- The build output goes to `apps/desktop/release/` (git-ignored).

### Electron fuses (#560, #562, #564)
`electron-builder.yml` `electronFuses` sets six fuses, measured and explained in `architecture.md`
"Electron fuses — design record (#562)" (§8 for #564):

- `runAsNode: false`: `ELECTRON_RUN_AS_NODE` no longer turns the exe into a Node.js runtime.
- `enableNodeCliInspectArguments: false`: `--inspect`, `--inspect-brk` and SIGUSR1 open no
  debugger. Chromium's `--remote-debugging-port`, which the CDP harnesses use, is a different
  switch and still works.
- `enableNodeOptionsEnvironmentVariable: false` (#564): the exe reads neither `NODE_OPTIONS` nor
  `NODE_EXTRA_CA_CERTS`. TLS-scanning antivirus and corporate proxies used to get their root trusted
  through that variable; they also install it in the operating system's certificate store, and
  since #564 the in-app downloads trust that store's usable roots (`src/main/services/net/trust.ts`:
  self-signed CAs whose signature verifies with their own key, valid now, RSA ≥ 2048, P-256/P-384/
  P-521 or Ed25519; added once before the first download's
  first request, never at startup). A root that is only in
  `NODE_EXTRA_CA_CERTS` no longer counts in a packaged build. Until #564 the fuse stayed on (owner
  decision 2026-10-03), because with it off the downloads failed behind Norton (measured).
- `enableEmbeddedAsarIntegrityValidation: true` + `onlyLoadAppFromAsar: true`: a modified `app.asar`
  ends the app, and only `app.asar` is ever loaded. They need `asar: true` and the header hash that
  electron-builder writes on every build: the exe's integrity resource on Windows, `Info.plist` on
  macOS. **Never set `disableAsarIntegrity`**: the binary would refuse to start. Windows and macOS
  only; files in `app.asar.unpacked` are not checked.
- `grantFileProtocolExtraPrivileges: false` (#560): `file://` pages lose Electron's extra privileges
  (`fetch`/XHR of any local file, among others). The app's own pages moved to `hilbertraum://app/`
  for this; with the fuse off, the old `file://` layout's module scripts are refused by CORS from
  origin `null` (measured), so do not move a page back to `file://`. Since #563 no window loads
  `file://` at all: the evidence-pack print window prints from memory on `hilbertraum://print/<token>`.
- `resetAdHocDarwinSignature: true` re-signs a macOS arm64 binary ad hoc after the flip, before any
  Developer ID signature (not measured, no Mac).

`tests/integration/packaging.test.ts` pins the block, checks that the installed electron-builder
maps every option and still writes the integrity hash, and fails on `asar: false` or
`disableAsarIntegrity`.

**Re-check the built binary's fuse wire** after an Electron bump or a change to `electronFuses`.
Decode it with the library, not by hand. Expected for 45.8.3 (as for 43.8.6 through 43.10.1 since
#564): `000011001`. Before #564 it was `001011001` (43.7.7 through 43.8.6).
`release.yml`'s build-win decodes the Windows exe it packages against `verify-mac-build.sh`'s
`EXPECTED_WIRE` on every run (#769); by hand:

```bash
# from the repo root; prints index → state ('0' off, '1' on)
node -e "require('@electron/fuses').getCurrentFuseWire(process.argv[1]).then((w) => console.log(Object.keys(w).filter((k) => /^\d+$/.test(k)).map((k) => String.fromCharCode(w[k])).join('')))" apps/desktop/release/win-unpacked/HilbertRaum.exe
```

The nine positions on Electron 45.8.3 (unchanged since 43.7.7), as shipped: **0 RunAsNode (off, #562)**,
1 EnableCookieEncryption (off), **2 EnableNodeOptionsEnvironmentVariable (off, #564)**,
**3 EnableNodeCliInspectArguments (off, #562)**, **4 EnableEmbeddedAsarIntegrityValidation (on,
#562)**, **5 OnlyLoadAppFromAsar (on, #562)**, 6 LoadBrowserProcessSpecificV8Snapshot (off),
**7 GrantFileProtocolExtraPrivileges (off, #560)**, 8 (unnamed in `@electron/fuses` 1.8.0; the
binary carries `WasmTrapHandlersEnabled`) (on). A flipped binary has a new hash; under Smart App
Control see "A packaged build that Smart App Control will not start" above.

**Check a packaged build's fuses by behaviour too** (manual, Windows; the CDP harnesses do it):
`ELECTRON_RUN_AS_NODE=1 HilbertRaum.exe -e "console.log(1)"` must start the app instead of
printing, `--inspect=127.0.0.1:9229` must leave `http://127.0.0.1:9229/json/version` unanswered,
and a copy of the build with one byte changed inside `app.asar` must stop with "ASAR Integrity
Violation".

### Launching from a drive
Copy the portable `.exe` to the drive root next to the prepared layout, then launch it with
`HILBERTRAUM_DRIVE_ROOT` pointing at the drive root (the drive's launcher sets this; `resolvePaths` keys
off `config/drive.json`). The app then reads `models/`, `workspace/`, `config/`, etc. from the drive.

> ⚠️ **Producing the actual artifact is a MANUAL step (R2/R5).** electron-builder may download the
> platform Electron binary at build time (R2, dev-only network), and a real USB-drive launch with a
> live model needs the weights + sidecar binaries that are not in the repo (R5). With npm workspaces,
> production deps are hoisted to the root `node_modules`; if electron-builder can't collect them,
> build from `apps/desktop` or temporarily disable hoisting. None of this affects `npm test` /
> `typecheck` / `npm run build` (the green gate), which do not invoke electron-builder.

## Module format & renderer bundle — design record (ESM main + code-split)

The TypeScript source is ESM throughout (`module: ESNext`, `moduleResolution: Bundler`, `noEmit`);
only the electron-vite **output** format is a choice. As built:

- **Main process ships ESM** (`out/main/index.mjs`). `electron.vite.config.ts` sets
  `main.build.rollupOptions.output.format: 'es'`; `apps/desktop/package.json` `main` points at the
  `.mjs`. `__dirname` doesn't exist in an ESM module, so `src/main/index.ts` and
  `services/ocr/rasterizer.ts` reconstruct it via `dirname(fileURLToPath(import.meta.url))` (the same
  idiom the test suite already uses). `db.ts`'s `createRequire(process.execPath)` for `node:sqlite`
  is unaffected (createRequire is the ESM-native escape hatch).
- **Preload STAYS CommonJS** (`out/preload/index.js`, `ocr.js`). This is not an oversight: Electron
  only supports ESM preload scripts when `sandbox: false`, and both windows deliberately run
  `sandbox: true` (spec §0 / "Process model & security"). So `format: 'es'` is scoped to `main`
  only, and `"type": "module"` is **NOT** set on the package (which would force `.js` → ESM and break
  the CJS preload). A "pure ESM" app is therefore not reachable while sandboxed — main-ESM +
  preload-CJS is the end state. Main still references `../preload/index.js` (CJS) at runtime.
- **Tree-shaking** keys off the ESM *input* graph, which was already ESM — so the ESM-output flip
  buys none of it. `package.json` carries `"sideEffects": ["*.css"]` so Rollup may drop unused
  exports from our own modules while preserving the side-effectful CSS imports.
- **Renderer code-split (the actual bundle win).** `streamdown` + `katex` + `@streamdown/math`
  (~2 MB) were eager in the initial renderer chunk because `AssistantMarkdown` — used on the chat,
  translate, documents-preview, and images screens — statically imported them. `AssistantMarkdown`
  now lives in its own module (`src/renderer/chat/AssistantMarkdown.tsx`) behind a `React.lazy`
  wrapper (`AssistantMarkdownLazy.tsx`, re-exported as `AssistantMarkdown` from the chat barrel), so
  that weight loads as a **separate async chunk on first answer render**. Initial `index-*.js`:
  **3,196 kB → 1,194 kB (−63%)**. The async chunk is Vite-named `mermaid-*` after a streamdown
  internal module but contains only streamdown+katex — no real mermaid/cytoscape/d3 (no longer in
  the tree at all since streamdown 2.6, see above). The fallback renders the raw text in a `.md`
  container during the (local, offline, few-ms) load — no blank flash. Tests render markdown
  synchronously: `vitest.config.ts` aliases the two specifiers the app imports the wrapper by
  (`./AssistantMarkdownLazy` from the chat barrel and Transcript, `../chat/AssistantMarkdownLazy` from
  ReviewScreen; one regex, #815) → the real component, so render assertions don't have to await
  Suspense. `tests/unit/assistant-markdown-lazy.test.tsx` imports the wrapper by a longer path the
  alias doesn't match, so it alone drives the real lazy chunk, and it pins both sides.
- **Route-level code split (full-audit 2026-07-10 PF-6).** Six screens — Documents, Settings,
  Models, Images, Skills, Translate — are `React.lazy` in `App.tsx`, each a separate async chunk
  fetched on first navigation. Initial `index-*.js`: **1,255 kB → 998 kB (−20.5%)**; the split-out
  chunks are DocumentsScreen 124 kB, SettingsScreen 41 kB, ModelsScreen 31 kB, ImagesScreen 27 kB,
  SkillsScreen 24 kB, TranslateScreen 15 kB. Deliberately **eager**: the workspace gate + HomeScreen
  (the first frame) and ChatScreen — Chat is the primary surface (first-run lands there), and
  splitting it would pull the shared chat components out of the initial chunk, which this record
  keeps as an explicitly separate decision (same for the two i18n catalogs, the other big initial
  resident — unminifiable string tables). The suspense point is a quiet localized `.screen`
  fallback inside the existing per-screen ErrorBoundary (a failed chunk import lands on the
  boundary's localized retry fallback); `tests/renderer/LazyScreens.test.tsx` pins the
  fallback → content sequence. The −30% aspiration of the finding is therefore not reached
  screens-only; the remaining headroom is exactly those two exclusions.

## Build paths — design record (#646)

**One source file, one module, whatever the working directory is called.** Built from a working
directory spelled with a lower-case drive letter (`c:\work\HilbertRaum`, which some terminals hand
out, VS Code's among them), the main bundle carried 41 of its modules twice, and each copy had its
own module-level state.

**The facts the design rests on** (measured 2026-10-12 on `0ba4ab54`, Vite 6.4.3, electron-vite
3.1.0, Vitest 4.1.11, Windows 11):

- **Vite's resolver changes spelling mid-build on Windows.** A resolved file becomes its module id
  through `safeRealpathSync`. That is `fs.realpathSync`, which keeps the letter case it is given,
  until an `exec("net use")` it fires on first use calls back. After that it is
  `fs.realpathSync.native`, the file system's own spelling (`C:\…`). macOS and Linux use the native
  call from the start.
- **The configs handed Vite the cwd's spelling.** electron-vite (and Vite for the tools and preview
  configs) finds the config from `process.cwd()` and sets the config's `__dirname` from that path,
  so `resolve(__dirname, 'src/main/index.ts')` was `c:\…`.
- **What a build from `c:\…` produced.**
  - The entry and its direct imports resolved as `c:/…`; deeper imports resolved as `C:/…`.
  - Main: **302** modules transformed instead of **261**. The 41 duplicated files included
    `i18n`, `logging`, `binary-verifier`, `runtime/sidecar`, `ipc/inflight` and `runtime/factory`.
  - In every one of the 41, the `c:` copy had exactly one importer, `src/main/index.ts`, and
    everything else bound to the `C:` copy. So whatever `index.ts` initialised or registered
    directly, the rest of the app never saw, and vice versa.
  - Preload, renderer and the tools build came out byte-identical either way.
- **What that broke in such a build** (code reading, verified; only the language was observed in
  the running app):
  - **Language.** `initMainI18n` set the OS locale on a copy no message reads: with "system" on
    a German OS, every main-side message was English.
  - **Logging.** `initLogging` configured a copy nothing else logs through. The log never reached
    disk (`app.log.enc` untouched), and lock no longer cleared the in-memory buffer (the F14
    wipe).
  - **Binary verification.** `initBinaryVerification` enforced a copy no spawner checks, so a
    *packaged* lower-case build ran its sidecars **without** the pre-spawn SHA-256 checks.
  - **Quit reaper.** The last-resort reaper on quit (`killRegisteredSidecarChildren`) read an
    empty registry.
  - **Chat streaming flag.** `isChatStreaming` was always false, so a document task was not
    refused while a chat answer streamed.
  - Smaller effects:
    - The answer-speed observer, the engine-problems push and the moved-drive notice never fired.
    - Lock and quit could not cancel the post-unlock benchmark.
    - The "Verify checksum", "Check again" and engine-install re-arms of a latched model
      cleared the wrong latches.
    - The local API answered its busy race with 502 instead of 429.
- **Who was affected.** Local `npm run dev` / `build` / `package` from such a terminal. **Not the
  releases**: CI and `release.yml` build from `D:\a\…`, and the v0.1.62 Windows portable
  (SHA-256 as in its `SHA256SUMS.txt`) has a single i18n copy, as did a local package of
  2026-10-05.
- **Vitest has the same split, and the config cannot repair it.** The fork's runner keeps the CLI's
  spelling (`file:///c:/…/@vitest/runner`), while Vitest canonicalises the setup files and Vite
  canonicalises the `node_modules` ids it resolves (`C:/…`). A second runner instance loads, and
  every file fails with "Vitest failed to find the current suite". A canonical `root` and
  `resolve.preserveSymlinks` were both tried and both still failed.

**The design as built:**

1. **Canonical paths.** Every Vite config (`electron.vite.config.ts`, `vite.tools.config.ts`,
   `vite.preview.config.ts`) builds its paths from `canonicalCase(__dirname)`
   (`apps/desktop/path-casing.ts`), and so does each target's `root`, which otherwise defaults to
   the cwd as typed.
   - When the path differs from the file system's spelling **only in letter case**, it returns
     the file system's spelling; any other path is left as given.
   - Paths that differ in more than case (a junction, a `subst` drive, a mapped network drive) are
     not rewritten on purpose: for a mapped drive Vite's own canonical form is the drive letter,
     not the UNC path native realpath returns.
   - Every target built from `c:\…` is now byte-identical to the same target built from `C:\…`.
     Main, preload and renderer also match the canonical build from before the fix byte for
     byte, so CI and release output do not change.
2. **The guard.** `oneModulePerFile()` (`hilbertraum:one-module-per-file`) runs in all five Rollup
   builds: main, preload, renderer, tools and preview.
   - At `buildEnd` it maps every module id that names a file to the file's native realpath (plus
     its `?query`) and **fails the build** if two ids land on one file, listing both spellings.
   - So a split from any cause (the cwd, an import spelled in another case than its file, a link)
     can no longer ship silently.
   - With the canonical paths reverted, a lower-case build fails it naming all 41 files.
   - Cost: one native realpath per file id, about 120 ms for the ~800 ids of a full build on a
     Windows box with a virus scanner (about 1 % of the build).
3. **Vitest refuses instead of failing 491 files.** `vitest.config.ts` throws at load when either
   of these differs from the file system's spelling only in letter case:
   - the working directory;
   - the Vitest CLI path, checked only when `argv[1]` is Vitest's own `vitest.mjs`. Another
     launcher, such as an IDE extension's worker, says nothing about the runner's spelling.

   A lower-case CLI path breaks a run from a canonical cwd too (measured). The message names the
   real spelling and the way out (CONTRIBUTING "Faster test iteration").
4. **Tests.** `tests/unit/path-casing.test.ts` runs the guard on real Vite builds, with one file
   reached through a link and, on Windows, through a `c:` spelling. On Windows it also loads all
   three configs through their own loaders (electron-vite's and Vite's `loadConfigFromFile`)
   from the lower-cased app directory, and asserts that every path they hand Vite has the file
   system's spelling.
   - A real build is not the regression test: whether it splits depends on when Vite's
     `net use` probe answers, so it can pass without the fix.

**Real app, before and after** (dev build from `c:\work\HilbertRaum`, a German Windows,
`uiLanguage: system`, a scratch root with D:'s encrypted-drive config):

| | master | fix |
|---|---|---|
| Main modules | 302 | 261 |
| Locked-settings and wrong-password errors | English | German |
| `logs\app.log.enc` | never written | written (2,559 B) |
| `perf.log` | 5 marks (`index.ts`'s only) | 15 marks |

**Residual (not observed):** a build from a junction, `subst` or mapped-drive spelling that Vite
resolves into two forms is not repaired, only refused, by the guard.

## Preparing a drive — scripts

`scripts/` provisions and verifies a drive. The scripts are **self-contained** (a drive can be laid
out on a fresh machine with no Node/npm); their layout + config shapes mirror the unit-tested
`apps/desktop/src/main/services/drive.ts` (the canonical reference — keep them in sync).

| Script | Purpose |
|---|---|
| `prepare-drive.{ps1,sh}` | Create the directory tree, copy manifests + **the committed `app-skills/` product skills** (wholesale, like manifests — S9; `user-skills/` is left empty) + user docs + **the root license/attribution notices** (`LICENSE`, `THIRD-PARTY-NOTICES.md`, `DRIVE-NOTICES.md` — LIC-1), generate `config/{drive,policy}.json`. `-DryRun`/`--dry-run` prints the plan, and for each config file the real run would skip (it exists, and no `-Force`/`--force`) the real run's own line, `  skip config/<name> (exists; use -Force to overwrite)` (`--force` in the `.sh`) (app-update S-7, T8.9). `-Dev`/`--dev` → a plaintext developer drive. `-Kit`/`--kit` (only `build-commercial-drive` passes it) adds the Kit's reserved `"updates": {"allow_online_check": true}` to `policy.json` and leaves the release record to the builder. At its end it writes `config/drive-release.json` when node 22.18 or later is on `PATH` (app-update W-20; without node, one line and exit 0). A read-only root app is refused before anything is written, a dry run included (exit 1, W-33). **`-WithAssets`/`--with-assets`** then runs `fetch-models` + `fetch-runtime` (forwarding `-AcceptLicense`/`--accept-license`) for a launch-ready drive — by default fetching a small **default set** (~10.4 GB: chat model Ministral 3 8B + embeddings + reranker + Whisper transcriber + Qwen2.5-VL vision) **plus both sidecar runtimes** (`llama.cpp` + `whisper.cpp`, both listed for Windows x64, macOS arm64 and Linux x64; on any other computer the llama.cpp step fails the run); **`-AllModels`/`--all-models`** fetches every model instead (runtimes either way). |
| `fetch-models.{ps1,sh}` | Download + **resume** + **SHA-256-verify** each weight with a `download:` block to its `models/...` path. `-Only <id>`/`--only` for one model (exit 2 when no manifest has that id, or its manifest declares no `download:` block, #767); `-Bundled`/`--bundled` for the Kit's bundled set only (#766); `-AcceptLicense`/`--accept-license` for the license gate; `-DryRun`/`--dry-run`. Real-hash mismatch → delete partial + exit 1. Half a download pair (a top-level `download:` without one on `mmproj` or a `files:` member, or the other way round, which the app refuses) → `BLOCK` with the validator's message, nothing of that model fetched, exit 1 (#767). Idempotent (present + verified → skip). A manifest the checkout's app cannot use (a `role` it does not know, or a `min_app_version` above `apps/desktop/package.json`'s version, by the app's own rule) is skipped with `SKIP   <id>: needs a newer HilbertRaum (<why>)` and counted in the summary (`| for a newer HilbertRaum <n>`); `--only` naming a model only such a manifest carries exits 2 (app-update W-62 (b), [`app-updates.md`](app-updates.md) §6.11). |
| `fetch-runtime.{ps1,sh}` | Read `runtime-sources.yaml`, pick the host build (`-Os/-Arch/-Backend` overrides; **default = the first listed build: Vulkan on win/linux, Metal on mac**; `-Backend cpu` fetches the pure-CPU safety net into `runtime/llama.cpp/<os>/cpu/`), download + verify the archive, extract into the build's `extract_to` (`chmod +x` on mac/linux), and write a `.hilbertraum-runtime.json` install marker. Idempotent **via the marker** (version + backend must match — a missing/stale marker re-fetches, so a CPU-era drive actually upgrades). An engine **newer** than the drive's pin — one the app's in-app update installed while the drive's yaml stayed behind — is **kept**, whatever its backend, with a line naming both versions (#873; the app's `compareRuntimeVersions` order, so `3.10.0` is newer than `3.8.1`; a version that cannot be ordered re-fetches as before). `-AllowDowngrade`/`--allow-downgrade` replaces it anyway, and `-Commercial`/`--commercial` always does (a sold drive carries its app's pin; the commercial match stays exact); `-DryRun`/`--dry-run`. It knows `<os>/` only: a pin folder `<os>@<pin>/` that the app installed after an app update (app-update P8, `drive-layout.md` "Pin folders") is never written or removed by it, and while that folder is complete the app keeps starting it, whatever `<os>/` holds. `-Family`/`--family` selects the asset family: `llama_cpp` (default), `whisper_cpp` (the transcriber CLI), `kiwix_tools` (optional; the knowledge-pack tools — `kiwix-serve`/`kiwix-manage`/`kiwix-search` plus, on Windows, the five ICU DLLs; never part of `--with-assets`, only fetched by an explicit `--family kiwix_tools`, #339 P8-3), or `ocr` (the language files + the `osd` page-orientation data, #538). The DRIVE's `runtime-sources.yaml` wins over the repo's, so on a drive whose manifests predate a pin bump it re-installs the OLD pin; since #516 it prints a **Note** when the two pin different versions. **To move a drive to the repo's pin:** re-run `prepare-drive` on it (it overwrites `model-manifests/` and leaves `config/` alone unless `-Force`), then `fetch-runtime` (plus `-Backend cpu` for the safety net and `-Family whisper_cpp`). The app offers the same update in-app (AI Model screen, #516; `architecture.md` "In-app engine updates"). |
| `verify-models.{ps1,sh}` | SHA-256 each present weight vs its manifest hash (placeholder → *UNVERIFIED*; real mismatch → fail/exit 1; no runtime, or a runtime/format pair the app does not run → *UNSUPPORTED*, #767). `-Generate`/`--generate` writes `config/checksums.json` (`entries: []` when there is no manifest, #767). `-Strict`/`--strict` fails unless every manifest's weight is VERIFIED; `-Kit`/`--kit` is the same gate over what a Kit ships (the bundled set + any model with a file on the drive; the rest is listed as `CATALOG`, #766). A manifest for a newer HilbertRaum (as for `fetch-models`) is skipped with its `SKIP` line: none of its files is judged (so `--strict` ignores its weight), `--generate` leaves it out of `checksums.json`, the count is printed, and `--kit` fails on any skip, since a Kit ships only manifests its own app can use (the canonical gate refuses the same drive). Both twins find a manifest whose extension is in any case (`.YAML`). |
| `setup-dev.{ps1,sh}` | Dev bootstrap: `NODE_OPTIONS=--use-system-ca npm ci` (R6, set only when Node ≥ 22.15 supports the flag; skipped gracefully otherwise; `npm ci` = lockfile-exact, never rewrites `package-lock.json` — issue #49, the dev half of hardening L-8) + build + test smoke. |
| `release-issues-section.sh` | Not drive prep: `.github/workflows/release.yml` runs it while building a tag and appends its output to the release notes. It emits an "Issues resolved" section — the ISSUES closed by the PRs merged since the last **published** release (the same baseline GitHub's own generated "What's Changed" uses, so the two agree), resolved via each commit's associated PRs + `closingIssuesReferences` rather than by parsing "(#N)" out of subjects (which would miss true merge commits). Read-only `gh` API calls, so it is locally testable: `scripts/release-issues-section.sh HilbertraumAI/HilbertRaum master`. Best-effort by design — a failure is downgraded to a workflow warning, so release notes can never block a release build. |
| `verify-electron.mjs` | Root **`postinstall`** (runs on every `npm install`). Detects a genuine HALF-EXTRACT — `path.txt` present but `dist/version` or the platform binary missing, or the binary zero-length (the silent NTFS-on-Linux failure) — force-re-extracts it, and otherwise fails with an actionable message instead of leaving the opaque electron-vite `Electron uninstall` error for later. Since wave DEP-4 it is **version-aware**: on Electron ≥ 42 an absent `path.txt` is NORMAL (lazy download) and the script exits 0 silently, even beside a `dist/version` (#769: Electron's own `install.js` reads that as not installed and extracts again on first use); on ≤ 41, which still ships the postinstall, an absent `path.txt` is still a broken install. Cross-platform Node (not a shell mirror); the decision half is pure and unit-tested in `tests/unit/verify-electron.test.ts`, which also runs the script from a scratch copy against a stub electron package. Skips via `HILBERTRAUM_SKIP_ELECTRON_CHECK` / `ELECTRON_OVERRIDE_DIST_PATH` / `ELECTRON_SKIP_BINARY_DOWNLOAD` (the last honoured by this script only — Electron ≥ 42 ignores it). |
| `verify-mac-build.sh` + `lib/packaged-app-probe.mjs` | Not drive prep, not CI: the owner-run check of a packaged build (#560, #562). On a Mac the shell script builds (or takes) the `.app`, checks the fuse wire, the signature, the entitlements and the `app.asar` integrity hash, exercises the fuses, then launches the app and runs the probe; on Windows and Linux the probe runs alone against a packaged build started with `--remote-debugging-port` on a scratch drive root. "Verifying a packaged build on macOS" below. |

The asset **download / verify / plan** logic is mirrored from the unit-tested
`apps/desktop/src/main/services/assets.ts` (the canonical reference for *that* logic — keep in sync),
exactly as `prepare-drive` mirrors `drive.ts`. **The default-set model-id list itself, however, is
NOT in `assets.ts`**: it lives only in `scripts/prepare-drive.ps1`
(`$DefaultModelIds`) and `scripts/prepare-drive.sh` (`DEFAULT_MODEL_IDS`), and must be kept in sync
**between those two shells** and with the manifests under `model-manifests/` — editing `assets.ts`
does not change which models `--with-assets` fetches (a parity test,
`tests/unit/prepare-drive-default-set.test.ts`, asserts the two shells' lists match and that every id is a committed manifest `--with-assets` can fetch;
`tests/integration/script-orchestration.test.ts` runs both twins' `--with-assets --dry-run` and checks that each fetches these ids, then both runtimes and the `ocr` family, so a Windows-vs-mac/linux drive can't silently drift on OCR provisioning). (`scripts/` also holds two **benchmark/RAM-calibration** helpers
that are NOT part of drive prep — `benchmark-speed.ps1` (decode speed) and `measure-peak-rss.ps1`
(co-resident peak RSS); see [`model-benchmarks.md`](model-benchmarks.md) for how they are run.) The scripts use the **OS-native downloader** (`curl` /
`wget`) — no new npm/script deps. The `fetch-models` scripts additionally prefer `aria2c` when it is
installed; `fetch-runtime` uses `curl` only. The `.sh` twins fall back to `wget`; the `.ps1` twins
have no fallback and stop with "No downloader found" (`fetch-models`: that file fails, exit 1;
`fetch-runtime`: exit 3), because every Windows from 10 1803 on ships `curl.exe` (PowerShell 7 on
macOS/Linux runs the system `curl`). They carry **no
PowerShell download line** on purpose (#767): their old last resort, `Invoke-WebRequest`, has no
literal `-OutFile` in PowerShell 5.1 (a `[` in the drive path broke it), and its replacement,
`(New-Object System.Net.WebClient).DownloadFile(…)`, got a copy of `fetch-models.ps1` quarantined by
Norton (IDP.HELU.PSD11) — the shape antivirus heuristics read as a malware download cradle, on a
script that ships on every Kit. `script-drift.test.ts` keeps both out.

**Resilient downloads (flaky-connection hardening).** `curl`'s own `--retry` does not retry a
**mid-transfer drop** (exit 18/56/28) on older curl, so a beta tester whose link dropped during a
`curl` lost the whole download. Every `curl` call now goes through a small wrapper
(`Invoke-CurlResilient` in the `.ps1` scripts, `curl_resilient` in the `.sh` scripts) that runs an
**outer retry loop** (5 attempts, growing back-off) and **resumes the partial file** with `-C -` on
each attempt — so a download survives several disconnects rather than restarting from zero. Per-call
flags were also strengthened: `--retry 3 --retry-delay 2 --retry-connrefused --connect-timeout 30`
(all available on the curl that ships with Win10 1803+/git-bash). Integrity is still enforced by the
**SHA-256 pin AFTER download**, so resuming a partial transfer can never weaken verification. `aria2c`
(when present) already resumes via `--continue=true`; `wget` via `-c`.

**Extracting a runtime archive (#767).** `fetch-runtime` unpacks a `.tar.gz` (the macOS/Linux
builds) with `tar`, and a `.zip` with `unzip`/`ditto` (`.sh`) or .NET's `ZipFile` (`.ps1`). Windows
has three traps, each avoided on purpose: the `.ps1` runs Windows' own bsdtar
(`%SystemRoot%\System32\tar.exe`, Windows 10 1803+) by full path, because in a PowerShell started
from Git Bash the first `tar` on PATH is Git's GNU tar, which reads the `C:` of an archive path as a
remote host; the `.sh` hands `tar` the archive on stdin (`-f -`) for the same reason under Git Bash;
and the `.ps1` avoids `Expand-Archive`, which in Windows PowerShell 5.1 reads its destination as a
wildcard pattern and stops on a drive path holding `[`. Windows and FAT/exFAT cannot hold the
tarballs' version symlinks, so `tar` fails there and each missing link is copied from its target.
Any other `tar` failure (an archive it cannot read, a member it could not write) fails the run with
`tar`'s own message, and a link whose name or target leaves the extract dir is refused.
`script-fetch-runtime.test.ts` runs both twins through these steps over archives served from
`file://` URLs, offline, on a drive root whose name holds `[` (#769).

End-to-end (Windows example). `-WithAssets` alone provisions the default chat model for a fast,
launch-ready drive; add `-AllModels` to pre-load every model (a fully provisioned commercial drive):
```powershell
.\scripts\prepare-drive.ps1 -Target E:\ -WithAssets -AllModels -AcceptLicense  # layout + download + verify (all models)
.\scripts\verify-models.ps1 -Target E:\ -Generate                              # record real hashes
npm run package:win                                                            # build the portable .exe
copy ".\apps\desktop\release\HilbertRaum-*-portable.exe" E:\                    # place the launcher on the drive
```

> ✅ **`runtime-sources.yaml` is pinned to a real release** (`ggml-org/llama.cpp` **b12110** — the
> build named by upstream's stable **v0.9.0**, bumped from b11146 under #729; real per-OS URLs +
> SHA-256 checksums from the official GitHub Releases API `digest` metadata, all five also
> confirmed by local download) — `fetch-runtime` downloads, verifies, extracts (zip and tar.gz)
> and flattens the binaries for all three OSes from any host, and leaves out `llama-connect`, the
> peer-to-peer tunnel program every archive carries since v0.8.0 (`neverInstalled`, model-policy.md
> licence record). **A real fetch + the manual smokes on the pin are REQUIRED** (they cannot run in
> offline CI; #729 records what ran on b12110 and what is still open — the MTP start on the 24 GB
> rig, the other five catalog chat models' quality gate on ps-work, and the macOS asset).
> The win/linux default is the **Vulkan full build** (GPU acceleration with
> built-in CPU degradation) plus a pure-CPU safety net at `runtime/llama.cpp/<os>/cpu/` — see
> [`drive-layout.md`](drive-layout.md) and the [`architecture.md`](architecture.md) GPU record.
> The chat/embeddings **model** URLs are real Hugging Face links and the bundled manifests now carry
> **real pinned `sha256` hashes** (captured from verified downloads via `verify-models --generate`);
> a model you add yourself stays `REPLACE_WITH_REAL_HASH` until you capture its hash the same way.
> To bump the runtime pin later, see [`model-policy.md`](model-policy.md).

Or the older manual flow (no download): `prepare-drive` (no `-WithAssets`) → drop GGUF weights into
`E:\models\…` + `llama-server` into `E:\runtime\llama.cpp\win\` by hand → `verify-models -Generate`.

> **Build-time network ≠ runtime network.** The `fetch-*` scripts make the project's first
> deliberate network access, but they run on the **builder's** machine at build time. The app stays
> 100% offline by default; the in-app downloader is triple-gated (policy ceiling ∧ user setting ∧
> per-download confirmation) and downloads are policy-permitted in both `prepare-drive` postures —
> update checks + telemetry stay denied (`allow_update_checks: false`; the Kit builder's `-Kit` adds
> only the reserved `updates.allow_online_check: true`, which this version never reads), matching
> the commercial final check below (gate
> semantics: [`model-policy.md`](model-policy.md) "The in-app downloader"). This does not weaken
> the offline guarantee.

These artifacts (weights, sidecar binaries, the workspace DB, logs, the portable `.exe`) are all
**git-ignored** — they live on the drive, never in the repo.

## Plug-and-play commercial drive

A non-technical buyer must be able to **plug in, double-click one icon, and chat** — no Docker, no
installer, no terminal. The chosen mechanism is the **portable bundled app + a tiny native
launcher**:

| Approach | Plug-and-play for a non-technical buyer? | Verdict |
|---|---|---|
| **Docker container** | ❌ Needs Docker Desktop (multi-GB install, admin rights, daemon, paid for larger orgs); GPU passthrough painful on Win/Mac | **Rejected** |
| **System installer** (`.msi`/`.pkg`) | ⚠️ Admin rights, writes to the host, breaks "your data lives on the drive, move it between laptops" (success criterion #10) | **Rejected as default** |
| **Portable bundled app on the drive** (electron-builder `portable` + launcher) | ✅ Plug in → double-click → runs; nothing written to the host; drive movable | **Chosen** |

The classic portable-Electron pitfall (settings leaking into `%APPDATA%`) does not apply:
`resolvePaths()` redirects **all** state (workspace DB, logs, config, models) onto the drive.
First-run polish is `services/preflight.ts` (writable/free-space/slow-drive checks, friendly +
non-blocking, surfaced on Home); encrypted-by-default onboarding is kept.

### The launcher (sets `HILBERTRAUM_DRIVE_ROOT` from its OWN location)

The drive root ships an obvious, double-clickable launcher (spec §6 names). Source templates live in
`launchers/` and are copied to the drive root by the pipeline:

| OS | File | What it does |
|---|---|---|
| Windows | `Start HilbertRaum.cmd` | `%~dp0` → drive root → set `HILBERTRAUM_DRIVE_ROOT` → spawn the portable `.exe`. |
| macOS | `Start HilbertRaum.command` | `cd "$(dirname "$0")"` → export `HILBERTRAUM_DRIVE_ROOT` → exec the `.app` binary. Windows and Linux keep no symlinks on exFAT (macOS does in its own way), so a drive normally carries the `HilbertRaum-<version>-mac-arm64.app.zip`: the launcher unpacks it once with `ditto` into `$HOME/Library/Caches/HilbertRaum/<zip name without .zip>/`, and runs the bundle from there. Each start unpacks into its own `<zip name without .zip>.partial.<pid>` folder beside it and publishes that folder only when the zip and the unpacked app pass two checks ("What the launcher checks before it keeps an unpacked app" below) and an `.app` with its app binary landed in it (#769, #887). Every start, also once the cache is published, first removes the partial folders of its zip whose start has ended, and only those: a PID that is no longer running, another user's, or the start's own, and a name that is no PID (empty, starting with `0`, or holding anything but digits). So a second double-click during the first unpack leaves that unpack alone, and the next start removes what a stopped one left, a copy it left nested inside the published cache included; the second start then uses whichever copy was published first, drops a copy of its own that a concurrent publish nested inside the cache, and drops its own copy when a concurrent publish won the rename (#887). A start never reuses a partial folder: one of its own PID that the sweep could not remove stops it with "An earlier unpack at '…' could not be removed", naming the folder to delete. A partial folder that cannot be created at all (a full disk, a cache folder that cannot be written) stops it with "Could not create '…'" instead (#919). A zip or an unpacked app that fails one of the two checks stops with "Could not unpack all of '…'". An archive with no `.app` stops with "found no .app inside it", an `.app` without its app binary with "the app inside it lacks its program file", and a publish that fails with no copy published with "Could not finish unpacking" (#887). An extracted `.app` at the root runs in place. |
| Linux | `start-hilbertraum.sh` | same, next to the AppImage. |
| all | `READ ME FIRST.txt` | friendly first-run + SmartScreen/Gatekeeper instructions. |

All three launchers refuse to start while more than one app artifact of their kind sits at the
drive root (two portable `.exe`s, two AppImages, two `.app.zip`s, or an extracted `.app` beside a
zip), naming the files to delete and never deleting anything themselves (#235); `--check`
(`/check` on Windows) prints the drive root, the manifests folder the app will read, the app it
resolved and `updates/update.log`, and exits without starting it.
`tests/integration/launcher-execution.test.ts` executes all three in scratch roots. Since app-update
P7's first half the three also carry release 1's update rules before the start (an update in progress
resumed, the launch counter, an app restored from `updates/previous/`; frozen as F-7,
[`app-updates.md`](app-updates.md) §5.6); `--check` skips those rules, so it names the root's app
(troubleshooting.md "Two app versions on the drive"). The update scripts they resume are
`launchers/apply/`, which the pipeline never copies to a drive: they travel inside update files.

**What the launcher checks before it keeps an unpacked app (macOS, 2026-12-26).** `ditto` ending with 0
does not mean a whole app. Measured on macOS 15.8.3 and 26.7.3 with the v0.1.66 release zip:

| The zip | `ditto -x -k` | The unpacked app |
|---|---|---|
| cut off inside its list of files (the last 124 KB of 161 MB), or zeros there | exit 0, a line on stderr | the framework's links are plain files and the helper programs cannot be run, from the place where the list ends |
| cut off before that list, or a large block of zeros | exit 1 | refused, as before |
| three changed bytes in a packed file | exit 0, no output | the file has the wrong contents |

A drive removed during the unpack gives the first row too: found on 2026-12-26 in a rehearsal on
GitHub's Mac, where the published app then ended at every start with `Library not loaded:
@rpath/Electron Framework.framework/Electron Framework`, and every later start took the same copy. So
after `ditto` the launcher tests the zip with `unzip -t`, which compares every file's checksum (about 4 s
for the release zip on GitHub's Mac, once per version), and looks at the unpacked app itself: each
framework's `Versions/Current` must be a link and each helper app's program must have its right to run.
`ditto` sets both while it reads the list, so an app that has them was unpacked to the end of the list's
last program. The second check is for a drive that was gone only for a moment. `unzip`'s exit codes 0 and
1 (a warning) pass; 10 (an option it does not know), 126 and 127 (no `unzip` that runs) pass too, since
they say nothing about the zip. The user's own `UNZIP` and `UNZIPOPT` are emptied for this one call, so
that no option of the user's reaches the test: one that Apple's `unzip` does not know ends it with 10
before it opens the zip (measured for `-O CP936`, `-Qz` and `-I utf8`), which would switch the test off.
A copy that an earlier launcher published is not looked at again;
[`troubleshooting.md`](troubleshooting.md) "The app won't start from the drive" says which folder to
delete then.

Measured with the committed start file and the v0.1.66 app on macOS 15.8.3 and 26.7.3 (runs 51896649410
and 51899433266): the whole zip starts; every zip of the table is refused, nothing of it stays in the cache,
and the next start with the whole zip works. With a stand-in `unzip` that finds nothing, the look at the
unpacked app refused by itself each zip whose list was cut off or ended in zeros (four forms). Not
measured: macOS 13 and 14, which the app supports.

**The Mac unpack cache is shared by every start and every version (#887, a contract for #849).**
Anything that prunes `$HOME/Library/Caches/HilbertRaum/` must leave each `*.partial.<pid>` folder
alone while its PID is running, whatever version it unpacks: a start is still writing into it, and
two Kits of different versions can unpack on one Mac at the same time. The launcher itself removes,
on every start, only the dead partial folders of the zip it starts. Another version's partials and
caches are #849's, which app-update P8 (PR-8a, T8.6) built in the app, not in the launcher: after a
confirmed start of an update on a Mac the app removes the cache folders of versions older than the
running one (except the version "Go back" would return to) and their dead partials, keeping every
partial whose process still runs ([`app-updates.md`](app-updates.md) §6.9 "The macOS cache prune")
(_Was:_ "another version's partials and caches stay for #849").

> ⚠️ **No hardcoded paths — drive letters change per machine.** The launcher derives the root from
> **its own location every launch** (`%~dp0` / `dirname "$0"`), so the same drive works on a second
> laptop with a different letter/mount and continues the **same encrypted workspace** (success
> criterion #10). `tests/integration/launcher-execution.test.ts` runs each launcher in a scratch root.
>
> **Autorun is dead.** Windows disabled `autorun.inf` from removable drives, so the app **cannot**
> auto-launch on plug-in (and must not try — it looks like malware). The drive opens a file window and
> the buyer double-clicks the well-named launcher.

### Code signing & notarization (the make-or-break, mostly-manual task)

An unsigned `.exe`/`.app` launched from USB trips **Windows SmartScreen** / **macOS Gatekeeper**, and
a non-technical user gives up. The `electron-builder.yml` hooks are wired but **driven entirely by env
vars / a git-ignored secrets file on the build machine — secrets NEVER enter the repo**, and **the
green gate does not sign** (it never invokes electron-builder).

- **Windows** (`win.signtoolOptions`): supply the OV/EV cert via `WIN_CSC_LINK` (path/URL to the
  `.pfx` or base64) + `WIN_CSC_KEY_PASSWORD`. Signing lets SmartScreen build reputation for the
  publisher; Microsoft's current guidance treats certificate types alike for this, so an OV
  certificate or a cloud signing service (Microsoft's Artifact Signing, formerly Trusted Signing) is
  the cost-effective choice — confirm against Microsoft's code-signing documentation before buying. The launcher `.cmd` is a script (not signed); the portable `.exe` it
  spawns **is** signed — that is what SmartScreen evaluates.
- **macOS** (`mac.notarize` + `hardenedRuntime` + `build/entitlements.mac.plist`): supply the
  *Developer ID Application* cert via `CSC_LINK`/`CSC_KEY_PASSWORD` and the notarization creds via
  `APPLE_ID` / `APPLE_APP_SPECIFIC_PASSWORD` / `APPLE_TEAM_ID`. electron-builder auto-notarizes when
  those are present. **Without notarization a USB-launched `.app` is quarantined.**
- **Unsigned DIY fallback** ("More info → Run anyway" / right-click → Open) is documented in
  `docs/troubleshooting.md` — acceptable for technical users, **not** for the commercial drive.
- `.gitignore` excludes `*.pfx`/`*.p12`/`*.cer`/`*.key`/`signing.env`/`*.provisionprofile`.
- **Procurement risk R7:** code-signing certs (esp. EV / Apple Developer) cost money + lead time, and
  block only the **commercial** acceptance, not the DIY path.

### The `build-commercial-drive` master pipeline

One self-contained, dual-shell script (`scripts/build-commercial-drive.{ps1,sh}`) runs the ordered
steps; the order lives in the two twins alone (`tests/integration/script-orchestration.test.ts` runs
their dry pipeline). The final "is this sellable?" verdict comes from **calling** `assertCommercialDrive`
itself (`apps/desktop/src/main/services/commercial-drive.ts`; see "The builders **refuse to proceed**"
below, #233).

```
prepare-drive  --force            # commercial policy (encrypted, plaintext off, no phone-home)
                                  # + the root license/attribution notices (LICENSE,
                                  # THIRD-PARTY-NOTICES.md, DRIVE-NOTICES.md — LIC-1)
fetch-models   --bundled          # the bundled set's verified weights (#766; a preloaded weight needs an approved,
                                  # redistributable license — spec §13); every other manifest is the in-app catalog;
                                  # a manifest for a newer HilbertRaum is skipped and counted (W-62 (b))
fetch-runtime                     # verified llama.cpp sidecar builds: per OS the default (Vulkan/Metal)
                                  # + the pure-CPU safety net on win/linux
[--kiwix-source-dir <dir>]        # OPTIONAL, un-numbered (#339 P8-4): install the kiwix-tools
                                  # corresponding-source bundle (SOURCE FIRST), then fetch the
                                  # kiwix_tools binaries for every Kit platform. Omitted = this
                                  # Kit ships no kiwix-tools at all.
package + sign + notarize         # MANUAL — secrets never in the repo (pass --app-artifact / --skip-package)
copy launcher + portable app + user docs -> drive root
verify-models  --generate         # capture real hashes -> config/checksums.json (a skipped manifest is left out)
record what the drive was built with   # un-numbered, the build's last writes (W-17, W-20): config/kit-support.txt
                                  # (--support-end, written once per Kit), then config/drive-release.json (the
                                  # apps, start files and engines now on the drive), by two node helpers
final check: THE canonical gate — node apps/desktop/out/tools/assert-commercial-drive.mjs (built by npm run build)
             commercial posture (encrypted, no phone-home — downloads OK, allow_update_checks false, no telemetry)
             + the Kit's reserved updates key ("updates": {"allow_online_check": true}, never read by
               this version), no junk install key, and no max_version below the Kit's version (T3.8)
             + every shipped weight VERIFIED and approved, at least one model bundled (#766)
             + runtime install markers match the pin AND record a matching binary hash (#234),
               every further file a marker records is there with its bytes (#998), and
               every file in an engine folder is in its marker (T3.8)
             + exactly one app artifact + the launcher per declared platform (--platforms; #233):
               the macOS app as its zip (never an extracted .app), its version in its name, not read-only (T3.8)
             + no user data: nothing but empty folders in workspace/ and logs/, nothing at all
               in updates/ (a started Kit, T3.8), no config/workspace.json or config/working-copy-lost.json (exact, or
               with a .<suffix>, any case), and every
               one of those folders readable (#893)
             + app-skills/ and model-manifests/ exactly the release's, by path and bytes (the copies the
               gate tool carries from its checkout), and the tool built for the Kit's version (T8.9;
               was: "app skills provisioned"), + user-skills/ empty (Skills S9)
             + no pin folder: nothing in runtime/<family>/ named win@…, mac@… or linux@… (T8.9)
             + root license/attribution artifacts present + non-empty (LIC-1)
             + config/drive-release.json naming the version the root's apps carry, and no
               highest_version_seen (T3.8)
             + config/kit-support.txt in the builder's bytes (T3.8)
             + the release's signed envelope (-ReleaseEnvelope / --release-envelope) verifying under the key
               set the gate tool embeds (none before the key ceremony), and every root app, start file and
               READ ME FIRST.txt the signed release's file, by name and SHA-256 (T5.10)
             + the Windows app's every signature RFC 3161 timestamped, and the drive's runtime-sources.yaml
               and DRIVE-NOTICES.md byte for byte the copies the gate tool was built with (T5.10), the
               yaml's engine families and versions those the signed release names (T5.10 review M-2)
```

```powershell
# Windows (the signed apps and hilbertraum-release.dsse.json downloaded from the published release, here into
# .\release-assets; or -SkipPackage to assemble + sign yourself — NOT SELLABLE until the apps are on the drive)
.\scripts\build-commercial-drive.ps1 -Target E:\ -AcceptLicense -SupportEnd 2031-12 -Platforms win-x64 -AppArtifact .\release-assets\HilbertRaum-0.1.0-portable.exe -ReleaseEnvelope .\release-assets\hilbertraum-release.dsse.json
.\scripts\build-commercial-drive.ps1 -Target E:\ -AcceptLicense -SupportEnd 2031-12 -DryRun   # print the plan; the gate still runs and prints its verdict
.\scripts\build-commercial-drive.ps1 -Target E:\ -VerifyOnly -ReleaseEnvelope .\release-assets\hilbertraum-release.dsse.json   # only the gate, against the drive as it is; writes nothing
.\scripts\build-commercial-drive.ps1 -Target E:\ -AcceptLicense -SupportEnd 2031-12 -KiwixSourceDir D:\kiwix-source-archive -AppArtifact .\release-assets\HilbertRaum-0.1.0-portable.exe -ReleaseEnvelope .\release-assets\hilbertraum-release.dsse.json -Platforms win-x64
```
```bash
# macOS / Linux (--app-artifact repeats, one per platform in --platforms)
scripts/build-commercial-drive.sh --target /Volumes/HILBERTRAUM --accept-license --support-end 2031-12 --platforms mac-arm64,linux-x64 \
    --app-artifact ./release-assets/HilbertRaum-0.1.0-mac-arm64.app.zip --app-artifact ./release-assets/HilbertRaum-0.1.0.AppImage \
    --release-envelope ./release-assets/hilbertraum-release.dsse.json --kiwix-source-dir ~/kiwix-source-archive
```
Since T5.10 a Kit is built only from the release's own files: the gate refuses an app that is not the
signed release's (a local or walk build) and checks the drive's definitions against the copies its tool
was built with, and the yaml's engine pins against the signed release's, so the tool is built (`npm run
build`) in a checkout of the release tag; since app-update P8 (T8.9) the drive's `model-manifests/` and
`app-skills/` must equal the tool's carried copies too, and the tool's own version the Kit's (26 checks;
_Was:_ 24); no drive is SELLABLE before the key ceremony, nor with an
unsigned Windows app ([`app-updates.md`](app-updates.md) §9.5). Without `-ReleaseEnvelope` /
`--release-envelope` each builder refuses the verdict by its own line, `no release envelope given: …`,
whatever gate tool it runs (one left in `out/tools` by a build before T5.10 knows no envelope); the `.sh`
refuses the flag given twice (exit 1), as PowerShell does.

**The support end and the release record (app-update W-17, W-20; [`app-updates.md`](app-updates.md)
§8.4, §8.5).** `-SupportEnd`/`--support-end <YYYY-MM>` is the month this Kit's support period ends.
It is required on every run but `-VerifyOnly`, a `-DryRun` included (a rehearsal fails where the run
would), and must be an exact `YYYY-MM` (ASCII digits, a month 01-12) not before this computer's
current month (UTC); there is no upper bound, so the month is echoed in words before step 1
(`kit-support.txt: support ends December 2031 (2031-12)`): read it. A missing or invalid value exits 2
before step 1. Between step 6 and the final check an un-numbered block writes the build's last two
files: first `config/kit-support.txt` (the month and one line feed, 8 bytes, written once per Kit),
then `config/drive-release.json` (the apps, start files and engines now on the drive), each by a node
helper under `scripts/lib/` (`write-kit-support.mjs`, `write-drive-release.mjs`, run as
`node --no-warnings …`), so the builder needs **Node.js 22.18 or later** on `PATH`: the helpers load
the app's own format modules through Node's type stripping, and refuse an older Node with one line.
The repo's `engines.node` asks for the same version (#1063; before, for 22.12, and a Node from 22.12 to
22.17 installed the repo but could not build a Kit). npm only warns about an older Node. The builder
checks node, the month and an existing `config/kit-support.txt` before step 1 (a refused month exits 2, the rest 1); a helper that ends there without a line of its
own (a file missing from the checkout) is named in one line, `write-kit-support.mjs failed (exit N)
before step 1: run it by hand with --check to see why`, and the build stops with exit 1. **The
support end is written once:** a re-run with the same month keeps the file untouched (a run that
ended NOT SELLABLE, or `-SkipPackage` followed by a run with `-AppArtifact`) while that month has not
passed. Once it has, the same month is refused as "before this month" (exit 2), not kept: the month
is checked before the file, and that Kit's support has ended. Another month, or a file that is not
the builder's 8 bytes, is refused before any download. To re-stamp unsold stock, in each of these
cases, delete `config/kit-support.txt` on purpose and run again with a month not before this one.
`-VerifyOnly` writes neither file; `-DryRun` plans both and writes neither.

**Apps copied by hand.** `-SkipPackage` (or a run without `-AppArtifact`) still writes the support end
and a release record, but one without an app version (no app was at the root). After copying the
signed apps onto the drive yourself, write the record again before the final check, because
`-VerifyOnly` writes nothing:

```powershell
node --no-warnings scripts/lib/write-drive-release.mjs --target E:\
.\scripts\build-commercial-drive.ps1 -Target E:\ -VerifyOnly -ReleaseEnvelope .\release-assets\hilbertraum-release.dsse.json
```

or run the whole builder again with `-AppArtifact` (and the same `-SupportEnd`), which copies the apps
and writes the record as its last step. A record that does not name the apps on the drive fails the
sell gate's record check, and its line names this way out (T3.8).

The builders **refuse to proceed** when a differently named `HilbertRaum-*` artifact (or an extracted
`.app`) already sits at the drive root — delete the old build first (#233; the launchers must never
find two) — and when an `--app-artifact` path does not exist. Both of these refusals come before step 1,
so no download runs first (#769: the missing artifact used to surface at step 4). `prepare-drive`
(step 1) itself refuses, before it writes anything, a root app that is read-only (exit 1): release 1's
Windows start file would read it as running at every start, so its launch counter never counts
(app-update W-33); as the first step, it too stops the build before any download. `--platforms` declares the platforms the kit is sold for (default all three: `win-x64`,
`mac-arm64`, `linux-x64` — decision #229 on its default); the kit's label names them and the gate
requires the artifact + launcher for each and none for any other. Every `fetch-runtime` run gets
`--commercial` (#234): a placeholder hash is refused **before** any download, a hashless install marker
is re-fetched instead of skipped, and the marker records the file hashes only after a verified archive.
Since #998 every `fetch-runtime` run records the hash of every file the archive put in the install folder (never
the `cpu/` net's, which has its own marker), and re-fetches an install whose marker records a file that is gone.

**What a Kit ships: its bundled set, with the rest as an in-app catalog (#766, owner call
2026-11-02).** A Kit preloads only the manifests flagged `bundled_on_preconfigured_drive: true`:
today Qwen3 4B Instruct (chat), multilingual E5 small (embeddings) and Whisper small (transcriber),
3.2 GB together. Every other manifest stays on the drive as the catalog the buyer downloads from
in-app, behind the app's own license gate (TranslateGemma's acknowledgement checkbox among them).
Before #766 the flag was advisory: step 2 fetched every downloadable weight (310 GB over 31
manifests), and the gate demanded every manifest VERIFIED and `approved`, so no Kit could pass while
the catalog held TranslateGemma's deliberately `pending` review. The rule, the same in
`assertCommercialDrive` and in the native pre-flight (`verify-models --kit`): a model **ships** when
it is bundled or has any file on the drive (its weight, projector or an extra file: a half-installed
preload is still a shipped model). Every shipped model must be VERIFIED with its review `approved`,
and at least one model must be bundled. A model with no file on the drive is catalog, listed and not
checked. The native license pre-flight looks at the weight file only; a model with just its projector
or an extra file on the drive fails the weight check and the canonical gate instead. A non-bundled
model with an open review and its weight on the drive (a drive built before #766) is reported with
the fix, which is deleting the weight rather than approving the review. A manifest for a newer
HilbertRaum (an unknown `role`, or a `min_app_version` above the Kit's own app) fails both `verify-models
--kit` and the canonical gate, so a sold Kit is never silently smaller (app-update W-62 (b)). `fetch-models --bundled`
exits 1 when it plans nothing, so a lost flag stops step 2 before the runtime downloads. The committed
set is pinned in `committed-catalog.test.ts`, where each member must be approved, with real hashes
and a live source.

**The corresponding-source bundle (a preloaded Kit only, #339 P8-4).** `-KiwixSourceDir` /
`--kiwix-source-dir <archive dir>` is an OPTIONAL, un-numbered step that runs right after the OCR
fetch: it points at a maintainer-local directory holding the five pinned kiwix-tools copyleft
source tarballs (never committed to this repo) and runs `scripts/install-kiwix-source-bundle.mjs`,
which copies + re-verifies each archive against `runtime-sources.yaml`'s `kiwix_tools.source_bundle`
pin into `runtime/kiwix-tools/source/` and writes a generated `SOURCES.md` there. **SOURCE FIRST:**
only once that succeeds does the builder run `fetch-runtime --family kiwix_tools` for the three Kit
platforms (win-x64, mac-arm64, linux-x64 — explicit `-Os`/`-Arch` each, never inherited from the
yaml's build order), so a failed or aborted install can never leave kiwix-tools binaries on the
drive without their source. Omitting the flag means this Kit ships **no kiwix-tools at all**: a
commercial build that cannot carry the source archives must not ship the binaries; the buyer
installs the (unbundled) family in-app instead — their own download, their own consent. The sell
gate's `checkSourceBundle` (`assertCommercialDrive`) fails a drive that carries any kiwix_tools
binary — including a hand-placed, marker-less one — without a complete, hash-matching bundle plus
a non-empty `SOURCES.md` beside it.

**What the gate reads for app updates (T3.8; app-update W-33's M1 half, [`app-updates.md`](app-updates.md)
§9.5).** A never-updated Kit runs what the gate let through for its whole support period, so the gate
also reads what release 1 reads on every Kit, each refusal one line with its way out:
- `policy.json` must carry the Kit's reserved key `"updates": {"allow_online_check": true}` (only
  `build-commercial-drive` writes it, through `prepare-drive -Kit`), and no `updates.allow_user_install`
  or `updates.max_version` release 1 reads as junk (it would refuse every update on the Kit); an
  administrator's deliberate `false` passes. A valid `updates.max_version` below the Kit's own version
  (the one its root apps carry, in SemVer order) is refused for the same reason; one equal to it or
  above passes (owner 2026-11-26). `network.allow_update_checks` stays refused as before.
- `config/drive-release.json` must read as a record whose `app_version` is the one version the root's
  apps carry, judged by the same root-app rule the record's helper uses (`rootArtifactOf`): missing,
  unreadable, damaged, without a version, or naming another one is refused, and the line says to write
  the record again (`node --no-warnings scripts/lib/write-drive-release.mjs --target <drive root>`),
  then check again (`-VerifyOnly` writes nothing); a folder or a link at the record's name is deleted
  first. Root apps of no single version (two versions, or a folder `.app` that carries none) get their
  own line, and a record without a version over no versioned app says to fix the apps first. A record
  that holds `highest_version_seen` (left by a later version that ran on a reused stick) is refused:
  the helper keeps that field, so delete `config/drive-release.json`, then write it again.
- `config/kit-support.txt` must be the builder's 8 bytes (the month and one line feed); a hand edit's CR
  LF or byte-order mark is refused (delete the file on purpose and stamp it again with the builder).
  Its month is not range-checked here: that is the ship-time check's.
- Nothing in `updates/`, not even an empty folder such as `applying/` (a start writes
  `updates/update.log`: the Kit was started; delete the folder; an empty `updates/` itself passes, like
  an empty `logs/`).
- Every file in an engine folder must be in its marker's map, by the walk an install records (never
  the marker, the `cpu/` net and its swap folders, or macOS `._*`, `.DS_Store`, `__MACOSX/`): a
  hand-copied library, a leftover archive or a `Thumbs.db` is refused. `fetch-runtime --commercial`
  skips a copy whose map hashes the required files, so delete the file, or the engine folder and build
  again. Every Kit carries the listed macOS and Linux voice engines with their markers (app-update
  T5.14), checked like every other engine, by the marker: a hand-compiled copy without one is
  refused, but one with a hand-written marker is not caught (`fetch-runtime --commercial` skips it as
  installed), so a Kit is built into a fresh target (`app-updates.md` §9.5).
- The root apps are judged by `rootArtifactOf`: an extracted macOS `.app` folder is refused (a Kit
  carries `HilbertRaum-<version>-mac-arm64.app.zip`; owner 2026-11-26, reversing #233's acceptance),
  a name whose version segment is no version is refused, any other root file named `HilbertRaum-*` in
  any case is refused (the Windows start file matches without case), and so is a read-only app.
- A name the gate prints from the disk (user data, a user skill, an app, an engine file) shows each
  control, format or separator character as `\u{…}`, so a crafted name cannot drive the console.

The problems come in a fixed order: the policy (the Kit key after the posture), weights and reviews,
user data, notices, the engines, the source bundle, OCR and skills, the apps and start files,
`READ ME FIRST.txt` and the definitions, then the record and the support end, and last the release
envelope, the release files and the Windows app's timestamp (T5.10). None of these checks has a line in the builders' native pre-flight: the
canonical gate in the same final step is their only check (the `.ps1` builder hands it the target
with the same trim rule as the pre-flight). Two things it does not check: the record's `files[]`
list is not compared with the files now on the drive, and an ACL that denies writing a root app is
not seen, only the write bits and the read-only attribute
([`known-limitations.md`](known-limitations.md)).

The final automated check asserts the **commercial posture** (`policy.json`: encryption required,
plaintext off, models must verify, **no phone-home** — model downloads are a permitted user action,
but `network.allow_update_checks` is `false` and there is no telemetry; the Kit's reserved
`updates.allow_online_check: true` beside it is a name this version never reads, so a Kit checks for
no update) **and** that **every weight the Kit ships is VERIFIED** (#766) **and**
that **no user data is present** (spec §12.2: `workspace/` and `logs/` hold nothing but empty folders, `updates/` nothing at all,
and `config/` holds no `workspace.json` or `working-copy-lost.json`, exact or with a `.<suffix>`, in any case; the gate names each leftover,
OS litter such as a Finder `.DS_Store` in those folders counts too, and a folder it cannot list or a
file in a folder's place fails the check as unreadable, #893) **and** that **`app-skills/` and `model-manifests/`
hold exactly the release's files** (the copies the gate tool carries from the checkout it was built in; app-update
T8.9, _Was:_ "at least one trusted product skill is provisioned under `app-skills/`") **while `user-skills/` ships
empty** (Skills S9) **and** that **every
declared platform has exactly one app artifact of the version being built plus its launcher** (#233)
**and** that **every sidecar binary matches the SHA-256 its install marker records** (#234), as does every further
file a marker records (#998: an engine copy that lost a DLL fails; since T3.8 a marker that records only the binary
passes only over a folder that holds nothing else) — the
canonical gate is `assertCommercialDrive(...)`, and since PR #271 both scripts **call it** (through the
built `apps/desktop/out/tools/assert-commercial-drive.mjs`; `npm run build` produces it, `node` runs it):
`SELLABLE` is printed only from its verdict, the scripts' own native checks are a pre-flight, not a
second gate. (#1028: their marker pre-flight reads only the version and backend, loosely, and can pass a
marker that is cut short or damaged; the canonical gate refuses it and is the authority. The pre-flight is looser in two more ways: it lets an empty folder inside `updates/` pass, which the gate refuses, and it prints file names as they are, where the gate escapes them; #1061: the gate decides.) Run by hand, the tool takes `--target <root> --platforms <list> --app-version <v> [--release-envelope <path>] [--json]`
and exits 0 (sellable, or `--help`), 1 (not sellable) or 2 (a usage error, an unknown platform and a
`--release-envelope` without a value or given twice included); its summary names the key set it
embeds (`release keys: …`); `--json` prints the verdict as one `{ ok, problems, checks }` line on stdout and sends any
log line to stderr (#767). **"Every
weight VERIFIED" spans every shipped runtime family (2026-07-01):** the verifier + `verify-models.{ps1,sh}`
gate on the canonical `(runtime → format)` support table (`models.ts` `SUPPORTED_RUNTIME_FORMATS`), so the
bundled **ggml / whisper_cpp** transcriber verifies by SHA-256 like any GGUF — previously it was reported
`UNSUPPORTED`, which meant a drive that bundles Whisper could never pass `-Strict` / the sell gate.
**The gate also requires the three root license/attribution artifacts** (LIC-1, full-audit
2026-07-12b): `LICENSE` (the app's GPL-3.0-or-later text), `THIRD-PARTY-NOTICES.md` (bundled npm
packages), and `DRIVE-NOTICES.md` (GENERATED — runtime-binary + model-weight attribution derived
from `model-manifests/**` and the pinned texts under `licenses/`, plus the GPLv3 source-availability
statement; regenerate with `node scripts/generate-drive-notices.mjs`). `prepare-drive` copies them
to the drive root in step 1; a missing or empty artifact fails the SELLABLE verdict
(`assertCommercialDrive`, which both scripts call; freshness/coverage enforced by
`tests/integration/drive-notices.test.ts`, list parity by `script-drift.test.ts`, the scripts' behaviour
by `script-execution.test.ts`).
**Remaining manual acceptance (R5/R7):** a
real signed build + notarization + a USB-drive §17 demo on a fresh laptop with Wi-Fi off, and the
second-laptop continuity check.

## Continuous integration (CI) — the automated green gate

[`.github/workflows/ci.yml`](../.github/workflows/ci.yml) runs the **exact pre-release command
chain** — `npm ci` → `npm run typecheck` → `npm run build` → `npm test` — on every pull request,
on pushes to `master` and on pushes to a maintainer's throwaway `ci/**` branch (a long-lived local
branch gets its full suite there without a pull request; the branch is deleted after the run), on
**`ubuntu-latest` and `windows-latest`** (Windows is
first-class for this project) × **Node `22.x` and `24.x`**, plus one **`macos-15`** leg on
Node `24.x` (#753, below). It is the machine
backstop the audit asked for (TEST-N1): before CI, the suite was green only by author discipline,
and the repo's own anti-false-green check ([`tests/full-suite-guard.ts`](../apps/desktop/tests/full-suite-guard.ts))
only mattered if something ran it. The legs are **deliberately asymmetric since #458**: each
windows leg is **split into `--shard` jobs**, two for Node `22.x` and four for Node `24.x` (since
app-update Δ-96, below), and the ubuntu legs and the macOS leg run the whole suite. So nine legs
(`build-and-test (ubuntu 22.x)` / `(windows 22.x, 1 of 2)` / `(windows 24.x, 1 of 4)` / …) plus a tiny
**`ci-success`** aggregate job that passes only when **every** leg passes — mark **`ci-success`** the
**required status check** on `master`. Its name is stable even when the matrix labels, the Node list or the
shard count change (#458 renamed all six legs, Δ-96 the Node 24 windows ones), so branch protection
never silently stops matching; never mark an individual leg required. On a push to a `ci/**` branch the
same job is named **`ci-branch-success`**, so a branch run's result, which tests the commit alone, never
stands in for a pull request's `ci-success` on the same commit (app-update T8.8a fix round 1).

**Why the Node 24 windows legs run in four shards (app-update Δ-96, the owner's call of 2026-12-01).**
The update scripts' cmd row files (`apply-script.cmd*`, `launcher-recovery.cmd*`, `apply-joint.cmd*`
under `tests/integration/`) run real `cmd.exe` children, on the Node 24 windows legs only (`cmd.exe` is
the same under both Node lines; on Node 22 they skip with a counted reason). Measured on a desk, taken
as twice that on CI's runner, they add about 60 minutes of test time: about 15 minutes to each shard's
Test step over two shards of two forks each, about 7 to 8 over four. The Node 22 legs carry none of it
and stay at two. `release.yml`'s `test-win` runs on Node 24 and is sharded the same way. Not yet
measured on CI: PR-7a's first run gives each shard's time against the 30-minute cap.

**Why one macOS leg (#753, the TS-7 owner call, 2026-11-01).** macOS is a supported platform, and
until this leg no test had ever run on one: the release workflow's `build-mac` packages without
running `npm test`. One leg, on the runner and the Node that job builds with (`macos-15`, Apple
Silicon, Node 24), is enough for what only a Mac can show: the POSIX-only rows on a real one, and
`script-execution`'s `.sh` leg under stock Bash 3.2, at PR time rather than at a tag (v0.1.60's
`mapfile` failed only once the tag was pushed). It proves the suite, not the app: nothing here launches
Electron, so the packaged-app checks under "Platform verification" stay manual.

**The macOS label is pinned, and shared with `build-mac`, on purpose.** GitHub keeps the latest two
macOS images and fails a retiring one in scheduled brownouts before removing it. `macos-14` went that
way on 2026-11-02 ([runner-images#13518](https://github.com/actions/runner-images/issues/13518)), and
`build-mac` was the only thing using it, so nothing showed the notice: a release in a brownout window
or after the retirement would have failed at the Mac build. The PR leg now shows a brownout months
ahead, as a cancelled `macos 24.x` job with a "runner image brownout" annotation and a red
`ci-success`: it is not a test failure. Move both labels together.

**Why the windows legs are sharded and the ubuntu ones are not (#458).** The `npm test` step was
483–542 s of a 10–14 min windows leg against ~5 min for a whole ubuntu leg, so the windows legs ran
*at* their budget and any unlucky file failed a run no code change could have broken — five such
flakes in two days, each costing a full re-run. Two shards halve the wall clock and with it the
window a noisy neighbour can hit; runner minutes are free on a public repo, so the extra jobs cost
only queue time.

**What it actually bought, measured** (run `34662589439` — the first run in which the shard flag
really reached vitest; see the forwarding note below for why the earlier ones did not):

| | before | after |
| --- | --- | --- |
| windows `Test` step | 483–542 s | **221–239 s** |
| windows job | 10–13 min | **5.3–5.7 min** |
| critical path | windows, 13.3 min | **5.7 min** — windows is no longer the long pole (ubuntu 4.9–5.3 min) |

The gain **beats** a halving, because per-file overheads fall too: per-file test cost went
2.22 s → 1.65/1.99 s, and the two shards together spend *less* total test time than the single
unsharded run (816 s vs 997 s). So the earlier framing here — "sharding halves *exposure*, not
*crowding*" — was too strong: pressure per runner genuinely eases, plausibly because each runner
now accumulates only half the leaked sqlite handles and locked temp roots of #460 (correlation,
not a proven cause). Each shard at first still ran vitest's default `availableParallelism() - 1`
forks — three, plus the main process, on a 4-core runner (now capped at two on these legs; see
"The windows CI legs run one fork fewer" below) — so the CI-aware `testTimeout`/`hookTimeout` above are still
what buy *tolerance* when a fork is starved; the two changes address different halves of the
problem. **Ubuntu stays whole for a reason beyond cost:** one leg per Node
version still runs every test file (449 then, 709 at app-update PR-7a) in a *single* vitest
process, so cross-file interference (shared module state, a leaked global, an ordering dependency)
keeps a leg that can still see it; a fully sharded matrix would partition that surface away
everywhere at once.

**#460 has since been fixed (2026-09-13): the leaked handles and locked roots above no longer
accumulate.** The per-file test teardown (`tests/setup-temp-roots.ts`) now closes every
`node:sqlite` handle a test file left open — 1,709 of the 2,306 a full run opens, across 120 files
— *before* it removes that file's temp roots, so on Windows the post-run sweep went from ~1,500
roots per run to **1**, and that one is the harness's own `temp-roots.test.ts` exercising the
deferral on purpose (design: `tests/helpers/sqlite-handles.ts`). Locally it bought no speed worth
quoting (201 → 189 s, within noise), as #458 predicted: this is hygiene, not a CI-budget lever.
**What to look for on a run:** the `temp roots: N deferred root(s)` line at the end of the `Test`
step reads `1` on the ubuntu legs and on whichever windows shard owns `temp-roots.test.ts`, and is
absent on the other shard. A higher count is a new leak — worth a look, not a re-run.

**The collection guard is shard-aware — and must stay that way.** `tests/full-suite-guard.ts`
asserts vitest actually collected every file it should, which is what makes a silently dropped
suite fail instead of passing by not running. A shard legitimately collects half, so the guard
reproduces **vitest's own split** (`shardTestFiles`) and asserts the shard's expected subset; the
union of the shards is still every file, so a dropped file fails whichever shard owned it. Three
traps, all already paid for:

- **Never "shard" by passing a path** (`npm test -- tests/unit`). A positional argument reads as a
  filter, so the guard switches itself **off silently** — retiring the exact protection it exists
  for, with no signal. `--shard` is a flag, so the guard stays on and merely narrows. The space
  form `--shard 1/2` puts its value in argv looking like a path, which the config now skips
  explicitly; CI uses `--shard=1/2`.
- **The split is hashed over `/` + the POSIX root-relative path** — vitest resolves paths with
  `pathe`, which normalises away from `\`, so the assignment is identical on every platform.
  Reproducing it with node's native `path.resolve` type-checks and looks equivalent but hashes
  `\tests\unit\x.test.ts` on Windows and assigns a different half: the first implementation here
  did exactly that and agreed with a real `--shard=1/2` run on 109 of 225 files, i.e. chance.
  Fixed sha1 vectors in `tests/unit/full-suite-guard.test.ts` pin the hashed string so the
  mistake cannot return unnoticed on a machine where `sep === '/'`.
- **A vitest upgrade can switch the guard off without a type error.** Vitest 4 removed the
  `onFinished` hook the guard implemented; the old method still compiled, and the guard went
  inert until it was ported (wave DEP-6, `architecture.md` "Dependabot triage — wave DEP-6" §5).
  The hook is now typed through `Reporter['onTestRunEnd']`, and a unit test compares
  `shardTestFiles` with the installed vitest's own `BaseSequencer.shard`, so either kind of drift
  fails at the desk instead of on the sharded legs.

**Passing a flag through `npm test` needs the root script's trailing `--` (#458).** The root
`test` script forwards to the workspace — `npm run test --workspace apps/desktop --` — and that
trailing `--` is load-bearing. A **positional** survives two npm layers (`npm test -- tests/unit`
has always worked), but a **flag** does not: without the `--`, the inner `npm run` swallows
`--shard=1/2` as an npm config and only prints `npm warn Unknown cli config "--shard"`. The first
sharded CI run hit exactly this and **silently did nothing** — all six legs ran the whole 449-file
suite and merely looked slow (run `34660709148`; every leg reported `(449)`). Nothing failed,
because the guard was correctly enforcing all 449 and all 449 had run. When adding a CI leg that
passes vitest a flag, check the leg's `Test Files` line really shows the reduced count, and treat
an `Unknown cli config` warning in a run log as an error.

**Why both Node majors, and why the explicit pinned-npm install (AUD-26).** The two versions are the
two ends of what the repo *claims*, and each was previously an unexercised claim: `22.x` is the
`engines.node >= 22.18` floor the repo promises to run on (raised from 22.5 to 22.12 by Electron 43 — wave
DEP-4, `architecture.md` "Electron 39 → 43" record — and to 22.18 for the drive and release scripts, which
need Node's type stripping, #1063; `node:sqlite` itself only needs 22.5; the leg takes the newest 22.x, 22.24.0
on 2026-12-31, so 22.18 itself is not run), and `24.x` is what **every** `release.yml` leg builds
under (one exact 24.x since #1077; that file's header says when to raise it, together with `update-walk.yml`'s) — including the Windows leg that re-runs
the full suite on the tagged commit. Gating only one leaves the other a declaration nothing tests.
A `npm install -g npm@11.6.2` step (right after `actions/setup-node`, before `npm ci`) makes the
pinned `packageManager: npm@11.6.2` the npm that actually installs on every leg: Node 22 bundles
npm 10.9, which is *below* the root `engines.npm >= 11` floor, and Node 24 bundles a different
11.x — neither is the pin. The step prints `node -v` / `npm -v` so the run log carries the evidence.
**`corepack enable` was tried first and does NOT work here** — the PR run log proved its npm shim did
not take precedence, so the bundled npm ran on every leg (10.9.8 on Node 22, 11.16.0 on Node 24);
the explicit global install is the reliable mechanism and replaced it.

**Why it can run with zero weights / zero network / zero binaries:** the unit + integration suite
is offline by construction — mock runtime, mock embedder, `electron` mocked — and nothing in
`typecheck`/`build`/`test` launches Electron. So the ~100 MB Electron platform binary is never
needed in CI. One test broke that from 2026-09-17 until #795: `reranker-callbacks-composition`
reached `ipcMain` unmocked, and loading the real `electron` package made every leg download the
binary from GitHub mid-run; a GitHub 504 on 2026-11-08 turned four legs red. It mocks `electron`
now, and `ELECTRON_MIRROR` (table below) makes any such test fail at once instead of downloading.

**How that works changed with Electron 42 (wave DEP-4, 2026-08-18).** Electron **removed the
`postinstall` binary download** as supply-chain hardening: the package declares no `scripts` at
all, `install.js` survives only as an `install-electron` bin, and `index.js` downloads **lazily**
— it reads `path.txt` and, when that or the binary is missing, spawns the installer on first use
of the electron bin. Two consequences worth stating plainly, because both have already bitten:

- **`ELECTRON_SKIP_BINARY_DOWNLOAD` is dead.** Electron ≥ 42 does not read it anywhere. It was
  removed from `ci.yml` rather than left in place advertising an effect it no longer has.
  `scripts/verify-electron.mjs` still honours it as its own knob for older checkouts.
- **A fresh `npm ci` legitimately leaves NO `path.txt`.** Anything that treats an absent
  `path.txt` as a broken install is now wrong. `verify-electron.mjs` did exactly that until
  DEP-4 rewrote it, and would have re-created the very download Electron had just removed, on
  every clean install, while printing a false NTFS diagnosis. Its check is now version-aware —
  Electron 39 and 41 still HAVE the postinstall, 42 and 43 do not — because the documented
  Electron-43 fallback ladder includes `^41.7.2`.

| Env var (CI only) | Effect |
| --- | --- |
| `HILBERTRAUM_SKIP_ELECTRON_CHECK=1` | [`scripts/verify-electron.mjs`](../scripts/verify-electron.mjs) early-exits. Now belt-and-braces rather than load-bearing: the script already exits 0 when the binary is merely not downloaded yet. It stays because it also skips the check on a genuinely half-extracted tree, which CI can neither repair nor usefully diagnose. |
| `ELECTRON_OVERRIDE_DIST_PATH` | Points at an out-of-tree Electron build; the one env var Electron ≥ 42's `index.js` still reads. Not set in CI. |
| `ELECTRON_MIRROR=http://127.0.0.1:9/`, `force_no_cache=true` | #795: Electron's lazy download goes to a dead local port and skips `@electron/get`'s cache, so the suite can never fetch the binary. A test that loads the real `electron` package unmocked fails at once, on every leg, with "Electron failed to install correctly"; mock `electron` in that file. |

**Getting the binary on a dev box:** it arrives by itself the first time anything runs the
electron bin (`npm run dev`, `npm run package:win`). To materialize it deliberately —
e.g. so `tests/integration/evidence-pack-pdf-smoke.test.ts` (the only automated coverage of
real Chromium `printToPDF`) does not skip — run `npx electron --version` once. That test now
says so out loud when it skips for this reason; before DEP-4 it went silent, and the E43 bump
dropped 6 tests with no failing signal at all.

npm downloads are cached via `actions/setup-node` (`cache: npm`, keyed off the root
`package-lock.json`) in `ci.yml` and `release.yml`; `update-walk.yml` and `voice-engines.yml` turn the
cache off by name (`package-manager-cache: false`), because setup-node caches npm on its own since its v5
when `package.json`'s `packageManager` names npm (#1065). `concurrency: cancel-in-progress` cancels a
superseded run when a branch/PR is pushed again. All third-party actions in every workflow are pinned to
**full commit SHAs** with a `# vX.Y.Z` comment (a movable tag like `@v4` would let a compromised action
repo inject code into CI; full-audit 2026-07-10 SC-1), and all but `cla.yml`'s run on Node 24 (#1065): that
action's repository was archived in March 2026 without a Node 24 release, so it needs a replacement.
`packaging.test.ts` holds the other workflows to `release.yml`'s commits. No test can tell offline that a
commit is its tag's, or which Node an action runs on: whoever raises a pin reads both from the action's
repository. This is **dev infrastructure only** — it ships nothing to users, adds no
telemetry/analytics, and performs no network egress beyond the registry install (the "no cloud /
no telemetry" hard rule governs the shipped app at runtime).

**Both vitest budgets are CI-aware, for the starvation described above (#458).** A fork on a
saturated runner can be descheduled for 10+ seconds, so whichever file is unlucky fails a run no
code change could have broken. The budgets therefore widen on CI (`vitest.config.ts`; GitHub
Actions sets `CI=true`): `testTimeout` 15 s → 60 s, and since #458 `hookTimeout` likewise — before
that it sat on vitest's 10 s default, six times tighter than the tests, and two of the five windows
flakes investigated in #458 were hook timeouts rather than test timeouts. Neither widening loosens
any evidence: timing PROOFS live in explicit assertions (the FTS 500 ms bound, #84), never in a
vitest budget, and a hook is setup, not proof. Locally both stay at 15 s so a real hang still
fails fast at the desk.
**A hand-rolled wall-clock bound does NOT widen with them** — a `Date.now() - start > N` poll
guard, a fixture's own `waitFor` default, or a child-process `timeout` is invisible to vitest's
config, so each one needs its own CI headroom (the header of `tests/helpers/hang-budget.ts`
records the case that taught it). The two **library defaults** are the same trap (#915): vitest's
`vi.waitFor` and testing-library's `waitFor` / `find*` both give up after 1 s and follow neither
`testTimeout` nor `CI`. testing-library's is raised once for every jsdom file in `tests/setup.ts`
(`configure({ asyncUtilTimeout: hangBudgetMs(5_000) })`, asserted by `hang-budget.dom.test.ts`);
vitest has no such config key, so every `vi.waitFor` passes `{ timeout: hangBudgetMs(n) }` (5000 is the usual n), a testing-library
wait passes one only to go above its default (n of 5000 or more), and a literal `timeout:` on any wait
is refused. A repo-hygiene row enforces all of it. A heavy row (real
hashing, process spawns, hundreds of fs calls) takes `testBudgetMs` as its per-test timeout instead. Prefer asserting what a deadline GUARANTEES (a bound, an exclusion) over how
far concurrent work got inside it; the latter is a property of the runner, not of the code (#457,
#389).

**Hand-rolled wall-clock bounds are CI-aware via one helper (#458 step 3).** The paragraph above
warned that a `Date.now() - start > N` guard does not widen with `testTimeout`; the suite's
**29** such bounds across 16 files, plus the two fixture `waitFor` defaults, now all go through
[`tests/helpers/hang-budget.ts`](../apps/desktop/tests/helpers/hang-budget.ts):
`hangBudgetMs(5_000)` stays 5 s at a desk and becomes 20 s on CI. The multiplier is 4× — exactly
the ratio `testTimeout` already uses (15 s → 60 s) — capped at 45 s so a widened detector still
fires *inside* the 60 s CI test budget and you keep its named error instead of a bare
`Test timed out`. Every one of those bounds is a **hang detector**, not a measurement: exceeding
it means "it never finished", never "it was slow".

**What must NOT go through it:** a bound that is itself the evidence. `fts-rowid-sync`'s 500 ms
(#84) is a timing PROOF, so widening it would stop it discriminating; it is marked as a deliberate
exception in place. A test whose subject is a product timer does not race it on the wall clock at
all: it drives the shipped constant with fake timers (CONTRIBUTING "Pin the bound that ships").

**A literal per-test timeout does not widen either — `testBudgetMs` (#458 residual).** The third
shape of the same trap: `it('…', fn, 60_000)` *replaces* the config's `testTimeout`, so it is as
blind to `CI=true` as a hand-rolled bound. Every such literal in the suite was written to give a
heavy test *more* room than the default, and each silently became the opposite when the CI default
rose to 60 s: `docs-ipc` BE-1's `60_000` (4× the desk default, on purpose) was exactly the CI
default — no extra room on the one platform it was added for — and the renderer suites'
`8000`/`10000` (wider than vitest's old 5 s) are 6–7× *tighter* than what an unannotated test gets
on CI. BE-1 paid for it in run `35099769260`: 64 s in setup on a runner that froze twice (24 s +
18 s with no output from any process), timed out before its OCR was queued; the timed-out body then
ran on into the next test's handlers, which is why that log shows a misleading `Unknown document`
rejection. The 50 literals ≤ 60 s across 10 files now read `testBudgetMs(n)`: unchanged at a desk,
on CI 4× and never under the CI default. When adding a per-test timeout, use it.

**The windows CI legs run one fork fewer (#458 residual).** Everything above buys tolerance for a
starved *fork*. The failure that survived it is the *main* process going unanswered: a fork's
`onTaskUpdate` RPC timed out at birpc's hardcoded 60 s (vitest 3.2.6 had no knob for it) and the
run exited 1 with **every test green** — 3 of the 4 first-push reds in the week after steps 1–3
landed (27 of 31 first attempts green, against ~74 % before the wave; runs `34723764047`,
`35038224383`, `35335961954` — always a `1 of 2` shard, on both Node versions, when every windows
leg ran in two). Those logs show
four whole-runner output gaps of 16–45 s where a healthy shard shows at most one: a noisy host.
The suite cannot fix the host, but it can stop filling every core, so `vitest.config.ts` sets
`maxWorkers: 2` when `CI` is set on `win32` (`poolOptions.forks.maxForks` until vitest 4 removed
`poolOptions`, wave DEP-6) — ubuntu and the desk keep the default. **What to look for on a run:**
the Test step of a windows leg prints `[vitest.config] windows CI leg: forks capped at 2 (#458)`;
if that line is missing the cap did not apply (step 2's first sharded run silently did nothing, so
no lever on these legs is trusted without its log line). Since vitest 4 the worker-side RPC has no
timeout at all, so `Timeout calling "onTaskUpdate"` can no longer end a run; a starved main process
now shows up as a slow leg, and `ci.yml` caps each leg at 30 minutes so a hang still fails.

**Vitest 4's own all-green red: `EnvironmentTeardownError: [vitest-worker]: Closing rpc while
"onUserConsoleLog" was pending`** (vitest-dev/vitest#11153). Vitest 3 sent console output from a
worker as a fire-and-forget event; vitest 4 sends it as a call it never awaits, and when the worker
closes it rejects any such call still pending. So **a test whose async work outlives it and then
logs** (here: through `log.*`, which writes to the console) can fail a run in which every test
passed, on whichever leg is slow enough. The file the error names is the one that was closing. The
first case (a Dependabot PR's windows leg, 2026-10-02) was `vision-security.test.ts`: four tests
let an image's history write run on after they ended, into the database the file had already closed.
They now wait for the streamed done event. **What to do on a run:** re-run the failed job once. If
it comes back, find the writer: a temporary setup file that wraps `console.*` and records any write
made after the file's last `afterAll` (setup-file hooks run last), run over the full suite through a
`mergeConfig` copy of `vitest.config.ts`, names it with a stack. `--detectAsyncLeaks` is too blunt
for this, reporting about 360 leaks, nearly all promises that never log.

**When a test that is NOT about timing depends on a budget inside the PRODUCT, keep the timer
from racing it instead of loosening the assertion.** A test whose subject IS the timer drives the
shipped constant with fake timers instead (CONTRIBUTING "Pin the bound that ships"). The sixth flake of this wave was `zim-arm`'s `collectPackCandidates` L3-b case (run
`34659678616`): the arm's title lookup and document-frequency probes ran against a real 3 s
`DF_PROBE_TIMEOUT_MS`, and on a starved runner that timer won — the list article was never read,
so `rawReads` came back holding only the plain reads. The assertion was about *which articles get
read*, not latency, so the fix was a `probeTimeoutMs` test seam (mirroring the existing
`articleTimeoutMs`) that the expansion cases pass, while the #353 cases that *prove* the short
budget fires keep the real default. Verified by setting the seam to 1 ms: exactly those six
expansion cases fail, which is what makes the seam's wiring provable rather than assumed.
**SUPERSEDED 2026-09-14 by the §17 discovery port (Phase 4 PR-A):** the #353 document-frequency
ladder this paragraph's expansion cases exercised (`DF_PROBE_MAX_TERMS`, `DF_PROBE_TIMEOUT_MS`,
`narrowByFrequency`) was removed with the L3-b `{concepts,listTitle}` expander it belonged to;
`probeTimeoutMs` then gated the discovery port's own title-index `/suggest` lookups
(`PROBE_TIMEOUT_MS = 3_000`) until the October 2026 ZIM test campaign removed it: a 50 ms seam
proved the seam, not the shipped bound. `zim-arm.test.ts` "a /suggest title lookup still open just
short of PROBE_TIMEOUT_MS is kept; held past it, it is cut off and discovery completes without that
title's hit" now drives the shipped 3 s bound with fake timers.

**There are TWO shapes of hand-rolled bound, and the counted one is nastier.** The first sweep
caught only `Date.now() - start > N`. CI then failed `vision-security.test.ts` (run
`34664328086`) on the other shape — a loop bounded by ITERATION COUNT:
`for (let i = 0; i < 200; i++) { if (cond) break; await sleep(5) }`. That is a 1 s detector
hard-coded in disguise, and worse than the wall-clock form in two ways: it does not widen on CI
**and it falls through silently**, leaving the next assertion to fail with something opaque —
here `expected [] to have a length of 1`, which says nothing about the event that never arrived.
**A count of loop turns is not a time bound either, and its length depends on the platform
(#895).** A 0 or 1 ms `setTimeout` step lasts about 1.1 ms on Linux but about 15.6 ms on Windows
(its timer resolution), and a 5 ms step 5 ms vs 15.6 ms, so `for (i < 200) await setTimeout(r, 0)`
is a ~0.23 s detector on the ubuntu runner and a ~3 s one at a Windows desk: ~14× narrower exactly
where CI runs. The flake was a skill-run poll waiting on real file and database work
(`model-occupancy-ipc`). #895 moved every counted poll onto `until` (a sync condition) or
`untilValue` (a sync or async probe whose answer the caller wants back; each probe call is raced
against the time left, so a probe that never settles still fails by name), both of which read the
real clock, and retired the counted-loop helper. **When adding a poll loop, bound it in wall-clock
terms through one of these helpers and make its exhaustion an error, never a `break` into the next
assertion.**

**Widening does not help a race the desk loses too: start the clock at the event (#549).** Both
helpers widen only on CI, and wave DEP-6's two flakes lost at a desk under full-suite load.
`ocr.test.ts`'s worker-load case raced a 2 s clock that started before the Worker spawned, so
thread start-up counted against it; the clock now starts at the dead worker's `'exit'`, which comes
after the engine has already rejected on its `'error'`. A worker that takes 3 s to fail reproduces
the old failure and passes the new shape. `zim-client`'s T19 stall block ran a 300 ms per-attempt
total under the default 1 s idle timer, the reverse of production's 1 s idle inside 4 s, so a
stalled machine timed attempts out before their headers arrived, and healthy answers were exposed
the same way. It now runs production's shape (a 300 ms idle timer, armed by the headers, inside a
3 s total); a 500 ms freeze in the fixture server failed six of the block's tests before and none
after. **Choose where the clock starts and which timer trips so that only the behaviour under test
can trip it; size it after that.** A fake that waits for an `AbortSignal` must check
`signal.aborted` before it subscribes: when the code under test arms its deadline and then awaits
something, the abort can land first, and `'abort'` is not dispatched twice. `dictation-ipc`'s
"wedged child" fake hung that way for a whole 120 s budget, and its earlier timeouts had been put
down to starved runners.

**Judge a run by the state it leaves, not by the moment its script ended (#1111).** In December 2026 the
harness of the update's start files and apply scripts (`tests/helpers/apply-harness.ts`) failed rows on
loaded Windows runners with nothing wrong in the scripts. A start file ends within milliseconds of starting
the apply. Its end is read from Node's clock and the apply's creation time is the system's; where Node's
reads behind, the apply looked made after that end, was not counted as the run's, and the row was judged
before the apply had written a line. And a kill returns before Windows has taken the process off its list,
so a process just ended was named as left running. The first look after the end now counts such a child, a
row that runs a start file and then the real apply script waits for what that script must leave, and the
harness looks again until what it ended is gone, each within a bound. **What to look for on a run:** that
the two clocks disagreed is inferred (an end read 16 ms early gives CI's failure exactly). A Windows leg that
meets the case prints one line,
`apply-harness (#1111): … process(es) stamped after their script's end as Node read it, by … ms …`: up to
about 16 ms fits one timer tick, more a step of the clock. A red row in these files is read, not re-run: its
log says what the harness saw.

**What CI does NOT cover — the manual `HILBERTRAUM_*` matrix stays a separate human gate.** A green
CI run says **nothing** about the real-`spawn` / real-binary / real-weights surface: that is the
`HILBERTRAUM_*` manual harness matrix below (audit M-A5), which is env-gated and skips in CI. CI is
the automated floor; the manual pre-ship checklist and harness matrix remain a required, human-run
pre-release gate. The two do not substitute for each other.

### The release workflow — `release.yml` (tag-triggered prebuilt packages)

Two workflows make release files. [`.github/workflows/voice-engines.yml`](../.github/workflows/voice-engines.yml)
(app-update T5.14; `app-updates.md` §6.8, §9.7) builds the macOS and Linux voice engines and collects
the re-hosted engine files as workflow artifacts only, for a files-only engine release whose tag never
starts with `v`; it creates no release, and the owner publishes. The app's workflow,
[`.github/workflows/release.yml`](../.github/workflows/release.yml), builds and
draft-publishes the prebuilt packages (it supersedes the earlier `mac-build`/`win-build` pair;
ad-hoc builds = its `workflow_dispatch` trigger, which runs the build legs and the payload job but never
the release job: that job runs on a `v*` tag push alone, never on a dispatch whatever its ref, and its
first step stops a second run of a tag whose release is published, app-update T5.7 M-3). **Trigger:** a
push of a `v*` tag (or manual dispatch). **Six jobs**, each on a pinned runner label, never a `-latest`
one (app-update W-60, T5.5: a Kit tag stays rebuildable on the system release it was built on; the tools
inside an image still move, so the toolchain archive records each image's version, "The release ritual"
step 13), and each using only actions pinned to a commit (`packaging.test.ts` reads the jobs, the labels
and the action list on every PR):

- **`test-win`** — `windows-2025`, Node 24, four shards like CI's Node 24 windows legs (#458;
  app-update Δ-96, "Why the Node 24 windows legs run in four shards" above): `npm ci` → typecheck →
  build → **the full test suite**, on the first-class OS: belt-and-braces on the exact tagged commit.
- **`build-win`** — `windows-2025`, after `test-win`: `npm ci` → typecheck → the tracked-changes print
  (app-update W-17; "The update key check" below) → build →
  `npm run package:win` → `HilbertRaum-<version>-portable.exe`, then **checks the packaged app** (#769,
  blocking): `packaging.test.ts`, `third-party-notices.test.ts` and `asar-unpack-closure.test.ts` run
  against `release/win-unpacked` (`HILBERTRAUM_PACKED_ASAR` / `HILBERTRAUM_PACKED_EXE`): the layout
  model's package directories and the notices' `name@version` list against the real `app.asar`, the
  shipped `THIRD-PARTY-NOTICES.md` and `LICENSE.txt` against the committed files, the OCR worker
  closure inside `app.asar.unpacked`, and the exe's fuse wire. `HILBERTRAUM_PACKED_REQUIRED=1` fails
  the step when either path is missing, so those rows cannot skip; `packaging.test.ts` also reads the
  step itself on every PR (a workflow change first runs at a tag). Then it **checks the packaged
  app's embedded update keys and build date** on `release/win-unpacked/resources/app.asar` (app-update
  W-3, W-17, blocking; "The update key check" below). Then it **checks the packaged
  app's user-data folder** (app-update W-15, blocking): it starts the portable exe with a scratch
  drive root and no profile switch, waits for `%APPDATA%\@hilbertraum\desktop\lockfile` (the
  single-instance lock's file, present only while an instance holds that profile), and stops the
  app. Every version and every Kit on one computer shares that folder
  ([`app-updates.md`](app-updates.md) §8.7), so a build whose profile moved must not be released;
  a failure names every new lockfile and folder the start left under `%APPDATA%`. The step uses the
  runner's own profile, which is thrown away with the runner: never run it on a computer someone
  works on. `packaging.test.ts` pins the names the path derives from and reads this step too
  (that it has no `if:` and no `continue-on-error`, and that `release` needs build-win). What
  each sees: the step sees every move that also moves the lock, on Windows, at a tag or a
  dispatch. A move made after the lock was taken (a `setPath` of `appData` or `sessionData` later
  in the start) leaves the lockfile where it was, so only the pin sees it: main may call `setPath`
  for `userData`, `appData` or `sessionData` once, the dev-only `userData` one. The pins read
  source text and syntax, not what runs: an alias of `app` (`const a = app; a.name = …`),
  `Object.assign(app, …)`, `app['setPath'](…)`, and a second `package.json` brought in by
  `directories.app` or `extends` pass them, and the `localStorage` list resolves a key's constant
  by its name across the renderer's files. The step is the check on the outcome. Also fetches the win Vulkan runtime via
  `scripts/fetch-runtime.ps1` (the SAME pinned, SHA-256-verified upstream build the
  in-app engine installer fetches — `runtime-sources.yaml` first win/x64 match; not the `.sh`, which
  needs `unzip`, and Git for Windows 2.56.1.windows.2, the runner's in December 2026, has none) and zips the
  extracted install tree (`Compress-Archive`; root entry `win/` incl. the
  `.hilbertraum-runtime.json` marker) as `llama-runtime-win-x64.zip` — the mac Metal zip's twin
  (issue #102 item 1): parity for the win release + an offline/air-gapped engine install path
  without the repo scripts (unzip into `runtime/llama.cpp/`). No symlink-dereference concern on
  win (the Vulkan build carries none). A step then prints the zip's size in bytes (app-update G-27,
  T5.5: the size trend; the same step in each build leg). After its key check the leg also packs its
  electron-builder cache for the toolchain archive ("The electron-builder caches" below; the same two
  steps in each build leg).
- **`build-mac`** — `macos-15` (Apple Silicon): `npm ci` → typecheck → the tracked-changes print →
  `npm run package` (`dir` target) → **ad-hoc sign** (`codesign --force --deep --sign -`, required to launch on Apple
  Silicon) → **ditto-zip** (`HilbertRaum-<version>-mac-arm64.app.zip` — it must STAY zipped on
  exFAT, where only macOS keeps the `.app`'s framework symlinks, in its own way; the drive launcher extracts to
  a local cache) → **checks the zip as the Mac start file does** (app-update F-7, blocking: `unzip -tqq` ends
  with 0 or 1, and in the app that `ditto` unpacks from it each framework's `Versions/Current` is a link, and
  the app's own program and each helper app's may run; "What the launcher checks before it keeps an unpacked
  app" above. It runs on this job's macOS only) → **checks the signed app's embedded update keys and build date** on
  `release/mac*/HilbertRaum.app/Contents/Resources/app.asar`, before the zip is uploaded (app-update W-3, W-17,
  blocking; "The update key check" below). Also fetches the mac Metal runtime via `scripts/fetch-runtime.sh` and
  zips it with symlinks **dereferenced** (`llama-runtime-mac-arm64.zip`) so it drops straight onto exFAT under
  `runtime/llama.cpp/mac/`, and prints the zip's size.
- **`build-linux`** — `ubuntu-24.04`: `npm ci` → typecheck → the tracked-changes print →
  `npm run package` → `HilbertRaum-<version>.AppImage` (community-tested until the GPU-matrix Linux leg
  runs), uploaded, then **checks the packaged app's embedded update keys and build date** on
  `release/linux-unpacked/resources/app.asar`, which the AppImage target leaves in place (app-update
  W-3, W-17, blocking; "The update key check" below). Every later step runs after the leg's last build
  and changes no tracked file (app-update T5.5). It fetches the Linux Vulkan runtime via
  `scripts/fetch-runtime.sh` (the same pinned, SHA-256-verified build the in-app installer fetches:
  `runtime-sources.yaml`'s first linux/x64 match) and zips the install tree with links dereferenced as
  **`llama-runtime-linux-x64.zip`**, the win and mac zips' twin, and prints its size. Then it **writes
  the SBOM**, `hilbertraum-release-sbom.cdx.json` (CycloneDX JSON): `npm sbom --package-lock-only` over
  the lockfile, run with the pinned `npm@11.6.2` that this step installs for itself only (the step
  checks that `package-lock.json` is unchanged), plus hand-written components for the Electron runtime
  each app carries and every engine build `runtime-sources.yaml` pins. The SBOM is an asset of its own,
  never part of the signed payload: npm writes a timestamp and a serial number into it, so no two runs
  give the same bytes. In the pre-flight run of 2026-11-30 it held 691 npm components and 15 added ones.
- **`payload`** (app-update T5.5; [`app-updates.md`](app-updates.md) §2.4, §9.3 step 1) —
  `ubuntu-24.04`, after the three build legs, with **no tag test**, so a dispatch reaches it too. Read
  access only, no secret, and the checkout does not keep the job's token (`persist-credentials: false`).
  The checkout is full (`fetch-depth: 0` brings every `v*` tag, which the tool compares for a case-only
  twin of the version) and never sparse (`make-payload` refuses a checkout that hides a change). After
  `npm ci` and a tracked-changes print it takes the three apps from the legs' artifacts into one folder
  and runs `scripts/release/make-payload.mjs` with the committed inputs file
  `scripts/release/payload-inputs.json` (the owner's decisions for the release: `summary`, `requires`,
  `min_upgrade_from`, `engine_min`) and, as `--apply`, the apply scripts every update file carries,
  `launchers/apply/` (app-update P7; T7.13 retired T5.4's fixture stand-ins under
  `apps/desktop/tests/fixtures/release-tooling/apply/`; [`app-updates.md`](app-updates.md) §5.5). It
  uploads **`hilbertraum-release-payload.json`**, which the owner's signer rebuilds
  and signs only when it is this file byte for byte. CI never signs.
- **`release`** (needs the three build legs and `payload`; runs on a **`v*` tag push alone**, never on
  a dispatch whatever its ref, app-update T5.7 M-3) — its first step asks GitHub whether the tag
  already has a published release and **stops when it has one** (a second run would turn a published
  release back into a draft and replace its files); the line when it may go on is
  `<tag> has no published release: the draft may be written`. Any other answer, or none, fails the
  job. Then it asserts **tag == `apps/desktop/package.json`
  version** (fail fast on mismatch), downloads the artifacts the draft takes, each by its name (never
  the electron-builder caches), aggregates `SHA256SUMS.txt`, builds the release notes from the
  CHANGELOG section for the version being tagged — `## [<version>]`, with `[Unreleased]` as the
  fallback if the bump PR has not renamed it yet, so a release page shows THAT release instead of
  an ever-growing block (prefixed with the "this download is the app only — models are
  fetched separately" line, which now also points offline installers at the `llama-runtime-*.zip`
  assets, and now also says what the payload and the SBOM files are), and creates a **DRAFT** GitHub
  release with nine files attached: the three apps, the three `llama-runtime-*.zip` files,
  `hilbertraum-release-payload.json`, `hilbertraum-release-sbom.cdx.json` and `SHA256SUMS.txt` (a
  `files:` line that matches nothing fails the step, T5.7 m-2). **Every draft starts flagged
  pre-release** (`prerelease: true`, kept under G-11 (a), owner 2026-11-27; _Was:_ "`prerelease: true`
  while 0.x"): the owner unticks it only for a release offered to Kits ("The release ritual" below).
  `SHA256SUMS.txt` lists the eight other files CI made; it does not list the envelope and the update files
  the owner adds later, and no tool compares it. **The notes are fully automated below the curated block**,
  in two appended layers computed against the **latest published release** (drafts don't count, so
  an abandoned draft folds into the next tag's notes): an **"Issues resolved"** section from
  [`scripts/release-issues-section.sh`](../scripts/release-issues-section.sh) — compare
  `PREV...TAG` → each commit's associated PRs (robust against squash AND true merge commits) →
  each PR's `closingIssuesReferences` (the links GitHub tracks from "Fixes #N" keywords in PR
  bodies, so those keywords are what feeds the list); then GitHub's **generated notes**
  (`generate_release_notes: true` — "What's Changed" PR list with authors, "New Contributors",
  Full Changelog link). The issues step is best-effort: on API failure it warns and the draft is
  created without the section — notes never block a release build. The script is locally testable:
  `scripts/release-issues-section.sh HilbertraumAI/HilbertRaum master`.

**The electron-builder caches (app-update T5.7 M-4; [`app-updates.md`](app-updates.md) §9.9).** Each
build leg points electron-builder at a cache folder outside the checkout (so no tracked file changes
before the leg's last build), and after its key check packs that folder into one tar in pax form, which
keeps file modes and links (a run artifact keeps neither). It uploads the tar as the run artifact
`electron-builder-cache-win`, `-mac` or `-linux`, kept 90 days. They are inputs of the toolchain archive
and never reach the draft. What each held in the pre-flight run of 2026-11-30 (T5.8), the Linux row from
the run `47584316358` of 2026-12-05 at `b47ad36c` (members as System32's `tar.exe` lists them, `./`
included, for every row):

| Artifact's file | Bytes | Members | Top-level entries |
|---|---|---|---|
| `electron-builder-cache-win.tar` | 16,916,480 | 418 | `7zip@1.0.0`, `nsis-3.0.4.1`, `nsis-resources-3.4.1`, `downloads/` |
| `electron-builder-cache-mac.tar` | 14,804,992 | 12 | `icons@1.2.3`, `downloads/` |
| `electron-builder-cache-linux.tar` | 77,230,080 | 236 | `appimage@1.0.3`, `downloads/` |

The Linux row is the static AppImage runtime's (app-update T7.12): `appimage@1.0.3` holds the toolset's
archive `appimage-tools-runtime-20251108.tar.gz`, its unpacked folder `appimage-tools-runtime-20251108-1nlug/`
and a `.state` file, and `downloads/` that archive. The legacy toolset's `appimage-12.0.1` and
`7zip@1.0.0` are gone (the `.7z` was the leg's only use of 7-Zip; electron-builder 26.18.0 logged
`downloaded label=appimage-tools-runtime-20251108.tar.gz` and no 7-Zip line). _Was:_ the 2026-11-30 run's
legacy row, 14,376,960 bytes, 65 members, `7zip@1.0.0`, `appimage-12.0.1`, `downloads/`.

`downloads/` holds each tool's own archive in a folder named by a hash, which is not always the archive's
own sha256 (on the Linux leg `downloads/85eb772e…/` holds the toolset archive, whose sha256 is
`84021a78…`, the pin in app-builder-lib 26.18.0's `out/toolsets/linux.js`). None holds an Electron zip (electron-builder
fetches Electron through `@electron/get`, not into this folder); the toolchain archive downloads the
three Electron zips itself, by their pins. A tar far smaller than these, or with other top-level entries, means the leg wrote its cache
elsewhere: compare before archiving. To count a tar's members on Windows use `tar.exe` from
`System32` (bsdtar); Git Bash's GNU tar reads `C:/…` as a remote host and lists nothing.

**The `workflow_dispatch` pre-flight.** `release.yml` has no pull-request run, so a change to it first
runs at a dispatch or a tag. A dispatch (`gh workflow run release.yml --ref <branch>`, an outward action
the owner approves) runs the three build legs and the `payload` job and skips `release`: it publishes
nothing and makes no draft. A sound pre-flight shows:
- every job green and `release` skipped;
- the four "Show tracked changes …" steps (three build legs and `payload`) print nothing;
- the key check green on the three build legs, and on `build-mac` the step "Check the app zip as the Mac
  start file does", whose line is `unzip -tqq HilbertRaum-<version>-mac-arm64.app.zip ended with 0` (or 1);
- the three `llama-runtime-*.zip` size lines, the SBOM line and `make-payload`'s lines;
- eleven run artifacts: the three apps, the three engine zips, the SBOM, the payload and the three
  electron-builder caches;
- read by hand, since the static AppImage runtime (app-update T7.12; the workflow checks none of it), on
  the `linux-appimage` artifact's `HilbertRaum-<version>.AppImage` in a Linux shell: `--appimage-version`
  names type2-runtime `dd6cebe` (the legacy runtime names `effcebc`); `--appimage-offset` prints
  `944632`; the file's first 944,632 bytes have spike 4a's runtime sha256
  `2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d` (the same pinned archive);
  `unsquashfs -o 944632 -s` on the file shows `Compression zstd`; after `--appimage-extract`,
  `squashfs-root/HilbertRaum.desktop` holds `Exec=AppRun %U` and `squashfs-root/AppRun` the
  `unshare -Ur true` probe. `effcebc`, or `--no-sandbox` in the entry, means the toolset did not apply.
  Done first on the run `47584316358` (2026-12-05, at `b47ad36c`) in WSL Ubuntu 24.04: every value as
  above, and one start of the artifact on a scratch drive root both ways, with FUSE (fuse3, `/dev/fuse`,
  no libfuse2) and under `APPIMAGE_EXTRACT_AND_RUN=1`, `APPIMAGE` absolute, no `--no-sandbox` on any
  command line (the probe passed there).

The pre-flight of 2026-11-30 took 18 minutes (the two Windows test shards of that time 9 and 12
minutes, `build-win` 6, `build-mac` 2, `build-linux` 2, `payload` half a minute). `test-win` runs in
four shards since app-update Δ-96, with the update scripts' cmd rows: on the run `47584316358` their
Test steps took 8 min 50 s, 9 min 34 s, 11 min 55 s and 10 min 6 s (182 files each, 728 in all), and
the whole run 19.6 minutes (`build-win` 5 min 26 s, `build-mac` 2 min 9 s, `build-linux` 1 min 25 s,
`payload` 33 s). The `release` job's first step is first seen on release 1's own tag run. A failed job that shows the known Windows flake (#458) is re-run once
with `gh run rerun <run> --failed`; any other red job is read, not re-run. A re-run of a tag's run while its
draft exists finds that draft and writes its notes and its pre-release flag again, over an edit made by hand
(`action-gh-release` v3.0.6; the v2.6.2 before it left them alone; #1065): after a re-run, read the notes and
the flag again.

**The update key check: the release guard's three steps (app-update W-3, F-3;
[`app-updates.md`](app-updates.md) §2.7, [`security-model.md`](security-model.md) "Update trust").**
Each build leg runs one step, "Check the packaged app's embedded update keys (app-update W-3)", from
`apps/desktop`: `npm test -- tests/unit/updates-bundle-check.test.ts` with
`HILBERTRAUM_PACKED_ASAR` naming the `app.asar` that leg just packaged. Where each runs:
- **`build-win`**, after the #769 packaged-app check, on `release/win-unpacked/resources/app.asar`;
- **`build-mac`**, after the ad-hoc sign and the zip and before the zip's upload, on the signed app's
  `app.asar`: the step resolves `release/mac*/HilbertRaum.app/Contents/Resources/app.asar` itself and
  fails unless exactly one such file exists;
- **`build-linux`**, after the AppImage's upload, on `release/linux-unpacked/resources/app.asar`.

What it checks: the file's packed row reads every file under `out/main` in that archive (chunks and
any `.map` included) and passes only when the key-set marker is found there exactly once, in a `.js`,
`.mjs` or `.cjs` file, as one string literal opened and closed by the same quote (a byte search, not a
parse: a copy of the set without quotes, as in a plain comment, fails, while a quoted copy in a comment
or inside another string is not told apart from one in code; [`security-model.md`](security-model.md)
"Update trust"), its value reads
through the app's one key-set parser, and that value equals the checkout's `keys.json` set byte for
byte (in order too). An empty set on both sides passes, so a dispatch or walk build made before the
owner's key ceremony is fine here; refusing an empty set is the sell gate's and the pre-publish
check's (both built in P5: T5.10, T5.3). A failure names its reason: `committed-unreadable`, `marker-not-found`,
`marker-repeated`, `marker-not-in-code`, `marker-not-quoted`, `embedded-unreadable` or `keys-differ`
(with both lists of key ids). The row fails when the named archive is missing, so it cannot skip on a
build leg; on a `ci.yml` leg, where no variable is set, it is the file's one skipped row. The check
proves the literal, not what the code makes of it (owner, 2026-11-26): the code review, the key proof
and the key count cover the rest ([`security-model.md`](security-model.md) "Update trust").

**The build date, in the same packed row** (app-update W-17, F-12; [`app-updates.md`](app-updates.md)
§5.10, "The build-date step" and "The guard's build-date check"). Each build writes the release commit's
committer date into the git-ignored `src/main/services/updates/build-date.json`, which the main bundle
embeds (the age reminder and the support notices count from it); a build whose tree has tracked
changes, that is no checkout of this repository, or whose git fails writes `null` and names the
condition in one build log line. The same row then reads git's `%cI` of the checkout's HEAD itself (with
`--no-replace-objects` and `--no-show-signature`), writes it as UTC to the second, and passes only when
that text is found exactly once across the files under `out/main`, in a `.js`, `.mjs` or `.cjs` file,
with the same quote directly before and after it. A failure names its reason: `expected-unreadable`,
`date-not-found` (a build with no release date included), `date-repeated`, `date-not-in-code` or
`date-not-quoted`. It is the same step on the same three legs, no new one. So that a leg whose tree a step
changed shows why its check then fails with `date-not-found`, **each build leg first prints its tracked
changes**: a plain step, "Show tracked changes before the build (app-update W-17)", runs `git status --porcelain
--untracked-files=no` after the leg's typecheck and directly before its first build (`npm run build` on
`build-win`, `npm run package` on `build-mac` and `build-linux`), and prints nothing on a clean tree. Like the
key check, the date check proves the literal in the bundle, not what the app makes of it; a row that builds the
reader through Vite holds that part.

What a red one means (T4.3's step-placement decision and review R-8): that leg fails, and the
tag-gated `release` job, which needs all three legs, does not run, so no draft release is made. What
the run already uploaded stays downloadable from the run: the Windows portable exe and the AppImage are
uploaded before their checks (the mac zip only after its check). Those are the run's unsigned test
builds, never a release.

Per PR: `packaging.test.ts` reads the three steps on every PR (the command, each leg's archive path,
each step's place after its leg's package step, no `if:`, `continue-on-error:` or `shell:` on the step,
no `if:`, `defaults:` or `continue-on-error:` on its job, no workflow default shell, the `release`
job's `needs` and its tag-only `if:`) and the three tracked-changes prints (exactly one per build leg,
after the checkout, before every build and directly before the first, a step of a name and that command
alone), and `updates-bundle-check.test.ts`'s other rows run on every CI
leg, its `out/main` row on the bundle each leg builds before its tests. A change to the steps still
first runs at a dispatch or a tag.

The key check and the #769 step start vitest as `npm test -- <file>`, the form `ci.yml` uses, never through
npx (#1067, #1068): it runs only the tree's own vitest, so with none installed the step fails and nothing is
asked of the registry (npx asks it first, with or without `--no-install`). With one file named, a missing or
renamed file fails the step ("No test files found"). With several named (#769's three), vitest runs those it
finds and says nothing of the rest, so `packaging.test.ts` looks each named file up on every PR. It also
refuses any `npx` in `release.yml`.

By hand, after a local package build (checklist item 16 below): from `apps/desktop`, set
`HILBERTRAUM_PACKED_ASAR` to the archive and run
`npm test -- tests/unit/updates-bundle-check.test.ts`; every row passes and none skips. A package built
from a tree with tracked changes embeds no build date, so its date check fails with `date-not-found`:
build from a clean checkout of the commit.

**The workflow never publishes and never signs.** What the owner does with the draft (smoke test, sign
offline, build the update files, check, publish, check again, archive) is "The release ritual
(app-update W-23)" below. A bad build never becomes publicly linkable.

**Signing posture — staged, all via env secrets (no repo change when certs arrive):**

| Stage | Secrets (GitHub Actions → the env `electron-builder.yml` reads) | Result |
| --- | --- | --- |
| 0 — now | none | unsigned `.exe` (SmartScreen "More info → Run anyway"), ad-hoc-signed `.app` (macOS 15+: System Settings → Privacy & Security → "Open Anyway"), `SHA256SUMS.txt` as the integrity floor — flows documented in [`troubleshooting.md`](troubleshooting.md) |
| 1 — Apple | `CSC_LINK` / `CSC_KEY_PASSWORD` + `APPLE_ID` / `APPLE_APP_SPECIFIC_PASSWORD` / `APPLE_TEAM_ID` | Developer ID-signed + notarized `.app` (electron-builder auto-notarizes; `hardenedRuntime` + entitlements already wired). Also remove the `CSC_IDENTITY_AUTO_DISCOVERY: 'false'` line from `release.yml` |
| 2 — Windows | `WIN_CSC_LINK` / `WIN_CSC_KEY_PASSWORD` (OV/EV `.pfx` or Microsoft's Artifact Signing, formerly Trusted Signing, via signtool env) | signed `.exe`; SmartScreen reputation builds |

Non-clash with `ci.yml`: `release.yml` never fires on `pull_request`/`push: master` — only tags and
manual dispatch. It runs on **Node 24** (electron-builder ships its own pinned Electron runtime),
which `ci.yml`'s matrix now also covers, does **not** set the skip knobs (packaging needs the
binary), and installs with `npm ci` (lockfile-pinned — the CI half of hardening L-8). Since
Electron 42 the mechanism there differs from what this used to describe: `npm ci` downloads
nothing, and the binary reaches a release leg either lazily on the first electron-bin invocation
or — for the artifact itself — via electron-builder's own `@electron/get` fetch, which is
independent of the npm package. The outcome is unchanged. It does **not** pin the exact npm: Node 24 already bundles npm 11.x, so the `engines.npm >= 11`
floor holds there on the bundled npm; only CI installs the exact `npm@11.6.2` for its install (since
app-update T5.5 the SBOM step of `build-linux` installs that npm too, but only for `npm sbom`, after the
leg's last build: the release's own install still runs on the bundled npm). Pinning here too
would make the two installs byte-identical, at the cost of exercising a new step for the first time
on a tag (a release leg has no PR gate ahead of it) — a deliberate, registered residual.

### The update walk workflow — `update-walk.yml` (app-update W-35, P11a)

A workflow of its own, beside `ci.yml` and `release.yml`. It runs the packaged update walk
(`apps/desktop/tests/manual/update-walk.test.ts`, as it is, never a copy): real test builds of the
checkout take a real, test-signed update on GitHub's hosted runners. What the walk checks and what it
found is in [`app-updates.md`](app-updates.md) §10.4; this section is the workflow's rules as built.

| | `ci.yml` | `release.yml` | `update-walk.yml` |
|---|---|---|---|
| Runs on | pull requests, pushes to `master` and pushes to a `ci/**` branch | a tag, or a dispatch | a push to a `walk/**` branch, or a dispatch; never a pull request, a schedule or a tag |
| Does | the tests, on every leg | builds the release packages into a draft | builds three test versions and a stub that never opens, and walks updates between them |
| Required for a merge | yes (`ci-success`; on a `ci/**` push the job is `ci-branch-success`, never required) | no | no |
| Counted by | branch protection | the release ritual | `check-draft.mjs`, for a release offered to Kits |

**When it runs.** A dispatch needs the file on `master`, so before the pull request that brings a
change to the walk, the walk runs by a push of that commit to a `walk/**` branch (removed again after
the run). One run per ref at a time: a newer push cancels the older run. `check-draft.mjs` counts a
green run on a release tag's commit only when the workflow's name is `update-walk` and the run was
started by a push or a dispatch (app-update CF-92). Never rename the workflow: the name is how earlier
tags' walks are found.

**The four jobs and their rows** (the owner chose a reduced row set off Windows x64, 2026-12-15):

| Job | Runner | Time limit | Walks | Rows its check wants |
|---|---|---|---|---|
| `windows-2025` | `windows-2025`, x64 | 360 min | parts 0, 1 and 2, whole; part 8's `G0`, `EF`, `ED`, `EI` and `EG` | 29 |
| `windows-11-arm` | `windows-11-arm`, with an x64 Node (the x64 app runs under emulation) | 270 min | part 0; `G0`, `W1`, `K1` of part 1; `G0` and `F-E` of part 3 on a stand-in stick (`subst W:` over a folder of the runner's temp folder, removed again at the job's end); part 8's `G0`, `EF` and `ED` | 8 |
| `macos-15` | `macos-15`, arm64 | 360 min | part 0; `W1`, `H1`, `GB1`, `K1`, `H4-mac`; `F-E`; part 8's `RN`, `EF` and `ED`, and `XF-PIN`, `XF-R5` and `XF-RM` on exFAT disk images | 12 |
| `ubuntu-24-04` | `ubuntu-24.04`, x64 | 360 min | part 0; `W1`, `H1`, `GB1`, `K1`; `F-E`; part 8's `RN`, `EF` and `ED`, and `XF-PIN`, `XF-R5` and `XF-RM` on exFAT disk images; under the walk's own Xvfb, with xdotool | 11 |

Part 0 builds the old and the new test version, an older one with the previous AI engine (vAp) and the
stub with `scripts/release/walk-build.mjs` and signs the update files with a key made in that process
and never written. `W1` imports an update and
applies it, `K1` kills an update in the middle and recovers it, `F-E` is the fallback to the previous
version. Since app-update P8 (PR-8a) part 1 also holds the post-update rows `H1` to `H4` (the hook,
the reconcile, a damaged app, the bundle first), `GB1` ("Go back to version {n}") and, on macOS only,
`H4-mac` (the app skills from the bundle). Since P11b (PR-11b) part 1 also holds `GB2` ("Go back" writes
saved files back), and part 8 walks the AI engine after an update: `EF` installs the newer engine from
files, `ED` downloads it, `EI` cuts the install short, `EG` goes back after it, and on macOS and Linux
`RN` installs the older version's own engine twice. The three `XF-` rows walk an engine install on an exFAT
disk image the job makes, because exFAT is the Kit's file system and Linux keeps no links there (macOS kept the
engine's 18); on Linux the image is mounted by the kernel's own exFAT driver. No job starts a model: an engine row ends at the app's own check of the installed engine.

The walk steps' own time limits, in minutes: `windows-2025` part 0 35, part 1 90, part 2 45, part 8's
rows 110; `windows-11-arm` part 0 55, part 1's rows 25, part 3's 15, part 8's 90; `macos-15` part 0 45,
part 1's rows 60, part 3's 20, part 8's 45, the image rows 50; `ubuntu-24-04` part 0 45, part 1's rows
55, part 3's 20, part 8's 45, the image rows 45 (_Was:_ the job limits 225, 165, 270 and 270 minutes and
the rows 23, 5, 6 and 5, before P11b's engine rows). Part 3 as a whole (a real exFAT stick), parts 4 to 7
(sticks, a model, the AI engine, the owner) and part 8's `EP`, `MS`, `MS-K`, `TC-E` and `TB-E` (a stick, a
model, an app of each system on one drive) run on the project's own Windows PC, not here. When parts 4 to 7 run
again: [`app-updates.md`](app-updates.md) §10.4, "When parts 4 to 7 run again".

**Every job, in this order.** Checkout without a token; Node `24.24.0`, `release.yml`'s exact version (#1077),
with no npm cache; a check of Node's architecture; the runner-facts step (one `runner fact:` line per fact, the
only step that may fail without failing the job; on macOS it also runs two full-drive states of the start file's
counter and asserts nothing); `npm ci`; the cache step; the check of the cached Electron zip against the
lockfile's checksum; the walk steps, each started by `node` from the tree, never `npx`; the row check. Every
`run` step and every upload has a time limit, and each job's limit is at least the sum of its steps' limits.

**The cache step** (app-update CF-49) is the only build with the network on: the release config's own
build (`npm run package:win -- -- --publish never` on Windows, `npm run package -- -- --publish never`
on macOS and Linux, never publishing) fills the Electron and electron-builder caches. The walk's own
builds then run with every proxy variable pointed at a dead address, so a build that needs the network
fails there. The engine rows do use the network: the archives of the two pinned llama.cpp versions come
from GitHub. On Linux one more step installs Xvfb and xdotool when the image lacks them (their absence
fails the job), and ImageMagick for the walk's pictures of the display (its absence does not); another
installs `exfatprogs` when `mkfs.exfat` is missing (its absence fails nothing by itself: the image rows
then say `NOT WALKED`).

**The row check** (`scripts/release/walk-row-check.mjs <part>:<row> …`). The walk writes each row's
result into its run marker: `passed`, `failed`, or `stopped` (cut short by one of the walk's own
bounds, never a pass). After the last walk step the script reads the marker and fails the job unless
every row named for that job is `passed`. This is what keeps a `-t` filter that matches no row, or a
renamed row, from turning a job green. It reads rows of parts 0 to 8. On Linux it also fails the job for
an image row that says `NOT WALKED`, unless that runner lacks `mkfs.exfat` or the kernel's exFAT module
(P11b; _Was:_ "rows of parts 0 to 7").

**What is uploaded, and what never is.**

- The Windows jobs upload nothing. No job uses an Actions cache or an npm cache.
- The macOS and Linux jobs each upload **one run artifact, kept one day** (owner 2026-12-15), for the
  owner's walk on real hardware: `walk-<macos-arm64|linux-x64>-vA-0.1.66-e2e-vB-0.1.67-e2e-run-<run
  id>-<attempt>`. It holds a `tar.gz` of a Kit-shaped test drive of the old test version (the start
  files, the app, `config/drive.json`, the model manifests; no `updates/`), the new version's update
  file, and `SHA256SUMS.txt` (also printed in the log). On macOS the `tar.gz` also holds
  `test-drive-vAp-0.1.65-e2e/`, the same kind of drive for vAp, the version with the older AI engine,
  with vAp's model manifests (P11b T11.0b: the Mac visit's day on the older engine).
  `scripts/release/walk-artifact.mjs pack` makes it and `walk-artifact.mjs check` must pass before the
  upload.
- The same two jobs also upload part 0's app files of vB and vAp, kept one day
  (`walk-builds-<macos-arm64|linux-x64>-vB-0.1.67-e2e-vAp-0.1.65-e2e-run-<run id>-<attempt>`, P11b), after
  the same check. The project's own Windows PC packs them into the one update file for three systems.
- On a failure only, those two jobs also upload the walk's logs folders, kept one day
  (`walk-diag-<system>-run-<run id>-<attempt>`: the walk log, the timing, each start's output and, on
  Linux, pictures of the display), after the same check. Every job prints the walk log, the timing and
  the build logs into the job log when a step failed.
- Never uploaded: the signing key (it exists only in part 0's process memory), anything of the walk's
  run folder, a link, a secret. The check refuses private-key material, links and any file from a run
  folder. The workflow has `permissions: contents: read`, uses no secret and no token, and its actions
  are `release.yml`'s, pinned at the same commits.
- These are test builds with a throw-away key and their own package name
  (`@hilbertraum/desktop-walk`). A product build does not trust that key, so a walk update file
  installs on a walk build only.

**Tests that hold the workflow to this** (they run in `npm test`): `update-walk-workflow.test.ts` (the
triggers, the name `check-draft.mjs` counts, the permissions, the pinned actions, the jobs' rows and
filters, the uploads, the time limits), `walk-row-check.test.ts` and `walk-artifact.test.ts`. A change
to the workflow's steps still first runs at a push to a `walk/**` branch.

### The release ritual (app-update W-23)

This is the owner's checklist for a release. It is written from the tools as built in P5 and was
checked against the dry run of 2026-11-30 (T5.8: real CI output, a throw-away key, a practice draft
that was never published). What each tool checks and refuses is in
[`app-updates.md`](app-updates.md) §9.3. The owner approves this wording (plan T5.6).

**Who does what.** The owner tags, signs, uploads, publishes and writes to buyers. Agents draft and
check; they never hold a key, sign, tag or publish ([`app-updates.md`](app-updates.md) §9.8).

**One pre-release, then release 1.** No other version tag is cut before release 1 (the deploy stop, plan
§4 rule 6). The owner lifted the stop once, on 2026-12-22, for one unsigned DIY pre-release, `v0.1.67`,
after the app-update wave is merged into `master` ("A DIY release" below). It is not release 1. A
files-only engine release is not under the stop, because its tag does not start with `v` ("An engine
release" below). (The throw-away-key dry run's local `v` tag, in a copy cut off from GitHub and deleted
after the run, was a one-time exception the owner approved for that run, T5.8; T5.6 re-check, N-6.)

#### Numbers, kinds and channels

- **Release 1** is 0.2.0, the next minor version after 0.1.66. Its release pull request on `master` sets
  the number (plan §4 rule 12). It is the first tag whose `keys.json` holds a key; that is how the
  release tools find it.
- **0.1.67** is the one DIY pre-release before release 1. It has no key, no envelope and no update file.
- **Patch numbers** belong to the fix line `kit/<version>`, cut at the release's tag.
- **The next release from `master`** is the minor version after it.
- **A tag** is `v<version>`, in lower case. `release.yml` builds no other.
- **Three kinds of release** (the tools' `--kind`):
  - `kit`: a release of the newest line, offered to every Kit. It is signed. It becomes Latest.
  - `fix`: a fix release of an older Kit line. It is signed. It never becomes Latest.
  - `diy`: every other release. It is not signed and carries no update file. It stays flagged
    pre-release and never becomes Latest.
- **Only a Kit or fix release gets a signed envelope** (G-22 (a)). Release 1's reader accepts the
  channel `stable` only.
- **Never untick pre-release on a DIY release** (G-11 (a)). A DIY release published as a full release
  becomes Latest, carries no envelope, and points every later check at a release without one.

#### How long it takes (measured in the dry run, 2026-11-30)

| Step | Time | Whose time |
|---|---|---|
| `release.yml` builds the draft | 18 min | waiting |
| Download the run's eleven artifacts (0.6 GB) | 2 min 33 s | waiting |
| Clone the tag and `npm ci` | 11 s and 10 s | waiting |
| Sign (the checks, then two prompts) | seconds for the checks | the owner |
| Build the four update files | 8 s | the owner |
| The key proof for one key (sign, then pack) | about 2 min with the typing | the owner |
| Upload to the draft (1.43 GB, one interruption included) | about 16 min | waiting |
| `check-draft pre` (56 tags) | 49 to 53 s | waiting |
| The toolchain archive (1.35 GB) | about 3 min | waiting |

The plan's aim was "a release ritual of at most 15 minutes". Measured against it:
- **The owner's own steps hold it.** From the end of the signing to the finished key-proof file the dry
  run took 3 minutes. The tools between the smoke test and the publish click ran for under 2 minutes
  in all.
- **The elapsed time does not.** The build (18 min) and the upload (16 min for 1.43 GB on the owner's
  line) are each longer than 15 minutes on their own. A real draft already holds CI's nine files, so
  the owner uploads five (the envelope and the four update files, 0.89 GB): about 10 minutes at the
  measured rate.
- **Not measured:** the smoke test, the publish click, `check-draft post` (it downloads every published
  asset once more, about 1.4 GB, and again from the mirror) and the mirror upload.
- `check-draft` reads each tag from GitHub, about 0.9 s per tag. Its time grows with every tag.

#### Before you start: the signing computer

Check each line. The signer refuses most of them by itself; the rest only you can see.

- **Node 22.18 or newer.** `node --version`. The tools load the app's own TypeScript modules.
- **A clean shell.** None of `NODE_OPTIONS`, `NODE_PATH`, `NODE_COMPILE_CACHE`, `OPENSSL_CONF`,
  `OPENSSL_MODULES` is set. Start the tools with a plain `node` (`--no-warnings` is allowed).
- **A real, full git clone of the tag.** Not a source archive, not a shallow or partial clone
  (`--depth`, `--filter`), not a sparse checkout. A source archive builds no release date. `check-draft`
  refuses a clone that lacks the content of a tag's `keys.json` (issue #1076; T5.8 checklist, S-1; plan
  Δ-81 R10), but only in step 10, after the signing: check the clone here.
  `git rev-parse --is-shallow-repository` must print `false`, and
  `git config --get remote.origin.partialclonefilter` must print nothing.
- **A clean tree.** `git status --porcelain` prints nothing.
- **`npm ci` done in that clone.** The engine check reads `runtime-sources.yaml` with the installed
  `yaml` package.
- **The tools are the clone's own.** Run `scripts/release/*.mjs` from the tag checkout, never from
  another tree (T5.2 review, record gaps).
- **The key file** on its offline medium, and its passphrase ("The signing keys" below).
- **A computer no agent uses.** Agents never generate, hold or use a signing key
  ([`app-updates.md`](app-updates.md) §2.2, last bullet; §9.8). Sign on a computer, and in a session,
  that no agent can reach.
- **Offline whenever a key file is read.** The signer cannot tell, so this is yours to keep. The
  network is disconnected at the end of step 6 and stays off through:
  - step 7, the signing (and a second signing session, when the release needs one);
  - step 8, the update files;
  - step 9's two commands, `sign-release --key-proof` and `build-hrupdate --key-proof`, for every
    key.

  Reconnect only after the last of these, with every key file back on its medium and out of the
  computer. Nothing else in the ritual reads a key. (The dry run signed online, for practice only,
  by the owner's recorded exception; the ritual never does. T5.6 review, B-1; K1.)
- **`gh` signed in** (for the upload and the checks, not for signing).

The dry run ran in Windows Terminal with Windows PowerShell 5.1, Node 24.13.0 and git 2.55.

#### The steps (a Kit release)

Placeholders: `<version>` is the release's version, `<tag checkout>` the clone at the tag,
`<apps folder>` a folder with the three apps you tested, `<assets folder>` a folder with every file of
the draft, `<signed folder>` and `<update folder>` two new, empty folders, `<key file>` the encrypted
key file, `<run id>` the release run's number, `<mirror base>` the mirror's https address.

**1. The release bump pull request** (the owner; an agent may draft it).
- `apps/desktop/package.json`, the root `package.json` and `package-lock.json` (three places): the new version.
- `CHANGELOG.md`: rename `[Unreleased]` to the version, with its date and link.
- `scripts/release/payload-inputs.json`: the release's decisions, in one JSON object.
  - `summary`: the text the update screen shows, per language (`en` always; 1 to 400 characters each,
    plain text, no line break).
  - `requires`: the lowest system versions (`win32`, `darwin`, `linux`), when the release has floors.
  - `min_upgrade_from`: the oldest version that may update to this one, when there is one.
  - `engine_min`: per engine family, the oldest engine this version still starts. Leave it at release
    1's pins. Raising it is refused at step 10, and no flag allows it: it needs your G-35 decision
    and a tool change first. When the release pins a newer engine,
    one CI row (`packaging.test.ts`, the inputs row, which expects `engine_min` to equal the engine
    pins) turns red by design: it is changed in the same pull request, as a recorded changed
    assertion ([`app-updates.md`](app-updates.md) §9.3 step 1; T5.5 Q3). The rules are in
    [`model-policy.md`](model-policy.md) "Release rules for an engine or definitions change",
    under "`engine_min`" (T5.13). When the release pins a newer engine, check that section's "An
    engine pin bump" too, before you merge.
  - **Check both here, before the tag.** After the tag the inputs file cannot be changed: a wrong
    `engine_min` then costs the next version number.
  - **Every release offered to release-1 Kits, while a Kit may still run an older engine:** start the
    new version on release 1's engines (the same section, rule 3), and say in the release notes and
    the buyer notice that the AI engine changes and is downloaded once, online or from a file (rule
    8). Both hold for the releases after a pin bump too, since a Kit may skip releases.
- `scripts/release/supported-tags.json`: the supported Kit tags, a JSON array of
  `{ "tag": "v<version>", "first_kit_build": "YYYY-MM-DD", "support_end": "YYYY-MM" }`. Add an entry
  in the first bump after a Kit batch was built from a tag. `support_end` is the latest
  `kit-support.txt` month of any Kit built from it. Until the first batch the list stays `[]`.
- The update page, the registration page and the support contact (`shared/update-address.ts`) must answer
  before the tag, since every copy of the release names them. No test opens them: open
  `https://hilbertraum.ai/updates/from/<version>` and the registration page, and write one message to
  the contact.
- **The model catalog:** run `node --no-warnings scripts/check-catalog-drift.mjs` in a checkout of the bump
  with `npm ci` done, online (a few seconds; it downloads nothing). It asks Hugging Face whether every model
  address still serves the file its manifest pins ([`model-policy.md`](model-policy.md) "Re-verifying the
  catalog against upstream (the drift check)" says what each line means). It is right when it ends
  `OK: every live model address serves the file its manifest pins.`, exit 0. **STOP** on `DRIFT:` (exit 1):
  that model cannot be downloaded from this release. Do what model-policy.md's table says for its line, in
  this pull request, before the next bullet (a manifest is an owned file). **STOP** on `INCOMPLETE:` (exit 3)
  too: run it again; a file that stays `NOT CHECKED` is checked by hand (the same section, the two
  questions) before the tag.
- `scripts/release/owned-hashes.txt`: run `node scripts/release/owned-hashes.mjs` (about 2 minutes; it
  needs the `v*` tags, so a clone that has them) and commit the table it writes ([`app-updates.md`](app-updates.md)
  §6.3 "Its build"). The table only grows. The release workflow's payload job runs
  `owned-hashes.mjs --check` and fails the release when the committed table lacks a pair. The same
  regeneration is due in **every** pull request that changes a file the app's update owns on the drive
  (`docs/user-guide.md`, `docs/troubleshooting.md`, `PRIVACY.md`, `LICENSE`, `THIRD-PARTY-NOTICES.md`,
  `DRIVE-NOTICES.md`, the start files and `READ ME FIRST.txt` under `launchers/`, the `.yaml`, `.yml`
  and `README.md` files under `model-manifests/`), and in every merge that brings such a change in, or the freshness test
  (`owned-hashes-table.test.ts`) fails on every CI leg.
- Merge it through CI like every pull request.
- **STOP** if CI is red. Never tag a commit whose CI did not pass.

**2. Push the tag** (the owner).
```
git tag v<version> <the merged bump commit>
git push origin refs/tags/v<version>
```
- It is right when `release.yml` starts for the tag. An annotated tag works too: the tools resolve
  either kind to its commit.
- **STOP** if the tag is not exactly `v` plus the version in `apps/desktop/package.json`: the
  `release` job fails with `tag v… != package …`.
- (Not run in the dry run: no version tag was allowed at that time.)

**3. Wait for the draft** (about 18 minutes).
- Every job is green.
- The four "Show tracked changes …" steps print nothing.
- The key check is green on the three build legs.
- The `release` job's first step prints `v<version> has no published release: the draft may be written`.
- The draft holds nine files: three apps, three `llama-runtime-*.zip`, the payload, the SBOM,
  `SHA256SUMS.txt`.
- **STOP** if a job is red. Read why. Re-run only a known Windows flake, once:
  `gh run rerun <run id> --failed`. There is one: #458. Any other red row, or the same row red twice, is a
  stop. That now holds for `apply-joint.cmd*.test.ts` and `apply-script.addendum.test.ts` too: the test
  harness that made them fail by chance is fixed (#1111).

**4. Download** (the owner).
```
gh release download v<version> --repo HilbertraumAI/HilbertRaum --dir <assets folder>
gh run download <run id> --repo HilbertraumAI/HilbertRaum --dir <run folder>
```
- The first command fetches the draft's nine files. (Not run in the dry run, which had no CI-made
  draft.)
- The second fetches the run's eleven artifacts, each in a folder of its name (2 min 33 s in the dry
  run). Step 13 needs the three `electron-builder-cache-*` folders from it.
- Download the run's log archive too (the run page's "Download log archive") and unpack it into a
  new folder. Step 13 needs it.
- Copy the three apps from `<assets folder>` into `<apps folder>`.
- These artifacts and logs are kept 90 days. Step 13 must run within them.

**5. Smoke-test the three apps** (the owner).
- Test the files in `<apps folder>`, and no other copies: the signer signs exactly these.
- Run the "Manual pre-ship checklist" below: at least item 1 (the post-package smoke) and a model
  start and stop with no `llama-server` left running. (A packaged OCR run is not part of this minimum
  since 2026-07-19, when it was measured to crash the app; see the `asarUnpack` bullet above.)
- **STOP** on a failed smoke: delete the draft, fix through a pull request, and release the **next
  version number**. A `v*` tag is never deleted, moved or pushed again, and only the owner creates
  one (the owner, 2026-11-30; the tag ruleset O13 enforces it once it exists).

**6. Prepare the tag checkout** (the owner).
```
git clone https://github.com/HilbertraumAI/HilbertRaum.git <tag checkout>
git -C <tag checkout> fetch --tags --prune-tags
git -C <tag checkout> checkout --detach v<version>
git -C <tag checkout> status --porcelain
npm ci
```
- Run `npm ci` inside `<tag checkout>`. With the packages already in npm's cache,
  `npm ci --offline` does the same without the network (10 s in the dry run, "found 0
  vulnerabilities").
- `git status --porcelain` prints nothing, before and after `npm ci`.
- **STOP** if it prints a line.
- `npm ci` runs the installed packages' own install scripts on this computer. Whether the ritual
  should use `npm ci --ignore-scripts` is open and untested ("The owner's open questions").
- Now disconnect the network. It stays off until step 9 says to reconnect.

**7. Sign** (the owner, offline, with the key file).
```
node --no-warnings scripts/release/sign-release.mjs --checkout <tag checkout> --artifacts <apps folder> --apply <tag checkout>/launchers/apply --inputs <tag checkout>/scripts/release/payload-inputs.json --payload <assets folder>/hilbertraum-release-payload.json --key <key file> --out <signed folder>/hilbertraum-release.dsse.json --running <a supported version> --running <another>
```
- Run it from `<tag checkout>`.
- `--apply`: always the tag checkout's own `launchers/apply`, the folder `release.yml`'s payload job
  passes (app-update P7, T7.13; _Was:_ the fixture apply scripts under
  `apps/desktop/tests/fixtures/release-tooling/apply`, which T7.13 removed: a tag that has
  `launchers/apply` has no such folder, and both tools refuse a missing one).
- `--inputs`: always the tag checkout's own `scripts/release/payload-inputs.json`.
- `--running`: once for each supported tag in scope, as **the version without its `v`** (for the tag
  `v0.2.0`, write `--running 0.2.0`; the signer refuses `v0.2.0`). For a Kit release: every tag in
  `supported-tags.json`. For a fix release: the tags of the release's own line. None while the list
  is empty. (Passing them here shows a wrong `min_upgrade_from` or floor before the upload.
  `check-draft` in step 10 runs at least these: once release 1 exists, an empty list makes it run
  every published stable release from release 1 on below the release, so it is the stricter of the
  two; T5.6 re-check, N-3.)
- What it prints when it is right, in this order:
  - `CI's payload …: <n> bytes, sha256 …`
  - `engines llama_cpp …, whisper_cpp …, kiwix_tools …: each the tag's runtime-sources.yaml pin`
  - `the payload rebuilt from the tested files and the tag checkout is CI's payload byte for byte; its 9 members:` and nine lines, one per file
  - `HEAD … is the commit of the release's tag v<version>; the tag's keys.json, read from git at the tag, holds <n> keys`
  - `release 1's reader accepts the payload on win32, darwin, linux running …`
  - `the signing key is looked up in the tag's keys.json (<n> keys)`
  - `version <version>, channel stable, min_upgrade_from …`, then `requires …`, `engine_min …`, `summary …`
  - `type the version <version> to sign it:`
- **Read the version, the floors and the summary on the screen. Then type the version and Enter.**
  - Type only once the prompt shows. Anything typed earlier is discarded.
  - Typing that runs across the prompt is refused (`not confirmed: the text typed is not the version
    …; nothing written`). Run the command again. (Seen in the dry run, T5.8 C3, tries 2 and 3.)
- Then `the passphrase of <key file>:`. Type it. Nothing is shown.
- The last two lines:
  - `signed with the key <key id> (the tag's keys.json, key <i> of <n>)`
  - `wrote …hilbertraum-release.dsse.json: <n> bytes, 1 signature, sha256 …; release 1's reader verifies it under the tag's keys.json`
- Compare the key id with the id you wrote down at the ceremony.
- **STOP** at any other end. The signer prints one line and writes nothing. Do not work around a
  refusal: a payload that differs from CI's names the first differing field, and that means the files
  are not the ones CI built or the checkout is not the tag.
- Ctrl-C at a prompt or during the checks ends the tool (exit 130, nothing written). Ctrl-D at the
  version prompt cancels it (exit 1).
- If the computer loses power during the one write, a partial file may be left. The signer refuses to
  write over it next time: delete it and sign again.
- The signer does not warn about a release that raises a floor. `check-draft` does (step 10).
- **Only when the release needs a second signature** (a changed key set: "Rotation" below): run the
  second signing session now, before step 8, still offline. Write its result into a second new,
  empty folder, again under the name `hilbertraum-release.dsse.json`:
  `… --key <the other key file> --add-to <signed folder>/hilbertraum-release.dsse.json --out <second signed folder>/hilbertraum-release.dsse.json`.
  From here on **that** file is the release's envelope: step 8 builds from it and step 10 uploads
  it. The builder, the upload and `check-draft` must all see the same envelope; `check-draft`
  refuses update files built from another one.

**8. Build the update files** (the owner; no key needed; still offline).
```
node --no-warnings scripts/release/build-hrupdate.mjs --envelope <signed folder>/hilbertraum-release.dsse.json --artifacts <apps folder> --checkout <tag checkout> --apply <tag checkout>/launchers/apply --out-dir <update folder>
```
- `--apply`: the same `launchers/apply` the signer took (step 7).
- After a second signing session, give `--envelope <second signed folder>/hilbertraum-release.dsse.json`
  instead (T5.6 re-check, N-4).
- Run it in the same clean tag checkout the signer used: it reads back what it wrote under that
  checkout's key set. The builder does not check that the tree is clean or at the tag: keeping it so
  is your step (T5.8 checklist, S-4).
- Only when the envelope's one signature was made with `--keys-of <tag>` ("The custody case" below):
  give the builder the same `--keys-of <tag>`. Without it the builder refuses the envelope
  (`UPD-UNKNOWN-SIGNER` … `in the read-back`).
- It writes four files (8 s in the dry run):
  - `HilbertRaum_Update_<version>.hrupdate`, for all systems: the one file Kit buyers get;
  - `HilbertRaum_Update_<version>_windows.hrupdate`, `…_mac.hrupdate`, `…_linux.hrupdate`: for the
    admin section only.
- It is right when it prints, per file, `wrote …: <n> members after member 0 (…), sha256 …` and
  `…: <n> bytes (<x> GiB); <n> bytes (<x> GiB) below GitHub's 2 GiB per-asset limit`, then
  `read back: each file through release 1's reader …` and `wrote 4 update files into …`.
- Note the full file's size line for the size trend. In the dry run: 443,179,008 bytes (0.44 GB),
  1.59 GiB below the limit.
- A `warning` line about a file's size means it is at or above 1.9 GiB: the next releases need the mirror.
- **A file at or above 2 GiB** is refused (`… such a file is for the project's mirror only …`). Then run the
  command again with `--mirror-only`. The size line of such a file ends `for the project's mirror only
  (--mirror-only; O14), never a GitHub asset`. Move each file with that line into a new, empty folder,
  `<mirror-only folder>`, and put nothing else there. It is not uploaded in step 10. Steps 10 and 12 check it
  only when you pass `--mirror-only <mirror-only folder>` (#1078).
- **STOP** if it refuses. It leaves nothing behind.
- If the tool is killed, a partial file may stay under a release name. No reader takes it (it has no
  end blocks), and the builder refuses the folder next time ("holds already"): delete the file and
  run again.
- Stay offline. Do not reconnect yet.

**9. The key proof** (the owner; "The signing keys" below, "The key proof").
- The record's rule: the proof runs at release 1 and "before each release that embeds the keys"
  ([`app-updates.md`](app-updates.md) §2.8).
  (open: how that sentence is read for a later release whose key set did not change, the full proof
  again or the key count alone, O2)
- **Its first command reads each private key. Run both now, in order, still offline:** for each
  key, `sign-release --key-proof` (it reads the key), then `build-hrupdate --key-proof` (it packs
  the signed proof and reads no key) (the runbook's proof steps 1 and 2; T5.6 re-check, N-1).
- Then put every key file back on its medium and take the media out of the computer.
- **Only now reconnect the network.**
- The rest of the proof reads no key and may run online: the candidate app's own answer to each proof
  file (proof step 3) and the `Update keys` count (proof step 4).
- Finish it before the publish click (step 11).
- When step 9 does not apply to a release, reconnect here, after step 8, with the key file put away.

**10. Upload and check the draft** (the owner).
- Copy `hilbertraum-release.dsse.json` (the envelope step 8 built from: the second session's, when
  there was one) and the four update files into `<assets folder>`. It now holds
  14 files: the draft's nine and these five. Put nothing else there.
- Upload the five:
```
gh release upload v<version> --repo HilbertraumAI/HilbertRaum <assets folder>/hilbertraum-release.dsse.json <assets folder>/HilbertRaum_Update_<version>.hrupdate <assets folder>/HilbertRaum_Update_<version>_windows.hrupdate <assets folder>/HilbertRaum_Update_<version>_mac.hrupdate <assets folder>/HilbertRaum_Update_<version>_linux.hrupdate
```
- It is right when `gh` prints `Successfully uploaded 5 assets to v<version>`.
- **If the upload is interrupted:** `gh` uploads several files at once, and the half-uploaded ones stay
  on the draft in the state `starter`. `gh release view` does not show them. List them, delete them by
  id, then upload only the missing files:
```
gh api repos/HilbertraumAI/HilbertRaum/releases/<release id>/assets
gh api -X DELETE repos/HilbertraumAI/HilbertRaum/releases/assets/<asset id>
```
  Each finished asset's `digest` in that list is its sha256: compare it with the local file. (Seen in
  the dry run, T5.8 E7.) **This listing is the only check for a half-uploaded file:** `check-draft`
  reads the draft the way `gh release view` does, so it cannot see one. After any interrupted
  upload, run the listing and find no `starter` entry before you go on.
- **On the draft's page, untick "Set as a pre-release" and save the draft.** Do not publish yet.
  `check-draft` never approves a Kit or fix release that is still flagged pre-release. (The dry run's
  practice draft was made by hand without the flag, so it had no such step.)
- For a Kit release, put this line first in the draft's notes: "Kit owners: install the `.hrupdate`
  file through Settings → Updates; see https://hilbertraum.ai/updates". Offer buyers one file, the
  one for all systems. (`release.yml` does not write this line yet.)
- Fetch the tags, then run the check:
```
git -C <tag checkout> fetch --tags --prune-tags
node --no-warnings scripts/release/check-draft.mjs pre --tag v<version> --kind kit --checkout <tag checkout> --assets <assets folder>
```
- The check compares every `v*` tag's commit with GitHub's. A `v*` tag that exists only in your clone
  is refused: that is why the fetch comes first (T5.3 fix round 1, Q6).
- It takes about a minute. It stages each update file under the system's temporary folder (at least
  0.28 GB at a time) and removes it.
- **When there is a mirror-only file** (step 8): the assets folder and the draft hold the other files only
  (13, not 14, for one mirror-only file). Add `--mirror-only <mirror-only folder>` to the check. It reads that
  file as it reads the draft's update files, and needs as much free space under the system's temporary
  folder as the file is large (over 2 GiB). It is right when it also prints
  `<file name>: for the mirror only, on no GitHub release (record §9.4): <n> bytes, sha256 …` and, below it,
  the file's own "checks it on … and stages every member" line. Write that sha256 down for step 12. **The check
  cannot know of a mirror-only file you do not name.** It refuses an empty folder, a file name that is on the
  draft too, a file of another release and a file that is no `.hrupdate`.
- What it prints when it is right, in this order:
  - the supported list read at the tag (`… no supported tag yet`, or the tags);
  - `the checkout's tags read are GitHub's commits (<n> tags, …); release 1 is …`;
  - `apps/desktop/src/shared/update-address.ts at v<version>: UPDATE_ADDRESS …, REGISTRATION_ADDRESS …, SUPPORT_CONTACT …`:
    read the three, they are what the app shows;
  - `the draft v<version>: 14 assets, each the assets folder's file of that name, size and sha256`;
  - the envelope verifies, with the key sets it was verified under, by name;
  - `the draft's hilbertraum-release-payload.json (CI's payload) is the envelope's payload byte for byte`;
  - `the payload keeps the writer duties; its version was compared with <n> published releases for a case-only twin`;
  - the version and the tag, `min_upgrade_from`, and `release 1's reader accepts the payload on win32, darwin, linux running …`;
  - `the kind: a Kit release, above Latest (…) and every published stable release`;
  - `the payload's apps are the draft's assets of exactly their names, sizes and sha256`;
  - the floors (`requires …`) against the floors stated at sale;
  - `engine_min: …`;
  - four lines, one per update file: the reader "checks it on … and stages every member; the name table of … is the payload's install_as";
  - one line per `.exe`: its timestamps (today, unsigned: `no certificate table: no Authenticode signature, so no timestamp to check`);
  - the update walk's green run for the tag's commit;
  - `the link block for the buyer email …` and, below it, the address to send buyers;
  - `check-draft: make_latest: publish with pre-release unticked and "Set as latest" ticked (a Kit release; G-11 (a))`;
  - `check-draft: approved for publishing: v<version> (kit)`.
- The exit code is 0.
- **STOP** at any refusal (one line that ends `not approved`, exit 1). The common ones:
  - `… is still the placeholder …` or `… a placeholder still stands in the line …`: the tag holds an address
    the owner has not typed yet. The check refuses this for every kind, a DIY release included, and there is
    no flag for it. The tag cannot be changed: delete the draft, type the addresses through a pull request
    and release the next version number.
  - `… the checkout does not hold its content (a partial clone, or a damaged one) …`, or
    `… the checkout does not hold the tag's file list (…) …`: the tag checkout is no full clone, or git
    lost a file of it. Make it again as in step 6 and run the check again; the draft and the tag stay.
  - `… is not above Latest …`: the kind is wrong, or the number is.
  - a floor is raised: such a release is never offered to the Kit channel. It goes to a floor line.
  - no green update walk on the tag's commit. Run the walk. `--walk-waiver "<reason>"` is your
    written exception only; the reason is printed for the release record. (The walk workflow
    exists since P11a, "The update walk workflow" above. A green run on the tag's commit comes from
    a dispatch of `update-walk.yml` on that commit, once the workflow is on `master`, or from a
    push of that commit to a `walk/**` branch. Until one has run there, a run needs the waiver.)
  - a family is missing from `engines`: a breaking release. `--confirm-engine-break <family>` is your
    written decision, never a way past a mistake.
  - `engine_min` is above an earlier release's pin: also a breaking release, and it has no flag. The
    inputs file is bound to the tag, so nothing can be edited now. Delete the draft and release the
    next version number, with `engine_min` at or below the lowest pin of each family in any release
    since release 1 (for a family release 1 ships, that is release 1's pin). (Both rules: [`model-policy.md`](model-policy.md) "Release rules for
    an engine or definitions change", under "`engine_min`".)
- A warning that the version is longer than 24 bytes is no refusal, but every support-log line then
  says `version=unknown`. Prefer a shorter version.
- A release cut before any Kit batch, with the list still `[]`, is checked against release 1's key
  set, `min_upgrade_from` and floors. A correct release passes that.

**11. Publish** (the owner; the one click).
- **Before release 1's click: turn on GitHub's immutable releases for the repository** (a planned
  owner action: plan W-56, O10, "before release 1"; [`app-updates.md`](app-updates.md) §2.8, §9.9).
  With it, the files you tested and proved are the files that stay published. Without it, the key
  proof no longer binds the published files: only step 12's check, run once, would show a file
  changed after the click. (open: one check first, on a scratch repository, that a published
  release's title and notes can still be edited under the setting; the withdrawal playbook retitles
  a release)
- **Before release 1's click:** the verifier's contract vectors have passed on the release's Electron
  version (item 21 of the "Manual pre-ship checklist" below; task T11.15 runs them, not you). **STOP** if
  you have no result from it, or if one vector failed.
- A Kit release: "Set as a pre-release" **unticked**, "Set as the latest release" **ticked**. (Where
  the form shows the second box, on the draft or only at the click, was not seen in the dry run:
  check on the first real draft.)
- Publish.
- A Kit release is never re-flagged, made a draft again or deleted while its Kits are supported.

**12. Mirror, then check what was published** (the owner).
- Upload the release's 14 files to the mirror, under `<mirror base>/v<version>/<file name>` (O14).
- Then:
```
node --no-warnings scripts/release/check-draft.mjs post --tag v<version> --kind kit --checkout <tag checkout> --assets <assets folder> --mirror <mirror base>
```
- `--assets` is the folder step 10 approved, unchanged.
- **When there is a mirror-only file:** upload it to the mirror beside the others, under
  `<mirror base>/v<version>/<file name>`, and add `--mirror-only <mirror-only folder>`, the folder step 10
  read, unchanged. The check downloads the mirror's copy and compares it with your local file, since GitHub
  states no sha256 for it. It prints
  `the mirror …: <file name>, for the mirror only (record §9.4): the local file's <n> bytes and sha256 …`:
  that sha256 must be the one step 10 printed. Each download may take 30 minutes: a file of 2 GiB needs a
  line of about 10 Mbit/s. On a slower one the check ends `failed (TimeoutError)`, which says nothing about
  the file: run it again on a faster line.
- It checks that the release is published with the right flags, that Latest is this release, that
  `releases/latest/download/hilbertraum-release.dsse.json`, fetched without a sign-in, verifies and
  names this version, that every published file is the folder's and re-hashes to GitHub's sha256, and
  that the mirror holds every file with the same sha256.
- It is right when it ends `check-draft: post-publish check passed: v<version> (kit)`, exit 0.
- **STOP** if it fails. Without `--mirror` a Kit or fix release always fails: its second home is not
  checked. A wrong Latest is fixed on the release page at once ("Set as the latest release" on the
  right release), then run the check again.
- (Not run in the dry run: nothing was published.)

**13. Archive the toolchain** (the owner; within 90 days of the run).
```
node --no-warnings scripts/release/archive-toolchain.mjs --tag v<version> --checkout <tag checkout> --node-version <x.y.z> --electron-builder-cache-win <run folder>/electron-builder-cache-win/electron-builder-cache-win.tar --electron-builder-cache-mac <run folder>/electron-builder-cache-mac/electron-builder-cache-mac.tar --electron-builder-cache-linux <run folder>/electron-builder-cache-linux/electron-builder-cache-linux.tar --build-logs <the unpacked log archive> --out <a new folder>
```
- `--node-version`: the exact version the run's logs show (`node: v<x.y.z>` in a setup-node step). From the
  first tag after 0.1.67 on it is the one `release.yml` names in every job (#1077), and the tool refuses
  another; up to 0.1.67 `release.yml` asks for "24" only.
- `--build-logs`: the unpacked log archive of step 4. The tool records each runner image the logs
  show, with a log that shows it: once per image and version, not once per job (P5 exit review A L-4).
- It reaches every host the tag's pins name, read from the lockfile and from
  `runtime-sources.yaml` at the tag, plus Electron's and Node's download hosts. Today that is
  `registry.npmjs.org`, `github.com` (which redirects downloads to GitHub's own file host),
  `nodejs.org`, `download.kiwix.org` and `cdn.jsdelivr.net`. The list changes when a pin's address
  does: on a filtered network, read the yaml's `url` lines at the tag.
- It took about 3 minutes and wrote 1.35 GB in the dry run: 690 npm tarballs, 3 Electron zips, 5 Node
  files, 20 engine files, the three caches, the logs and a git bundle of the tag (69 MB).
- It is right when it ends `wrote …toolchain-archive.json: <n> files recorded, <n> parts missing`.
- One part is named missing today, and that is expected: the npm that `package.json` pins by version
  only. The walk's test-key build is named missing too when `--walk-build <folder>` is not given (the
  tool's line still says "P11a builds it"; the walk exists since P11a). For release 1, give it: the builds
  of the walk on the tag's commit. The walk's macOS and Linux jobs keep theirs one day, so copy them on the
  day of the run (T11.15); its Windows jobs upload none.
- **STOP** on any other missing part or a refusal. `<address> could not be downloaded (<reason>); nothing
  left behind` names the pin's address and what stopped the download (#1081). A network reason (`ENOTFOUND
  <host>`, a failed name lookup; `ETIMEDOUT`; `ECONNRESET`; `UND_ERR_…`): try again later. The host that
  failed may be one the address redirects to. `ENOSPC` is a full disk. Do not run it while a large upload is
  using the line.
- Store the out folder in two places: your offline copy and the mirror (O14). It holds no local path.

**14. Tell people** (the owner).
- The buyer notice, by email, with the address `check-draft pre` printed. Never link a raw file.
  (The notice's text is the owner's, drafted outside this repository.)
- For a security release, the advisory too.
- Add the release to the release record: the version, the date, the walk run or the waiver's reason,
  the full update file's size.

#### A fix release (an older Kit line; W-54)

The steps are the same, with these differences.
- **The branch.** A fix is a pull request into `kit/<version>` and, where it applies, one into
  `master`. The bump pull request and the tag are on the kit branch. `release.yml` runs for any `v*`
  tag, whatever its branch.
- **The branch rules** (the owner sets them right after `kit/<version>` is cut at the release's tag;
  O13): for `refs/heads/kit/*`, no deletion, no force push, `ci-success` required. A rule for `v*`
  tags as well. (open: the tag rule's exact restrictions, O13)
- **The supported list** is kept on the kit branch too: its bump commits carry
  `supported-tags.json` as `master`'s do.
- **Only security fixes.** No feature changes on a kit line.
- **Steps 10 and 12** use `--kind fix`. Step 7's `--running` names the line's supported versions.
- **Step 11:** "Set as a pre-release" unticked, **"Set as the latest release" unticked**. A fix
  release of an older line must never become Latest: Latest would move backwards, and the newer
  line's check would read "up to date". `check-draft post` checks that Latest is still the newer
  line's release.
- **The notes.** The generated notes compare against the latest published release, which is the
  newer line's. Edit an older line's notes by hand before publishing.
- **The walk** "Kit tag → fix tag" passes on every sold system before the release is offered. The
  walk gate and the floor refusal apply to a fix release as to a Kit release.
- **Runner retirements.** The kit branch's `release.yml` pins runner labels, which GitHub retires in
  time, and one exact Node version (its header says when to raise it). After a retirement, the first step is a
  workflow pull request on the kit branch.
- **The line follows Electron majors** (G-25, owner 2026-11-27). Electron supports its newest three
  majors only, so a line that stayed on one major would stop getting browser-engine fixes after
  months. A kit line therefore takes new Electron majors, with no feature changes, and each such bump
  is walked on three systems.
  (open: whether a line that takes Electron majors still counts as "security updates separate from
  functionality updates" under the CRA; counsel's question, O3)
- **When a line closes** (G-25, N = 6): a line closes for fixes six months after the next Kit release
  was offered to its Kits. A floor line (Kits that cannot take the next release because it raises a
  system floor) does not close that way. A closed line's tag stays in `supported-tags.json` until its
  last Kit's `support_end`, so its Kits' key set is still verified. No tool enforces the six months:
  it is this step.

#### A DIY release

- No signing, no update files, no envelope. Steps 7 to 9 and step 13 fall away. No key file is read, so the
  network stays on after step 6.
- The catalog check of step 1 (`check-catalog-drift.mjs`) applies here too: a DIY drive gets its models by
  download.
- **Before the tag of `v0.1.67`**, the one DIY release before release 1 (owner 2026-12-22), all of these
  hold:
  - `keys.json` is the committed empty set. **Never tag with a test key:** the release tools take the
    lowest `v*` tag that holds a key for release 1, and a tag is never deleted.
  - The three addresses in `shared/update-address.ts` are the real ones, and `<the update
    address>/from/0.1.67` opens in a browser and says how to move on from a copy that can't install update
    files.
  - `update-walk.yml` ran green by dispatch on `master` after the wave's final pull request, all four jobs
    (owner 2026-12-22). The run may be on the commit before the bump, which changes version numbers, texts and
    the owned-hash table only. `check-draft` asks for no walk for a DIY release, so this line is the only
    reminder.
  - `release.yml` ran green by dispatch on the commit to tag, its payload job included. Its artifact
    `mac-app` holds a Mac zip built from the same commit: the zip test below can run on it here, before the
    tag.
  - "Immutable releases" is still off. It is turned on for release 1 (step 11).
  - The `[0.1.67]` section of `CHANGELOG.md` says what it is: a pre-release without an update key. It cannot
    install update files, and a drive that runs it gets the next version by hand. It also names what no person
    has tried yet on a real Mac or at a real Linux desktop ([`app-updates.md`](app-updates.md) §10.5 "The legs
    still open"), an AI engine install from the app onto an exFAT stick there included (#1022). `release.yml`
    builds the draft's notes from this section.
- In step 5's smoke test, two more looks for `v0.1.67`: **Settings → Updates** and **Updates and help…** on the
  unlock screen both show "This copy of HilbertRaum can’t install update files." and, under "What you can do",
  the real update address.
- `check-draft pre --tag v<version> --kind diy --checkout <tag checkout>` (it reads no `--assets`).
  It checks that none of the owner's three addresses at the tag is still a placeholder (as for a Kit
  release, step 10), that the draft is flagged pre-release and that it carries no envelope and no update
  file.
- Test the draft's Mac zip by hand, on a Mac, on Linux or in a Git Bash that has `unzip` (Git for Windows
  2.56.1.windows.2 has none; `command -v unzip` tells):
  `unzip -tqq HilbertRaum-<version>-mac-arm64.app.zip; echo $?` prints 0. The Mac start file refuses a zip
  that fails this test ("What the launcher checks before it keeps an unpacked app" above).
- On the draft, write a first paragraph that says what the release is, above the block "Which file do I need?"
  that `release.yml` puts first. For `v0.1.67` it says the same as its `CHANGELOG.md` section. Then publish with
  "Set as a pre-release" **ticked**.
- `check-draft post --tag v<version> --kind diy --checkout <tag checkout>` (it refuses `--assets`).
  It checks that the release is flagged pre-release and is not Latest, that Latest still serves a
  valid envelope, and that every published file re-hashes to GitHub's sha256.
- A DIY release gets its second home too: every published release does
  ([`app-updates.md`](app-updates.md) §9.9). Upload its files to the mirror and add
  `--mirror <mirror base>` to the post check. Without `--mirror` the tool only prints a line and
  passes, so for a DIY release the mirror copy is yours to remember.
- **For `v0.1.67` this check ends red, by design:** Latest is still v0.1.66, which serves no envelope. The
  tool prints that `v0.1.67` is published as a pre-release and that Latest is v0.1.66, and then stops, before it
  hashes the files and before it reads the mirror. Those two facts are its result. Do the rest by hand: download
  the nine files without signing in, run `sha256sum -c SHA256SUMS.txt` (it lists the eight other files), compare
  all nine with the sha256 GitHub shows, and check that the releases page still marks v0.1.66 as Latest. Its copy
  in the second home may follow later, if that is not ready on the day (owner 2026-12-22). Compare that copy by
  hand with the same nine sha256. From release 1 on, the check must pass whole.

#### The first update's checklist (the first release after release 1 that Kits are offered)

Release 1 froze what a sold Kit runs during an update. These duties fall on the version that updates it for
the first time. Most have no test that reminds you. Go through them in that release's pull request, and write
beside each row what was done, or why it does not apply. The record is [`app-updates.md`](app-updates.md).

**In the new version's code, before its bump:**
1. **Done in release 1 (`0.2.0`): #1120**, the clean-up of an engine install checks the path it removes. The owner
   moved it there from this update on 2026-12-27, and `known-limitations.md` says so. What was left is its row on a
   real exFAT volume, which only a Mac can run (Windows and Linux keep no links on exFAT): it belongs to the Mac's
   late visit before release 1 (record §10.5). See that it has run.
2. **The database code runs on release 1's SQLite.** Every `CREATE` and `ALTER` text runs on exactly that
   version, inside the packaged release-1 app, in the walk of row 4 (record §7.6).
3. **Release 1's own readers accept everything this release puts on a drive**: every model file, skill and
   engine list, and the update file itself. Release 1's snapshots are committed and `RELEASE_1_TAG` is set in
   `apps/desktop/tests/integration/reader-snapshots.test.ts`, so every release-1 row runs except the document
   delete, which is never cut (a named limit; record §6.11, §10.1).
4. **The update walk runs from release 1's tag to this version**, green on every system
   ([`app-updates.md`](app-updates.md) §10.4; "The update walk workflow" above). The walk as built makes every
   version from one checkout, so it is first changed to build the old version from release 1's tag. The rows no
   hosted job runs (part 3 as a whole, parts 4 to 7, five rows of part 8) run again on the project's Windows PC.
5. **"Go back" checks its target when it is pressed.** Release 1 offers the version kept in
   `updates/previous/` without checking it (record §6.10).
6. **The app writes its own name into `updates/update.log`**, no longer `r1-app` (record §5.3).
7. **The duties of every later version were read**: the rows and paragraphs "Later writers" in the record's §2,
   §4 and §5, and §6.6, §6.11, §7.4, §7.7, §8 and §10.9. Search the record for "later writer", "every later" and
   "later start files".

**In the files the update brings:**

8. **The update scripts** keep the duties of "Every later apply script" (record §5.5): the same kind of lock,
   `started` before anything else, a file release 1 does not know in `updates/applying/` before the first
   move, and a second look at `handoff.txt` and `journal.txt` right after the lock. New in this update: where a
   forward install writes `unconfirmed.txt`, both scripts also remove `launch-count.txt` and any
   `launch-count-*.txt`. Today only "Go back" and the fallback do. If a drive is pulled in the middle of a
   fallback, a full count stays behind, and the next install of the same version is undone at one of its first
   starts although that version works (the final review, 2026-12-26). The bash lock is taken over from release 1's
   `apply.sh` as it stands, with the look at the script's own `owner` in it (#1156; record §5.5, "Lock, bash").
9. **The start files** take over what release 1's leave to later ones (record §5.2, §5.6): a start count per
   computer; a test for a running app of a second Kit, so that starts it swallows cause no fallback;
   `updates/starting-<os>` on macOS and Linux; the `blocked` and `restored` lines.
10. **`READ ME FIRST.txt` still answers release 1's three start-file messages**, which end "See READ ME
    FIRST.txt on the drive." (record §5.6, §10.9). A release-1 start file can stand beside the newer READ ME.
11. **The Mac app's zip passes the two checks of release 1's start file** on every macOS the version
    supports: `unzip -tqq` ends with 0 or 1, and the app unpacked from it has the links and the programs the
    start file looks for (record §5.6 "Later writers' duty"). A zip that fails is refused at every start.
    `release.yml`'s `build-mac` makes both checks on the zip it uploads, on its own macOS only
    (`macos-15`): the other supported versions are yours to check.

**In the documents:**

12. **A new line in `update.log`, a new reader of the update policy or a new read before the unlock** is added to
    every text that lists them: `PRIVACY.md`, `docs/user-guide.md`, `docs/troubleshooting.md`,
    `docs/security-model.md`, `docs/drive-layout.md`, `docs/data-contracts.md`,
    `docs/update-support-runbook.md`. Then the owned-hash table is regenerated.

**Before Kits are offered the update:**

13. **The real signed update file was imported into the published release-1 app** on every sold system, and the
    update ran through to the new version's confirmed start ("Manual pre-ship checklist", item 17).

**Only when the release brings one of these:**

14. **A newer engine:** every committed model was loaded once on it (#1083). The release decides how the app
    tells the user about a model the new engine cannot load, and which start arguments each engine version gets
    (record §6.5, §6.9). [`model-policy.md`](model-policy.md) "Release rules for an engine or definitions
    change", all of them; rules 10 and 11 need code first (rule 11: the knowledge-pack programs' source files are
    refreshed before the programs). The walk runs on a drive with two systems, each getting its engine by
    download and from a file.
15. **A database change that is not additive:** only after an update that already brought the migration
    framework (record §7.8).
16. **The online check for updates:** its own release conditions, and a test against the real, published
    release (record §3.1).

#### An engine release (files only; a tag that does not start with `v`)

Engine files the app downloads are hosted on files-only releases `engines-<n>`
([`app-updates.md`](app-updates.md) §9.7; [`model-policy.md`](model-policy.md) has the files and
their records). `release.yml` does not run for them.
1. Run `voice-engines.yml` at the commit that pins the files (before the wave's final merge by a push
   to a `build/voice-engines-**` branch, afterwards by a dispatch; an outward action). The commit
   must hold `scripts/release/supported-tags.json`: the later check reads it.
2. Download the run's artifacts. Check each file against the run's `voice-engines-pins.json`.
3. Create the release at the run's commit, with the tag `engines-<n>`, as a **pre-release**. Attach
   every file of the run's `engine-release` artifact: the voice-engine archives, their source
   archive, the re-hosted files and `voice-engines-pins.json`. Never attach the three upstream
   llama.cpp archives the run still collects: they carry `llama-connect` (T5.14b changes the job).
   Publish it once. (P5 exit review B M-1; _Was:_ "every file the app's engine list will name, and
   the pins file", which left off the source archive.)
4. Never change a published engine release. A later build goes on `engines-<n+1>`.
5. Upload the same files to the mirror, then
   `check-draft post --tag engines-<n> --kind diy --checkout <clone> --mirror <mirror base>`. That
   check needs release 1 as Latest. For an engine release published before release 1 (`engines-1`:
   the 12 files it holds today, its pins file among them as published), run it right after release
   1's own step 12, before any Kit is sold.

**When the files belong to an engine pin bump.** What a pin bump must check is in
[`model-policy.md`](model-policy.md) "Release rules for an engine or definitions change" (T5.13).
These of its steps belong to the engine release:
- **Before step 1: vet the upstream release.** Three checks from the G-28 research report, rule 5
  (PA-316), and the member list (Δ-85):
  - Known vulnerabilities: read what is published against that upstream release and the components
    its archives bundle.
  - Provenance: the tag points at the commit the bump names, and each archive's sha256 is the one
    upstream's release page states and the one your own download gives.
  - A malware scan of every archive and the files in it.
  - The member list: list every member of each archive and compare the list with the last pin's and
    with the licence record. A program the record says we never convey means: do not host that
    archive as it is.

  Keep a record of what you checked and found. If a file we signed ever turns out bad, that record
  is the evidence that separates bad luck from intent. (open: where the record is kept, its format,
  and the scanning tool)
- **A llama.cpp bump re-makes the macOS and Linux archives** without `llama-connect`, for as long as
  upstream's archives carry it. The tool is T5.14b's change of the `rehost` job (P11c). It is not
  built: until then the llama.cpp entries keep upstream's addresses.
- **The Windows signing run comes before step 3: files are signed before they are published. It is
  not built.** It is T5.14b's (P11c,
  once the code-signing certificate exists), with its "signature added, code unchanged" notices.
  Until then the Windows engine files stay upstream's, at upstream's addresses, and this step falls
  away.
- **Sign the engines on a different day from the app.** Then a revocation of one day's signing
  certificate, after a bad engine file, does not take the app's signature with it (the G-28
  research report, rule 6 (PA-316)). (This applies once the signing run exists.)
- **Step 5, the mirror upload, is part of every engine release.** A pin bump is not done before the
  mirror holds the files and the check has passed.
- **Then the app's side.** The pull request that points `runtime-sources.yaml` at the new files
  carries the licence rows and the regenerated `DRIVE-NOTICES.md`. Since app-update P8 it also keeps
  that section's rules 10 to 14, which come from the pin folders the app installs after an update:
  the notices keep every pin a Kit may still carry, a pin of at most 16 bytes, distinct archive names
  for one family's builds on one system, and each build's `size_bytes` equal to its archive's length.
  A `kiwix_tools` bump also makes the tools updatable in the app, and before that the app's refresh
  of their source bundle is built (source first, B3). The release that ships it, and every
  later release while a supported Kit may still run an older engine, tells Kit owners that the AI
  engine changes and is downloaded once, online or from a file: in the release notes and in the
  buyer notice (step 1 of the Kit release).

#### Building Kits from a release (P11c's checklist; the step as the sell gate needs it)

- At a git checkout of the release tag: `npm ci`, then `npm run build`. The gate tool this builds
  (`out/tools/assert-commercial-drive.mjs`) carries that checkout's `model-manifests/`, `app-skills/` and
  version, and since app-update P8 (T8.9) a Kit whose two folders are not exactly those files, or whose
  version is another, is refused: a tool built from any other checkout cannot pass a Kit of this release.
  A file whose name starts with a dot in either folder of the checkout is copied by `prepare-drive` but
  not carried by the tool, so the gate refuses it; keep none there.
- Download the three apps and `hilbertraum-release.dsse.json` from that **published** release.
- Hand them to `build-commercial-drive` as `-AppArtifact` and `-ReleaseEnvelope` ("The
  `build-commercial-drive` master pipeline" above).
- Build every Kit into a fresh target, never from an older master drive (T5.14 review, F5).
- No Kit is sellable before the key ceremony (O2) and the Windows code-signing certificate (O6).

#### The yearly rebuild drill (O16)

- Once a year, for every supported `kit/*` branch: a green `release.yml` dispatch build and an update
  walk, made from that tag's toolchain archive (step 13), not from the live internet.
- The archive's git bundle gives the tag's tree, clean:
  `git clone --branch <tag> <archive>/source/<tag>.bundle <folder>`.
- The archive is not a rebuild. Only the drill shows that a Kit tag can still be built.
- A drill that fails is filed as an issue.
- The drill's own checklist is the owner's, drafted outside this repository. The first drill's date
  goes into the release record. (The walk is built, "The update walk workflow" above; no drill has been run
  yet, since no `kit/*` branch exists.)

#### A dry run

A practice run with a throw-away key exists: `check-draft --help` documents its override. It is not
part of this checklist, it approves nothing (a passing dry run ends with exit code 3), and it refuses
every tag that starts with `v`. It refuses a placeholder address as a real check does, so its tag's tree
must hold three typed addresses.

#### The owner's open questions

Each has a recommendation. None blocks the tools. The recommendations for the key questions (O2)
are proposals: the owner decides them at the key ceremony (the owner, 2026-11-30).

- **Immutable releases: one check before turning them on.** Turning the setting on before release 1
  is planned, not open (plan W-56, O10; step 11). With it, a published release's files cannot be
  added, replaced or deleted, and its tag cannot be moved. This ritual uploads everything to the
  draft before the click, so the setting blocks no step. It blocks repairing a published release: a
  missing file then needs a new version, which is the intent. `engines-1` was published without it.
  (open: whether a published release's title and notes can still be edited under the setting, which
  the withdrawal playbook needs) **Recommendation:** try it once on a scratch repository, then turn
  the setting on before release 1 and before `engines-2`.
- **The key proof at later releases** (O2). The record says "before each release that embeds the
  keys". (open: how that is read when the key set did not change) **Recommendation:** the full proof
  at release 1 and at every release whose `keys.json` changed; the key count at every release.
- **Proving the succession key again after its hand-over** (O2). The succession key stays with you
  until release 1's proof has passed; then it goes to its custodian ("The ceremony" below). A later
  release that changes `keys.json` and still holds that key needs it proved again. (open: recall
  the sealed file for it, or re-use a proof made before the hand-over) **Recommendation:** keep the
  succession key's signed proof envelope from release 1 (it is no secret and installs nothing; never
  upload it), and at the later release pack it again with `build-hrupdate --key-proof` and import
  it into the new candidate. That reads no private key, so the sealed file stays where it is. Not
  tried yet: run it once at the next dry run. Recall the key only if that check fails.
- **`npm ci` runs the packages' install scripts on the signing computer** (T5.6 review, gap 6).
  `npm ci --ignore-scripts` would not run them, and one workflow of this repository already
  installs that way. It is untested for the release tools: the dry run ran the scripts. **Decided
  (the owner, 2026-11-30):** `npm ci --ignore-scripts` is tested on a scratch clone before release
  1's first signing; if the signer, the builder and `check-draft` run the same, it becomes the
  ritual's command in step 6. Until then step 6 keeps plain `npm ci`.
- **A compromised or lost key** (O2), each marked in the runbook below: who decides that a key
  counts as compromised; whether a new key is made and added in the same release; when the
  succession key may sign and who may ask its custodian for it. **Recommendation:** you alone
  decide a compromise, at the first sound doubt; the release that drops a key adds its replacement
  in the same step, so the set stays at three; the succession key signs only when both other keys
  are lost or compromised, or when you can no longer act, and only you or the person the
  succession file names may ask for it.

### The signing keys: ceremony, rotation and compromise (runbook draft, K3)

_Status: a draft, written before the key ceremony (K3). The owner approves it. Nothing here names a
real key. Decisions the ceremony still makes are marked `(open: …)`._

The design is in [`app-updates.md`](app-updates.md) §2.1, §2.2, §2.7 and §2.8. This is what the owner
does.

#### What the keys are

- **Three Ed25519 keys** (K2): the **active** key signs every routine release, alone. The **standby**
  key takes over when the active key is lost or compromised. The **succession** key is a cold key,
  held by a second custodian once release 1's key proof has passed, never used for a routine
  release.
- **Any one of the three signs alone** (K1). A release-1 Kit accepts a signature from any key it
  embeds.
- **No key can be withdrawn from a sold Kit.** Each key is trusted for that Kit's whole support
  period. Offline custody is the whole defence.
- Which key is active, standby or succession is written in this runbook's record and the succession
  file. `keys.json` holds no role.

#### Custody (K1)

- Each private key is a password-protected key file on its own offline medium, with sealed backups,
  held by the owner.
- Never on GitHub. Never in CI (K1). Never on a computer an agent uses: agents never generate, hold
  or use a signing key ([`app-updates.md`](app-updates.md) §2.2, last bullet; §9.8).
- A key file is read only on a computer that is offline: at the ceremony, at a signing, and at the
  key proof's two commands (the ritual, "Before you start").
- The succession key's sealed file is with a second custodian (a notary, a bank box or counsel),
  **from the moment release 1's key proof has passed for all three keys, not before** ("The
  ceremony", step 5). Its password is kept somewhere else and named in the succession file. So
  nobody but the owner signs alone. (open: who the custodian is, O2)
- The keys sign release envelopes only, through `sign-release.mjs`. Never a file, a commit, a tag or
  a challenge directly.
- **No private key is destroyed while a supported release embeds its public half.**

#### The ceremony (O2)

1. Use a computer that is offline. (open: which computer and which media, decided at the ceremony, O2)
2. Make three Ed25519 key pairs. (open: the tool that makes them, decided at the ceremony, O2)
3. Store each private key as a key file the signer accepts. The signer refuses any other:
   - an encrypted PKCS#8 file in PEM form;
   - encrypted with PBES2, AES-256 (CBC or GCM mode);
   - its password stretched with PBKDF2 and HMAC-SHA-256 (or -384, -512);
   - an iteration count from 2,048 up. A higher count is the ceremony's choice. (open: the count, O2)
   - never an empty password;
   - an Ed25519 key.
4. Write down each key's id and its role. The id is the SHA-256 of the key's public form, 64 hex
   digits ([`app-updates.md`](app-updates.md) §2.7). The signer prints the id it signed with, and the
   sell gate prints the first 8 digits of each key a Kit's tool embeds.
5. Make the sealed backups. **Keep the succession key's sealed file yourself for now.** It goes to
   its custodian only after release 1's key proof has passed for all three keys (step 9 below).
   The reason: the proof needs each private key once more, and it cannot be made at the ceremony.
   The signer signs a proof only on a checkout whose HEAD is a `v*` tag whose `keys.json` already
   holds the key, and that tag is release 1's ([`app-updates.md`](app-updates.md) §2.8: one proof
   per key held, three). Handing the key over earlier would stop release 1 (two proofs against a
   count of three) or force an unplanned recall of the cold key (T5.6 review, M-1).
6. **With each key, before it leaves the ceremony computer** (O2's written step): make one
   signature, and check that the key's public half verifies it and refuses it for a second,
   unrelated message. Keep the result for the keys' pull request. Like every signature these keys
   make, it is over `DSSEv1` PAE bytes, never over a file or a challenge directly (§2.2), and its
   payload is no release: no payload a build would install, as the key proof's payload is none
   (T5.6 re-check, N-2).
   (open: the tool for this step, decided at the ceremony, O2)
7. Put the three **public** halves into
   `apps/desktop/src/main/services/updates/keys.json`, through a release pull request on `master`,
   after the wave's final merge ([`app-updates.md`](app-updates.md) §9.2). The file's form is in §2.7.
   The pull request states, for each key, step 6's result: it verifies its ceremony signature and
   refuses the second message. That catches a mistyped public half before release 1's tag, not only
   at its proof. CI refuses a weak key, one of the published test keys and a key a test vector names.
8. Until that pull request, the production key set stays empty, and no Kit can be built.
9. **After release 1's key proof has passed for all three keys** ("The key proof" below): hand the
   succession key's sealed file to its custodian, and put its password where the succession file
   says.
   (open: how a later change of `keys.json` proves the succession key again, by recalling it or by
   re-using a proof made before the hand-over, O2; the recommendation is in the ritual's "The
   owner's open questions")

#### The key proof (before release 1 is published)

The proof shows that the release candidate trusts exactly the keys you hold. Run it on the candidate:
the tag checkout of step 6 of the ritual, clean, with `npm ci` done.

**Step 1 reads a private key (step 2 packs its result and reads none). Run both offline**, directly after the release's signing and the
update files (the ritual's steps 7 and 8), before the network comes back. Steps 3 and 4 read no key
and may run online (K1; T5.6 review, B-1).

For each key you hold, with `<n>` = 1, 2, 3 (at release 1 you still hold all three: "The ceremony",
step 5):

1. Sign a proof file's envelope:
```
node --no-warnings scripts/release/sign-release.mjs --key-proof 0.0.0-keyproof.<n> --checkout <tag checkout> --key <key file n> --out <proof folder>/keyproof-<n>.dsse.json
```
   It is right when it prints:
   - `KEY PROOF: this file proves one signing key on the release candidate (record §2.8); it installs nothing: never upload or publish it`
   - `HEAD … is the commit of the release tag v<version>; the tag's keys.json, read from git at the tag, holds 3 keys`
   - `key proof 0.0.0-keyproof.<n> for the candidate <version>: release 1's reader answers UPD-SAME-OR-OLDER on win32, darwin, linux`
   - the prompt `type the version 0.0.0-keyproof.<n> to sign it:`, then the passphrase prompt
   - `signed with the key <key id> (the tag's keys.json, key <i> of 3)`
   - `wrote …keyproof-<n>.dsse.json: <n> bytes, 1 signature, sha256 …`
   - `KEY PROOF: written; the candidate must answer it "same or older" (UPD-SAME-OR-OLDER); never upload or publish it`
   - **STOP** if it says the commit is the commit of two release tags.
2. Pack it:
```
node --no-warnings scripts/release/build-hrupdate.mjs --key-proof --envelope <proof folder>/keyproof-<n>.dsse.json --checkout <tag checkout> --out-dir <proof folder>
```
   It is right when it prints:
   - `wrote …HilbertRaum_Update_0.0.0-keyproof.<n>.hrupdate: member 0 alone and the end blocks, <n> bytes, sha256 …`
   - `read back: release 1's reader (updates/bundle.ts) verifies member 0 under the checkout's keys.json (3 keys) and answers UPD-SAME-OR-OLDER on win32, darwin, linux running the candidate <version>, never "checked"; …`
   - `wrote 1 key-proof file into …: never upload or publish it (record §2.8)`
   - **STOP** at any other answer. "Checked" would mean the file installs. An unknown signer means the
     candidate does not hold this key.

When steps 1 and 2 are done for every key: put the key files back on their media, take the media out,
and only then reconnect the network.

3. Import the proof file into the candidate app itself, on each system you sell: the draft's own file
   whose sha256 is the signed payload's entry (for a Windows Kit, the signed `.exe`). It must answer
   that the update is the same or older than the installed version. It reaches that answer only
   after the signature verified.
   - This step is first possible on release 1's candidate. A build made before the ceremony embeds
     no key and answers "not available in this build" before it reads the file. The import screen is
     PR-6b's.

Then, once:

4. **The key count.** Start the candidate. Its log line `Update keys` must show `valid` true and a
   `count` equal to **the number of keys you proved**: three. Not the count in `keys.json`: an extra
   key there would match its own count. A committed key you hold no private half of gets no proof
   file, and that stops the release. Then compare the count with the number of keys in the
   committed `keys.json` as well: the record keeps that as a second comparison
   ([`app-updates.md`](app-updates.md) §2.8, Δ-77). All three numbers are equal: proved, logged,
   committed.
5. **A second message, as a belt.** Each proof signature must be refused for a second, unrelated
   message. (open: the tool for this check, decided at the ceremony, O2)
6. **Weak keys** are refused earlier, by the app's key reader and by CI. Step 5 does not catch every
   weak key; it stays as a belt.
7. Never upload a proof file. Delete the packed proof files when the release is published.
   (open: whether the succession key's signed proof envelope is kept for a later proof, O2; "The
   ceremony", step 9)
8. At release 1, when all of this has passed for all three keys: the succession key goes to its
   custodian ("The ceremony", step 9).

The proof files show that every key you proved is embedded. Only the count shows that no other key
is.

#### Rotation (a release that changes the key set)

- A release's key set is the `keys.json` at its tag. A Kit that updates to it trusts that set from
  then on.
- **Every key set a supported Kit may embed must verify at least one signature of the release.**
  `check-draft pre` is the authority: it verifies the envelope under the key set of every supported
  tag and of every published stable release in between, and names the sets.
- A routine release is signed by the active key alone. When the release's own set and an older
  supported set share no key that signs, the envelope needs a second signature. Add it in a second
  offline session, with the other key file:
```
node --no-warnings scripts/release/sign-release.mjs <the same options as the first session> --key <the other key file> --add-to <signed folder>/hilbertraum-release.dsse.json --out <second signed folder>/hilbertraum-release.dsse.json
```
- **Where it goes in the ritual:** between step 7 and step 8, still offline. `<second signed folder>`
  is a new, empty folder: the signer never writes over a file, so the two-signature envelope cannot
  take the first one's place.
- **Its file is the release's envelope from then on**, under the same name
  `hilbertraum-release.dsse.json`. Step 8 builds the update files from it, step 10 uploads it. The
  builder, the upload and `check-draft` must all see this same file: `check-draft` refuses update
  files whose first member is not the draft's envelope.
- The signer checks that every signature already there verifies, and that the payload is CI's, byte
  for byte.
- A release whose `keys.json` changed embeds its keys anew: the key proof runs for it
  ([`app-updates.md`](app-updates.md) §2.8).

#### The custody case (a signature by a key the release's own set no longer holds)

- `--keys-of <tag>` tells the signer to look the signing key up in the `keys.json` of an older
  release tag of the clone, not in the release's own. Use it when older supported Kits still need a
  signature from a key that the new release's set dropped.
- The tag must be a `v*` tag of the clone and not the release's own. The signer prints which key set
  it used.
- The signer does not check that this tag is still supported. `check-draft` stays the authority.
- The update-file builder (step 8) takes the same `--keys-of <tag>` (#1074), with the same refusals, and reads
  its files back under that tag's `keys.json`. The option changes no byte of a file. The builder prints the set
  it used, and that this shows nothing about a supported version: `check-draft pre` refuses the release when a
  supported tag's key set verifies no signature of it.
- **Read the builder's `warning` line.** `no key of the checkout's own keys.json … verifies member 0` means
  that the release's own key set holds no key that signed it. Such a release reaches older Kits, but the new
  version cannot verify its own release after the update, and the sell gate builds no Kit from it.
  `check-draft` does not repeat this warning. To end it, add a signature by a key of the release's own set
  (`--add-to`, "Rotation" above) and build again without `--keys-of`.

#### A lost key

- The active key is lost (not stolen): the standby key signs from now on.
- Keep the remaining private keys. Nothing is destroyed.
- (open: whether and when a new key replaces the lost one in a later release's `keys.json`, O2)

#### A compromised key

What is true, so the steps make sense:
- A stolen key can sign a release that every Kit embedding it accepts. Such a release can embed any
  keys. A second signature for key changes would not stop it.
- Dropping the key in a later release protects only the Kits that install that release and stay on
  it.
- **"Go back to version …" to a version that still embeds the dropped key trusts it again.**
- So speed and offline custody are the defence.

What the owner does, in this order:
1. Stop using the key. The standby key signs from now on.
   (open: who decides that a key counts as compromised, O2)
2. Release, as fast as the ritual allows, a version whose `keys.json` drops the compromised key.
   Sign it with a key the sold Kits embed and the release's own set holds. Run the key proof.
   (open: whether a new key is made and added in the same release, O2)
3. Tell buyers: the advisory and the buyer email. Say plainly: install this update, and do not use
   "Go back" to an older version afterwards.
4. Keep every remaining private key. No private key is destroyed while a supported release embeds
   its public half.
5. If a forged release appeared on GitHub, follow the GitHub-compromise runbook and the withdrawal
   playbook ([`app-updates.md`](app-updates.md) §9.9; drafted outside this repository).
- (open: when the succession key may sign, and who may ask its custodian for it, O2)

## Manual pre-ship checklist (real hardware — not covered by CI)

The green gate (`typecheck`/`test`/`build`) runs on mocks with zero weight files, so real-runtime /
real-drive behaviour never shows up in CI. Before any drive ships (commercial or a DIY hand-off),
run one real-model session covering the items below.

These sessions create a workspace, documents and logs, and every start writes `updates/update.log`.
Run them on a scratch drive, not the Kit that ships. If they ran on the Kit, wipe it afterwards
(delete everything inside `workspace/` and `logs/` but keep the two folders, delete the `updates/`
folder, and delete `config/workspace.json`, `config/working-copy-lost.json`
and any `.<suffix>` copy of either), then run `build-commercial-drive` with `-VerifyOnly`
(`--verify-only`) again: the sell gate names every file the wipe missed (#893). `-VerifyOnly` writes
nothing, so if the session changed an app, a start file or an engine on the Kit, write the release
record again first (`node --no-warnings scripts/lib/write-drive-release.mjs --target <drive>`, see
"Apps copied by hand" above); never touch `config/kit-support.txt`. On a Mac, Finder
writes a `.DS_Store` into each folder you open on the stick, and macOS writes `._<name>` companion
files beside files it copies or tags there (exFAT keeps no extended attributes); the gate counts
both. Delete them too before that final check, or do not browse `workspace/` and `logs/` in Finder.

1. **Post-package smoke on the produced `.exe`:** import a PDF, a DOCX, and a CSV; create + unlock
   an encrypted workspace (exercises the externalized parser libs and `@noble/hashes` argon2id,
   which only fail at runtime if packaging missed them).
2. **Switch models mid-load and quit mid-load** — confirm no orphaned `llama-server` process
   survives (Task Manager / `ps`).
3. **Import a 50+-page DOCX**, and **lock the workspace during an import** — confirm the import
   stops cleanly and the stuck rows are re-indexable after unlock.
4. **A > 2 GiB workspace:** lock/unlock round-trip (exercises the streaming file crypto + chunked
   shred).
5. **Models / Chat screen latency** with real multi-GB GGUFs on the drive (exercises the checksum
   cache — screens must not re-hash weights per navigation).
6. **The spec §17 USB demo** on a fresh laptop with Wi-Fi off, plus the **second-laptop
   continuity check** (same encrypted workspace under a different drive letter/mount).
7. **The GPU hardware matrix** (canonical list in BUILD_STATE §5): discrete
   NVIDIA/AMD happy paths, Iris-Xe-only laptop (no profile bump), no-GPU/RDP silent CPU,
   pre-Vulkan-1.2 degradation, the mid-generation driver-crash auto-fallback, and the
   machine-move re-probe (1↔4). Measured tok/s feed the release notes.
8. **(If a vision model ships)** open **Images**, analyze a **PNG** and a **JPEG** from the
   produced `.exe` (the `vision-smoke` harness covers the runtime mechanics; this is the
   packaged-app pass) and confirm the calm unavailable state on a drive with **no** vision model.
9. **One exFAT crash-cut before the first kit ships (#243; owner decision #223, 2026-09-03;
   repeating it per shipping platform is recommended, not ruled):** on a **scratch** exFAT kit —
   never the kit that ships or a drive holding the only copy of a workspace, since a hard unplug
   can leave `FOUND.000`/repaired files behind — unlock an encrypted workspace large enough that
   the lock takes several seconds (item 4's > 2 GiB workspace pairs well), start **Lock now** and
   hard-unplug the drive during the lock (no safe eject). Quit or kill the still-running app
   instance BEFORE re-plugging and relaunching (it is holding a vanished volume). Re-plug, let
   the OS scan if it asks, relaunch and unlock. **Pass** = the workspace opens cleanly in either
   of two states: at the last successfully locked snapshot (a cut in the rename window, the
   documented exFAT case), or with the cut session rolled forward through `.recovery` (a cut in
   the encrypt phase — the failed-lock signature, `security-model.md` "Lock failure &
   durability"); a `vault_recovery_blocked` refusal is a retry-on-next-unlock, not a failure.
   **Fail** = a workspace that refuses every unlock or opens torn. The unplug lands at an
   arbitrary point of the lock, so record the outcome as evidence, not a proof. Record machine,
   OS, date and outcome in the release notes (`drive-layout.md` **Filesystem** for the caveat).
10. **Scheme and fuse verification on each shipping platform (#560, #562):** run
   `scripts/verify-mac-build.sh` on a Mac, and on Windows and Linux start the packaged build with
   `--remote-debugging-port` on a scratch drive root and run `scripts/lib/packaged-app-probe.mjs`
   against it (next section).
11. **The `app.asar` layout model against a real archive (#548).** `release.yml`'s build-win runs it on every Windows
   build it packages (#769, "The release workflow" above): check that step passed. (The update key check runs on all
   three legs: item 16.) By hand, after an electron-builder
   bump or a local `npm run package:win`, from `apps/desktop`: set `HILBERTRAUM_PACKED_ASAR=release/win-unpacked/resources/app.asar`
   and `HILBERTRAUM_PACKED_EXE=release/win-unpacked/HilbertRaum.exe`, then
   `npm test -- tests/integration/packaging.test.ts tests/integration/third-party-notices.test.ts tests/integration/asar-unpack-closure.test.ts`.
12. **The menu and DevTools of the packaged build (#912).** On Windows and Linux the window has no
   menu bar, and Alt does not bring one up. Ctrl+R, Ctrl+Shift+R and Ctrl+Shift+I do nothing (no
   reload, no developer tools). Ctrl+= and Ctrl+Shift+= zoom in (on a German keyboard, Ctrl and
   the `+` key), Ctrl+- zooms out, Ctrl+0 resets, F11 toggles full screen, Ctrl+M minimizes, and
   Ctrl+W closes through the save before closing. On Linux, Ctrl+Q quits. On a Mac: ⌘C and ⌘V
   work in a text field, ⌘Q quits through the save before closing, and ⌘R does nothing. The
   off-screen real-Electron row (`tests/integration/app-menu-electron-smoke.test.ts`) presses the
   Windows keys against the production menu with `webContents.sendInputEvent`, but only a packaged
   build and a physical keyboard prove the shipped binary.
13. **A download behind TLS inspection, and the fuse wire (#564).** Decode the packaged binary's
   fuse wire ("Electron fuses" above; `000011001` for 45.8.3). Then, on a computer whose antivirus or
   proxy re-signs HTTPS (Norton's web protection does), start the packaged build with
   `NODE_EXTRA_CA_CERTS` removed from its environment and begin one in-app download from github.com
   or huggingface.co: the AI engine or a model, not an OCR file (jsDelivr is not re-signed by
   Norton, so it proves nothing). It must get past the first megabytes; cancel it then. The app's
   log then holds the line "Download trust: the system certificate store is trusted too". Before
   #564 such a download failed with "fetch failed".
14. **The name the user-data folder derives from, in each built `app.asar` (app-update W-15).**
   Every version and every Kit on one computer shares one profile folder
   (`%APPDATA%\@hilbertraum\desktop` on Windows), named by the packaged `package.json`:
   `productName` if present, else `name` ([`app-updates.md`](app-updates.md) §8.7). For each built
   archive (`release/win-unpacked/resources/app.asar`, the `.app`'s `Contents/Resources/app.asar`,
   `release/linux-unpacked/resources/app.asar`), from a **new, empty scratch folder per archive**
   (the command writes a file named `package.json` into the current folder, over one that is
   there), with the repo's own installed tool named by its path:
   `node <repo>\node_modules\@electron\asar\bin\asar.js extract-file <path to app.asar> package.json`.
   Not `npx asar`: outside the repo, or in a folder that holds a `package.json`, npm no longer finds
   the repo's copy and asks the registry for a package of that name. **Pass** = the extracted file's
   `name` is `@hilbertraum/desktop` and it has no `productName`. On Windows, `release.yml`'s
   build-win also reads the path itself from a start of the built exe ("The release workflow"
   above): check that step passed.
15. **The portable stub's hold on the drive-root exe, after every electron-builder, NSIS or
   Electron major bump (app-update W-21).** An update's apply waits until the exe on the drive is
   free, by the start files' write-open probe ([`app-updates.md`](app-updates.md) §5.5, §5.6), and
   the time it allows rests on what the stub was measured to do. Re-measure on the built portable
   exe, 3 runs on an NTFS volume, with nothing else of HilbertRaum running:
   `powershell -NoProfile -File scripts\release\run-hold.ps1 -Exe apps\desktop\release\HilbertRaum-<version>-portable.exe -WorkDir <scratch folder>`
   (the script's header lists the other parameters; it starts the app with a scratch drive root and
   a scratch profile, and deletes nothing). The exe it measures is its copy in the scratch drive
   root: when a file of that name is already there (an earlier run's, with the same name after such
   a bump) and its sha256 differs from `-Exe`'s, the script stops with exit 5 and replaces nothing;
   use a new `-WorkDir`. Each run of the script writes a log folder of its own,
   `<WorkDir>\logs\hold-<UTC start time>\`, whose `run.log` records both sha256 values. **Pass**
   (the script prints `PASS` and exits 0) = in every run the probe reads "held" while the app runs,
   the unpack folder is absent when the probe first reads free, and the probe reads free at most
   1.5 s after the window was closed (WM_CLOSE); the `PASS` line names that rule and marks a limit
   other than 1500 ms. Record the run log's `probe_free_end` line and, for comparison with the
   first measurement, its `app_exit`, `rename_ok` and `stub_exit` lines. **Which starting point
   each number has:** every line of the run log counts from WM_CLOSE. Spike 1's published numbers
   ([`app-updates.md`](app-updates.md) §10.6) count from the moment the app's process was gone:
   the stub released the exe 0.22–0.27 s after it and exited 0.42–0.62 s after it. So compare
   `rename_ok` − `app_exit` with the first pair and `stub_exit` − `app_exit` with the second.
   Only spike 1's third number, the stub's exit 0.70–0.77 s after WM_CLOSE, compares with a log
   line (`stub_exit`) as it stands. Two limits of the reading: in each poll the rename is tried
   after the probe's `cmd` call, so `rename_ok` is later by about that call's time than in spike
   1's poll, which had no probe; and the unpack folder is looked at a few milliseconds after the
   probe's open, when `cmd` has returned.
16. **The update keys and the build date embedded in each built `app.asar` (app-update W-3, W-17).**
   `release.yml`'s three build legs check every archive they package ("The update key check" above):
   check that all three steps passed, and that each leg's "Show tracked changes before the build" step
   printed nothing. By hand, after an electron-builder or electron-vite bump or a local package build, from
   `apps/desktop`: set `HILBERTRAUM_PACKED_ASAR` to the archive (`release/win-unpacked/resources/app.asar`,
   the `.app`'s `Contents/Resources/app.asar`, `release/linux-unpacked/resources/app.asar`), then
   `npm test -- tests/unit/updates-bundle-check.test.ts`. **Pass** = no failed and no skipped row (a
   package built from a tree with tracked changes fails the date check). The step checks the key-set
   literal against the committed `keys.json` and the build date against the checkout's HEAD only;
   whether the build trusts exactly the owner's keys is the key proof's ([`app-updates.md`](app-updates.md)
   §2.8).
17. **A signed update file imported into the real artifact (app-update W-23; possible since
   PR-6b).** On each sold system, with the release's own artifact (for a Windows Kit the
   signed `.exe`) on a scratch drive: import a real, signed update file through the app. Before
   release 1 is published that file is each key-proof file ("The signing keys" above), which must
   answer "same or older"; before a fix release is offered, the first real signed fix file is
   imported into the real release-1 artifact ([`app-updates.md`](app-updates.md) §2.8, §9.6). P6's
   second half built the import screen (Settings → Updates); a build made before the key ceremony
   answers "not available" before it reads a file.
18. **A hard unplug during an apply (app-update W-21; possible since P7's second half: "Restart and
   update" hands the update to the apply scripts).** On a
   **scratch** exFAT Kit, never the one that ships: start an update, and pull the drive while the
   apply runs (no safe eject). P7 builds the apply and states the pass rule with it; the design's
   rule is that the next start either finishes the update or returns to the old version, and the app
   starts ([`app-updates.md`](app-updates.md) §5.5). Record machine, system, date and outcome, as
   for item 9.
   **And the short update test on a Kit's own SSD (owner 2026-12-21; the update walk measured USB sticks
   only).** Before the first Kit is sold, on a real Kit SSD of the model that ships, never the one that
   goes to a buyer, about one to two hours: (a) one whole update with drive content on it, timed from
   **Restart and update** to "Unlock your workspace"; (b) a few pulls of the drive during the update, each
   followed by a start that either finishes the update or returns to the old version; (c) one install of
   the AI engine from inside the app, and a first answer. Record machine, system, date, the times and each
   outcome, as for item 9. The measured times of a USB 3 stick are in [`app-updates.md`](app-updates.md)
   §10.4 ("As built in P11b", "The measured times").
19. **The Smart App Control and ASR rows (Windows; possible once the code-signing certificate
   exists, O6; P11c runs them on the signed artifact).** On a PC with Smart App Control on, and on
   one with the attack-surface-reduction rule "Block untrusted and unsigned processes that run from
   USB" set to Block: start the app from the Kit, run a first chat, reinstall the AI engine. Each
   must work (G-28 (a): the app's own files and every engine file it runs or loads are signed and
   timestamped; the signed Windows engine files are T5.14b's, not built). `check-draft` already
   checks the timestamp of every signed `.exe` on a draft; it does not check that a file is signed
   at all before the certificate exists.
20. **The project's Mac and Linux voice engines, before release 1 (app-update T5.14; open in
   [`app-updates.md`](app-updates.md) §6.8).** On an Apple Silicon Mac: the voice engine the app
   downloaded starts with no Gatekeeper prompt. On an exFAT Kit, on the Mac and on Linux: each voice
   engine still starts (the execute bit of both voice engines on exFAT, #1022). On both:
   `whisper-smoke`'s format legs on the project's builds, with real recordings (wav, mp3, flac and ogg
   decode; m4a fails). So far only a WAV leg ran, on Linux.
21. **The update verifier's contract vectors on the Electron release 1 ships (app-update F-1 to F-4; a
   gate for release 1, before its publish click).** What release 1's verifier answers is frozen for
   ever. The tests check it on Node's OpenSSL only, while the app runs on Electron's BoringSSL, and the
   two are known to differ in rare cases ([`security-model.md`](security-model.md) "Update trust"). The
   vectors last ran under Electron at 43.8.10, on Windows x64 ([`app-updates.md`](app-updates.md) §10.7
   "Where they run"); the app has moved to a newer Electron since.
   - **Who and when:** the update wave's orchestrator (task T11.15), not the owner, once release 1's
     final apps are built.
   - **What:** every vector under `apps/desktop/tests/fixtures/updates/vectors/` (`spec/`, `negative/`
     and `positive/`, 1,047 today) in the main process of a packaged app on exactly those apps' Electron
     version (`electronVersion` in `electron-builder.yml` at the tag), with the verifier's modules from
     the tag and each vector routed as §10.7 says.
   - **With what:** the release build's fuses let it run no script of ours ("Electron fuses" above), so,
     as in P4, a small probe app packaged on the same Electron stands in for it. **The probe app and its
     runner are not in the repository: they are built again for release 1**, after the recipe in P4's
     working papers, which are kept outside the repository.
   - **On which system:** Windows x64, as in P4. The vectors have not run under Electron on a Mac or on
     Linux, and this item does not cover those two.
   - **Pass** = every vector gives the answer its `expect` holds, the same as on Node.
   - **On a failure** (one vector answers otherwise, or the probe app cannot be built or run) **release 1
     is not published**: nobody clicks, and the result goes back to the orchestrator.
   - **Where the result is written:** in [`app-updates.md`](app-updates.md) §10.7 "Where they run", in
     release 1's docs commit: the Electron version, the system, the number of vectors and the result. If
     Electron changes again before the click, it runs again.

### Platform verification of the app scheme and the fuses (#560, #562)

What has been run, per platform, on the build that carries both changes. That build is the
`release.yml` `workflow_dispatch` run on `fix/562-electron-fuses` (run 37135092030, 2026-10-03:
real artifacts, nothing published) plus the local `electron-builder --win dir` build of the same
branch.

| check | Windows 11 (packaged exe) | Linux (the real AppImage, `ubuntu:24.04` container, non-root, `APPIMAGE_EXTRACT_AND_RUN=1`) | macOS arm64 (the real `.app.zip`) |
|---|---|---|---|
| fuse wire, decoded with `@electron/fuses` | `001011001` | `001011001` (the inner binary) | `001011001` (Electron Framework) |
| `ELECTRON_RUN_AS_NODE` / `--inspect` / `NODE_OPTIONS=--require` | ignored / no debugger / not loaded | ignored / no debugger / not loaded | not run |
| asar integrity: a changed byte in `app.asar` | the app ends ("ASAR Integrity Violation") | **not detected** (Electron has no Linux check) | `Info.plist` `ElectronAsarIntegrity` = the recomputed header hash; not run |
| only `app.asar` loads (planted `resources/app/`, `app.asar` removed) | the planted code does not run | the planted code does not run | not run |
| signature | unsigned (stage 0) | n/a | ad-hoc: `codesign --verify` "valid on disk, satisfies its Designated Requirement" on the runner, after `release.yml`'s own `codesign --force --deep --sign -`; `resetAdHocDarwinSignature` alone not tested |
| page on `hilbertraum://app`; local `fetch`/XHR and a planted script refused; 13 traversal vectors 404 | pass | pass | not run |
| KaTeX fonts, fake-mic `getUserMedia`, Copy through the bridge | pass | KaTeX, mic pass (clipboard not run) | not run |
| PDF text, OCR of a JPEG and a CCITT G4 scan through the OCR page on the scheme | pass | PDF text and CCITT OCR pass | not run |
| encrypted workspace: create, lock, unlock | pass | pass | not run |
| evidence-pack PDF export | pass (dialog stubbed) | pass, through the real GTK save dialog (xdotool), PDF text checked | not run |
| AppRun `--no-sandbox` when user namespaces are unavailable | n/a | unchanged (main process carries it; `.desktop` `Exec=AppRun --no-sandbox %U`) | n/a |

The Windows column is the #562 record's measurement plus `packaged-app-probe.mjs` (13 pass,
the export skipped). The Linux column ran a scratch harness with the same checks.

**Found on the way, filed as #567:** at start the Linux AppImage requests Chromium's Hunspell
dictionary (`https://redirector.gvt1.com/edgedl/chrome/dict/en-us-10-1.bdic`; in the container at
every start, because the download kept failing), and the Windows build probes
`http://wpad/wpad.dat`. Windows downloads a dictionary too, for a language it cannot spell-check
itself (measured later with Polish). Both requests come from Chromium's own network stack and were
measured with `--log-net-log`. The v0.1.62 AppImage does the same. Fixed in #567 (spell checker
off in every session, `no-proxy-server`); see `security-model.md` "Chromium background fetches".

**Open** (moved here from the retired BUILD_STATE 2026-10-03 #560/#562 entry): the owner's run of
`verify-mac-build.sh` on a Mac. Until then the macOS column above is inspection only, and the signed
build's `audio-input` entitlement (below) is unverified.

### Verifying a packaged build on macOS (owner-run, #560, #562)

There is no Mac in the project's test setup, so this is the protocol for one. From a checkout
with `npm ci` done, on macOS with Node ≥ 22.18:

```bash
# build `--mac dir` from the checkout and verify it (no Developer ID: tests resetAdHocDarwinSignature)
scripts/verify-mac-build.sh
# or verify an existing build / the release download
scripts/verify-mac-build.sh ~/Downloads/HilbertRaum-<version>-mac-arm64.app.zip
# with OCR (a drive's ocr/ folder) and a real black-and-white office scan
HILBERTRAUM_OCR_DIR=/Volumes/HILBERTRAUM/ocr PROBE_ARGS='--scan ~/scan.pdf --scan-words "INVOICE"' scripts/verify-mac-build.sh
```

It works in scratch folders under `$TMPDIR`, never on a real drive. It prints PASS / FAIL / NOTE
lines for:
1. **The fuse wire**, expected `000011001` (`001011001` before #564).
2. **The signature:** `codesign -dv` (ad hoc, and whether the hardened-runtime flag is set) and
   `codesign --verify --deep --strict`.
3. **The entitlements:** whether `com.apple.security.device.audio-input` is present.
4. **Asar integrity:** `Info.plist`'s `ElectronAsarIntegrity` against the recomputed hash of
   `app.asar`'s header.
5. **The fuses at work:** `ELECTRON_RUN_AS_NODE` ignored, `--inspect` without a debugger, a changed
   byte in a copy's `app.asar` ending the app, and a planted `resources/app/` that does not run.
6. **The running app over CDP** (`packaged-app-probe.mjs`):
   - the page on `hilbertraum://app`;
   - local reads and a planted script refused, the traversal vectors;
   - KaTeX fonts;
   - the **microphone**: a real macOS prompt, allow it;
   - Copy through the bridge read back with `pbpaste`;
   - PDF text, OCR of a drawn JPEG scan (and `--scan`);
   - an **evidence-pack PDF**: a save dialog opens, save it exactly where the script says;
   - lock and unlock, no `[ERROR]` lines.
7. **No request off the machine** during that session: the app runs with `--log-net-log`, and
   `scripts/check-netlog.mjs` fails on any request or host-name lookup that leaves it (#567).
   Expected on macOS: none (no spell-check dictionary; WPAD only with "Auto Proxy Discovery" on,
   which `no-proxy-server` should silence; not measured).

Report the output, plus two things only eyes see: which app the microphone prompt names (the drive
launcher starts the binary from Terminal, as this script does), and whether Gatekeeper interfered
with the first launch.

**Expected to need attention on a signed build:** the stage-1 build (Developer ID, notarized) is
signed with the hardened runtime (`hardenedRuntime: true`). Under the hardened runtime, Apple
requires the `com.apple.security.device.audio-input` entitlement for microphone access, and
`build/entitlements.mac.plist` does not grant it. Dictation is therefore expected to be refused on
that build until it is added. Unverified (no Mac). The stage-0 build is re-signed ad hoc without
the hardened-runtime option, so it is not affected.

### The canonical USB demo (original spec §17)

The acceptance walkthrough that checklist item 6 (and the R5/R7 gate) refers to — transferred
verbatim-in-substance from the retired original spec, §17. The active-model name in step 4 tracks
whatever the drive bundles as its default chat model (Ministral 3 8B today; the spec's example was
Qwen3 4B), and assumes drive preparation selected that model once (a factory-fresh tree has no
active model until "Use this model" is clicked on the AI Model screen):

1. Laptop has Wi-Fi turned off.
2. User plugs in HilbertRaum.
3. User launches the app.
4. Home screen shows: **Offline Mode: ON**, the active default chat model, **Workspace: Encrypted**.
5. User opens Documents.
6. User imports `sample-contract.pdf`.
7. App indexes the file locally.
8. User asks: *"What are the termination rights in this contract?"*
9. App responds with a concise answer, citations to pages/sections, and source snippets.
10. User asks: *"Draft a polite email summarizing the risk."*
11. App drafts the email locally.
12. User closes the app.
13. The runtime stops.
14. **No network activity occurred.**

### The `HILBERTRAUM_*` manual harness matrix — a REQUIRED pre-release gate (audit M-A5)

The riskiest integration surface — real `spawn`, the llama-server SSE stream, GPU
`--list-devices` parsing, whisper-cli, WASM OCR, real weights, real retrieval quality —
is **deliberately not in CI** (the zero-binary / zero-network green-gate posture, audit
M-A5). It is covered instead by the `tests/manual/*.test.ts` harnesses, each gated behind
a `HILBERTRAUM_*` env var that points at a provisioned drive / binary / model. They are skipped
unless that env var is set, so a green CI run says nothing about them.

**Before any drive ships, run the applicable subset against the real artifacts** (a locally
provisioned smoke drive with a llama.cpp binary + a small chat GGUF; see BUILD_STATE).
Treat this as part of the gate, not optional polish. **NOTE (#729):** the runtime pin moved to
**b12110** (= upstream v0.9.0), so re-run `fetch-runtime` on the smoke drive (both the default
build and `--backend cpu`; refresh the drive's `model-manifests` first, or `fetch-runtime` follows
the drive's old yaml) before these harnesses prove the *current* pin (the previous binary was
b11146, before it b9849).

| Harness | Env var(s) | Proves |
| --- | --- | --- |
| `bringup-smoke` | `HILBERTRAUM_BRINGUP_SMOKE` | the runtime starts + streams against the real binary |
| `gpu-smoke` | `HILBERTRAUM_GPU_SMOKE` | rung-1 GPU start and the placement record its real load log yields, the #380 label when the probe gives no answer (the load log names the card), forced-CPU rung, rung-3 safety net (#656: the smoke used to drop the parser's stderr feed; b11146 on a GTX 1070 Ti, 2026-10-13: 37/37 layers, 5/5 legs); the app's start applies neither a host llama.cpp config file nor a `LLAMA_ARG_*` variable, with a control that shows both reach an unfiltered start (#730) |
| `thinking-smoke` / `gemma-thinking` | `HILBERTRAUM_THINKING_SMOKE` / `HILBERTRAUM_GEMMA_THINKING` | deep-mode reasoning channel |
| `prompt-cache-smoke` | `HILBERTRAUM_PROMPT_CACHE_SMOKE` | whether the pinned server RESTORES a chat GGUF's evicted conversation from its host-RAM prompt cache (the #399 evict-and-return protocol with the app's chat argv; the evicting conversation shares the system message, as every app chat does); prints `prompt_n` on return, RESTORED / RE-PREFILLED, restore == `cache_prompt: false` recompute, and the manifest advice for `disable_prompt_cache` (#512). Run it for every new chat manifest |
| `rerank-smoke` | `HILBERTRAUM_RERANK_SMOKE` | the reranker sidecar reorders retrieval |
| `whisper-smoke` / `dictation-smoke` | `HILBERTRAUM_WHISPER_SMOKE` / `HILBERTRAUM_DICTATION_SMOKE` | whisper-cli transcription + dictation; with `HILBERTRAUM_WHISPER_869=1` also the #869 Windows layout matrix (non-ASCII roots and originals; see the file header) |
| `ocr-smoke` | `HILBERTRAUM_OCR_SMOKE` | WASM OCR over a real scan |
| `vision-smoke` | `HILBERTRAUM_VISION_SMOKE` | the vision sidecar (`--mmproj`) cold-starts, analyzes a fixture image, streams, reuses the prefill, idle-tears-down + cold-restarts |
| `compare-smoke` | `HILBERTRAUM_COMPARE_SMOKE` | the shipping compare prompts (mode-(a) full compare EN + DE, a mode-(b) pair map, a reduce over planted notes) on a real chat GGUF through a bare `LlamaRuntime`, printing the R-T2 format/placement/language findings — not the DocTaskManager pipeline (the earlier chat-model `translation-smoke` went away with the chat-model translation pipeline; `translategemma-smoke` below covers translation) |
| `translategemma-smoke` | `HILBERTRAUM_TRANSLATEGEMMA_SMOKE` | the TranslateGemma sidecar (NO `--jinja`, raw `/completion`) LOADS on the pin (Vulkan **and** CPU safety-net), DE↔EN translates, keeps invoice numbers/model codes verbatim (numbers/dates localize), resists embedded-instruction injection, leaks no `<end_of_turn>`; prints tokens/sec + peak RSS. **The TG-2 go/no-go gate** — since TG-3 the doc-task's production translation backend. **Extended at TG-6:** per-language round-trip + verbatim-token check for the curated 10, `/tokenize` tokens-per-word (the planner-constant calibration), and a co-residency-RSS leg (translation + E5 + a resident chat, needs `models/{embeddings,chat}/*.gguf`). CPU-safety-net leg needs `runtime/llama.cpp/<os>/cpu/` |
| `rag-quality` / `minsim-measure` | `HILBERTRAUM_RAG_QUALITY` / `HILBERTRAUM_MINSIM_MEASURE` | retrieval quality + the similarity floor |
| `resident-cache-real` | `HILBERTRAUM_RESIDENT_REAL` (the drive root) | real E5 vectors stored through the production codec on the drive: the resident cache's cold build, its warm scan, and a full `searchText` query (a real E5 query embed + the scan) |
| `resident-cache-bench` | `RUN_RESIDENT_BENCH=1` | the resident vector cache's warm scan against the uncached scan, on synthetic unit vectors (mock only, no sidecar) |
| `script-execution` `-DryRun` pipeline | `HILBERTRAUM_SCRIPT_DRY_RUN` | the whole builder, dry, on both shells, reaching the canonical verdict on an empty target (needs `npm run build`; ~30 s per leg) |
| `server-concurrency-probe` | `HILBERTRAUM_CONCURRENCY_PROBE` | the one-at-a-time sidecar invariant |
| `model-eval` | `HILBERTRAUM_MODEL_EVAL` | the model-recommendation ladder on real hardware |
| `zim-real` | `HILBERTRAUM_ZIM_SMOKE` | real `kiwix-manage` registration, the real `kiwix-serve` sidecar, Xapian search, the offline article viewer read — fully offline; plus the non-ASCII launch layouts (#787: a pack registered and served under a non-ASCII root and from another folder of that account, and on Windows a non-ASCII file name and a non-ASCII folder outside the app's own refused as `nonAsciiArgv`). **FAIL-CLOSED (#301 P5, finding L8):** requested with a missing/invalid tools dir, either binary absent, a non-ZIM file or an unset query **FAILS** the run instead of silently skipping it |

**Installing the pinned kiwix-tools bundle.** The user path is the in-app **consent dialog**
(#339 P8-2): the Knowledge-packs panel's tools-missing notice, or the mirror row on the AI Model
screen, states the size, the GPL-3.0-or-later license and the source, and installs the family
once you accept. The builder/DIY path is `fetch-runtime --family kiwix_tools` (#339 P8-3), which
downloads, SHA-256-verifies and extracts the pinned **kiwix-tools 3.8.1** archive for the host
(or `--os`/`--arch` to provision another OS's dir), writes a `.hilbertraum-runtime.json` install
marker hashing every required file (`kiwix-serve`, `kiwix-manage`, `kiwix-search`, and on
Windows the five ICU DLLs), and `chmod +x`s the executables on mac/linux — exactly like the
`llama_cpp`/`whisper_cpp` families, except it is never fetched by `prepare-drive --with-assets`
(the family is optional). A manual unzip of the pinned zip (see `model-policy.md` "Sidecar
binaries — kiwix-tools" for the exact bundle/hashes) under `runtime/kiwix-tools/<os>/` is the
**last-resort fallback**: it still works, but leaves no install marker and so resolves through
the hashless `skip-legacy` verifier path (residual R-1) instead of integrity verification —
prefer the in-app install or the script. `kiwix-serve` and `kiwix-manage` verify normally
against a marker from either the script or an in-app install.

**Optional harness *inputs* (point a harness at a specific artifact).** Distinct from the on-switch
env vars in the table above, several harnesses additionally read an **artifact-pointer input**,
documented before only as inline test-file comments. All are
optional — each has a default or is only needed by its harness:

| Input var | Read by | Points at |
| --- | --- | --- |
| `HILBERTRAUM_SMOKE_MODEL` | `bringup-smoke` / `gpu-smoke` / `thinking-smoke` / `prompt-cache-smoke` | one chat-model `.gguf` filename (else the smallest chat model) |
| `HILBERTRAUM_PROMPT_CACHE_SMOKE_DISABLE` | `prompt-cache-smoke` | `1` spawns the model as `disable_prompt_cache: true` (`--cache-ram 0`) — the control run, which must come back RE-PREFILLED |
| `HILBERTRAUM_PROMPT_CACHE_SMOKE_MTP` | `prompt-cache-smoke` | `1` adds rung 1a's MTP flags (`--spec-type draft-mtp --spec-draft-n-max 2`), for a manifest with `speculative_decoding: mtp` that the app starts that way on a GPU |
| `HILBERTRAUM_GEMMA_MODEL` | `gemma-thinking` | the Gemma model filename (default `gemma4-12b-it-qat-q4.gguf`) |
| `HILBERTRAUM_OCR_IMAGE` | `ocr-smoke` | a real German scan image (png/jpg) — **never committed** |
| `HILBERTRAUM_REAL_MODEL_PATH` | `real-model/wave3` | the chat GGUF path (the assertions were tuned on `qwen3.5-4b-ud-q4kxl.gguf`); sibling `HILBERTRAUM_LLAMA_BIN` points at the binary. **No defaults:** the on-switch is `HILBERTRAUM_REAL_MODEL=1`, and once it is set both paths are required (a missing one fails the run) |
| `HILBERTRAUM_RESIDENT_REAL_N` | `resident-cache-real` | real chunk count to embed (default 2000) |
| `RESIDENT_BENCH_DIR` | `resident-cache-bench` | a directory for the bench database, e.g. the drive, so the cold build reads real USB I/O (default: the OS temp dir) |
| `RESIDENT_BENCH_N` | `resident-cache-bench` | comma-separated corpus sizes (default `100000`) |
| `HILBERTRAUM_EVAL_DIR` | `model-eval` | override the `eval/` data dir |
| `HILBERTRAUM_ZIM_TOOLS_DIR` | `zim-real` | a directory holding the WHOLE unzipped kiwix-tools bundle (both `kiwix-serve`/`kiwix-manage` binaries plus their ICU DLLs) — **required once `zim-real` is requested** |
| `HILBERTRAUM_ZIM_FILE` | `zim-real` | an existing `.zim` archive whose 80-byte header `readZimHeader` accepts — **required once requested**; it must carry a **full-text index** (the smoke asserts search hits — an index-less archive fails the run by design; index-less behaviour is covered by `zim-packs`' T14 leg and was accepted on real tools at P7) |
| `HILBERTRAUM_ZIM_QUERY` | `zim-real` | a non-empty search term the archive's index will hit — **required once requested; deliberately has NO default** (the old hardcoded `'Treibhausgas'` fallback let an unset query pass silently) |
| `HILBERTRAUM_ZIM_EXPECT_ARTICLE` | `zim-real` | optional — a known entry key; when set, the harness also asserts the viewer reads it with a non-empty title |
| `HILBERTRAUM_ZIM_FIXTURES_DIR` | `zim-html.test.ts` (unit, env-gated: skipped unless set) | optional realism leg — a dir holding the real mwoffliner articles `kontaktverfahren.html`, `treibhausgas.html` and `georgia.html`, re-extracted from a German Wikipedia pack over a loopback `kiwix-serve` (`/raw/<book>/content/<Title>`); set but missing a file FAILS the run. The committed fixture pins the contract regardless |
| `HILBERTRAUM_KIWIX_BIN` | `zim-real` / dev runs | dev-only resolver override for `kiwix-serve` (kiwix-manage resolves as its sibling); **ignored in packaged builds** |

**Canned-real-output regression-fixture policy:** because these never run in CI, an
upstream format change (SSE shape, `--list-devices` lines, whisper JSON) would otherwise
slip past the green gate and only surface on real hardware. So **whenever a `HILBERTRAUM_*` run
observes an upstream output format change — or a new format worth pinning — capture the
verbatim real output into `apps/desktop/tests/fixtures/` and assert a pure parser against
it in a CI unit test** (the bytes are kept binary via `.gitattributes`). The first such
fixture was the b9585 `--list-devices` capture parsed by `gpu.test.ts` (audit L19; re-taken at b11146,
#518); add SSE
and whisper-JSON fixtures the same way as those formats are observed.
