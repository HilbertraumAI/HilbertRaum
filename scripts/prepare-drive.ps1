#requires -Version 5.1
<#
.SYNOPSIS
  Lay out a HilbertRaum portable drive (spec §6 / Phase 11).

.DESCRIPTION
  Creates the directory tree the app actually reads (workspace/, models/{chat,embeddings}/,
  model-manifests/, runtime/llama.cpp/{win,mac,linux}/, logs/, config/, docs/), copies the
  committed model manifests + user docs onto the drive, and generates the
  config/{drive,policy}.json files. It does NOT download model weights or sidecar binaries
  (those are git-ignored and not in the repo, R5) — it tells you where to drop them.

  Idempotent: re-running is safe. config/drive.json and config/policy.json are only
  (re)written with -Force: they are the drive owner's to edit.

  At its end it writes config/drive-release.json, the record of the apps, start files and
  engines on the drive (docs/app-updates.md section 8.5), when node 22.18 or later is on PATH:
  the record is derived from the drive, so it is rewritten on every run, -Force or not, and
  keeps the fields it does not know. Without node it says so and goes on (the drive works
  without the record). With -Kit it leaves the record to build-commercial-drive, which writes
  it as its last step.

  The canonical, unit-tested reference for this layout + the config shapes is
  apps/desktop/src/main/services/drive.ts. Keep the two in sync.

.PARAMETER Target
  The drive root to prepare, e.g. E:\ (Windows), or any folder. Required.

.PARAMETER DryRun
  Print the plan and create nothing.

.PARAMETER Force
  Overwrite existing config/drive.json + config/policy.json.

.PARAMETER Dev
  Generate a developer-friendly policy.json (plaintext workspace + unverified models
  allowed). Default is the commercial posture (encryption required, models must verify).
  Model downloads are PERMITTED either way (still gated by the in-app allowNetwork setting +
  a per-download confirmation); update-checks + telemetry stay off (the app never phones home).

.PARAMETER Kit
  Write a Kit's policy.json: the posture above plus an "updates" block holding
  "allow_online_check": true, the reserved key every HilbertRaum AI Kit carries
  (docs/app-updates.md section 8.1; this version does not act on it). Only
  build-commercial-drive passes it, at its step 1. Without it no "updates" key is written,
  so a DIY drive's policy.json is the same as before the key existed.

.PARAMETER WithAssets
  After laying out the tree, download + verify a launch-ready default asset set (invokes
  fetch-models.ps1 + fetch-runtime.ps1) so one command yields a usable drive. Build-time
  network only — the app itself stays offline. To keep setup fast the default set is small
  but complete for the core features: the default chat model (Ministral 3 8B), the embeddings
  model, the reranker, the Whisper transcriber model, and the Qwen2.5-VL image-description
  model (GGUF + mmproj), PLUS both sidecar runtimes (llama.cpp + whisper.cpp) and the OCR
  language files (deu/eng traineddata plus the osd orientation data, for scanned-PDF and photo text
  recognition, Phase 38 -- OS-independent, ~8 MB). The user downloads any other models (larger chat models) from inside
  the app. Without this flag the behaviour is unchanged (layout + config; you drop artifacts
  in by hand). The OPTIONAL knowledge-pack tools (kiwix-tools, #339 P8-3) are never fetched
  here -- run `fetch-runtime.ps1 -Family kiwix_tools` separately once you want ZIM knowledge
  packs.

.PARAMETER AllModels
  With -WithAssets, fetch ALL models with a download block (every chat model + embeddings +
  reranker + transcriber) instead of the small default set. Slower; for building a fully
  provisioned drive. The sidecar runtimes are fetched either way.

.PARAMETER AcceptLicense
  Forwarded to fetch-models.ps1 (accept the model licenses) when -WithAssets is used.

.EXAMPLE
  .\scripts\prepare-drive.ps1 -Target E:\ -DryRun
  .\scripts\prepare-drive.ps1 -Target E:\
  .\scripts\prepare-drive.ps1 -Target E:\ -WithAssets -AcceptLicense
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)] [string] $Target,
  [switch] $DryRun,
  [switch] $Force,
  [switch] $Dev,
  [switch] $Kit,
  [switch] $WithAssets,
  [switch] $AllModels,
  [switch] $AcceptLicense
)

$ErrorActionPreference = 'Stop'
# Every path cmdlet below takes -LiteralPath: in a target such as 'Kit [1]' the brackets are part of
# the name, and a plain -Path reads them as a wildcard that matches nothing (#767).

# The models -WithAssets provisions by default (fast setup): the default chat model plus the
# embeddings model, reranker, Whisper transcriber, and the Qwen2.5-VL image-description model,
# so chat, document Q&A, retrieval quality, audio/dictation, and image understanding all work
# out of the box. Every OTHER model (larger chat models) is downloaded by the user from inside
# the app. Pass -AllModels to fetch everything. The whisper.cpp runtime and the OCR language
# files are fetched alongside these (see the -WithAssets block). Keep these ids in sync with
# the manifests under model-manifests/.
$DefaultModelIds = @(
  'ministral3-8b-instruct-2512-q4',   # chat (benchmark-winning 8B)
  'multilingual-e5-small-q8',         # embeddings (document Q&A)
  'bge-reranker-v2-m3-f16',           # reranker (retrieval quality)
  'whisper-small-multilingual',       # transcriber (audio / dictation)
  'qwen2.5-vl-3b-instruct-q4'         # vision (image description; GGUF + mmproj, two files)
)

# Normalize -Target to a full path: the config files below are written via .NET
# ([System.IO.File]::WriteAllText), which resolves relative paths against the PROCESS
# working directory — that does not follow Set-Location, so a relative -Target used to
# split dirs and config across two locations (audit M22).
if (-not [System.IO.Path]::IsPathRooted($Target)) { $Target = Join-Path (Get-Location).Path $Target }
$Target = [System.IO.Path]::GetFullPath($Target)
# The target as the node helper is handed it. Native-arg quoting (PS 5.1): a trailing backslash before the closing
# quote of a space-containing path escapes the quote, so it goes; a bare drive root like E:\ keeps its backslash.
$NodeTarget = $Target.TrimEnd('\')
if ($NodeTarget -match '^[A-Za-z]:$') { $NodeTarget += '\' }

# Repo root = parent of this script's directory.
$RepoRoot = Split-Path -Parent $PSScriptRoot

# Directory tree (must match drive.ts DRIVE_LAYOUT_DIRS / sidecar.ts llamaOsDir).
$Dirs = @(
  'workspace',
  'app-skills',
  'user-skills',
  'models/chat',
  'models/embeddings',
  'models/reranker',
  'models/transcriber',
  'models/vision',
  'models/translation',
  'model-manifests',
  'model-manifests/vision',
  'model-manifests/translation',
  'runtime/llama.cpp/win',
  'runtime/llama.cpp/mac',
  'runtime/llama.cpp/linux',
  'runtime/whisper.cpp/win',
  'runtime/whisper.cpp/mac',
  'runtime/whisper.cpp/linux',
  # Third sidecar family, OPTIONAL -- #339 P8-3: the kiwix-tools knowledge-pack tools. Never
  # fetched by -WithAssets -- run fetch-runtime.ps1 -Family kiwix_tools separately.
  'runtime/kiwix-tools/win',
  'runtime/kiwix-tools/mac',
  'runtime/kiwix-tools/linux',
  'ocr',
  'zim',
  'logs',
  'config',
  'docs'
)

function Join-DrivePath([string]$rel) {
  return (Join-Path $Target ($rel -replace '/', [IO.Path]::DirectorySeparatorChar))
}

# Runs a node helper of scripts/lib (node --no-warnings: Node's own warnings name local paths) and shows only the lines
# of its own, each starting with $prefix; returns its exit code, and leaves how many lines it showed in
# $script:NodeHelperShown (only the builder's stamp check reads it). stderr is merged so those lines can be picked out; in
# PowerShell 5.1 a merged stderr line is an error record, which 'Stop' turns into a terminating error, so the call runs
# under 'Continue', in this function's scope only. build-commercial-drive.ps1 holds the same function (script-drift.test.ts).
function Invoke-NodeHelper([string]$node, [string]$prefix, [string[]]$helperArgs) {
  $ErrorActionPreference = 'Continue'
  $global:LASTEXITCODE = 0
  $script:NodeHelperShown = 0
  $lines = @(& $node --no-warnings @helperArgs 2>&1)
  $code = $LASTEXITCODE
  foreach ($line in $lines) {
    $text = "$line"
    if ($text.StartsWith($prefix)) { Write-Host "  $text"; $script:NodeHelperShown++ }
  }
  return $code
}

# --- Build config payloads (snake_case shapes parsePolicy/resolvePaths accept) ------
$DriveJson = [ordered]@{
  product                  = 'HilbertRaum'
  drive_format_version     = 1
  created_at               = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
  edition                  = 'lite'
  offline_by_default       = $true
  models_dir               = 'models'
  workspace_dir            = 'workspace'
  allow_network_by_default = $false
}

# Local API (allow_local_api): commercial drives ship it policy-DISABLED explicitly
# (owner decision O4, 2026-08-18) -- the drive's policy author flips it on deliberately.
# Dev drives leave the ceiling open (the in-app setting is still default-off behind a
# consent dialog either way). NOTE: no comments INSIDE the hashtable -- script-drift's
# parser walks the literal keys.
$PolicyJson = [ordered]@{
  network   = [ordered]@{
    allow_model_downloads = $true
    allow_update_checks   = $false
    allow_local_api       = [bool]$Dev
  }
  workspace = [ordered]@{
    encryption_required     = (-not $Dev)
    allow_plaintext_dev_mode = [bool]$Dev
  }
  models    = [ordered]@{
    allow_unverified_models = [bool]$Dev
    require_manifest        = $true
    require_sha256_match    = (-not $Dev)
  }
}

# A Kit's policy only (-Kit, passed by build-commercial-drive): the reserved update key, written true
# (docs/app-updates.md section 8.1). It is added on one line below, so the literal above stays the
# DIY posture byte for byte; network.allow_update_checks stays false either way.
$KitPolicyUpdates = [ordered]@{
  allow_online_check = $true
}
if ($Kit) { $PolicyJson['updates'] = $KitPolicyUpdates }

Write-Host "Prepare drive at: $Target" -ForegroundColor Cyan
if ($DryRun) { Write-Host '(dry run -- nothing will be created)' -ForegroundColor Yellow }
Write-Host ''

# --- A read-only app at the root (app-update W-33; docs/app-updates.md section 11.3) ---
# Release 1's Windows start file tells a running app by opening it for writing, so a read-only app reads as running at
# every start: its launch counter never counts, and a broken new version never falls back. Refused before anything is
# written, a dry run included; the sell gate refuses the same. The apps by the start files' root names, in any case
# (the Windows start file's own match ignores case).
$ReadOnlyApps = @(Get-ChildItem -LiteralPath $Target -File -Force -ErrorAction SilentlyContinue |
  Where-Object { ($_.Name -like 'HilbertRaum-*-portable.exe' -or $_.Name -like 'HilbertRaum-*-mac-arm64.app.zip' -or $_.Name -like 'HilbertRaum-*.AppImage') -and $_.IsReadOnly })
if ($ReadOnlyApps.Count -gt 0) {
  Write-Host 'Refusing to prepare the drive: an app at the drive root is read-only:' -ForegroundColor Red
  foreach ($a in $ReadOnlyApps) { Write-Host "  - $($a.Name)" -ForegroundColor Red }
  Write-Host '  Clear its read-only attribute (attrib -r "<name>"), then run again.' -ForegroundColor Red
  exit 1
}

# --- Directories --------------------------------------------------------------------
Write-Host 'Directories:'
foreach ($d in $Dirs) {
  $full = Join-DrivePath $d
  if ($DryRun) {
    Write-Host "  + $full"
  } else {
    New-Item -ItemType Directory -Force -Path $full | Out-Null
    Write-Host "  ok $d"
  }
}
Write-Host ''

# --- Manifests ----------------------------------------------------------------------
$ManifestSrc = Join-Path $RepoRoot 'model-manifests'
$ManifestDst = Join-DrivePath 'model-manifests'
Write-Host 'Model manifests:'
if (Test-Path -LiteralPath $ManifestSrc) {
  if ($DryRun) {
    Write-Host "  copy $ManifestSrc -> $ManifestDst (*.yaml/*.yml)"
  } else {
    Get-ChildItem -LiteralPath $ManifestSrc -Force | Copy-Item -Destination $ManifestDst -Recurse -Force
    Write-Host "  copied manifests to model-manifests/"
  }
} else {
  Write-Host "  WARNING: $ManifestSrc not found (run from a repo clone)" -ForegroundColor Yellow
}
Write-Host ''

# --- App skills ---------------------------------------------------------------------
# Copy the committed product skills (text-only: SKILL.md + JSON schemas + examples) from the
# repo app-skills/ tree onto the drive, the same wholesale copy as model-manifests/ (skills
# plan S9 / DS17). user-skills/ is left EMPTY (the buyer fills it).
$AppSkillSrc = Join-Path $RepoRoot 'app-skills'
$AppSkillDst = Join-DrivePath 'app-skills'
Write-Host 'App skills:'
if (Test-Path -LiteralPath $AppSkillSrc) {
  if ($DryRun) {
    Write-Host "  copy $AppSkillSrc -> $AppSkillDst (product skills)"
  } else {
    Get-ChildItem -LiteralPath $AppSkillSrc -Force | Copy-Item -Destination $AppSkillDst -Recurse -Force
    Write-Host "  copied app skills to app-skills/"
  }
} else {
  Write-Host "  WARNING: $AppSkillSrc not found (run from a repo clone)" -ForegroundColor Yellow
}
Write-Host ''

# --- User docs ----------------------------------------------------------------------
$DocsDst = Join-DrivePath 'docs'
$DocFiles = @('docs/user-guide.md', 'docs/troubleshooting.md', 'PRIVACY.md')
Write-Host 'User docs:'
foreach ($rel in $DocFiles) {
  $src = Join-Path $RepoRoot $rel
  if (Test-Path -LiteralPath $src) {
    if ($DryRun) { Write-Host "  copy $rel -> docs/" }
    else { Copy-Item -LiteralPath $src -Destination $DocsDst -Force; Write-Host "  copied $rel" }
  }
}
Write-Host ''

# --- License / attribution notices (LIC-1, full-audit 2026-07-12b) -------------------
# Distribution-level notices go to the DRIVE ROOT (not docs/): the app's own GPLv3 text,
# the bundled-npm-package notices, and the GENERATED drive-wide notices for runtime
# binaries + model weights (regenerate with `node scripts/generate-drive-notices.mjs`;
# the committed file is copied here so no Node is needed at drive-build time). Copied
# unconditionally — dev drives get them too (harmless). The commercial SELLABLE gate
# (build-commercial-drive step 7 / assertCommercialDrive) requires all three. Keep this
# list in sync with commercial-drive.ts DRIVE_LICENSE_ARTIFACTS (script-drift test).
$LicenseArtifacts = @(
  'LICENSE',
  'THIRD-PARTY-NOTICES.md',
  'DRIVE-NOTICES.md'
)
Write-Host 'License notices:'
foreach ($lic in $LicenseArtifacts) {
  $src = Join-Path $RepoRoot $lic
  if (Test-Path -LiteralPath $src) {
    if ($DryRun) { Write-Host "  copy $lic -> drive root" }
    else { Copy-Item -LiteralPath $src -Destination (Join-Path $Target $lic) -Force; Write-Host "  copied $lic" }
  } else {
    Write-Host "  WARNING: $lic not found at the repo root (run from a repo clone)" -ForegroundColor Yellow
  }
}
Write-Host ''

# --- Config files -------------------------------------------------------------------
function Write-JsonFile([string]$relPath, $obj) {
  $full = Join-DrivePath $relPath
  $json = ($obj | ConvertTo-Json -Depth 6)
  # S-7 (docs/app-updates.md 9.5): the skip test comes first, so a dry run names a file the real run would skip with the
  # real run's own line, by the real run's own test.
  if ((Test-Path -LiteralPath $full) -and -not $Force) {
    Write-Host "  skip $relPath (exists; use -Force to overwrite)" -ForegroundColor Yellow
    return
  }
  if ($DryRun) { Write-Host "  + $relPath"; return }
  # Write UTF-8 WITHOUT a BOM: Windows PowerShell 5.1 `Set-Content -Encoding UTF8` prepends
  # a BOM, which makes Node's `JSON.parse` (in the app's policy/drive loaders) throw. The
  # .NET writer with UTF8Encoding($false) emits clean UTF-8 the app parses identically to
  # the bash-prepared files.
  $utf8NoBom = New-Object System.Text.UTF8Encoding $false
  [System.IO.File]::WriteAllText($full, $json, $utf8NoBom)
  Write-Host "  wrote $relPath"
}

Write-Host 'Config files:'
Write-JsonFile 'config/drive.json' $DriveJson
Write-JsonFile 'config/policy.json' $PolicyJson
Write-Host ''

# --- Optional: download + verify the assets (Phase 12) ------------------------------
if ($WithAssets) {
  Write-Host ''
  Write-Host 'Fetching assets (build-time network; the app itself stays offline):' -ForegroundColor Cyan
  $fetchModels = Join-Path $PSScriptRoot 'fetch-models.ps1'
  $fetchRuntime = Join-Path $PSScriptRoot 'fetch-runtime.ps1'

  # Run a sibling provisioning script and leave its outcome in $LASTEXITCODE for the caller
  # to judge -- WITHOUT letting a failure inside it end this script (AUD-05).
  # Two things can finish a child script: an `exit <n>` (which sets $LASTEXITCODE and returns
  # here normally) and a TERMINATING ERROR. Because the children run with
  # $ErrorActionPreference = 'Stop', the second category is wide -- it used to include every
  # Write-Error they emitted -- and such an exception propagates out of the `&` call and kills
  # THIS script at the call site. That silently defeated the per-step handling below: the
  # whisper step could not be best-effort (its tolerant branch was never reached), and the OCR
  # step after it never ran at all, leaving the drive's ocr/ dir empty. The try/catch converts
  # any such error back into a plain non-zero exit code. $LASTEXITCODE is reset first so a
  # stale code from an earlier command cannot be misread as this child's result.
  # The child's own lines (its Write-Host goes to the information stream) are still shown as they
  # come, and kept in $script:FetchShown as text: the whisper step below tells "no build for this
  # computer" from a failure by them (app-update T5.14).
  function Invoke-FetchScript([string]$path, [hashtable]$params) {
    $global:LASTEXITCODE = 0
    $script:FetchShown = @()
    $fetchShown = @()
    try {
      & $path @params -InformationVariable fetchShown
    } catch {
      Write-Host ("  {0}: {1}" -f (Split-Path -Leaf $path), $_.Exception.Message) -ForegroundColor Red
      if ($global:LASTEXITCODE -eq 0) { $global:LASTEXITCODE = 1 }
    }
    $script:FetchShown = @($fetchShown | ForEach-Object { "$_" })
  }

  # Use HASHTABLE splatting (named params), not array splatting: array elements are bound
  # positionally and '-AcceptLicense'/'-DryRun' strings are NOT recognised as switch names,
  # which fails param binding (PositionalParameterNotFound), especially with a rooted
  # -Target like 'D:\'.
  # fetch-models takes a single -Only id, so the default set is fetched one id at a time;
  # -AllModels fetches every manifest in one pass (a single call with no -Only).
  if ($AllModels) {
    $modelTargets = @($null)
  } else {
    $modelTargets = $DefaultModelIds
    Write-Host ("  (default set: {0}; pass -AllModels for every model)" -f ($DefaultModelIds -join ', ')) -ForegroundColor DarkGray
  }
  foreach ($only in $modelTargets) {
    $modelArgs = @{ Target = $Target }
    if ($only) { $modelArgs.Only = $only }
    if ($AcceptLicense) { $modelArgs.AcceptLicense = $true }
    if ($DryRun) { $modelArgs.DryRun = $true }
    Invoke-FetchScript $fetchModels $modelArgs
    if ($LASTEXITCODE -ne 0) { Write-Host 'fetch-models failed.' -ForegroundColor Red; exit 1 }
  }

  # llama.cpp sidecar (the chat + embeddings engine) -- always.
  $runtimeArgs = @{ Target = $Target }
  if ($DryRun) { $runtimeArgs.DryRun = $true }
  Invoke-FetchScript $fetchRuntime $runtimeArgs
  if ($LASTEXITCODE -ne 0) { Write-Host 'fetch-runtime (llama.cpp) failed.' -ForegroundColor Red; exit 1 }

  # whisper.cpp sidecar (the transcriber engine) -- always, to match the bundled Whisper
  # model. runtime-sources.yaml lists a build for Windows x64, macOS arm64 and Linux x64
  # (app-update T5.14: upstream's Windows build, the other two built by HilbertRaum from the
  # same pinned source). Exactly one miss is a note: a computer the yaml lists no build for
  # (fetch-runtime's "No runtime build for os=..." with its exit 2). Anything else -- a failed
  # download, a hash mismatch, an entry the script refuses (exit 2 too) -- fails the run, as
  # the llama.cpp step does. With today's yaml the note is never reached: a computer with no
  # whisper.cpp build (an Intel Mac, Linux arm64) has no llama.cpp build either, so the
  # llama.cpp step above has already failed the run.
  $whisperArgs = @{ Target = $Target; Family = 'whisper_cpp' }
  if ($DryRun) { $whisperArgs.DryRun = $true }
  Invoke-FetchScript $fetchRuntime $whisperArgs
  if ($LASTEXITCODE -ne 0) {
    $whisperNoBuild = $LASTEXITCODE -eq 2 -and @($script:FetchShown | Where-Object { $_.StartsWith('No runtime build for os=', [StringComparison]::Ordinal) }).Count -gt 0
    if (-not $whisperNoBuild) { Write-Host 'fetch-runtime (whisper.cpp) failed.' -ForegroundColor Red; exit 1 }
    Write-Host '  note: whisper.cpp runtime not provisioned (runtime-sources.yaml lists no whisper.cpp build for this computer).' -ForegroundColor Yellow
  }

  # OCR language files (Phase 38, D32): the ocr/ asset class -- plain sha256-verified
  # traineddata files, OS-independent (one run covers every shipped OS). Unlike the whisper
  # build there is nothing host-specific to miss, so this is fetched unconditionally like
  # llama.cpp (a failure aborts). Without it the DIY drive's ocr/ dir stays empty and
  # scanned-PDF/photo OCR (Phase 38) is silently unavailable -- the provisioning root cause
  # of issue #59 (F-05, full audit 2026-07-16). build-commercial-drive already fetches it.
  $ocrArgs = @{ Target = $Target; Family = 'ocr' }
  if ($DryRun) { $ocrArgs.DryRun = $true }
  Invoke-FetchScript $fetchRuntime $ocrArgs
  if ($LASTEXITCODE -ne 0) { Write-Host 'fetch-runtime (ocr) failed.' -ForegroundColor Red; exit 1 }

  Write-Host ''
  Write-Host "Now capture real hashes: scripts\verify-models.ps1 -Target '$Target' -Generate" -ForegroundColor Cyan
} else {
  # --- What you must add manually (R5) ----------------------------------------------
  Write-Host 'Next steps (artifacts NOT provisioned without -WithAssets):' -ForegroundColor Cyan
  Write-Host '  1. Drop GGUF weights into models/chat/ and models/embeddings/ (see manifest local_path),'
  Write-Host "     or re-run with -WithAssets to download + verify them (scripts\fetch-models.ps1)."
  Write-Host '  2. Drop llama-server binaries into runtime/llama.cpp/{win,mac,linux}/ (or -WithAssets).'
  Write-Host "  3. Run scripts\verify-models.ps1 -Target '$Target' to verify checksums."
}
Write-Host ''

# --- The drive's release record (app-update W-20; docs/app-updates.md section 8.5) -----
# config/drive-release.json: the apps, start files and engines now on the drive, written by the node helper the Kit
# builder calls too, so every drive built with node carries the same record for the same drive. Optional: a DIY drive
# is still built on a machine without node, so a missing node or a helper that fails is one line, never this script's
# exit code. Under -Kit the builder writes the record as its last step instead (hashing runtime/ once).
Write-Host 'Release record:'
if ($Kit) {
  Write-Host '  skip config/drive-release.json (build-commercial-drive writes it as its last step)'
} elseif ($DryRun) {
  Write-Host '  + config/drive-release.json'
} else {
  $helperNode = Get-Command node -ErrorAction SilentlyContinue
  if (-not $helperNode) {
    Write-Host '  skip config/drive-release.json (no node on PATH; the drive works without it)' -ForegroundColor Yellow
  } else {
    $ReleaseHelper = Join-Path $PSScriptRoot 'lib/write-drive-release.mjs'
    $recordExit = Invoke-NodeHelper $helperNode.Source 'drive-release.json' @($ReleaseHelper, '--target', $NodeTarget)
    if ($recordExit -ne 0) { Write-Host "  note: config/drive-release.json not written (exit $recordExit); the drive works without it" -ForegroundColor Yellow }
  }
}
Write-Host ''
Write-Host 'Launch from the drive with HILBERTRAUM_DRIVE_ROOT set to the drive root:' -ForegroundColor Cyan
Write-Host "  `$env:HILBERTRAUM_DRIVE_ROOT = '$Target'"
# The success path ends with an exit code of its own, as fetch-models, fetch-runtime and verify-models do: without it a
# caller in the same PowerShell session read $LASTEXITCODE as the last native call left it, a record helper's failure
# included, which is a note above and never this script's exit code (P3 exit L-2). The .sh twin ends with its echo.
exit 0
