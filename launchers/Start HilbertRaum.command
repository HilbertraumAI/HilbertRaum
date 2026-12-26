#!/bin/bash
# ============================================================================
#  Start HilbertRaum (macOS launcher) -- Phase 13, spec section 6.
#
#  This file lives at the DRIVE ROOT. Double-clicking it starts the app.
#  It derives the drive root from its OWN location every launch, so the same
#  drive works on any Mac no matter where it mounts (/Volumes/HILBERTRAUM, etc.).
#  NO path is hardcoded.
#
#  exFAT CANNOT STORE SYMLINKS, and a .app bundle contains framework version
#  symlinks (Electron Framework.framework/Versions/Current and friends). So the
#  drive carries the ditto-zip instead, and this launcher extracts it ONCE into a
#  local cache and runs it from there. The workspace, models and runtime all stay
#  on the drive -- only the app binary is unpacked locally.
#  See docs/packaging.md "The release workflow".
#
#  "Start HilbertRaum.command" --check  names the app it would start and starts
#  nothing (a support tool -- see docs/troubleshooting.md). It names the root's
#  app, which is not what a start would start while an update is in progress,
#  at a third count that falls back, or with an empty root and a version in
#  updates/previous/ (--check skips those steps).
#
#  The update rules (docs/app-updates.md 5.6, table B.6; frozen as F-7: a Kit
#  keeps this file until an update replaces it; rule 1, the counter and rule 2
#  are provisional until P11a's spike 3), in this order: rule 1 (an update in
#  progress is resumed, three times at most), the fall-through, the
#  unconfirmed.txt read, the launch counter (three starts of an unconfirmed
#  version restore the previous one), rule 2 (no app at the root: one from
#  updates/previous/), rule 3 (two apps: the #235 refusal), then the unpack and
#  the start. --check skips every step that would start, move or write anything.
#  The file never waits. It runs under the Mac's stock /bin/bash 3.2.
#
#  tests/integration/launcher-execution.test.ts and the rows of
#  tests/integration/launcher-recovery.sh*.test.ts run this file.
# ============================================================================
set -euo pipefail
set +o noglob +o noclobber +o keyword; shopt -u failglob nullglob nocaseglob dotglob 2>/dev/null || true
unset POSIXLY_CORRECT; set +o posix

CHECK=0
if [ "${1:-}" = "--check" ]; then CHECK=1; fi

# The directory this script sits in = the drive root.
DIR="$(CDPATH='' command cd "$(command dirname "$0")" && command pwd)"
export HILBERTRAUM_DRIVE_ROOT="$DIR"
# The model list reads the SAME manifests the drive scripts verified. The AI-engine pins
# always come from the app's own copy, never from this folder (#842).
export HILBERTRAUM_MANIFESTS_DIR="$DIR/model-manifests"

# One updates/update.log line (record 5.3, the bash form): the empty line, the
# line and its time go out in ONE write (date's own output), so two writers'
# lines never interleave; any % of the line is doubled for date's format. With
# no date at all (exit 127) the line goes out by printf with an empty t=; a date
# that is found but cannot run writes no line. A failed write is ignored, and
# updates/ is never created (an append into a missing folder fails).
hr_log() {
  local hr_l="r1-launcher darwin $1" hr_rc=0
  date -u "+%n${hr_l//[%]/%%} t=%Y-%m-%dT%H:%M:%SZ" 2>/dev/null >> "$DIR/updates/update.log" || hr_rc=$?
  if [ "$hr_rc" = 127 ]; then printf '\n%s\n' "$hr_l t=" 2>/dev/null >> "$DIR/updates/update.log" || true; fi
}

# Rule 1 (record 5.6, provisional until P11a's spike 3): an update in progress
# whose script lies in updates/applying/ is resumed, detached, and this file
# exits; the lowest free launch-<n> marker counts the resumes (three at most).
# macOS has no setsid(1): trap '' HUP and nohup are meant to keep the resume
# alive when the Terminal window closes (still open for spike 3).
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
  (cd "$DIR/updates/applying" && nohup "$SH" ./apply.sh resume </dev/null >/dev/null 2>&1 &)
  exit 0
fi

# The fall-through (record 5.6): updates/applying/ is there and was not resumed
# (no script, a marker that could not be made, or all three markers used).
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

# The unconfirmed.txt read (record 5.6), once, for the counter and rule 2: UV is
# the first field of the first non-empty line when that line has two or more
# fields and the field is 1 to 64 of [0-9A-Za-z.+-]. Nothing from the file is
# ever expanded or computed with.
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

# --- 1. Take stock: extracted bundles (non-exFAT drives can hold one) and ditto-zips.
APP=""
APP_COUNT=0
for candidate in "$DIR"/*.app; do
  if [ -d "$candidate" ]; then
    APP_COUNT=$((APP_COUNT + 1))
    if [ -z "$APP" ]; then APP="$candidate"; fi
  fi
done
ZIP=""
ZIP_COUNT=0
for candidate in "$DIR"/HilbertRaum-*-mac-arm64.app.zip; do
  if [ -f "$candidate" ]; then
    ZIP_COUNT=$((ZIP_COUNT + 1))
    if [ -z "$ZIP" ]; then ZIP="$candidate"; fi
  fi
done

# The launch counter (record 5.6, frozen in release 1, provisional until P11a's
# spike 3): only while updates/applying/ is absent and the root holds no *.app
# and one zip that carries UV (a root *.app carries no version). Three counted
# starts end in (i) a confirmation of UV somewhere: the message and no restore;
# (ii) one other app in updates/previous/ (a *.app folder or a zip): the counter
# fallback (fallback line, then the two moves, each judged by existence); (iii)
# else the message. There is no in-flight probe on macOS (release 1, CC-20).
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

# The same stock again: the counter may have moved the apps.
APP=""
APP_COUNT=0
for candidate in "$DIR"/*.app; do
  if [ -d "$candidate" ]; then
    APP_COUNT=$((APP_COUNT + 1))
    if [ -z "$APP" ]; then APP="$candidate"; fi
  fi
done
ZIP=""
ZIP_COUNT=0
for candidate in "$DIR"/HilbertRaum-*-mac-arm64.app.zip; do
  if [ -f "$candidate" ]; then
    ZIP_COUNT=$((ZIP_COUNT + 1))
    if [ -z "$ZIP" ]; then ZIP="$candidate"; fi
  fi
done

# Rule 2 (record 5.6, provisional until P11a's spike 3): no app at the root, one
# or more in updates/previous/ (*.app folders first, then zips): the only one,
# else the only one that does not carry UV (a *.app carries none), else the first
# listed, moved to the root (judged by existence) or, when that move fails, run
# where it lies. A folder is then APP, a zip ZIP: the steps below run it as today.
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

if [ "$APP_COUNT" -eq 0 ] && [ "$ZIP_COUNT" -eq 0 ]; then
  echo
  echo "  Could not find the HilbertRaum app on this drive."
  echo "  Expected 'HilbertRaum.app' or 'HilbertRaum-<version>-mac-arm64.app.zip' in this folder."
  echo "  See docs/troubleshooting.md for help."
  echo
  exit 1
fi

# Two app versions on one drive must never run: an older build beside a newer
# one can destroy the workspace (#235). An extracted bundle carries no version in
# its name, so ANY .app beside ANY zip counts as two. Refuse before the cache
# below is touched, say what to delete, never delete (rule 3, record 5.6, adds
# the two lines about an update).
if [ $((APP_COUNT + ZIP_COUNT)) -gt 1 ]; then
  echo
  echo "  More than one HilbertRaum app was found on this drive:"
  for candidate in "$DIR"/*.app "$DIR"/HilbertRaum-*-mac-arm64.app.zip; do
    if [ -e "$candidate" ]; then echo "    $(basename "$candidate")"; fi
  done
  echo
  echo "  Two versions must never run from one drive. Keep only the newest"
  echo "  HilbertRaum-<version>-mac-arm64.app.zip, delete the older ones and any"
  echo "  extracted HilbertRaum.app next to it, then start again."
  echo "  See docs/troubleshooting.md, \"Two app versions on the drive\"."
  echo
  echo "  If this appeared after an update, do not delete anything yet."
  echo "  See READ ME FIRST.txt on the drive."
  echo
  if [ "$CHECK" = 0 ]; then hr_log "launcher-two-apps count=$((APP_COUNT + ZIP_COUNT))"; fi
  exit 1
fi

# The update log follows the App line (record 5.6); a link at its name is not
# followed (cat of a link to a device would never end).
if [ "$CHECK" = 1 ]; then
  echo
  echo "  HilbertRaum launcher check"
  echo "  Drive root : $DIR"
  echo "  Manifests  : $HILBERTRAUM_MANIFESTS_DIR"
  if [ -n "$APP" ]; then
    echo "  App        : $APP"
  else
    echo "  App        : $ZIP (unpacked into a local cache on start)"
  fi
  if [ -f "$DIR/updates/update.log" ] && [ ! -L "$DIR/updates/update.log" ]; then
    echo "  Update log :"
    cat "$DIR/updates/update.log" 2>/dev/null || true
  else
    echo "  Update log : none on this drive"
  fi
  echo "  Nothing was started."
  echo
  exit 0
fi

# --- 2. No extracted bundle: extract the ditto-zip into a local cache, keyed by
#        zip name so a new version on the drive re-extracts instead of running the
#        stale one.
if [ -z "$APP" ]; then
  if [ -z "${HOME:-}" ]; then
    echo
    echo "  HOME is not set, so there is nowhere to unpack the app."
    echo "  See docs/troubleshooting.md for help."
    echo
    exit 1
  fi

  CACHE="$HOME/Library/Caches/HilbertRaum/$(basename "$ZIP" .zip)"
  # Each unpack writes into its own <cache>.partial.<pid> folder (below). Every start first
  # sweeps the ones whose start has ended, also once the cache is published (a start stopped
  # during its unpack leaves up to 400 MB), but never one whose start is still running: a
  # second double-click during the first unpack must not delete the folder the first start
  # is still writing (#887). kill -0 fails for a PID that is gone, and for another user's (a
  # reused PID): both are stale. A reused PID of our own keeps a dead run's folder until a
  # later start: disk, never data. A name that is no PID is stale too (a PID never starts
  # with 0, and kill -0 succeeds for 0, 00 and -1), and so is our own PID (a killed run of
  # ours). A failed rm (a tree still being written) is not fatal. The same goes for a copy a
  # start nested INSIDE the published cache when it lost the publish race (below) and was
  # stopped before it removed it.
  for p in "$CACHE".partial.* "$CACHE/$(basename "$CACHE")".partial.*; do
    [ -e "$p" ] || continue
    pid="${p##*.partial.}"
    case "$pid" in
      ''|*[!0-9]*|0*|"$$") ;;
      *) if kill -0 "$pid" 2>/dev/null; then continue; fi ;;
    esac
    rm -rf "$p" 2>/dev/null || true
  done

  # True when the zip $1 is damaged. ditto does not compare a file's checksum, so a zip with
  # changed bytes would be kept as it is; unzip -t compares every one (some seconds, once per
  # version). 0 and 1 (a warning) are a whole zip. 10 is an option unzip does not know, 126 and
  # 127 an unzip that cannot be run: none of them says anything about the zip. UNZIP and
  # UNZIPOPT may hold options of the user's own. -P: a damaged entry asks for no password.
  hr_zip_damaged() {
    local hr_rc=0
    UNZIP='' UNZIPOPT='' unzip -tqq -P x "$1" > /dev/null 2>&1 < /dev/null || hr_rc=$?
    case "$hr_rc" in 0|1|10|126|127) return 1 ;; esac
    return 0
  }

  # True when the app in the folder $1 was not unpacked to its end. ditto writes every file
  # first; only then does it read the zip's own list (its last part) and make the bundle's links
  # and program files from it, one after the other. When it cannot read on there (the drive was
  # removed, the copy on it is cut off), the links stay plain files and the programs cannot be
  # run, but ditto still ends with 0. So a Versions/Current that is no link, or a helper app
  # whose program has no right to run, is an unpack that stopped there.
  hr_unpack_cut_short() {
    local hr_f hr_p
    for hr_f in "$1"/*.app/Contents/Frameworks/*.framework/Versions/Current; do
      if [ -e "$hr_f" ] && [ ! -L "$hr_f" ]; then return 0; fi
    done
    for hr_f in "$1"/*.app/Contents/Frameworks/*.app; do
      hr_p="$hr_f/Contents/MacOS/$(basename "$hr_f" .app)"
      if [ -f "$hr_p" ] && [ ! -x "$hr_p" ]; then return 0; fi
    done
    return 1
  }

  if [ ! -d "$CACHE" ]; then
    ( echo "  First run for this version: unpacking the app (about 400 MB, one time)..." ) 2>/dev/null || true
    # The partial dir is PID-unique: extraction takes long enough that an impatient
    # second double-click is likely, and two runs sharing one partial path would
    # rm -rf each other's in-progress extraction (and could publish a half tree).
    PARTIAL="$CACHE.partial.$$"
    # mkdir without -p: a leftover of our own PID that the sweep could not remove (root-owned
    # files from a sudo start) must not be reused, or its files would be published with ours.
    # #919: only a folder that is there is an earlier unpack. Otherwise it could not be made at all:
    # a full disk, or a cache folder this user cannot write to.
    # (The OS's own error stays visible above our message: "No space left on device", "Permission denied".)
    if ! mkdir -p "$(dirname "$PARTIAL")" || ! mkdir "$PARTIAL"; then
      echo
      if [ -e "$PARTIAL" ] || [ -L "$PARTIAL" ]; then
        echo "  An earlier unpack at '$PARTIAL' could not be removed."
        echo "  Delete that folder, then start again."
      else
        echo "  Could not create '$PARTIAL' to unpack the app into."
        echo "  Check that this Mac's disk has free space and that you can write to"
        echo "  '$(dirname "$PARTIAL")' (or the folder that holds it), then start again."
      fi
      echo "  See docs/troubleshooting.md for help."
      echo
      exit 1
    fi
    # ditto, not unzip: it is the macOS-native tool that restores the bundle's
    # symlinks, permissions and extended attributes intact.
    if ! ditto -x -k "$ZIP" "$PARTIAL"; then
      echo
      echo "  Could not unpack '$ZIP'."
      echo "  Check that this Mac's disk has free space (the app needs about 400 MB to unpack)."
      echo "  Copy it to your Desktop and double-click it, then see docs/troubleshooting.md."
      echo
      rm -rf "$PARTIAL"
      exit 1
    fi
    # ditto's 0 does not mean a whole app: a cut-off or changed zip, or a drive removed during
    # the unpack, can end with 0 too. Published, that app would fail at every later start.
    if hr_zip_damaged "$ZIP" || hr_unpack_cut_short "$PARTIAL"; then
      echo
      echo "  Could not unpack all of '$ZIP'."
      echo "  Check that the drive is connected, then start again."
      echo "  If this message comes back, the file is damaged: copy the release's"
      echo "  .app.zip to the drive again, then start again."
      echo "  See docs/troubleshooting.md for help."
      echo
      # A damaged list can also take away the rights on the folders it names.
      chmod -R u+rwx "$PARTIAL" 2>/dev/null || true
      rm -rf "$PARTIAL"
      exit 1
    fi
    # An archive can unpack cleanly and still hold no .app (a zip made without
    # --keepParent), or an .app without its app binary. Refuse it here: published, it
    # would be run from the cache on every later start and never unpacked again (#769),
    # and a bundle without its binary would get the Gatekeeper advice below every time
    # (#887). The bundle and binary it looks for are the ones the run check below uses.
    # UNPACKED_APP: 0 no .app, 1 an .app with its binary, 2 an .app without it.
    UNPACKED_APP=0
    for candidate in "$PARTIAL"/*.app; do
      if [ -d "$candidate" ]; then
        UNPACKED_APP=2
        if [ -x "$candidate/Contents/MacOS/$(basename "$candidate" .app)" ]; then UNPACKED_APP=1; fi
        break
      fi
    done
    if [ "$UNPACKED_APP" != 1 ]; then
      echo
      if [ "$UNPACKED_APP" = 0 ]; then
        echo "  Unpacked '$ZIP' but found no .app inside it."
      else
        echo "  Unpacked '$ZIP' but the app inside it lacks its program file."
      fi
      echo "  The file is damaged or is not a HilbertRaum app archive. Copy the"
      echo "  release's .app.zip to the drive again, then start again."
      echo "  See docs/troubleshooting.md for help."
      echo
      rm -rf "$PARTIAL"
      exit 1
    fi
    # Only publish the cache once extraction fully succeeded, so an interrupted
    # first run cannot leave a half-unpacked bundle that looks complete. If a
    # parallel launch published first, use its copy and drop ours. The test and the
    # mv are two steps, so a parallel launch can still publish in between; mv onto
    # an existing dir then moves ours INSIDE it instead of replacing it, and one that
    # publishes between mv's own look and its rename makes the mv fail (#887).
    if [ -d "$CACHE" ]; then
      rm -rf "$PARTIAL" 2>/dev/null || true
    elif mv "$PARTIAL" "$CACHE" 2>/dev/null; then
      # Drop that nested copy if it happened: the published one is complete too.
      rm -rf "$CACHE/$(basename "$PARTIAL")" 2>/dev/null || true
    elif [ -d "$CACHE" ]; then
      # The mv lost that race: the published copy is complete too, so use it.
      rm -rf "$PARTIAL" 2>/dev/null || true
    else
      echo
      echo "  Could not finish unpacking '$ZIP'."
      echo "  See docs/troubleshooting.md for help."
      echo
      rm -rf "$PARTIAL" 2>/dev/null || true
      exit 1
    fi
  fi

  for candidate in "$CACHE"/*.app; do
    if [ -d "$candidate" ]; then APP="$candidate"; break; fi
  done

  # Only a cache published before #769's check above, or emptied by hand, lacks the bundle.
  if [ -z "$APP" ]; then
    echo
    echo "  The app unpacked earlier into '$CACHE' is incomplete."
    echo "  Delete that folder, then start again: the app is unpacked afresh."
    echo "  See docs/troubleshooting.md for help."
    echo
    exit 1
  fi
fi

# Launch the app binary directly so it inherits HILBERTRAUM_DRIVE_ROOT.
# If macOS Gatekeeper blocks it the first time, right-click the .app and choose
# "Open" (see READ ME FIRST.txt / docs/troubleshooting.md).
BIN="$APP/Contents/MacOS/$(basename "$APP" .app)"
if [ -x "$BIN" ]; then
  exec "$BIN"
else
  # `open` would NOT propagate HILBERTRAUM_DRIVE_ROOT (launchd strips the env) -- the app would
  # silently use a non-drive workspace. Fail with a message instead.
  echo
  echo "  Could not start the app binary inside '$APP'."
  echo "  Try right-clicking the .app and choosing 'Open' once (Gatekeeper), then use"
  echo "  this launcher again. See docs/troubleshooting.md for help."
  echo
  exit 1
fi
