#!/usr/bin/env bash
# Build the voice engine (whisper-cli) HilbertRaum publishes for macOS arm64 and Linux x64 (app-update T5.14, W-78;
# docs/app-updates.md §6.8, §9.7). whisper.cpp ships ready-made programs for Windows only, so the project builds
# `whisper-cli` from the pinned source in .github/workflows/voice-engines.yml, which runs this script on `macos-15` and
# in a pinned `ubuntu:22.04` container on `ubuntu-24.04`. The run's files are workflow artifacts; the owner publishes
# them on a files-only release (§9.7). Nothing here downloads anything.
#
#   bash scripts/build-voice-engine.sh --os mac|linux --source <whisper.cpp checkout> --out <a new or empty folder>
#       [--glibc-max <x.y>]   (required with --os linux)
#
# The source must be a git checkout of whisper.cpp v1.8.6 at its commit (below) with no tracked change: the file names
# say v1.8.6, so the script refuses any other tree. The build runs on the system it is for (no cross build).
#
# The build (each CMake option and why; read from CMakeLists.txt and ggml/CMakeLists.txt at the commit):
# - CMAKE_BUILD_TYPE=Release; BUILD_SHARED_LIBS=OFF (whisper and ggml linked in: the archive holds one program);
# - WHISPER_BUILD_EXAMPLES=ON, because whisper-cli is examples/cli; only the `whisper-cli` target is built, so no other
#   example, no server; WHISPER_BUILD_TESTS=OFF, WHISPER_BUILD_SERVER=OFF, WHISPER_SDL2=OFF, WHISPER_CURL=OFF;
# - CPU only, no GPU: GGML_CPU=ON; GGML_METAL, GGML_VULKAN, GGML_CUDA, GGML_HIP, GGML_MUSA, GGML_SYCL, GGML_OPENCL,
#   GGML_WEBGPU, GGML_RPC, GGML_OPENVINO, WHISPER_COREML and WHISPER_OPENVINO all OFF (Metal is ggml's default on
#   Apple: it is turned off here); GGML_BACKEND_DL=OFF (no backend loaded at run time);
# - macOS keeps ggml's other two Apple defaults: GGML_ACCELERATE=ON and GGML_BLAS=ON with GGML_BLAS_VENDOR=Apple, that is
#   Apple's own math library, the Accelerate framework. It is a system framework under /System/Library/Frameworks,
#   present on every Mac (the `otool -L` check below allows /System, so no new dependency comes in), and it runs on the
#   CPU, not the GPU; without it dictation on a Mac is noticeably slower. No other BLAS (OpenBLAS and the like) is used:
#   the configure output must name the Accelerate framework as the BLAS found, and as found for the CPU backend;
# - Linux: GGML_BLAS=OFF, GGML_ACCELERATE=OFF (an Apple option). The configure output must name the CPU backend alone
#   on Linux, and the BLAS and CPU backends on macOS;
# - GGML_NATIVE=OFF: never `-march=native`/`-mcpu=native`, so the program runs on other processors than the runner's;
#   GGML_OPENMP=OFF (no libgomp; decision D4); GGML_CCACHE=OFF (no cache outside the build folder);
# - Linux x64, ggml's non-native defaults written out (decision D3; ggml/CMakeLists.txt sets them only while
#   GGML_NATIVE_DEFAULT is on, which a set SOURCE_DATE_EPOCH turns off): GGML_SSE42, GGML_AVX, GGML_AVX2, GGML_BMI2,
#   GGML_FMA, GGML_F16C ON; GGML_AVX_VNNI, GGML_AVX512 and its extensions, GGML_AMX_* OFF. So a processor without AVX2,
#   FMA or F16C cannot run it. The enabled set is printed, and AVX-512 or a native flag fails the run;
# - macOS: CMAKE_OSX_ARCHITECTURES=arm64; CMAKE_OSX_DEPLOYMENT_TARGET=12.0, the packaged app's own macOS minimum
#   when hr1 was built (Electron 43: "macOS (Monterey and up)", node_modules/electron/README.md "Platform support"). The
#   app needs macOS 13 since Electron 45 (docs/architecture.md, wave DEP-11). A program built for 12.0 runs there too, so
#   the value stays: a new one is a new build of the engine;
# - -ffile-prefix-map for the source and the build folder (no path of this machine in the program); stripped at link
#   time (Linux `-s`; macOS `-Wl,-S -Wl,-x`, so the linker's own ad-hoc signature stays valid: no `strip` afterwards);
# - Linux: -static-libstdc++ -static-libgcc, so the program needs glibc's own libraries alone.
#
# The checks (each fails the run), on the program unpacked from the archive into an empty folder:
# - Linux: the highest GLIBC_x.y symbol version (`objdump -T`) is at most --glibc-max; no GLIBCXX_, CXXABI_ or GCC_
#   version (static C++ runtime); `ldd` names glibc's own libraries only;
# - macOS: `otool -L` names /usr/lib and /System only; `codesign -v` passes (the linker's ad-hoc signature); `minos`
#   is the deployment target; the one architecture is arm64;
# - both: `whisper-cli --help` exits 0, run from the unpacked folder.
#
# The archive (decision D7): <top>/whisper-cli (0755) and <top>/LICENSE (0644, whisper.cpp's MIT text) under one top
# folder (0755), nothing else and no links; ustar; the names in sorted order; uid and gid 0, no user or group name; every
# mtime the source commit's date; `gzip -n`; COPYFILE_DISABLE=1 (no `._*` member on macOS). The archive's listing fails
# on any `._*`, `__MACOSX`, `.DS_Store` or link member, and its ustar headers are read back: exactly those three
# members, their modes, owner 0, the commit's date.
#
# Built twice, in two fresh build folders: whether the two archives are byte for byte the same is recorded (a
# measurement, not a check); the first is kept.
#
# The Linux run also writes the source archive: `git archive` of the commit (whisper.cpp-v1.8.6-source.tar.gz).
#
# What it writes into --out: files/<the archive> (and, Linux, files/<the source archive>), info/whisper-<os>.json (the
# facts the workflow's pins job puts into voice-engines-pins.json: the file's size and sha256, the runner image, the
# compiler and cmake versions, the source commit, the measured floors, the CPU features, the two-build comparison).
#
# Bash 3.2 (the macOS runner's): no associative arrays, no `${x,,}`, no `mapfile`.
set -euo pipefail

TOOL=build-voice-engine
WHISPER_VERSION=v1.8.6
WHISPER_COMMIT=23ee03506a91ac3d3f0071b40e66a430eebdfa1d
# hr<n>: HilbertRaum's n-th build of the same upstream tag; a second build is hr2, on a new release (record §6.8).
HR_BUILD=hr1
MACOS_DEPLOYMENT_TARGET=12.0

usage() {
  echo "usage: bash scripts/build-voice-engine.sh --os mac|linux --source <whisper.cpp checkout> --out <a new or empty folder> [--glibc-max <x.y>]"
}
die() {
  echo "$TOOL: $*" >&2
  exit 1
}
step() {
  echo "$TOOL: $*"
}

OS=""; SOURCE=""; OUT=""; GLIBC_MAX=""
while [ $# -gt 0 ]; do
  case "$1" in
    --os|--source|--out|--glibc-max)
      [ $# -ge 2 ] || { usage >&2; exit 2; }
      case "$1" in
        --os) OS="$2" ;;
        --source) SOURCE="$2" ;;
        --out) OUT="$2" ;;
        --glibc-max) GLIBC_MAX="$2" ;;
      esac
      shift 2 ;;
    -h|--help) usage; exit 0 ;;
    *) echo "$TOOL: unknown argument: $1" >&2; usage >&2; exit 2 ;;
  esac
done
[ -n "$SOURCE" ] && [ -n "$OUT" ] || { usage >&2; exit 2; }
case "$OS" in
  mac) PLATFORM=macos-arm64; WANT_KERNEL=Darwin; WANT_MACHINE=arm64 ;;
  linux) PLATFORM=linux-x64; WANT_KERNEL=Linux; WANT_MACHINE=x86_64 ;;
  *) usage >&2; exit 2 ;;
esac
if [ "$OS" = linux ]; then
  case "$GLIBC_MAX" in
    [0-9]*.[0-9]*) ;;
    *) echo "$TOOL: --os linux needs --glibc-max <x.y> (the highest glibc symbol version the program may need)" >&2; exit 2 ;;
  esac
elif [ -n "$GLIBC_MAX" ]; then
  echo "$TOOL: --glibc-max is for --os linux only" >&2; exit 2
fi

[ "$(uname -s)" = "$WANT_KERNEL" ] && [ "$(uname -m)" = "$WANT_MACHINE" ] ||
  die "--os $OS builds on $WANT_KERNEL $WANT_MACHINE only (this is $(uname -s) $(uname -m)): no cross build"

# The determinism of the build and the archive: one locale and time zone, no ar dates, no AppleDouble files, and no
# SOURCE_DATE_EPOCH (ggml/CMakeLists.txt reads it as "not native by default"; the options below are explicit anyway).
export LC_ALL=C TZ=UTC0 ZERO_AR_DATE=1 COPYFILE_DISABLE=1
unset SOURCE_DATE_EPOCH

# ---- the source ------------------------------------------------------------------------------------------------------
[ -d "$SOURCE" ] || die "--source $SOURCE is no folder"
SOURCE=$(cd "$SOURCE" && pwd -P)
head=$(git -C "$SOURCE" rev-parse --verify HEAD 2>/dev/null) || die "--source $SOURCE is no git checkout"
[ "$head" = "$WHISPER_COMMIT" ] || die "--source is at $head, not whisper.cpp $WHISPER_VERSION's commit $WHISPER_COMMIT"
[ -z "$(git -C "$SOURCE" status --porcelain --untracked-files=no)" ] || die "--source has tracked changes: build from a clean checkout"
[ -f "$SOURCE/LICENSE" ] || die "--source holds no LICENSE"
COMMIT_EPOCH=$(git -C "$SOURCE" log -1 --format=%ct "$WHISPER_COMMIT")
case "$OS" in
  mac) STAMP=$(date -u -r "$COMMIT_EPOCH" +%Y%m%d%H%M.%S) ;;
  linux) STAMP=$(date -u -d "@$COMMIT_EPOCH" +%Y%m%d%H%M.%S) ;;
esac
step "source: whisper.cpp $WHISPER_VERSION at $WHISPER_COMMIT (commit date $COMMIT_EPOCH, $STAMP UTC), no tracked change"

# ---- the out folder ----------------------------------------------------------------------------------------------------
mkdir -p "$OUT"
OUT=$(cd "$OUT" && pwd -P)
[ -z "$(ls -A "$OUT")" ] || die "--out $OUT is not empty"
WORK=$(mktemp -d "${TMPDIR:-/tmp}/build-voice-engine.XXXXXX")
trap 'rm -rf "$WORK"' EXIT
# The physical path, as the compiler sees it (macOS's temporary folder lies behind a link), for the prefix map.
WORK=$(cd "$WORK" && pwd -P)

TOP="whisper-cli-$WHISPER_VERSION-$HR_BUILD-$PLATFORM"
ARCHIVE="$TOP.tar.gz"
SOURCE_ARCHIVE="whisper.cpp-$WHISPER_VERSION-source.tar.gz"

case "$OS" in
  mac) JOBS=$(sysctl -n hw.ncpu) ;;
  linux) JOBS=$(nproc) ;;
esac
sha256_of() {
  case "$OS" in
    mac) shasum -a 256 "$1" | cut -d' ' -f1 ;;
    linux) sha256sum "$1" | cut -d' ' -f1 ;;
  esac
}
size_of() {
  wc -c < "$1" | tr -d ' '
}
# A JSON string: backslash and quote escaped, control characters dropped (every value here is one line a tool printed).
json() {
  local s
  s=$(printf '%s' "$1" | tr -d '\000-\037')
  s=${s//\\/\\\\}
  s=${s//\"/\\\"}
  printf '"%s"' "$s"
}

# ---- the options -------------------------------------------------------------------------------------------------------
CMAKE_OPTIONS=(
  -DCMAKE_BUILD_TYPE=Release
  -DBUILD_SHARED_LIBS=OFF
  -DWHISPER_BUILD_EXAMPLES=ON
  -DWHISPER_BUILD_TESTS=OFF
  -DWHISPER_BUILD_SERVER=OFF
  -DWHISPER_SDL2=OFF
  -DWHISPER_CURL=OFF
  -DWHISPER_COREML=OFF
  -DWHISPER_OPENVINO=OFF
  -DGGML_NATIVE=OFF
  -DGGML_OPENMP=OFF
  -DGGML_CCACHE=OFF
  -DGGML_BACKEND_DL=OFF
  -DGGML_CPU=ON
  -DGGML_METAL=OFF
  -DGGML_VULKAN=OFF
  -DGGML_CUDA=OFF
  -DGGML_HIP=OFF
  -DGGML_MUSA=OFF
  -DGGML_SYCL=OFF
  -DGGML_OPENCL=OFF
  -DGGML_WEBGPU=OFF
  -DGGML_RPC=OFF
  -DGGML_OPENVINO=OFF
)
case "$OS" in
  mac)
    # Apple's Accelerate framework (ggml's Apple defaults): a system framework, run on the CPU.
    WANT_BACKENDS="BLAS CPU "
    CMAKE_OPTIONS+=(
      -DGGML_ACCELERATE=ON -DGGML_BLAS=ON -DGGML_BLAS_VENDOR=Apple
      -DCMAKE_OSX_ARCHITECTURES=arm64
      -DCMAKE_OSX_DEPLOYMENT_TARGET=$MACOS_DEPLOYMENT_TARGET
      "-DCMAKE_EXE_LINKER_FLAGS=-Wl,-S -Wl,-x"
    )
    ;;
  linux)
    WANT_BACKENDS="CPU "
    CMAKE_OPTIONS+=(
      -DGGML_BLAS=OFF -DGGML_ACCELERATE=OFF
      -DGGML_SSE42=ON -DGGML_AVX=ON -DGGML_AVX2=ON -DGGML_BMI2=ON -DGGML_FMA=ON -DGGML_F16C=ON
      -DGGML_AVX_VNNI=OFF -DGGML_AVX512=OFF -DGGML_AVX512_VBMI=OFF -DGGML_AVX512_VNNI=OFF -DGGML_AVX512_BF16=OFF
      -DGGML_AMX_TILE=OFF -DGGML_AMX_INT8=OFF -DGGML_AMX_BF16=OFF
      "-DCMAKE_EXE_LINKER_FLAGS=-static-libstdc++ -static-libgcc -s"
    )
    ;;
esac

# `sed -n 1p` reads the whole answer: under pipefail a `head` that stops reading early can fail the line.
COMPILER=$(c++ --version 2>/dev/null | sed -n 1p)
CMAKE_VERSION=$(cmake --version | sed -n 1p)
step "compiler: $COMPILER; $CMAKE_VERSION; $JOBS jobs"
if [ "$OS" = mac ]; then step "macOS SDK $(xcrun --show-sdk-version 2>/dev/null || echo unknown), on macOS $(sw_vers -productVersion)"; fi
step "cmake options: ${CMAKE_OPTIONS[*]}"

# ---- one build: configure, build whisper-cli, pack ------------------------------------------------------------------------
CPU_FEATURES=""
build_once() {
  local n="$1" build="$WORK/build-$1" stage="$WORK/stage-$1" log="$WORK/configure-$1.log" map backends variant blas
  mkdir "$build"
  map="-ffile-prefix-map=$SOURCE=/whisper.cpp -ffile-prefix-map=$build=/build"
  step "build $n: configure in a fresh folder"
  cmake -S "$SOURCE" -B "$build" "${CMAKE_OPTIONS[@]}" "-DCMAKE_C_FLAGS=$map" "-DCMAKE_CXX_FLAGS=$map" > "$log" 2>&1 ||
    { cat "$log"; die "build $n: cmake could not configure the source"; }
  cat "$log"
  # The configure output names every backend ggml includes ("Including <name> backend") and the CPU variant's flags.
  backends=$({ grep -E 'Including [A-Za-z0-9_-]+ backend' "$log" || true; } | sed -E 's/.*Including ([A-Za-z0-9_-]+) backend.*/\1/' | sort -u | tr '\n' ' ')
  [ "$backends" = "$WANT_BACKENDS" ] || die "build $n: ggml includes the backends [$backends], not [$WANT_BACKENDS]"
  if [ "$OS" = mac ]; then
    # The BLAS found must be Apple's Accelerate framework alone, and the CPU backend must have found it too.
    blas=$({ grep -E 'BLAS found, Libraries:' "$log" || true; } | sed -E 's/.*BLAS found, Libraries: *//' | sed -n 1p)
    case "$blas" in
      *";"*|"") die "build $n: the BLAS found is [$blas], not the Accelerate framework alone" ;;
    esac
    [ "${blas##*/}" = Accelerate.framework ] || die "build $n: the BLAS found is [$blas], not the Accelerate framework"
    grep -q 'Accelerate framework found' "$log" || die "build $n: the CPU backend did not find the Accelerate framework"
    step "build $n: BLAS: $blas (Apple's Accelerate framework, on the CPU)"
  fi
  # CMake prints the flags as a list (`;` between them).
  variant=$({ grep -E 'Adding CPU backend variant' "$log" || true; } | sed -E 's/.*Adding CPU backend variant [^:]*: *//' | tr ';' ' ' | sed -n 1p)
  case " $variant " in
    *native*|*avx512*|*AVX512*|*amx*|*AMX*) die "build $n: the CPU backend's flags [$variant] name a native or AVX-512/AMX target" ;;
  esac
  if [ "$OS" = linux ]; then
    for flag in -msse4.2 -mavx -mavx2 -mbmi2 -mfma -mf16c; do
      case " $variant " in
        *" $flag "*) ;;
        *) die "build $n: the CPU backend's flags [$variant] lack $flag (ggml's non-native x64 default, decision D3)" ;;
      esac
    done
  fi
  CPU_FEATURES="$variant"
  [ -n "$CPU_FEATURES" ] || CPU_FEATURES="none: the compiler default for the target"
  step "build $n: ggml backends: ${backends% }; the CPU backend's flags: $CPU_FEATURES"
  step "build $n: build the whisper-cli target"
  cmake --build "$build" --target whisper-cli -j "$JOBS"
  [ -f "$build/bin/whisper-cli" ] || die "build $n: no bin/whisper-cli after the build"
  # The archive: one top folder, two files, set modes and dates, sorted names, owner 0 without names, ustar, gzip -n.
  mkdir -p "$stage/$TOP"
  cp "$build/bin/whisper-cli" "$stage/$TOP/whisper-cli"
  cp "$SOURCE/LICENSE" "$stage/$TOP/LICENSE"
  chmod 0755 "$stage/$TOP" "$stage/$TOP/whisper-cli"
  chmod 0644 "$stage/$TOP/LICENSE"
  touch -t "$STAMP" "$stage/$TOP/LICENSE" "$stage/$TOP/whisper-cli"
  touch -t "$STAMP" "$stage/$TOP"
  mkdir "$WORK/archive-$n"
  (
    cd "$stage"
    case "$(tar --version 2>/dev/null)" in
      *"GNU tar"*)
        tar -c -f - --format=ustar --no-recursion --owner=0 --group=0 --numeric-owner "$TOP" "$TOP/LICENSE" "$TOP/whisper-cli" ;;
      *)
        tar -c -f - --format=ustar --no-recursion --uid 0 --gid 0 --numeric-owner --no-xattrs --no-acls --no-fflags "$TOP" "$TOP/LICENSE" "$TOP/whisper-cli" ;;
    esac
  ) | gzip -n -9 > "$WORK/archive-$n/$ARCHIVE"
  cp "$build/bin/whisper-cli" "$WORK/whisper-cli-$n"
  step "build $n: $ARCHIVE, $(size_of "$WORK/archive-$n/$ARCHIVE") bytes, sha256 $(sha256_of "$WORK/archive-$n/$ARCHIVE")"
}

# ---- the archive's checks: its listing, then its ustar headers read back --------------------------------------------------
octal_field() {
  # The ustar field at byte $2 (length $3) of the header at byte $1 of the tar file $4, as a decimal number.
  local text
  text=$(dd if="$4" bs=1 skip=$(($1 + $2)) count="$3" 2>/dev/null | tr -d '\000 ')
  [ -n "$text" ] || text=0
  case "$text" in *[!0-7]*) die "the archive's header at byte $1 holds no octal number at $2: $text" ;; esac
  echo $((8#$text))
}
text_field() {
  dd if="$4" bs=1 skip=$(($1 + $2)) count="$3" 2>/dev/null | tr -d '\000'
}
check_archive() {
  local archive="$1" names member line tarfile="$WORK/check.tar" at=0 count=0 name type mode uid gid mtime size want_mode
  names=$(tar -tzf - < "$archive")
  while IFS= read -r member; do
    case "/$member" in
      */._*|*/__MACOSX|*/__MACOSX/*|*/.DS_Store|*/.DS_Store/*) die "$ARCHIVE lists $member, which no engine archive may hold" ;;
    esac
  done <<EOF
$names
EOF
  while IFS= read -r line; do
    case "$line" in
      -*|d*) ;;
      *) die "$ARCHIVE lists a member that is no file or folder: $line" ;;
    esac
    case "$line" in
      *" -> "*|*" link to "*) die "$ARCHIVE lists a link: $line" ;;
    esac
  done <<EOF
$(tar -tvzf - < "$archive")
EOF
  [ "$names" = "$(printf '%s/\n%s/LICENSE\n%s/whisper-cli' "$TOP" "$TOP" "$TOP")" ] ||
    die "$ARCHIVE lists [$(echo $names)], not $TOP/ with LICENSE and whisper-cli"
  # The headers themselves (the listing's columns differ between GNU tar and bsdtar): exactly the three members, in that
  # order, ustar, a folder and two regular files, the modes of D7, owner 0 with no name, the commit's date.
  gzip -dc < "$archive" > "$tarfile"
  while :; do
    name=$(text_field "$at" 0 100 "$tarfile")
    [ -n "$name" ] || break
    count=$((count + 1))
    [ "$(text_field "$at" 257 5 "$tarfile")" = ustar ] || die "$ARCHIVE's member $name is no ustar member"
    [ -z "$(text_field "$at" 345 155 "$tarfile")" ] || die "$ARCHIVE's member $name has a ustar prefix"
    type=$(text_field "$at" 156 1 "$tarfile")
    mode=$(octal_field "$at" 100 8 "$tarfile")
    uid=$(octal_field "$at" 108 8 "$tarfile")
    gid=$(octal_field "$at" 116 8 "$tarfile")
    size=$(octal_field "$at" 124 12 "$tarfile")
    mtime=$(octal_field "$at" 136 12 "$tarfile")
    case "$count:$name:$type" in
      "1:$TOP/:5") want_mode=493 ;;
      "2:$TOP/LICENSE:0") want_mode=420 ;;
      "3:$TOP/whisper-cli:0") want_mode=493 ;;
      *) die "$ARCHIVE's member $count is $name of type '$type', not the one D7 names there" ;;
    esac
    [ "$mode" = "$want_mode" ] || die "$ARCHIVE's member $name has mode $(printf '%o' "$mode"), not $(printf '%o' "$want_mode")"
    [ "$uid" = 0 ] && [ "$gid" = 0 ] || die "$ARCHIVE's member $name is owned by $uid:$gid, not 0:0"
    [ -z "$(text_field "$at" 265 32 "$tarfile")$(text_field "$at" 297 32 "$tarfile")" ] || die "$ARCHIVE's member $name carries a user or group name"
    [ "$mtime" = "$COMMIT_EPOCH" ] || die "$ARCHIVE's member $name has the date $mtime, not the commit's $COMMIT_EPOCH"
    at=$((at + 512 + (size + 511) / 512 * 512))
  done
  [ "$count" = 3 ] || die "$ARCHIVE holds $count members, not 3"
  rm -f "$tarfile"
  step "$ARCHIVE: listing and headers checked (3 members, no link, no macOS metadata, owner 0, modes 755/644/755, date $COMMIT_EPOCH)"
}

# ---- the program's checks, on the copy unpacked from the archive ------------------------------------------------------------
LIBRARIES=""
GLIBC_CEILING=""
MINOS=""
check_program() {
  local archive="$1" unpacked="$WORK/unpacked" bin rc lib versions symbols shared
  mkdir "$unpacked"
  tar -xzf - -C "$unpacked" < "$archive"
  bin="$unpacked/$TOP/whisper-cli"
  [ -x "$bin" ] || die "the unpacked $TOP/whisper-cli is not executable"
  step "program: $(file -b "$bin")"
  case "$OS" in
    linux)
      # Read once into a variable: a `grep -q` that stops early would end objdump with SIGPIPE, which pipefail reads
      # as "no match".
      symbols=$(objdump -T "$bin")
      versions=$({ printf '%s\n' "$symbols" | grep -oE 'GLIBC_[0-9]+\.[0-9]+(\.[0-9]+)?' || true; } | sed 's/^GLIBC_//' | sort -u -t. -k1,1n -k2,2n -k3,3n)
      GLIBC_CEILING=$(printf '%s\n' "$versions" | tail -1)
      [ -n "$GLIBC_CEILING" ] || die "objdump -T names no GLIBC_ symbol version"
      step "program: glibc symbol versions: $(echo $versions); the highest: $GLIBC_CEILING (the ceiling: $GLIBC_MAX)"
      [ "$(printf '%s\n%s\n' "$GLIBC_MAX" "$GLIBC_CEILING" | sort -t. -k1,1n -k2,2n -k3,3n | tail -1)" = "$GLIBC_MAX" ] ||
        die "the program needs GLIBC_$GLIBC_CEILING, above the ceiling $GLIBC_MAX"
      shared=$({ printf '%s\n' "$symbols" | grep -oE '(GLIBCXX|CXXABI|GCC)_[0-9.]+' || true; } | sort -u | tr '\n' ' ')
      [ -z "$shared" ] || die "the program needs a shared C++ runtime or libgcc symbol version: $shared"
      step "program: NEEDED $(readelf -d "$bin" | sed -n 's/.*(NEEDED).*\[\(.*\)\]/\1/p' | tr '\n' ' ')"
      while IFS= read -r line; do
        [ -n "$line" ] || continue
        lib=$(echo "$line" | awk '{print $1}')
        lib=${lib##*/}
        case "$lib" in
          linux-vdso.so.1|libc.so.6|libm.so.6|libpthread.so.0|libdl.so.2|librt.so.1|ld-linux-x86-64.so.2) LIBRARIES="$LIBRARIES $lib" ;;
          *) die "ldd names $lib, which is not one of glibc's own libraries: $line" ;;
        esac
      done <<EOF
$(ldd "$bin")
EOF
      step "program: ldd: glibc's own libraries only:$LIBRARIES"
      ;;
    mac)
      [ "$(lipo -archs "$bin")" = arm64 ] || die "the program is built for [$(lipo -archs "$bin")], not arm64 alone"
      while IFS= read -r line; do
        lib=$(echo "$line" | awk '{print $1}')
        case "$lib" in
          /usr/lib/*|/System/*) LIBRARIES="$LIBRARIES $lib" ;;
          *) die "otool -L names $lib, outside /usr/lib and /System" ;;
        esac
      done <<EOF
$(otool -L "$bin" | tail -n +2)
EOF
      step "program: otool -L: /usr/lib and /System only:$LIBRARIES"
      codesign -v "$bin" || die "codesign -v refuses the program (the linker's ad-hoc signature)"
      step "program: codesign -v passes: $(codesign -dv "$bin" 2>&1 | grep -E '^(Signature|CodeDirectory)' | tr '\n' ' ')"
      # awk reads to the end (no `exit`): an early exit would end otool with SIGPIPE under pipefail.
      MINOS=$(otool -l "$bin" | awk '/LC_BUILD_VERSION/ { found = 1 } found && $1 == "minos" && minos == "" { minos = $2 } END { print minos }')
      step "program: minos $MINOS (the deployment target: $MACOS_DEPLOYMENT_TARGET)"
      [ "$MINOS" = "$MACOS_DEPLOYMENT_TARGET" ] || die "the program's minos is ${MINOS:-unknown}, not $MACOS_DEPLOYMENT_TARGET"
      ;;
  esac
  set +e
  (cd "$unpacked/$TOP" && ./whisper-cli --help) > "$WORK/help.txt" 2>&1
  rc=$?
  set -e
  head -5 "$WORK/help.txt"
  step "program: whisper-cli --help from the unpacked folder exits $rc"
  [ "$rc" = 0 ] || die "whisper-cli --help exits $rc, not 0"
}

# ---- the run -----------------------------------------------------------------------------------------------------------------
build_once 1
build_once 2
if cmp -s "$WORK/archive-1/$ARCHIVE" "$WORK/archive-2/$ARCHIVE"; then ARCHIVES_MATCH=true; else ARCHIVES_MATCH=false; fi
if cmp -s "$WORK/whisper-cli-1" "$WORK/whisper-cli-2"; then PROGRAMS_MATCH=true; else PROGRAMS_MATCH=false; fi
step "two builds in two fresh folders: archives byte for byte the same: $ARCHIVES_MATCH; programs the same: $PROGRAMS_MATCH (a measurement; the first is kept)"
check_archive "$WORK/archive-2/$ARCHIVE"
check_archive "$WORK/archive-1/$ARCHIVE"
check_program "$WORK/archive-1/$ARCHIVE"
# Only now, every check passed, does --out receive anything.
mkdir "$OUT/files" "$OUT/info"
cp "$WORK/archive-1/$ARCHIVE" "$OUT/files/$ARCHIVE"

SOURCE_JSON=null
if [ "$OS" = linux ]; then
  git -C "$SOURCE" archive --format=tar --prefix="whisper.cpp-$WHISPER_VERSION/" "$WHISPER_COMMIT" | gzip -n -9 > "$OUT/files/$SOURCE_ARCHIVE"
  step "$SOURCE_ARCHIVE: git archive of $WHISPER_COMMIT, $(size_of "$OUT/files/$SOURCE_ARCHIVE") bytes, sha256 $(sha256_of "$OUT/files/$SOURCE_ARCHIVE")"
  SOURCE_JSON="{ \"name\": $(json "$SOURCE_ARCHIVE"), \"size\": $(size_of "$OUT/files/$SOURCE_ARCHIVE"), \"sha256\": $(json "$(sha256_of "$OUT/files/$SOURCE_ARCHIVE")") }"
fi

INFO="$OUT/info/whisper-$OS.json"
{
  echo '{'
  echo '  "format": 1,'
  echo "  \"os\": $(json "$OS"),"
  echo "  \"file\": { \"name\": $(json "$ARCHIVE"), \"size\": $(size_of "$OUT/files/$ARCHIVE"), \"sha256\": $(json "$(sha256_of "$OUT/files/$ARCHIVE")") },"
  echo "  \"source_archive\": $SOURCE_JSON,"
  echo "  \"source\": { \"version\": $(json "$WHISPER_VERSION"), \"commit\": $(json "$WHISPER_COMMIT"), \"commit_date\": $COMMIT_EPOCH },"
  echo "  \"runner_image\": { \"os\": $(json "${ImageOS:-not set}"), \"version\": $(json "${ImageVersion:-not set}") },"
  echo "  \"container_image\": $(json "${HR_CONTAINER_IMAGE:-none}"),"
  echo "  \"system\": $(json "$(uname -srm)"),"
  echo "  \"compiler\": $(json "$COMPILER"),"
  echo "  \"cmake\": $(json "$CMAKE_VERSION"),"
  echo "  \"cpu_features\": $(json "$CPU_FEATURES"),"
  echo "  \"glibc_ceiling\": $(if [ -n "$GLIBC_CEILING" ]; then json "$GLIBC_CEILING"; else echo null; fi),"
  echo "  \"glibc_max\": $(if [ -n "$GLIBC_MAX" ]; then json "$GLIBC_MAX"; else echo null; fi),"
  echo "  \"minos\": $(if [ -n "$MINOS" ]; then json "$MINOS"; else echo null; fi),"
  echo "  \"libraries\": $(json "${LIBRARIES# }"),"
  echo "  \"two_builds_identical\": $ARCHIVES_MATCH,"
  echo "  \"two_programs_identical\": $PROGRAMS_MATCH"
  echo '}'
} > "$INFO"
cat "$INFO"
step "wrote $OUT/files/$ARCHIVE$([ "$OS" = linux ] && echo " and $OUT/files/$SOURCE_ARCHIVE") and $INFO"
