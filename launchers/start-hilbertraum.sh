#!/usr/bin/env bash
# ============================================================================
#  Start HilbertRaum (Linux launcher) -- Phase 13, spec section 6.
#
#  This file lives at the DRIVE ROOT, next to the AppImage. It derives the drive
#  root from its OWN location every launch, so the same drive works wherever it
#  mounts (/media/<user>/HILBERTRAUM, /mnt/usb, ...). NO path is hardcoded.
#
#  ./start-hilbertraum.sh --check  names the app it would start and starts
#  nothing (a support tool -- see docs/troubleshooting.md). It names the root's
#  app, which is not what a start would start while an update is in progress,
#  at a third count that falls back, or with an empty root and a version in
#  updates/previous/ (--check skips those steps).
#
#  The update rules (docs/app-updates.md 5.6, table B.6; frozen as F-7: a Kit
#  keeps this file until an update replaces it), in this order: rule 1 (an
#  update in progress is resumed, three times at most), the fall-through, the
#  unconfirmed.txt read, the launch counter (three starts of an unconfirmed
#  version restore the previous one), rule 2 (no app at the root: one from
#  updates/previous/), rule 3 (two apps: the #235 refusal), then the start.
#  --check skips every step that would start, move or write anything. The file
#  never waits.
#
#  tests/integration/launcher-execution.test.ts and the rows of
#  tests/integration/launcher-recovery.sh*.test.ts run this file.
# ============================================================================
set -euo pipefail
set +o noglob +o noclobber +o keyword; shopt -u failglob nullglob nocaseglob dotglob 2>/dev/null || true
unset POSIXLY_CORRECT; set +o posix

CHECK=0
if [ "${1:-}" = "--check" ]; then CHECK=1; fi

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
  local hr_l="r1-launcher linux $1" hr_rc=0
  date -u "+%n${hr_l//[%]/%%} t=%Y-%m-%dT%H:%M:%SZ" 2>/dev/null >> "$DIR/updates/update.log" || hr_rc=$?
  if [ "$hr_rc" = 127 ]; then printf '\n%s\n' "$hr_l t=" 2>/dev/null >> "$DIR/updates/update.log" || true; fi
}

# Rule 1 (record 5.6): an update in progress whose script lies in
# updates/applying/ is resumed, detached, and this file exits; the lowest free
# launch-<n> marker counts the resumes (three at most). trap '' HUP and setsid
# keep the resume and the app it starts alive when a terminal hangs up.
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

# Find the AppImage on the drive and count the matches.
APP=""
APP_COUNT=0
for candidate in "$DIR"/HilbertRaum-*.AppImage; do
  if [ -f "$candidate" ]; then
    APP_COUNT=$((APP_COUNT + 1))
    if [ -z "$APP" ]; then APP="$candidate"; fi
  fi
done

# The launch counter (record 5.6, frozen in release 1): only while
# updates/applying/ is absent and the root's one AppImage carries UV. Three
# counted starts end in (i) a confirmation of UV somewhere: the message and no
# restore; (ii) one other AppImage in updates/previous/: the counter fallback
# (fallback line, then the two moves, each judged by existence); (iii) else the
# message. There is no in-flight probe on Linux (release 1, CC-20).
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

# The same count again: the counter may have moved the apps.
APP=""
APP_COUNT=0
for candidate in "$DIR"/HilbertRaum-*.AppImage; do
  if [ -f "$candidate" ]; then
    APP_COUNT=$((APP_COUNT + 1))
    if [ -z "$APP" ]; then APP="$candidate"; fi
  fi
done

# Rule 2 (record 5.6): no AppImage at the root, one or more in updates/previous/:
# the only one, else the only one that does not carry UV, else the first the
# glob lists, moved to the root (judged by existence) or, when that move fails,
# started where it lies.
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

if [ -z "$APP" ]; then
  echo
  echo "  Could not find the HilbertRaum AppImage on this drive."
  echo "  See docs/troubleshooting.md for help."
  echo
  exit 1
fi

# Two app versions on one drive must never run: an older build beside a newer
# one can destroy the workspace (#235). Refuse, say what to delete, never delete
# (rule 3, record 5.6, adds the two lines about an update).
if [ "$APP_COUNT" -gt 1 ]; then
  echo
  echo "  More than one HilbertRaum app was found on this drive:"
  for candidate in "$DIR"/HilbertRaum-*.AppImage; do
    if [ -f "$candidate" ]; then echo "    $(basename "$candidate")"; fi
  done
  echo
  echo "  Two versions must never run from one drive. Keep only the newest"
  echo "  .AppImage, delete the older one, then start again."
  echo "  See docs/troubleshooting.md, \"Two app versions on the drive\"."
  echo
  echo "  If this appeared after an update, do not delete anything yet."
  echo "  See READ ME FIRST.txt on the drive."
  echo
  if [ "$CHECK" = 0 ]; then hr_log "launcher-two-apps count=$APP_COUNT"; fi
  exit 1
fi

# The update log follows the App line (record 5.6); a link at its name is not
# followed (cat of a link to a device would never end).
if [ "$CHECK" = 1 ]; then
  echo
  echo "  HilbertRaum launcher check"
  echo "  Drive root : $DIR"
  echo "  Manifests  : $HILBERTRAUM_MANIFESTS_DIR"
  echo "  App        : $APP"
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

chmod +x "$APP" 2>/dev/null || true
exec "$APP"
