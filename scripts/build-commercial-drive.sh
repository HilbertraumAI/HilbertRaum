#!/usr/bin/env bash
# Build a finished, verified, sellable commercial drive (Phase 13, spec section 12.2).
#
# The master pipeline that ties Phase 11 + Phase 12 + signing together. Runs, in order:
#   1. prepare-drive  --force --kit      # commercial policy (encrypted, network denied) + the Kit's updates key
#   2. fetch-models   --bundled          # the bundled set's verified weights (#766)
#   3. fetch-runtime  --os win|mac|linux # verified llama.cpp sidecar for EVERY shipped OS
#   4. package + sign + notarize         # MANUAL (secrets never in the repo)
#   5. copy launcher + portable app + user docs onto the drive root
#   6. verify-models  --generate         # capture real hashes -> config/checksums.json
#   7. final check: the CANONICAL gate (assertCommercialDrive, run through the built
#      apps/desktop/out/tools/assert-commercial-drive.mjs -- needs `npm run build` and
#      node on PATH) after a native pre-flight -- exits 1 unless the drive is sellable.
#      SELLABLE is printed only from the canonical verdict (#233, #234). The gate also
#      requires the app artifact + launcher for every platform in --platforms and a
#      recorded, matching hash for every sidecar binary, and (app-update W-33) the Kit's
#      updates key in policy.json, a release record naming the apps' version, the support
#      end in the builder's bytes, every engine file recorded in its marker, the macOS
#      app as its zip and no read-only app; it refuses a drive that was started
#      (anything in updates/). Since T5.10 it verifies the release's signed envelope
#      (--release-envelope) with the key set the gate tool embeds, and requires every root
#      app, start file and the read-me to be the signed release's file (named as the
#      release names it, its SHA-256 the payload's), the Windows app to carry an RFC
#      3161 timestamp, and the drive's runtime-sources.yaml and DRIVE-NOTICES.md to be the
#      gate tool's copies: so build the tool (npm run build) in a checkout of the release tag.
#
# Between steps 6 and 7 an un-numbered block writes the build's last two files: the Kit's support end,
# config/kit-support.txt (from --support-end, written once per Kit), then the drive's release record,
# config/drive-release.json (the apps, start files and engines now on the drive; docs/app-updates.md §8.4, §8.5).
# Both are written by node helpers under scripts/lib, so node 22.18 or later must be on PATH; the month, node and an
# existing support end are checked before step 1.
#
# The verdict is assertCommercialDrive's (apps/desktop/src/main/services/commercial-drive.ts,
# the CANONICAL, unit-tested gate). This script ORCHESTRATES the existing scripts; it does not
# re-implement them. The order of the steps lives here and in the .ps1 twin alone
# (tests/integration/script-orchestration.test.ts runs it).
#
# SIGNING IS MANUAL. The green gate does not sign. Supply the pre-built, signed app(s)
# via --app-artifact (repeatable, one per platform), or use --skip-package (the drive is
# NOT SELLABLE until the apps are on it). The script REFUSES to proceed when a differently
# named HilbertRaum-* artifact (or an extracted .app) already sits at the drive root --
# delete the old build first (#233). See docs/packaging.md.
#
# Usage:
#   scripts/build-commercial-drive.sh --target /Volumes/HILBERTRAUM --accept-license --support-end 2031-12 \
#       [--app-artifact ./release/HilbertRaum-0.1.0.AppImage]... [--release-envelope <path>] \
#       [--platforms win-x64,mac-arm64,linux-x64] [--kiwix-source-dir <archive dir>] [--skip-package] \
#       [--verify-only] [--dry-run]
#   --release-envelope  the release's signed envelope, hilbertraum-release.dsse.json, downloaded with
#                       the release's assets: the final gate verifies it with the key set its tool
#                       embeds; without it the drive is NOT SELLABLE, by name (this script's own line,
#                       whatever gate tool it runs), though every other step runs. Given twice, it is
#                       refused (exit 1). When given, the file must exist: checked before step 1,
#                       --verify-only and --dry-run included
#   --support-end       the month this Kit's support period ends, YYYY-MM: written once into
#                       config/kit-support.txt (W-17). Required on every run but --verify-only, a
#                       --dry-run included; not before this computer's current month; echoed in words
#                       before step 1. A drive that holds another month is refused: to re-stamp unsold
#                       stock, delete config/kit-support.txt on purpose and run again
#   --platforms         the platforms this kit is sold for (default all three)
#   --kiwix-source-dir  install the kiwix-tools corresponding-source bundle from this
#                       maintainer-local archive dir before fetching kiwix_tools binaries
#                       (#339 P8-4); omitted = this Kit ships no kiwix-tools at all
#   --skip-package  copy no app; the support end and a release record without an app version are
#                   still written: after copying the apps by hand, write the record again
#                   (docs/packaging.md) before the --verify-only check
#   --verify-only skip steps 1-6 and the record block, run only the final gate against the drive as
#                 it is: nothing is written, and --support-end is not needed (given, it is ignored).
#                 The gate reads config/drive-release.json and config/kit-support.txt as they are,
#                 so after a change to the apps write the record again first (docs/packaging.md)
#   --dry-run     download and change nothing; the final gate still runs and prints its verdict
set -euo pipefail

TARGET=""
ACCEPT_LICENSE=0
APP_ARTIFACTS=()
PLATFORMS="win-x64,mac-arm64,linux-x64"
KIWIX_SOURCE_DIR=""
SUPPORT_END=""
RELEASE_ENVELOPE=""
RELEASE_ENVELOPE_GIVEN=0
SKIP_PACKAGE=0
VERIFY_ONLY=0
DRY_RUN=0

# The release envelope's flag once only (T5.10 review m-1), in either spelling: two envelopes would leave open which
# release the Kit is judged against. The gate tool refuses its flag twice too, and PowerShell the .ps1's parameter.
release_envelope_once() {
  if [[ $RELEASE_ENVELOPE_GIVEN -eq 1 ]]; then
    echo "--release-envelope given more than once: two envelopes would leave open which release the Kit is judged against" >&2
    exit 1
  fi
  RELEASE_ENVELOPE_GIVEN=1
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --target) TARGET="${2:-}"; shift 2 ;;
    --target=*) TARGET="${1#*=}"; shift ;;
    --accept-license) ACCEPT_LICENSE=1; shift ;;
    --app-artifact) APP_ARTIFACTS+=("${2:-}"); shift 2 ;;
    --app-artifact=*) APP_ARTIFACTS+=("${1#*=}"); shift ;;
    --platforms) PLATFORMS="${2:-}"; shift 2 ;;
    --platforms=*) PLATFORMS="${1#*=}"; shift ;;
    --kiwix-source-dir) KIWIX_SOURCE_DIR="${2:-}"; shift 2 ;;
    --kiwix-source-dir=*) KIWIX_SOURCE_DIR="${1#*=}"; shift ;;
    --support-end) SUPPORT_END="${2:-}"; shift 2 ;;
    --support-end=*) SUPPORT_END="${1#*=}"; shift ;;
    --release-envelope) release_envelope_once; RELEASE_ENVELOPE="${2:-}"; shift 2 ;;
    --release-envelope=*) release_envelope_once; RELEASE_ENVELOPE="${1#*=}"; shift ;;
    --skip-package) SKIP_PACKAGE=1; shift ;;
    --verify-only) VERIFY_ONLY=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    -h|--help) grep '^#' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown argument: $1" >&2; exit 2 ;;
  esac
done

if [[ -z "$TARGET" ]]; then
  echo "Error: --target <drive-root> is required" >&2
  exit 2
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"

# The platforms a kit can be sold for -- keep in sync with KIT_PLATFORMS in
# apps/desktop/src/shared/runtime-sources.ts (script-drift test).
KIT_PLATFORMS=(
  win-x64
  mac-arm64
  linux-x64
)
[[ -n "$PLATFORMS" ]] || { echo "--platforms must name at least one platform" >&2; exit 2; }
IFS=',' read -r -a PLATFORM_LIST <<< "$PLATFORMS"
for p in "${PLATFORM_LIST[@]}"; do
  known=0
  for k in "${KIT_PLATFORMS[@]}"; do [[ "$p" == "$k" ]] && known=1; done
  if [[ $known -eq 0 ]]; then
    echo "Unknown platform '$p' -- known: ${KIT_PLATFORMS[*]}" >&2
    exit 2
  fi
done
# A Kit's support end (W-17): required on every run that writes, a dry run included, so a rehearsal fails where the run
# would. Checked as a plain string here; the helper below checks the month itself.
if [[ $VERIFY_ONLY -eq 0 && -z "$SUPPORT_END" ]]; then
  echo "--support-end <YYYY-MM> is required: the month this Kit's support ends (config/kit-support.txt)" >&2
  exit 2
fi
# The version the artifacts must carry = the desktop package's (electron-builder and the
# release workflow name HilbertRaum-<version>-... from apps/desktop/package.json).
APP_VERSION="$(sed -n 's/^[[:space:]]*"version":[[:space:]]*"\([^"]*\)".*/\1/p' "$REPO_ROOT/apps/desktop/package.json" | head -n1)"

# Refuse to proceed when another app artifact already sits at the drive root (#233): the
# copy in step 4 overwrites only the same basename, so an older build would stay beside
# the new one and the launchers would find two. Delete it first, on purpose.
# Every artifact must exist, too: step 4 copies them only after steps 1-3 have downloaded
# every weight and runtime, which is where a typo used to surface (#769).
if [[ ${#APP_ARTIFACTS[@]} -gt 0 && $VERIFY_ONLY -eq 0 ]]; then
  for artifact in "${APP_ARTIFACTS[@]}"; do
    if [[ ! -e "$artifact" ]]; then echo "AppArtifact not found: $artifact" >&2; exit 1; fi
  done
  PRIOR=()
  shopt -s nullglob
  for existing in "$TARGET"/HilbertRaum-* "$TARGET"/*.app; do
    name="$(basename "$existing")"
    incoming=0
    for a in "${APP_ARTIFACTS[@]}"; do [[ "$(basename "$a")" == "$name" ]] && incoming=1; done
    [[ $incoming -eq 0 ]] && PRIOR+=("$name")
  done
  shopt -u nullglob
  if [[ ${#PRIOR[@]} -gt 0 ]]; then
    echo "Refusing to proceed: another app artifact already sits at the drive root:" >&2
    for p in "${PRIOR[@]}"; do echo "  - $p" >&2; done
    echo "  Delete it first (a drive must carry exactly one app build), then re-run." >&2
    exit 1
  fi
fi
# The release's signed envelope (T5.10, W-33): not needed to run (a rehearsal reaches the gate, which refuses the verdict
# without it), but when given it must exist, checked here before step 1 in every mode, as the artifacts are. It is
# handed to the gate as given, as the target is (the gate resolves a relative path from this folder); no native
# pre-flight of its own: the gate is the authority.
if [[ -n "$RELEASE_ENVELOPE" && ! -f "$RELEASE_ENVELOPE" ]]; then
  echo "--release-envelope file not found: $RELEASE_ENVELOPE" >&2
  exit 1
fi

step() { echo; echo "[$1] $2"; }
# Runs a node helper of scripts/lib (node --no-warnings: Node's own warnings name local paths) and shows only the lines
# of its own, each starting with $1; returns its exit code. prepare-drive.sh holds the same function (script-drift.test.ts).
node_helper() {
  local prefix="$1" out line code=0
  shift
  out="$(node --no-warnings "$@" 2>&1)" || code=$?
  while IFS= read -r line; do
    case "$line" in "$prefix"*) echo "  $line" ;; esac
  done <<< "$out"
  return "$code"
}

echo "Build a COMMERCIAL (sellable) drive at: $TARGET"
echo "  platforms: $PLATFORMS | app version: $APP_VERSION"
[[ $DRY_RUN -eq 1 ]] && echo "(dry run -- nothing will be changed; the final gate still runs)"
[[ $VERIFY_ONLY -eq 1 ]] && echo "(verify only -- steps 1-6 skipped)"

# The Kit's support end and the drive's release record (W-17, W-20; docs/app-updates.md §8.4, §8.5) are the build's
# last writes, by two node helpers. Both are checked here, before any download: node itself, the month (in a dry run
# too) and whatever config/kit-support.txt holds already (it is written once per Kit), so a build that could not finish
# stops before step 1, as a missing artifact does (#769). The month is echoed in words for the owner to read.
KIT_SUPPORT_HELPER="$REPO_ROOT/scripts/lib/write-kit-support.mjs"
RELEASE_HELPER="$REPO_ROOT/scripts/lib/write-drive-release.mjs"
if [[ $VERIFY_ONLY -eq 1 ]]; then
  if [[ -n "$SUPPORT_END" ]]; then echo "(verify only -- --support-end ignored: nothing is written)"; fi
else
  if ! command -v node >/dev/null 2>&1; then
    echo "build-commercial-drive needs node 22.18 or later on PATH: it writes config/kit-support.txt and config/drive-release.json" >&2
    exit 1
  fi
  # The lines node_helper shows are kept, then shown, so the check below can tell whether there was one (node_helper is
  # prepare-drive.sh's, byte for byte, so it counts nothing itself).
  check_exit=0
  check_shown="$(node_helper kit-support.txt "$KIT_SUPPORT_HELPER" --target "$TARGET" --support-end "$SUPPORT_END" --check)" || check_exit=$?
  if [[ -n "$check_shown" ]]; then printf '%s\n' "$check_shown"; fi
  if [[ $check_exit -eq 2 ]]; then exit 2; fi
  # Only the helper's own lines are shown, so a node that ended without one (a helper file missing from the checkout,
  # whose "Cannot find module" line names a path) would leave no word at all: name the helper and its exit, as the
  # record block below does (T3.6 B-1). A refusal of the helper's own (another month already on this drive, a stamp
  # not in the builder's bytes, an old Node) has said why in its line, which then stands alone (P3 exit L-1).
  if [[ $check_exit -ne 0 ]]; then
    if [[ -z "$check_shown" ]]; then
      echo "  write-kit-support.mjs failed (exit $check_exit) before step 1: run it by hand with --check to see why" >&2
    fi
    exit 1
  fi
fi

if [[ $VERIFY_ONLY -eq 0 ]]; then
# --- 1. Lay out the drive with the COMMERCIAL policy --------------------------------
step 1 "Lay out the drive (commercial policy: encryption required, no phone-home)"
PREP=(--target "$TARGET" --force --kit)
[[ $DRY_RUN -eq 1 ]] && PREP+=(--dry-run)
bash "$SCRIPT_DIR/prepare-drive.sh" "${PREP[@]}"

# --- 2. Download + verify the bundled model weights --------------------------------
# A Kit preloads only its bundled set (bundled_on_preconfigured_drive: true, #766). Every
# other manifest stays on the drive as the in-app download catalog.
step 2 "Download + verify the bundled model weights"
MODELS=(--target "$TARGET" --bundled)
[[ $ACCEPT_LICENSE -eq 1 ]] && MODELS+=(--accept-license)
[[ $DRY_RUN -eq 1 ]] && MODELS+=(--dry-run)
bash "$SCRIPT_DIR/fetch-models.sh" "${MODELS[@]}"

# --- 3. Download + verify the llama.cpp sidecar builds for EVERY shipped OS ---------
# A sold drive must run on every OS the launchers support (win/mac/linux); fetching only
# the build-host's OS would ship a drive whose other sidecar dirs are empty. Since
# Phase 14 win/linux ship TWO builds each: the default Vulkan full build (degrades to CPU
# on GPU-less machines) into runtime/llama.cpp/<os>/ plus the pure-CPU safety net into
# runtime/llama.cpp/<os>/cpu/ (the app's fallback ladder rung 3). mac ships Metal only.
step 3 "Download + verify the llama.cpp sidecar builds (every shipped OS)"
# --commercial (#234): a placeholder archive hash is refused before any download, a
# hashless (legacy) install marker is re-fetched instead of skipped, and the marker
# records the binary hash only after a verified archive.
for os_name in win mac linux; do
  RUNTIME=(--target "$TARGET" --os "$os_name" --commercial)
  [[ $DRY_RUN -eq 1 ]] && RUNTIME+=(--dry-run)
  bash "$SCRIPT_DIR/fetch-runtime.sh" "${RUNTIME[@]}"
  if [[ "$os_name" != "mac" ]]; then
    CPU_NET=(--target "$TARGET" --os "$os_name" --backend cpu --commercial)
    [[ $DRY_RUN -eq 1 ]] && CPU_NET+=(--dry-run)
    bash "$SCRIPT_DIR/fetch-runtime.sh" "${CPU_NET[@]}"
  fi
done
# Second sidecar family (Phase 36): the whisper.cpp transcriber CLI, for every Kit platform
# (explicit --arch, never inherited from the yaml): upstream's Windows build, and the macOS
# arm64 and Linux x64 builds HilbertRaum makes from the same pinned source (app-update T5.14;
# docs/app-updates.md §6.8), all downloaded and checked against the pin like every other
# engine. The sell gate requires every whisper_cpp build the yaml lists; compiling one is for
# DIY drives only (docs/packaging.md). script-drift.test.ts holds these entries to the yaml.
for whisper_entry in "win|x64" "mac|arm64" "linux|x64"; do
  whisper_os="${whisper_entry%%|*}"
  whisper_arch="${whisper_entry#*|}"
  WHISPER=(--target "$TARGET" --os "$whisper_os" --arch "$whisper_arch" --family whisper_cpp --commercial)
  [[ $DRY_RUN -eq 1 ]] && WHISPER+=(--dry-run)
  bash "$SCRIPT_DIR/fetch-runtime.sh" "${WHISPER[@]}"
done
# OCR language files (Phase 38, D32): the ocr/ asset class — plain sha256-verified
# traineddata files, OS-independent (one run covers every shipped OS).
OCR_ASSETS=(--target "$TARGET" --family ocr --commercial)
[[ $DRY_RUN -eq 1 ]] && OCR_ASSETS+=(--dry-run)
bash "$SCRIPT_DIR/fetch-runtime.sh" "${OCR_ASSETS[@]}"

# --- Kiwix-tools corresponding-source bundle (#339 P8-4) ---------------------------
# UN-NUMBERED: sits between the runtime sidecars above and packaging below, outside the
# seven numbered steps.
# SOURCE FIRST: the bundle is installed + re-verified BEFORE the kiwix_tools binaries are
# fetched, so a failed/aborted install can never leave binaries on the drive without their
# complete corresponding source. Omitted --kiwix-source-dir = this Kit ships no kiwix-tools
# at all; the buyer installs the (unbundled) family in-app instead (its own download, its
# own consent) -- checkSourceBundle then finds no kiwix_tools binary present and passes.
if [[ -z "$KIWIX_SOURCE_DIR" ]]; then
  echo
  echo "(no --kiwix-source-dir: this Kit ships no kiwix-tools; the buyer installs the family in-app)"
else
  echo
  echo "Installing the kiwix-tools corresponding-source bundle (#339 P8-4)"
  if ! command -v node >/dev/null 2>&1; then
    echo "  install-kiwix-source-bundle.mjs needs node on PATH" >&2
    exit 1
  fi
  KIWIX_INSTALL_ARGS=("$REPO_ROOT/scripts/install-kiwix-source-bundle.mjs" --target "$TARGET" --source-dir "$KIWIX_SOURCE_DIR")
  [[ $DRY_RUN -eq 1 ]] && KIWIX_INSTALL_ARGS+=(--dry-run)
  if ! node "${KIWIX_INSTALL_ARGS[@]}"; then
    echo "  install-kiwix-source-bundle.mjs failed -- refusing to fetch kiwix-tools binaries without their source" >&2
    exit 1
  fi
  echo "  Fetching the kiwix-tools binaries for every Kit platform (explicit --arch, never inherited from the yaml)"
  for kiwix_entry in "win|x64" "mac|arm64" "linux|x64"; do
    kiwix_os="${kiwix_entry%%|*}"
    kiwix_arch="${kiwix_entry#*|}"
    KIWIX_RUNTIME=(--target "$TARGET" --os "$kiwix_os" --arch "$kiwix_arch" --family kiwix_tools --commercial)
    [[ $DRY_RUN -eq 1 ]] && KIWIX_RUNTIME+=(--dry-run)
    bash "$SCRIPT_DIR/fetch-runtime.sh" "${KIWIX_RUNTIME[@]}"
  done
fi

# --- 4. Package + sign + notarize (MANUAL) -----------------------------------------
step 4 "Package + sign the app (MANUAL -- secrets never in the repo)"
if [[ $SKIP_PACKAGE -eq 1 ]]; then
  echo "  --skip-package set: skipping packaging. Sign + copy the app yourself (NOT SELLABLE until then)."
elif [[ ${#APP_ARTIFACTS[@]} -gt 0 ]]; then
  for artifact in "${APP_ARTIFACTS[@]}"; do
    DST="$TARGET/$(basename "$artifact")"
    if [[ $DRY_RUN -eq 1 ]]; then echo "  copy $artifact -> $DST"
    else cp -R "$artifact" "$DST"; echo "  copied signed app -> $DST"; fi
  done
else
  echo "  No --app-artifact supplied. Build + sign the app for every platform in --platforms, then"
  echo "  re-run with --app-artifact <path>..., or copy them onto the drive manually. See docs/packaging.md."
fi

# --- 5. Copy the launcher + user docs onto the drive root --------------------------
# NOTE: the root license/attribution artifacts (LICENSE, THIRD-PARTY-NOTICES.md,
# DRIVE-NOTICES.md — LIC-1) are NOT re-copied here: step 1 runs prepare-drive, whose
# base flow already places them at the drive root; the step-7 gate below verifies them.
step 5 "Copy the launcher + user docs onto the drive root"
for f in "Start HilbertRaum.cmd" "Start HilbertRaum.command" "start-hilbertraum.sh" "READ ME FIRST.txt"; do
  src="$REPO_ROOT/launchers/$f"
  if [[ -f "$src" ]]; then
    if [[ $DRY_RUN -eq 1 ]]; then echo "  copy $f -> drive root"
    else cp "$src" "$TARGET/$f"; echo "  copied $f"; fi
  fi
done
# Make the POSIX launchers executable.
[[ $DRY_RUN -eq 0 ]] && chmod +x "$TARGET/Start HilbertRaum.command" "$TARGET/start-hilbertraum.sh" 2>/dev/null || true

# --- 6. Capture real hashes + verify -----------------------------------------------
step 6 "Capture real hashes + verify all weights"
if [[ $DRY_RUN -eq 1 ]]; then
  echo "  (dry run: skipping verify-models)"
else
  bash "$SCRIPT_DIR/verify-models.sh" --target "$TARGET" --generate
fi

# --- Record what this drive was built with (W-17, W-20) ------------------------------
# UN-NUMBERED, like the kiwix bundle: the build's last writes, after step 6 and before the final check, inside the
# verify-only guard (--verify-only writes neither file). First the Kit's support end, config/kit-support.txt (written
# once per Kit: the same month is kept, another one refused; docs/app-updates.md §8.4), then the drive's release record,
# config/drive-release.json (the apps, start files and engines now on the drive, §8.5), which must come last: a change
# after it leaves a record that no longer says what the drive holds. The stamp is in config/, which the record never
# lists. A failure of either stops the build here, with the helper's own line.
echo
echo "Record what this drive was built with"
if [[ $DRY_RUN -eq 1 ]]; then
  echo "  would write config/kit-support.txt: $SUPPORT_END"
  echo "  would write config/drive-release.json"
else
  stamp_exit=0
  node_helper kit-support.txt "$KIT_SUPPORT_HELPER" --target "$TARGET" --support-end "$SUPPORT_END" || stamp_exit=$?
  if [[ $stamp_exit -ne 0 ]]; then
    echo "  write-kit-support.mjs failed (exit $stamp_exit): the build stops here" >&2
    exit 1
  fi
  record_exit=0
  node_helper drive-release.json "$RELEASE_HELPER" --target "$TARGET" || record_exit=$?
  if [[ $record_exit -ne 0 ]]; then
    echo "  write-drive-release.mjs failed (exit $record_exit): the build stops here" >&2
    exit 1
  fi
fi
fi # end of steps 1-6 (skipped by --verify-only)

# --- 7. Final check: is this drive sellable? ---------------------------------------
step 7 "Final check: native pre-flight, then the canonical gate (assertCommercialDrive)"
echo "  Native pre-flight of the key invariants (the verdict below comes from the canonical gate):"
# NOTE: policy.json is MACHINE-GENERATED by prepare-drive (the greps below tolerate
# arbitrary whitespace after the colon, but not minified/hand-edited JSON — M24).
PROBLEMS=()
POLICY="$TARGET/config/policy.json"
if [[ -f "$POLICY" ]]; then
  grep -q '"encryption_required":[[:space:]]*true'  "$POLICY" || PROBLEMS+=("policy: encryption not required")
  grep -q '"allow_plaintext_dev_mode":[[:space:]]*true' "$POLICY" && PROBLEMS+=("policy: plaintext allowed")
  # Model downloads are a permitted, user-initiated action on a sold drive; only phone-home
  # channels (update checks, telemetry) must be denied. Mirrors commercial-drive.ts networkDenied.
  grep -q '"allow_update_checks":[[:space:]]*true'  "$POLICY" && PROBLEMS+=("policy: update checks allowed")
  grep -q '"allow_telemetry":[[:space:]]*true'      "$POLICY" && PROBLEMS+=("policy: telemetry allowed")
  grep -q '"require_sha256_match":[[:space:]]*true' "$POLICY" || PROBLEMS+=("policy: sha256 match not required")
else
  PROBLEMS+=("config/policy.json missing")
fi
# No user data on a drive meant to ship empty (spec 12.2, #893). Mirrors assertCommercialDrive's
# rule (commercial-drive.ts USER_DATA_DIRS / USER_DATA_CONFIG_FILES): every entry directly in these
# folders is user data (updates/: a start on a prepared drive writes updates/update.log, so a Kit
# that was started before it shipped; app-update W-33) -- a file or a link by its own name (a link is never followed), a non-empty
# folder as <dir>/<name>/* (an empty one is fine) -- and so is a vault descriptor or a
# working-copy-lost marker in config/, exact or with a suffix, in any ASCII case (the TS gate's Unicode toLowerCase() also folds rare
# characters such as the Kelvin sign; a recorded non-goal). Fail closed: a folder
# that cannot be listed is "user data unreadable: <dir>/", a file where workspace/, logs/ or config/
# belongs is "user data unreadable: <dir> (not a folder)"; only a missing one passes. The entries
# come from a glob, never from parsing ls, so a name holding a newline is one entry. Bash 3.2: no
# mapfile, and no empty-array expansion under set -u.
USER_DATA_DIRS=(
  workspace
  logs
  updates
)
USER_DATA_CONFIG_FILES=(
  workspace.json
  working-copy-lost.json
)
# 0 when the folder $1 can be listed: the read and enter rights, then ls itself, which also fails
# on a folder a Windows deny entry hides from Git Bash's -r.
ud_can_list() { [[ -r "$1" && -x "$1" ]] && ls -A "$1" >/dev/null 2>&1; }
# 0 when $1 (under $TARGET) is a folder to look into; names why not when it is there and is none.
ud_lookable() {
  [[ -e "$TARGET/$1" ]] || return 1
  if [[ ! -d "$TARGET/$1" ]]; then
    PROBLEMS+=("user data unreadable: $1 (not a folder)")
    return 1
  fi
  if ! ud_can_list "$TARGET/$1"; then
    PROBLEMS+=("user data unreadable: $1/")
    return 1
  fi
}
ud_glob_restore="$(shopt -p dotglob nullglob || true)"
shopt -s dotglob nullglob
for udd in "${USER_DATA_DIRS[@]}"; do
  ud_lookable "$udd" || continue
  for ud_path in "$TARGET/$udd"/*; do
    ud="${ud_path##*/}"
    if [[ -L "$ud_path" || ! -d "$ud_path" ]]; then
      PROBLEMS+=("user data present: $udd/$ud")
      continue
    fi
    # The first entry decides; ls runs only on a folder that shows none, to tell empty from unlistable.
    ud_held=0
    if [[ -r "$ud_path" && -x "$ud_path" ]]; then
      for ud_first in "$ud_path"/*; do ud_held=1; break; done
    fi
    if [[ $ud_held -eq 1 ]]; then
      PROBLEMS+=("user data present: $udd/$ud/*")
    elif ! ud_can_list "$ud_path"; then
      PROBLEMS+=("user data unreadable: $udd/$ud/")
    fi
  done
done
if ud_lookable config; then
  for cf_path in "$TARGET/config"/*; do
    cf="${cf_path##*/}"
    # A name is bytes: macOS tr refuses an invalid UTF-8 sequence in a UTF-8 locale (#919).
    cf_lower="$(printf '%s' "$cf" | LC_ALL=C tr '[:upper:]' '[:lower:]')"
    for udc in "${USER_DATA_CONFIG_FILES[@]}"; do
      if [[ "$cf_lower" == "$udc" || "$cf_lower" == "$udc".* ]]; then PROBLEMS+=("user data present: config/$cf"); fi
    done
  done
fi
eval "$ud_glob_restore"
# App skills present + user-skills empty (assertCommercialDrive parity, skills plan S9 / §14):
# a sold drive ships trusted PRODUCT skills under app-skills/ (a folder with a SKILL.md) and an
# EMPTY user-skills/ (the buyer fills it). Since T8.9 the canonical gate holds app-skills/ to the
# copy its tool carries, file for file; this only fails early, on a drive with no skill folder.
app_skill_count=0
if [[ -d "$TARGET/app-skills" ]]; then
  for sd in "$TARGET/app-skills"/*/; do
    [[ -f "${sd}SKILL.md" ]] && app_skill_count=$((app_skill_count + 1))
  done
fi
[[ $app_skill_count -eq 0 ]] && PROBLEMS+=("no app skills provisioned (a sold drive ships trusted product skills under app-skills/)")
if [[ -d "$TARGET/user-skills" ]]; then
  while IFS= read -r us; do
    [[ -n "$us" ]] && PROBLEMS+=("user skill present on a drive meant to ship empty: user-skills/$us")
  done < <(ls -A "$TARGET/user-skills" 2>/dev/null)
fi
# License gate (assertCommercialDrive parity, spec 13): every shipped model's
# license_review.status must be 'approved'. --accept-license is download-time acceptance,
# NEVER a substitute for the redistribution review a sold drive needs. A model ships when
# it is bundled or its weight is on the drive (#766); every other manifest is the in-app
# download catalog, where the model's own license gate applies. A model with only its
# projector or an extra file on the drive fails the weight gate below and the canonical one.
if [[ $DRY_RUN -eq 0 ]]; then
  DRIVE_MANIFESTS="$TARGET/model-manifests"
  if [[ -d "$DRIVE_MANIFESTS" ]]; then
    mf_field() { sed -n "s/^[[:space:]]*$2[[:space:]]*:[[:space:]]*//p" "$1" | head -n1 | sed 's/[[:space:]][[:space:]]*#.*$//' | tr -d '"'"'"'' | sed 's/[[:space:]]*$//'; }
    while IFS= read -r mf; do
      [[ -n "$mf" ]] || continue
      # Only model manifests (runtime-sources.yaml has no local_path).
      mf_local="$(mf_field "$mf" local_path)"
      [[ -n "$mf_local" ]] || continue
      mf_bundled=0
      grep -Eiq '^[[:space:]]*bundled_on_preconfigured_drive[[:space:]]*:[[:space:]]*true[[:space:]]*(#.*)?$' "$mf" && mf_bundled=1
      if [[ $mf_bundled -eq 0 && ! -f "$TARGET/$mf_local" ]]; then
        continue
      fi
      review_status="$(mf_field "$mf" status)"
      if [[ "$review_status" != "approved" ]]; then
        # A drive built before #766 carries such a weight; the fix is deleting it, not the review.
        mf_hint=""
        [[ $mf_bundled -eq 0 ]] && mf_hint=" — not bundled, its weight is on the drive: delete $mf_local to list it for in-app download"
        PROBLEMS+=("license_review not approved: $(basename "$mf") (status: ${review_status:-missing})$mf_hint")
      fi
    done < <(find "$DRIVE_MANIFESTS" \( -name '*.yaml' -o -name '*.yml' \) -type f | sort)
  else
    PROBLEMS+=("model-manifests missing on the drive")
  fi
fi
# License/attribution artifacts gate (assertCommercialDrive parity, LIC-1, full-audit
# 2026-07-12b): a sold drive ships MIT binaries + Apache-2.0 weights/traineddata + the
# GPL app — the three root notice files prepare-drive copies discharge the recorded
# "ship the LICENSE/NOTICE attribution with the drive" requirements. Missing OR EMPTY
# fails. Keep in sync with commercial-drive.ts DRIVE_LICENSE_ARTIFACTS (script-drift test).
LICENSE_ARTIFACTS=(
  LICENSE
  THIRD-PARTY-NOTICES.md
  DRIVE-NOTICES.md
)
for lic in "${LICENSE_ARTIFACTS[@]}"; do
  if [[ ! -s "$TARGET/$lic" ]]; then
    PROBLEMS+=("license/attribution artifact missing or empty at the drive root: $lic (re-run prepare-drive)")
  fi
done
# Runtime-marker pre-flight (Phase 14): every pinned sidecar
# build must be PRESENT (binary) and carry a .hilbertraum-runtime.json whose version AND
# backend match runtime-sources.yaml — a missing binary or a missing/stale marker means
# the drive ships the wrong build (e.g. a CPU-era binary after the default moved to
# vulkan, or a half-deleted install). The dir|backend list mirrors the committed yaml
# pin; keep them in sync. NOT assertCommercialDrive's reading of the marker (#1028): this
# sed takes the last "version"/"backend" on the line and can pass a marker that is cut
# short or damaged. The canonical gate run in step 7 reads it as the app does and is the
# authority; this check only fails early.
if [[ $DRY_RUN -eq 0 ]]; then
  RT_SOURCES="$TARGET/model-manifests/runtime-sources.yaml"
  if [[ -f "$RT_SOURCES" ]]; then
    # Per-family pinned versions (Phase 36: the yaml holds llama_cpp AND whisper_cpp) —
    # take the first version: line INSIDE each top-level family block.
    LLAMA_VERSION=""; WHISPER_VERSION=""; rt_top=""
    while IFS= read -r rt_raw; do
      rt_line="${rt_raw%$'\r'}"
      [[ "$rt_line" =~ ^[[:space:]]*# ]] && continue
      if [[ "$rt_line" =~ ^([A-Za-z0-9_]+)[[:space:]]*:[[:space:]]*$ ]]; then
        rt_top="${BASH_REMATCH[1]}"; continue
      fi
      if [[ "$rt_line" =~ ^[[:space:]]*version[[:space:]]*:[[:space:]]*(.+)$ ]]; then
        rt_v="$(echo "${BASH_REMATCH[1]}" | sed 's/[[:space:]][[:space:]]*#.*$//' | tr -d '"'"'"'' | sed 's/[[:space:]]*$//')"
        [[ "$rt_top" == "llama_cpp" && -z "$LLAMA_VERSION" ]] && LLAMA_VERSION="$rt_v"
        [[ "$rt_top" == "whisper_cpp" && -z "$WHISPER_VERSION" ]] && WHISPER_VERSION="$rt_v"
      fi
    done < "$RT_SOURCES"
    for rt_entry in \
      "llama|runtime/llama.cpp/win|vulkan|llama-server.exe" \
      "llama|runtime/llama.cpp/win/cpu|cpu|llama-server.exe" \
      "llama|runtime/llama.cpp/mac|metal|llama-server" \
      "llama|runtime/llama.cpp/linux|vulkan|llama-server" \
      "llama|runtime/llama.cpp/linux/cpu|cpu|llama-server" \
      "whisper|runtime/whisper.cpp/win|cpu|whisper-cli.exe" \
      "whisper|runtime/whisper.cpp/mac|cpu|whisper-cli" \
      "whisper|runtime/whisper.cpp/linux|cpu|whisper-cli"; do
      rt_family="${rt_entry%%|*}"
      rt_rest="${rt_entry#*|}"
      rt_dir="${rt_rest%%|*}"
      rt_rest="${rt_rest#*|}"
      rt_backend="${rt_rest%%|*}"
      rt_bin="${rt_rest#*|}"
      RT_VERSION="$LLAMA_VERSION"; [[ "$rt_family" == "whisper" ]] && RT_VERSION="$WHISPER_VERSION"
      # #986: an engine install interrupted on this drive leaves <dir>.new or <dir>.old beside
      # the install until the app's next start there finishes or rolls back the swap. A Kit must
      # not ship either: it is a second engine copy (assertCommercialDrive parity). Exact names.
      for swap_left in "$rt_dir.new" "$rt_dir.old"; do
        if [[ -e "$TARGET/$swap_left" || -L "$TARGET/$swap_left" ]]; then
          PROBLEMS+=("runtime: $swap_left is left from an interrupted engine install (start the app on this drive once, or delete it)")
        fi
      done
      marker_file="$TARGET/$rt_dir/.hilbertraum-runtime.json"
      bin_file="$TARGET/$rt_dir/$rt_bin"
      if [[ ! -f "$bin_file" ]]; then
        PROBLEMS+=("runtime: $rt_bin missing under $rt_dir (re-run fetch-runtime)")
      elif [[ ! -f "$marker_file" ]]; then
        PROBLEMS+=("runtime: no .hilbertraum-runtime.json install marker under $rt_dir (re-run fetch-runtime)")
      else
        m_version="$(sed -n 's/.*"version":"\([^"]*\)".*/\1/p' "$marker_file")"
        m_backend="$(sed -n 's/.*"backend":"\([^"]*\)".*/\1/p' "$marker_file")"
        if [[ (-n "$RT_VERSION" && "$m_version" != "$RT_VERSION") || "$m_backend" != "$rt_backend" ]]; then
          PROBLEMS+=("runtime: $rt_dir marker does not match the pinned $RT_VERSION/$rt_backend (re-run fetch-runtime)")
        fi
      fi
    done
  else
    PROBLEMS+=("model-manifests/runtime-sources.yaml missing on the drive")
  fi
fi
# #986: the knowledge-pack tools are optional, so the matrix above has no row for them, but an engine
# install interrupted on this drive leaves their swap folders just the same (assertCommercialDrive
# parity; script-drift.test.ts holds this list to runtime-sources.yaml). Exact names only.
KIWIX_TOOLS_DIRS=(
  'runtime/kiwix-tools/win'
  'runtime/kiwix-tools/mac'
  'runtime/kiwix-tools/linux'
)
if [[ $DRY_RUN -eq 0 ]]; then
  for kt_dir in "${KIWIX_TOOLS_DIRS[@]}"; do
    for swap_left in "$kt_dir.new" "$kt_dir.old"; do
      if [[ -e "$TARGET/$swap_left" || -L "$TARGET/$swap_left" ]]; then
        PROBLEMS+=("runtime: $swap_left is left from an interrupted engine install (start the app on this drive once, or delete it)")
      fi
    done
  done
fi
# T8.9 (docs/app-updates.md 9.5, the engines row (b)): an engine install of the app-update engine half (6.6) works in
# <os>@<pin>.new and <os>@<pin>.download beside its pin folder, so an interrupted one leaves them in the family dir.
# Every entry of a family dir named <os>@<x>.new or <os>@<x>.download (any <x>, an empty one too), its letters A-Z
# folded and nothing else (the ending too), is named, whatever it is: -e || -L sees a dangling link too. A pin folder and
# any other <os>@ name are the canonical gate's alone (step 7). script-drift.test.ts holds this list to
# runtime-sources.yaml.
ENGINE_FAMILY_DIRS=(
  'runtime/llama.cpp'
  'runtime/whisper.cpp'
  'runtime/kiwix-tools'
)
if [[ $DRY_RUN -eq 0 ]]; then
  for fam_dir in "${ENGINE_FAMILY_DIRS[@]}"; do
    [[ -d "$TARGET/$fam_dir" ]] || continue
    for fam_entry in "$TARGET/$fam_dir"/*; do
      [[ -e "$fam_entry" || -L "$fam_entry" ]] || continue
      fam_name="${fam_entry##*/}"
      case "$fam_name" in
        [Ww][Ii][Nn]@*.[Nn][Ee][Ww] | [Ww][Ii][Nn]@*.[Dd][Oo][Ww][Nn][Ll][Oo][Aa][Dd] | \
        [Mm][Aa][Cc]@*.[Nn][Ee][Ww] | [Mm][Aa][Cc]@*.[Dd][Oo][Ww][Nn][Ll][Oo][Aa][Dd] | \
        [Ll][Ii][Nn][Uu][Xx]@*.[Nn][Ee][Ww] | [Ll][Ii][Nn][Uu][Xx]@*.[Dd][Oo][Ww][Nn][Ll][Oo][Aa][Dd])
          PROBLEMS+=("runtime: $fam_dir/$fam_name is left from an interrupted engine install (delete it)")
          ;;
      esac
    done
  done
fi
# OCR asset gate (Phase 38, assertCommercialDrive parity): every pinned ocr file must
# be present with a matching sha256 (plain files — the hash IS the install state).
if [[ $DRY_RUN -eq 0 && -f "$TARGET/model-manifests/runtime-sources.yaml" ]]; then
  ocr_top=""; ocr_lang=""; ocr_sha=""; ocr_dest=""
  # The loop below calls this between a match and its BASH_REMATCH read, so it must not run
  # a `=~` of its own: that clobbers the caller's capture, and `set -u` ends the script on
  # the second OCR file (#765). Hence grep for the hash test, and the hash from stdin: by
  # filename, a backslash path (git-bash on Windows) prints "\<hash>" and never matches.
  check_ocr_file() {
    [[ -z "$ocr_lang" ]] && return 0
    if [[ ! -f "$TARGET/$ocr_dest" ]]; then
      PROBLEMS+=("ocr: $ocr_dest missing (run fetch-runtime --family ocr)")
    elif printf '%s\n' "$ocr_sha" | grep -Eq '^[a-f0-9]{64}$'; then
      if command -v sha256sum >/dev/null 2>&1; then ocr_actual="$(sha256sum < "$TARGET/$ocr_dest" | awk '{print $1}')"
      else ocr_actual="$(shasum -a 256 < "$TARGET/$ocr_dest" | awk '{print $1}')"; fi
      if [[ "$ocr_actual" != "$ocr_sha" ]]; then
        PROBLEMS+=("ocr: $ocr_dest checksum mismatch (re-run fetch-runtime --family ocr)")
      fi
    fi
  }
  while IFS= read -r ocr_raw; do
    ocr_line="${ocr_raw%$'\r'}"
    [[ "$ocr_line" =~ ^[[:space:]]*# ]] && continue
    if [[ "$ocr_line" =~ ^([A-Za-z0-9_]+)[[:space:]]*:[[:space:]]*$ ]]; then
      check_ocr_file; ocr_lang=""; ocr_top="${BASH_REMATCH[1]}"; continue
    fi
    [[ "$ocr_top" == "ocr" ]] || continue
    if [[ "$ocr_line" =~ ^[[:space:]]*-[[:space:]]*lang[[:space:]]*:[[:space:]]*(.+)$ ]]; then
      check_ocr_file
      ocr_lang="$(echo "${BASH_REMATCH[1]}" | sed 's/[[:space:]][[:space:]]*#.*$//;s/[[:space:]]*$//')"
      ocr_sha=""; ocr_dest=""
      continue
    fi
    if [[ -n "$ocr_lang" && "$ocr_line" =~ ^[[:space:]]+sha256[[:space:]]*:[[:space:]]*(.+)$ ]]; then
      ocr_sha="$(echo "${BASH_REMATCH[1]}" | sed 's/[[:space:]][[:space:]]*#.*$//;s/[[:space:]]*$//' | tr '[:upper:]' '[:lower:]')"
    fi
    if [[ -n "$ocr_lang" && "$ocr_line" =~ ^[[:space:]]+dest[[:space:]]*:[[:space:]]*(.+)$ ]]; then
      ocr_dest="$(echo "${BASH_REMATCH[1]}" | sed 's/[[:space:]][[:space:]]*#.*$//;s/[[:space:]]*$//')"
    fi
  done < "$TARGET/model-manifests/runtime-sources.yaml"
  check_ocr_file
fi
# Weight gate (assertCommercialDrive parity): every weight the Kit ships VERIFIED, at least
# one model bundled (#766), automated — not a manual "confirm it yourself" instruction.
# UNVERIFIED/MISSING/MISMATCH all fail here.
if [[ $DRY_RUN -eq 0 ]]; then
  if ! bash "$SCRIPT_DIR/verify-models.sh" --target "$TARGET" --kit; then
    PROBLEMS+=("weights: verify-models --kit failed (a shipped weight is not VERIFIED, or no model is bundled)")
  fi
fi
[[ $DRY_RUN -eq 1 ]] && echo "  (dry run: weight verification skipped; the canonical gate still runs)"
# No release envelope, no SELLABLE (T5.10 review M-1): this script's own line, whatever the gate tool answers. A tool built
# before T5.10 (an out/tools left by an older build, which survives every checkout) knows no envelope and could exit 0;
# given the flag, it stops at its unknown argument (exit 2).
if [[ -z "$RELEASE_ENVELOPE" ]]; then
  PROBLEMS+=("no release envelope given: pass -ReleaseEnvelope / --release-envelope <path>")
fi
# Canonical gate (#233, #234): the verdict is assertCommercialDrive()'s, run through the
# built tool — SELLABLE is printed only when it passes AND the pre-flight found nothing.
# Reads only the drive (no network). Needs `npm run build` and node on PATH.
GATE_TOOL="$REPO_ROOT/apps/desktop/out/tools/assert-commercial-drive.mjs"
if [[ ! -f "$GATE_TOOL" ]]; then
  PROBLEMS+=("canonical gate not built: $GATE_TOOL missing (run npm run build)")
elif ! command -v node >/dev/null 2>&1; then
  PROBLEMS+=("canonical gate needs node on PATH")
else
  echo "  Canonical gate:"
  GATE_EXIT=0
  # T5.10: the release envelope, when given. The array always holds the three flags, so it is never empty (Bash 3.2
  # under set -u refuses an empty one).
  GATE_ARGS=(--target "$TARGET" --platforms "$PLATFORMS" --app-version "$APP_VERSION")
  [[ -n "$RELEASE_ENVELOPE" ]] && GATE_ARGS+=(--release-envelope "$RELEASE_ENVELOPE")
  node "$GATE_TOOL" "${GATE_ARGS[@]}" || GATE_EXIT=$?
  [[ $GATE_EXIT -ne 0 ]] && PROBLEMS+=("canonical gate: not sellable (exit $GATE_EXIT, see above)")
fi
if [[ ${#PROBLEMS[@]} -gt 0 ]]; then
  echo "  NOT SELLABLE:"
  for p in "${PROBLEMS[@]}"; do echo "    - $p"; done
  exit 1
fi
echo "  SELLABLE: canonical gate passed for $PLATFORMS at $APP_VERSION."

echo
echo "Done. Test the drive on a clean laptop with Wi-Fi OFF (spec section 17 demo)."
