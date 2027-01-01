#!/bin/sh
# ============================================================================
#  HilbertRaum update apply script for macOS and Linux (apply.sh).
#
#  Design record: docs/app-updates.md 5.5 ("The apply script and its journal",
#  table B.4, the journal states of table B.5), with 5.3 (the files it reads and
#  writes) and 5.6 (how a start file resumes it).
#
#  The app's hand-off starts it from updates/applying/ as
#      <first of /bin/bash, /usr/bin/bash, /bin/sh> ./apply.sh <pid>
#  and a start file's rule 1 as
#      <bash or /bin/sh> ./apply.sh resume
#  so it never needs its execute bit. It takes no path: the drive root is the
#  grandparent of its own folder. The part up to the bash re-exec is POSIX sh
#  (dash runs it on Ubuntu); the rest is stock Bash 3.2 (macOS). The whole body
#  is one function called on the last line, so a copy cut short does nothing.
#
#  Every step is judged by the existence of its files, never by an exit code;
#  every program runs as `command <name>` through the cleaned PATH below.
# ============================================================================

# --- The preamble (record 5.5 "apply.sh: preamble, options, signals, PATH") --

# (0) PATH: the inherited entries minus every empty and every relative one and
# minus the old AppImage's $APPDIR entries, then the four system folders.
hr_appdir=${APPDIR:-}
while :; do
  case "$hr_appdir" in
    ?*/) hr_appdir=${hr_appdir%/} ;;
    *) break ;;
  esac
done
hr_path=''
hr_rest="${PATH:-}:"
while [ -n "$hr_rest" ]; do
  hr_e=${hr_rest%%:*}
  hr_rest=${hr_rest#*:}
  case "$hr_e" in
    /*) ;;
    *) continue ;;
  esac
  if [ -n "$hr_appdir" ]; then
    case "$hr_e" in
      "$hr_appdir"|"$hr_appdir"/*) continue ;;
    esac
  fi
  hr_path="$hr_path$hr_e:"
done
PATH="${hr_path}/usr/bin:/bin:/usr/sbin:/sbin"
export PATH

# (1) The arguments and the folder (record 5.5 "Arguments"): `resume`, or a pid
# of 1 to 10 decimal digits, from <root>/updates/applying with config/drive.json.
if [ "$#" -ne 1 ]; then exit 0; fi
if [ "$1" != resume ]; then
  case "$1" in
    ''|*[!0123456789]*) exit 0 ;;
  esac
  if [ "${#1}" -gt 10 ]; then exit 0; fi
fi
# `cd` and `pwd` run as `command cd` and `command pwd` (an exported function of
# that name changes nothing here). A link at updates or updates/applying is not
# the apply folder (the links rule, record 5.5 "Move order").
hr_here=$(CDPATH='' command cd "$(command dirname "$0")" 2>/dev/null && command pwd) || exit 0
hr_root=$(CDPATH='' command cd "$(command dirname "$0")/../.." 2>/dev/null && command pwd) || exit 0
if [ "$hr_here" != "$hr_root/updates/applying" ]; then exit 0; fi
if [ -L "$hr_root/updates" ] || [ -L "$hr_root/updates/applying" ]; then exit 0; fi
if [ ! -e "$hr_root/config/drive.json" ]; then exit 0; fi

# (2) The system: only macOS and Linux.
hr_os=''
case "$(command uname -s 2>/dev/null)" in
  Darwin) hr_os=darwin ;;
  Linux) hr_os=linux ;;
  *) exit 0 ;;
esac

# (3) Not under bash (tested by what the environment cannot fake: in a subshell,
# an eval of an array assignment and a call of the bash-only builtin `shopt`,
# which zsh, mksh and ksh93, taking the array too, do not have; each through
# `command`, so an exported function cannot answer for it and make the re-exec
# loop; an option every bash with arrays has, so no bash fails it and loops):
# run this file again under bash, at most once: the exec'd bash carries
# HILBERTRAUM_APPLY_BASH_REEXEC=1 and goes on even when the test fails again (a
# BASH_ENV file that disables `shopt` or `eval` made it fail for ever; T7.3
# re-check 2, N-4); the marker is unset below, so neither the body nor the app
# it starts sees it. (4) No bash at all: one update.log line (never through a
# link), no `started`, so the app's acknowledgement wait ends in its notice and
# updates/applying/ stays for a computer that has bash.
if [ "${HILBERTRAUM_APPLY_BASH_REEXEC:-}" != 1 ] && ! (command eval 'hr_t=(1)' && command shopt -u nullglob) 2>/dev/null; then
  HILBERTRAUM_APPLY_BASH_REEXEC=1
  export HILBERTRAUM_APPLY_BASH_REEXEC
  for hr_b in /bin/bash /usr/bin/bash; do
    if [ -f "$hr_b" ] && [ -x "$hr_b" ]; then exec "$hr_b" "$0" "$1"; fi
  done
  hr_b=$(command -v bash 2>/dev/null) || hr_b=''
  case "$hr_b" in
    /*) if [ -f "$hr_b" ] && [ -x "$hr_b" ]; then exec "$hr_b" "$0" "$1"; fi ;;
  esac
  if [ ! -L "$hr_root/updates/update.log" ]; then
    command date -u "+%napply $hr_os no-bash t=%Y-%m-%dT%H:%M:%SZ" 2>/dev/null >> "$hr_root/updates/update.log" || true
  fi
  exit 0
fi
unset HILBERTRAUM_APPLY_BASH_REEXEC

# --- Name tables (record 5.5 "Name tables"): read by the release tooling's
# draft check; the twelve constants below are what the script acts on.
# hilbertraum-name-table: read-me-first.txt=READ ME FIRST.txt
# hilbertraum-name-table: start-hilbertraum.cmd=Start HilbertRaum.cmd
# hilbertraum-name-table: start-hilbertraum.command=Start HilbertRaum.command
HRA_APP_PRE='HilbertRaum-'
HRA_APP_SUF_win32='-portable.exe'
HRA_APP_SUF_darwin='-mac-arm64.app.zip'
HRA_APP_SUF_linux='.AppImage'
HRA_START_win32='start-hilbertraum.cmd'
HRA_ROOT_win32='Start HilbertRaum.cmd'
HRA_START_darwin='start-hilbertraum.command'
HRA_ROOT_darwin='Start HilbertRaum.command'
HRA_START_linux='start-hilbertraum.sh'
HRA_ROOT_linux='start-hilbertraum.sh'
HRA_DOC='read-me-first.txt'
HRA_DOC_ROOT='READ ME FIRST.txt'

# --- Small tests and helpers -------------------------------------------------

# A usable version (record 5.3): 1 to 64 of [0-9A-Za-z.+-], a digit first, no
# `..`, no `.` at the end. The characters are spelled out, never a range.
hr_usable() {
  case "$1" in
    ''|*[!0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.+-]*) return 1 ;;
  esac
  [ "${#1}" -le 64 ] || return 1
  case "$1" in
    [0123456789]*) ;;
    *) return 1 ;;
  esac
  case "$1" in
    *..*|*.) return 1 ;;
  esac
  return 0
}

# 1 to $2 decimal digits.
hr_digits() {
  case "$1" in
    ''|*[!0123456789]*) return 1 ;;
  esac
  [ "${#1}" -le "$2" ]
}

# A system token [a-z0-9]{1,16}.
hr_ostoken() {
  case "$1" in
    ''|*[!abcdefghijklmnopqrstuvwxyz0123456789]*) return 1 ;;
  esac
  [ "${#1}" -le 16 ]
}

# The words of $1 joined by one space (its runs of blanks made one, its ends trimmed).
hr_norm() {
  set -f
  set -- $1
  set +f
  hr_norm_out="$*"
}

# $1 with its leading and trailing spaces removed.
hr_trim() {
  hr_trim_out=$1
  hr_trim_out=${hr_trim_out#"${hr_trim_out%%[! ]*}"}
  hr_trim_out=${hr_trim_out%"${hr_trim_out##*[! ]}"}
}

# One `ps` field of a process, LC_ALL=C and TZ=UTC on the command only, never exported.
hr_ps() {
  LC_ALL=C TZ=UTC command ps -p "$1" -o "$2=" 2>/dev/null
}

# A file's size in bytes, as decimal text (hr_size_out).
hr_size() {
  local hr_x
  hr_size_out=''
  [ -f "$1" ] || return 1
  hr_x=$(command wc -c < "$1" 2>/dev/null) || return 1
  hr_norm "$hr_x"
  hr_size_out=$hr_norm_out
  hr_digits "$hr_size_out" 20
}

# An update.log line (record 5.3 "update.log lines of table B's writers"; 5.5 the
# apply's events): an empty line, then the line; a failure is ignored. Never
# appended through a link (the links rule). The frame (LF, line, LF) goes out in
# ONE write, so two instances appending at once keep G0's frames: `date` prints
# its format and a newline through a fully buffered stdout and writes once at
# exit (GNU and BSD), while bash's own printf writes each newline as it comes on
# its line-buffered stdout (two instances interleaved 1 frame in 3, T7.3
# `probe-frames.sh`). Any `%` in the line is doubled for date's format.
hr_log() {
  local hr_l="$hr_writer $hr_os $*"
  if [ -L "$hr_u/update.log" ]; then return 0; fi
  command date -u "+%n${hr_l//[%]/%%} t=%Y-%m-%dT%H:%M:%SZ" 2>/dev/null >> "$hr_u/update.log"
  # no date at all (127): the line without its time, as before
  if [ "$?" = 127 ]; then printf '\n%s\n' "$hr_l t=" 2>/dev/null >> "$hr_u/update.log"; fi
  return 0
}

# A last-result.txt line (record 5.3, 5.8): `<code> <own version> <token>`, after
# an empty line; one draw of the token per line. Non-zero when the append failed
# (a link at the name is never appended through: a failed append).
hr_result_line() {
  if [ -L "$hr_u/last-result.txt" ]; then return 1; fi
  printf '\n%s\n' "$1 $hr_v $RANDOM$RANDOM$RANDOM" 2>/dev/null >> "$hr_u/last-result.txt"
}

# The writer token (record 5.3, CF-43): apply-<version> when that fits 32 bytes.
hr_set_writer() {
  hr_writer=apply
  if [ -n "$hr_v" ] && [ "${#hr_v}" -le 26 ]; then hr_writer="apply-$hr_v"; fi
}

# The first non-empty line of a file (G0): hr_first_n fields, the first two kept.
hr_first() {
  local hr_f=$1 hr_line
  hr_first_n=0
  hr_first_1=''
  hr_first_2=''
  [ -f "$hr_f" ] || return 1
  while IFS= read -r hr_line || [ -n "$hr_line" ]; do
    hr_line=${hr_line%$hr_cr}
    set -f
    set -- $hr_line
    set +f
    [ "$#" -gt 0 ] || continue
    hr_first_n=$#
    hr_first_1=$1
    hr_first_2=${2-}
    return 0
  done 2>/dev/null < "$hr_f"
  return 1
}

# Whether a file's first non-empty line is valid (two or more fields) and names $2.
hr_first_names() {
  hr_first "$1" && [ "$hr_first_n" -ge 2 ] && [ "$hr_first_1" = "$2" ]
}

# Whether unconfirmed.txt's first non-empty line is a valid `<version> <token>`
# line (record 5.3; G0, 5.1: at most 1,024 bytes, every byte 0x20-0x7E or TAB,
# two or more fields, a token of 1 to 32 of [0-9A-Za-z]) whose version is `to`
# byte for byte. Anything else is rewritten, which is always safe.
hr_unconf_holds_to() {
  local hr_f="$hr_u/unconfirmed.txt" hr_line hr_c hr_n
  [ -f "$hr_f" ] || return 1
  while IFS= read -r hr_line || [ -n "$hr_line" ]; do
    hr_line=${hr_line%$hr_cr}
    set -f
    set -- $hr_line
    set +f
    [ "$#" -gt 0 ] || continue
    [ "$#" -ge 2 ] && [ "$1" = "$hr_to" ] && [ "${#2}" -le 32 ] && [ "${#hr_line}" -le 1024 ] || return 1
    case "$2" in
      *[!0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz]*) return 1 ;;
    esac
    while [ -n "$hr_line" ]; do
      hr_c=${hr_line:0:1}
      hr_line=${hr_line:1}
      [ "$hr_c" = "$hr_tab" ] && continue
      printf -v hr_n '%d' "'$hr_c"
      [ "$hr_n" -ge 32 ] && [ "$hr_n" -le 126 ] || return 1
    done
    return 0
  done 2>/dev/null < "$hr_f"
  return 1
}

# A name the apply is about to write (the links rule, record 5.5 "Move order";
# "J5's records"): whatever an earlier run left there is deleted by its name
# (`rm -f`: a link goes as the link itself, a folder stays); zero only when
# nothing stands at the name afterwards (a folder or a link still there makes
# the write fail).
hr_clear() {
  command rm -f "$1" 2>/dev/null
  [ ! -e "$1" ] && [ ! -L "$1" ]
}

# An empty marker file of updates/applying/ (started, done, the step files),
# written only when nothing stands at its name after hr_clear.
hr_touch() {
  if [ -f "$1" ] && [ ! -L "$1" ]; then : > "$1"; return 0; fi
  hr_clear "$1" || return 1
  : > "$1"
}

# --- Reading handoff.txt and journal.txt (record 5.5 "Reading handoff.txt") ---

hr_kv_clear() {
  hr_ks_pid=0; hr_k_pid=''
  hr_ks_version=0; hr_k_version=''
  hr_ks_budget=0; hr_k_budget=''
  hr_ks_os=0; hr_k_os=''
  hr_ks_boot=0; hr_k_boot=''
  hr_ks_mode=0; hr_k_mode=''
  hr_ks_to=0; hr_k_to=''
  hr_ks_journal=0; hr_k_journal=''
  hr_ks_fw=0; hr_k_fw=''
  hr_ks_fd=0; hr_k_fd=''
  hr_ks_fl=0; hr_k_fl=''
}

# One read of a `key value` file. The first line of a key decides: state 1 when
# it holds exactly two fields (the value is the second), 2 when it holds one or
# three or more (the key is unusable); later lines of that key are never read.
# A line whose first field is no known key is ignored. One trailing CR goes, the
# fields are split with globbing off. Non-zero when the file cannot be read.
hr_kv_read() {
  local hr_f=$1 hr_line hr_st hr_val
  hr_kv_clear
  [ -f "$hr_f" ] && [ -r "$hr_f" ] || return 1
  while IFS= read -r hr_line || [ -n "$hr_line" ]; do
    hr_line=${hr_line%$hr_cr}
    set -f
    set -- $hr_line
    set +f
    [ "$#" -gt 0 ] || continue
    hr_st=2
    hr_val=''
    if [ "$#" -eq 2 ]; then hr_st=1; hr_val=$2; fi
    case "$1" in
      pid) if [ "$hr_ks_pid" = 0 ]; then hr_ks_pid=$hr_st; hr_k_pid=$hr_val; fi ;;
      version) if [ "$hr_ks_version" = 0 ]; then hr_ks_version=$hr_st; hr_k_version=$hr_val; fi ;;
      budget) if [ "$hr_ks_budget" = 0 ]; then hr_ks_budget=$hr_st; hr_k_budget=$hr_val; fi ;;
      os) if [ "$hr_ks_os" = 0 ]; then hr_ks_os=$hr_st; hr_k_os=$hr_val; fi ;;
      boot) if [ "$hr_ks_boot" = 0 ]; then hr_ks_boot=$hr_st; hr_k_boot=$hr_val; fi ;;
      mode) if [ "$hr_ks_mode" = 0 ]; then hr_ks_mode=$hr_st; hr_k_mode=$hr_val; fi ;;
      to) if [ "$hr_ks_to" = 0 ]; then hr_ks_to=$hr_st; hr_k_to=$hr_val; fi ;;
      journal) if [ "$hr_ks_journal" = 0 ]; then hr_ks_journal=$hr_st; hr_k_journal=$hr_val; fi ;;
      from-win32) if [ "$hr_ks_fw" = 0 ]; then hr_ks_fw=$hr_st; hr_k_fw=$hr_val; fi ;;
      from-darwin) if [ "$hr_ks_fd" = 0 ]; then hr_ks_fd=$hr_st; hr_k_fd=$hr_val; fi ;;
      from-linux) if [ "$hr_ks_fl" = 0 ]; then hr_ks_fl=$hr_st; hr_k_fl=$hr_val; fi ;;
    esac
  done 2>/dev/null < "$hr_f"
  return 0
}

# handoff.txt's values, each tested: an unusable version or `to` is no value; an
# unusable budget reads as 30; an unusable pid, os or boot reads as absent; a
# mode line that is not forward, back or fallback is unusable (hr_hmode_ok 0),
# no mode line at all is forward.
hr_handoff_values() {
  hr_hv=''
  if [ "$hr_ks_version" = 1 ] && hr_usable "$hr_k_version"; then hr_hv=$hr_k_version; fi
  hr_hto=''
  if [ "$hr_ks_to" = 1 ] && hr_usable "$hr_k_to"; then hr_hto=$hr_k_to; fi
  hr_hpid=''
  if [ "$hr_ks_pid" = 1 ] && hr_digits "$hr_k_pid" 10; then
    hr_hpid=$((10#$hr_k_pid))
    if [ "$hr_hpid" -eq 0 ]; then hr_hpid=''; fi
  fi
  hr_hos=''
  if [ "$hr_ks_os" = 1 ] && hr_ostoken "$hr_k_os"; then hr_hos=$hr_k_os; fi
  hr_hboot=''
  if [ "$hr_ks_boot" = 1 ] && hr_digits "$hr_k_boot" 12; then hr_hboot=$((10#$hr_k_boot)); fi
  hr_budget=30
  if [ "$hr_ks_budget" = 1 ] && hr_digits "$hr_k_budget" 5; then
    case "$hr_k_budget" in
      0*) ;;
      *) if [ "$hr_k_budget" -le 86400 ]; then hr_budget=$hr_k_budget; fi ;;
    esac
  fi
  hr_hmode=forward
  hr_hmode_ok=1
  if [ "$hr_ks_mode" != 0 ]; then
    hr_hmode_ok=0
    if [ "$hr_ks_mode" = 1 ]; then
      case "$hr_k_mode" in
        forward|back|fallback) hr_hmode=$hr_k_mode; hr_hmode_ok=1 ;;
      esac
    fi
  fi
}

# A from-<os> value of journal.txt: a usable version, none or unknown.
hr_from_ok() {
  [ "$1" = 1 ] || return 1
  case "$2" in
    none|unknown) return 0 ;;
  esac
  hr_usable "$2"
}

# journal.txt's seven lines (record 5.3 "journal.txt", "An open journal"): zero
# when every one is usable, the values then copied out.
hr_journal_values() {
  [ "$hr_ks_journal" = 1 ] && [ "$hr_k_journal" = 1 ] || return 1
  [ "$hr_ks_version" = 1 ] && hr_usable "$hr_k_version" || return 1
  [ "$hr_ks_mode" = 1 ] || return 1
  case "$hr_k_mode" in
    forward|back|fallback) ;;
    *) return 1 ;;
  esac
  [ "$hr_ks_to" = 1 ] && hr_usable "$hr_k_to" || return 1
  hr_from_ok "$hr_ks_fw" "$hr_k_fw" || return 1
  hr_from_ok "$hr_ks_fd" "$hr_k_fd" || return 1
  hr_from_ok "$hr_ks_fl" "$hr_k_fl" || return 1
  hr_jv=$hr_k_version
  hr_jmode=$hr_k_mode
  hr_jto=$hr_k_to
  hr_jfw=$hr_k_fw
  hr_jfd=$hr_k_fd
  hr_jfl=$hr_k_fl
  return 0
}

# A file that exists is read three times, `sleep 1` between, before it is said
# to hold no usable value; a usable read ends the reads at once.
#   $1 the file, $2 h (handoff.txt: its version decides) or j (journal.txt).
hr_read3() {
  local hr_n=0
  while :; do
    hr_kv_read "$1"
    if [ "$2" = h ]; then
      hr_handoff_values
      if [ -n "$hr_hv" ]; then return 0; fi
    elif hr_journal_values; then
      return 0
    fi
    hr_n=$((hr_n + 1))
    [ "$hr_n" -lt 3 ] || return 1
    command sleep 1
  done
}

# --- This computer and the lock (record 5.5 "Lock, bash") --------------------

# This computer's boot time in epoch seconds (hr_boot; empty when unknown).
hr_host_boot() {
  local hr_b='' hr_k hr_x hr_y
  hr_boot=''
  if [ "$hr_os" = linux ]; then
    while read -r hr_k hr_x hr_y; do
      if [ "$hr_k" = btime ]; then hr_b=$hr_x; break; fi
    done 2>/dev/null < /proc/stat
  else
    hr_x=$(command sysctl -n kern.boottime 2>/dev/null)
    hr_b=${hr_x#*sec = }
    hr_b=${hr_b%%,*}
  fi
  if hr_digits "$hr_b" 12; then hr_boot=$((10#$hr_b)); fi
}

# The lock folder's owner file: hr_o_pid, hr_o_os, hr_o_lstart (its words joined
# by one space); zero when the file reads with a pid, an os and an lstart.
hr_owner_read() {
  local hr_f=$1 hr_line hr_sp=0 hr_so=0 hr_sl=0
  hr_o_pid=''
  hr_o_os=''
  hr_o_lstart=''
  [ -f "$hr_f" ] && [ -r "$hr_f" ] || return 1
  while IFS= read -r hr_line || [ -n "$hr_line" ]; do
    hr_line=${hr_line%$hr_cr}
    set -f
    set -- $hr_line
    set +f
    [ "$#" -gt 0 ] || continue
    case "$1" in
      pid) if [ "$hr_sp" = 0 ]; then hr_sp=1; if [ "$#" -eq 2 ]; then hr_o_pid=$2; fi; fi ;;
      os) if [ "$hr_so" = 0 ]; then hr_so=1; if [ "$#" -eq 2 ]; then hr_o_os=$2; fi; fi ;;
      lstart) if [ "$hr_sl" = 0 ]; then hr_sl=1; shift; hr_o_lstart="$*"; fi ;;
    esac
  done 2>/dev/null < "$hr_f"
  hr_digits "$hr_o_pid" 10 && [ -n "$hr_o_os" ] && [ -n "$hr_o_lstart" ]
}

# A live holder: its os is this system, its process is alive and `ps` gives the
# lstart the owner file holds, whatever its boot says.
hr_owner_live() {
  [ "$hr_o_os" = "$hr_os" ] || return 1
  hr_norm "$(hr_ps "$((10#$hr_o_pid))" lstart)"
  [ -n "$hr_norm_out" ] && [ "$hr_norm_out" = "$hr_o_lstart" ]
}

# Takes the lock (record 5.5 "Lock, bash", its steps (1) to (6)): 0 taken, 1 a
# live holder, 2 not takeable. A stale lock is taken over exclusively: only the
# instance that wins the rename of its `owner` takes it over in place, and with no
# readable owner after 1 s only the one that wins the rename of the folder itself,
# and finds its own marker in it, removes it, after which only one `mkdir` can
# make it again; the folder is never removed by its name on a judgement alone. A
# failing mkdir
# after which nothing stands at apply.lock.d (a full or read-only drive) has no
# holder: 2, and the caller deletes no marker, logs nothing, starts nothing and
# exits 0 (T7.3 Q2); so does an owner write that fails (the lock given up) and a
# stale folder that still stands after six turns (it cannot be removed).
hr_lock() {
  local hr_d="$hr_a/apply.lock.d" hr_try=0 hr_again=0 hr_jp hr_jo hr_jl
  while [ "$hr_try" -lt 6 ]; do
    hr_try=$((hr_try + 1))
    # (1) mkdir; the owner written and read back as this instance's, else given up.
    if command mkdir "$hr_d" 2>/dev/null; then
      hr_trim "$(hr_ps "$$" lstart)"
      printf 'pid %s\nos %s\nboot %s\nlstart %s\n' "$$" "$hr_os" "${hr_boot:-0}" "$hr_trim_out" 2>/dev/null > "$hr_d/owner"
      hr_norm "$hr_trim_out"
      if hr_owner_read "$hr_d/owner" && [ "$hr_o_pid" = "$$" ] && [ "$hr_o_os" = "$hr_os" ] && [ -n "$hr_norm_out" ] && [ "$hr_o_lstart" = "$hr_norm_out" ]; then
        return 0
      fi
      command rm -rf "${hr_d:?}" 2>/dev/null
      return 2
    fi
    # (2) nothing at the name: no holder.
    if [ ! -e "$hr_d" ] && [ ! -L "$hr_d" ]; then return 2; fi
    # (3) a link or a file at the name is no lock: removed as itself (rm -f never removes a folder).
    if [ -L "$hr_d" ] || [ ! -d "$hr_d" ]; then
      command rm -f "$hr_d" 2>/dev/null
      continue
    fi
    if hr_owner_read "$hr_d/owner"; then
      # (4) a live owner holds it; a stale one is taken over in place: this
      # instance's owner is written to owner.<$$>.new, the stale `owner` renamed to
      # owner.<$$> (one instance wins that rename), and only a winner that finds
      # the owner it judged stale there renames its own over `owner` and reads it
      # back. The folder is never removed by its name here.
      if hr_owner_live; then
        if [ "$hr_o_pid" != "$$" ]; then return 1; fi
        # The live owner is this instance: it renamed its own into place in an
        # earlier turn and its read-back missed it, since an instance that had
        # judged the same stale owner held it until its put-back (#1156). The lock
        # is taken once every marker is gone, so that an instance that met the
        # folder without an owner meanwhile puts it back (5), and owner.<$$> shows
        # that the folder is still the one taken over: without it that instance has
        # renamed the folder away already, and the lock is read as held.
        command rm -f "$hr_d"/seen.* 2>/dev/null
        if [ ! -f "$hr_d/owner.$$" ]; then return 1; fi
        command rm -f "$hr_d/owner.$$" 2>/dev/null
        return 0
      fi
      hr_jp=$hr_o_pid
      hr_jo=$hr_o_os
      hr_jl=$hr_o_lstart
      hr_trim "$(hr_ps "$$" lstart)"
      hr_norm "$hr_trim_out"
      if hr_clear "$hr_d/owner.$$" && hr_clear "$hr_d/owner.$$.new"; then
        printf 'pid %s\nos %s\nboot %s\nlstart %s\n' "$$" "$hr_os" "${hr_boot:-0}" "$hr_trim_out" 2>/dev/null > "$hr_d/owner.$$.new"
      fi
      if [ -s "$hr_d/owner.$$.new" ] && command mv -f "$hr_d/owner" "$hr_d/owner.$$" 2>/dev/null && [ ! -e "$hr_d/owner" ] && [ -f "$hr_d/owner.$$" ]; then
        if hr_owner_read "$hr_d/owner.$$" && [ "$hr_o_pid" = "$hr_jp" ] && [ "$hr_o_os" = "$hr_jo" ] && [ "$hr_o_lstart" = "$hr_jl" ]; then
          if command mv -f "$hr_d/owner.$$.new" "$hr_d/owner" 2>/dev/null && hr_owner_read "$hr_d/owner" && [ "$hr_o_pid" = "$$" ] && [ "$hr_o_os" = "$hr_os" ] && [ -n "$hr_norm_out" ] && [ "$hr_o_lstart" = "$hr_norm_out" ]; then
            command rm -f "$hr_d/owner.$$" 2>/dev/null
            return 0
          fi
          continue
        fi
        # a fresh owner caught: put back, the lock held
        command mv -f "$hr_d/owner.$$" "$hr_d/owner" 2>/dev/null
        command rm -f "$hr_d/owner.$$.new" 2>/dev/null
        return 1
      fi
      command rm -f "$hr_d/owner.$$.new" 2>/dev/null
      command sleep 1
      continue
    fi
    # (5) no readable owner: this instance's marker seen.<$$> is dropped into the
    # folder and the folder looked at again after 1 s; a folder without the marker
    # then is another folder (a first look again). With it, the folder is renamed
    # to apply.lock.d.<$$> (one instance wins) and must still hold the marker: it
    # is then removed; a folder caught without it (one another instance has just
    # made) is renamed back while the name is free, and the lock read as held.
    if [ "$hr_again" = 0 ] || [ ! -f "$hr_d/seen.$$" ]; then
      hr_again=1
      if hr_clear "$hr_d/seen.$$"; then : > "$hr_d/seen.$$" 2>/dev/null; fi
      command sleep 1
      continue
    fi
    hr_again=0
    command rm -rf "${hr_a:?}/apply.lock.d.$$" 2>/dev/null
    if command mv -f "$hr_d" "$hr_a/apply.lock.d.$$" 2>/dev/null && [ -d "$hr_a/apply.lock.d.$$" ] && [ ! -L "$hr_a/apply.lock.d.$$" ]; then
      if [ -f "$hr_a/apply.lock.d.$$/seen.$$" ]; then
        command rm -rf "${hr_a:?}/apply.lock.d.$$" 2>/dev/null
        continue
      fi
      if [ ! -e "$hr_d" ] && [ ! -L "$hr_d" ]; then command mv -f "$hr_a/apply.lock.d.$$" "$hr_d" 2>/dev/null; fi
      return 1
    fi
    command sleep 1
  done
  # (6) six turns without the lock.
  return 2
}

hr_unlock() {
  command rm -rf "${hr_a:?}/apply.lock.d"
}

# The one marker this start caused (record 5.5 "Markers on the lock"), deleted by
# an instance that finds a live holder, yields or ends at once: started with
# `resume`, the highest launch-<n>; with a PID, the highest finish-<n>; none when
# no such marker exists. hr_mark names it.
hr_own_marker() {
  local hr_p=launch hr_n
  if [ "$hr_by" = app ]; then hr_p=finish; fi
  hr_mark=none
  for hr_n in 3 2 1; do
    if [ -e "$hr_a/$hr_p-$hr_n" ]; then
      hr_mark=$hr_p-$hr_n
      command rm -f "$hr_a/$hr_mark"
      break
    fi
  done
}

# The instance that takes the lock and goes on deletes every launch-<n> and
# finish-<n> (progress, W-7).
hr_all_markers() {
  command rm -f "$hr_a/launch-1" "$hr_a/launch-2" "$hr_a/launch-3" "$hr_a/finish-1" "$hr_a/finish-2" "$hr_a/finish-3" 2>/dev/null
}

# A live holder found: delete the one marker this start caused, log it, start
# nothing.
hr_lock_busy() {
  hr_own_marker
  hr_log lock-busy "marker=$hr_mark"
  exit 0
}

# The duty row's two ends at once and its yield (record 5.5 "Every later apply
# script, for A3 and every step-(1) removal"), none terminal: no wait, no move, no
# `done`, no start and no last-result.txt line; only the one marker this start
# caused goes, one line with the writer token the run started with
# (`result code=$1`), the lock given back.
hr_end_now() {
  hr_own_marker
  hr_log result "code=$1"
  hr_unlock
  exit 0
}

# --- The wait (record 5.5 "Wait, macOS and Linux") ---------------------------

# The app that handed off is still there: handoff.txt's os is this system, its
# boot within 300 s of this computer's, the last part of its process's comm is
# HilbertRaum, and its stat does not start with Z.
hr_gate() {
  local hr_d
  [ -n "$hr_hpid" ] && [ -n "$hr_hos" ] && [ -n "$hr_hboot" ] && [ -n "$hr_boot" ] || return 1
  [ "$hr_hos" = "$hr_os" ] || return 1
  hr_d=$((hr_hboot - hr_boot))
  [ "$hr_d" -ge -300 ] && [ "$hr_d" -le 300 ] || return 1
  hr_norm "$(hr_ps "$hr_hpid" comm)"
  [ "${hr_norm_out##*/}" = HilbertRaum ] || return 1
  hr_norm "$(hr_ps "$hr_hpid" stat)"
  case "$hr_norm_out" in
    ''|Z*) return 1 ;;
  esac
  return 0
}

# While the gate holds, at most budget seconds (never shorter). 0: it ended, 1:
# it ran out (timeout). hr_s: the seconds waited.
hr_wait() {
  hr_s=0
  while hr_gate; do
    [ "$hr_s" -lt "$hr_budget" ] || return 1
    command sleep 1
    hr_s=$((hr_s + 1))
  done
  return 0
}

# --- Artifacts by each system's own start-file rule (record 5.5 "Artifact
# versions from names", "Move order, per system"; 4.4 CF-33) -----------------

# A glob that matches $1 with each ASCII letter in either case, each other
# character in brackets (the constants hold letters, `-` and `.`).
hr_fold() {
  local hr_t=$1 hr_c hr_l
  hr_fold_out=''
  while [ -n "$hr_t" ]; do
    hr_c=${hr_t:0:1}
    hr_t=${hr_t:1}
    case "$hr_c" in
      [abcdefghijklmnopqrstuvwxyz])
        hr_l=${hr_lower%%"$hr_c"*}
        hr_fold_out="$hr_fold_out[$hr_c${hr_upper:${#hr_l}:1}]" ;;
      [ABCDEFGHIJKLMNOPQRSTUVWXYZ])
        hr_l=${hr_upper%%"$hr_c"*}
        hr_fold_out="$hr_fold_out[${hr_lower:${#hr_l}:1}$hr_c]" ;;
      *)
        hr_fold_out="$hr_fold_out[$hr_c]" ;;
    esac
  done
}

hr_arts_add() {
  local hr_x=$2
  hr_usable "$hr_x" || hr_x=unknown
  HR_AN[${#HR_AN[@]}]=$1
  HR_AV[${#HR_AV[@]}]=$hr_x
}

# The artifacts of system $2 in folder $1: HR_AN their names, HR_AV their
# versions (the version part when usable, else unknown; a *.app is unknown).
# win32: the fixed parts folded to either case, the version part as written;
# darwin (*.app folders and the zips) and linux: byte for byte.
hr_arts() {
  local hr_dir=$1 hr_f hr_n hr_p=${#HRA_APP_PRE} hr_s
  HR_AN=()
  HR_AV=()
  # A folder that is a link (updates/previous) holds no artifact for the apply.
  # The test judges that entry only, never the root's own path: a drive may be
  # reached through a link (the links rule; T7.3 re-check N-1).
  if [ "$hr_dir" != "$hr_r" ] && [ -L "$hr_dir" ]; then return 0; fi
  case "$2" in
    win32)
      hr_s=${#HRA_APP_SUF_win32}
      for hr_f in "$hr_dir"/$hr_fold_pre*$hr_fold_suf; do
        [ -f "$hr_f" ] || continue
        hr_n=${hr_f##*/}
        hr_arts_add "$hr_n" "${hr_n:$hr_p:$((${#hr_n} - hr_p - hr_s))}"
      done ;;
    darwin)
      for hr_f in "$hr_dir"/*.app; do
        [ -d "$hr_f" ] || continue
        hr_arts_add "${hr_f##*/}" unknown
      done
      hr_s=${#HRA_APP_SUF_darwin}
      for hr_f in "$hr_dir/$HRA_APP_PRE"*"$HRA_APP_SUF_darwin"; do
        [ -f "$hr_f" ] || continue
        hr_n=${hr_f##*/}
        hr_arts_add "$hr_n" "${hr_n:$hr_p:$((${#hr_n} - hr_p - hr_s))}"
      done ;;
    linux)
      hr_s=${#HRA_APP_SUF_linux}
      for hr_f in "$hr_dir/$HRA_APP_PRE"*"$HRA_APP_SUF_linux"; do
        [ -f "$hr_f" ] || continue
        hr_n=${hr_f##*/}
        hr_arts_add "$hr_n" "${hr_n:$hr_p:$((${#hr_n} - hr_p - hr_s))}"
      done ;;
  esac
}

# from-<os> as the root stands (record 5.3 "journal.txt"): none, the one
# artifact's version, or unknown (a *.app, two or more, a part not usable).
hr_from_root() {
  hr_arts "$hr_r" "$1"
  case "${#HR_AN[@]}" in
    0) hr_from_out=none ;;
    1) hr_from_out=${HR_AV[0]} ;;
    *) hr_from_out=unknown ;;
  esac
}

hr_from_of() {
  case "$1" in
    win32) hr_from_out=$hr_fw ;;
    darwin) hr_from_out=$hr_fd ;;
    linux) hr_from_out=$hr_fl ;;
  esac
}

# The app member of system $1 for version `to` (its root name is the same).
hr_member_of() {
  case "$1" in
    win32) hr_member=$HRA_APP_PRE$hr_to$HRA_APP_SUF_win32 ;;
    darwin) hr_member=$HRA_APP_PRE$hr_to$HRA_APP_SUF_darwin ;;
    linux) hr_member=$HRA_APP_PRE$hr_to$HRA_APP_SUF_linux ;;
  esac
}

# The size staged.txt lists for member $1 (hr_listed); non-zero when there is
# no staged.txt or it does not list the member.
hr_listed_size() {
  local hr_m=$1 hr_f="$hr_u/staging/$hr_to/staged.txt" hr_line
  hr_listed=''
  [ -f "$hr_f" ] || return 1
  while IFS= read -r hr_line || [ -n "$hr_line" ]; do
    hr_line=${hr_line%$hr_cr}
    set -f
    set -- $hr_line
    set +f
    if [ "$#" -eq 2 ] && [ "$2" = "$hr_m" ]; then
      hr_listed=$1
      return 0
    fi
  done 2>/dev/null < "$hr_f"
  return 1
}

# A staged member's size (record 5.5 "A staged member's size"): listed, there,
# and of the listed size as text. hr_why: missing or size.
hr_member_ok() {
  hr_why=missing
  hr_listed_size "$1" || return 1
  hr_size "$hr_u/staging/$hr_to/files/$1" || return 1
  hr_why=size
  [ "$hr_size_out" = "$hr_listed" ]
}

# Whether any confirmed/<$1>_* exists: any entry at such a name, a folder or a
# link (a dangling one too) included, as the start files' `if exist` reads it
# (record 5.5 B.5 "J1 acknowledged"; T7.0c fix round 1).
hr_confirmed() {
  local hr_f
  for hr_f in "$hr_u/confirmed/$1"_*; do
    if [ -e "$hr_f" ] || [ -L "$hr_f" ]; then return 0; fi
  done
  return 1
}

# The ASCII lower case of $1, in hr_lc_out: A-Z become a-z and every other byte
# (a blank, a newline, a non-ASCII byte) stays as it is, whatever the locale: 26
# literal substitutions, and no byte of a multibyte character is one of A-Z.
hr_lc() {
  local hr_t=$1 hr_i=0
  while [ "$hr_i" -lt 26 ]; do
    hr_t=${hr_t//"${hr_upper:$hr_i:1}"/${hr_lower:$hr_i:1}}
    hr_i=$((hr_i + 1))
  done
  hr_lc_out=$hr_t
}

# Whether the drive lies in a cloud-synced folder (record 5.5 "Synced folders";
# the owner, 2026-12-01; 91156c9d, 89865ee5): the root's physical path (`pwd -P`)
# strictly below this user's $HOME/Library/CloudStorage/ or $HOME/Library/Mobile
# Documents/ (macOS's File Provider and iCloud Drive folders): the slash and at
# least one more byte, so neither a CloudStorageX folder nor the folder itself
# counts. HOME is compared as given, its trailing slashes removed, and as its own
# physical path (a home reached through a link); an unset, empty or relative
# HOME tests nothing. On macOS the compare is case-blind, an ASCII fold of every
# side (`pwd -P` keeps the spelling it was given, APFS ignores case by default);
# on Linux byte for byte. J1 alone asks (both bash twins).
hr_synced() {
  local hr_p hr_h hr_hp='' hr_cs='Library/CloudStorage/' hr_md='Library/Mobile Documents/'
  case "${HOME-}" in
    /*) hr_h=$HOME ;;
    *) return 1 ;;
  esac
  while [ "${hr_h%/}" != "$hr_h" ]; do hr_h=${hr_h%/}; done
  hr_p=$(CDPATH='' command cd "$hr_r" 2>/dev/null && command pwd -P) || return 1
  case "$hr_p" in
    /*) ;;
    *) return 1 ;;
  esac
  hr_hp=$(CDPATH='' command cd "$HOME" 2>/dev/null && command pwd -P) || hr_hp=''
  while [ "${hr_hp%/}" != "$hr_hp" ]; do hr_hp=${hr_hp%/}; done
  if [ "$hr_os" = darwin ]; then
    hr_lc "$hr_p"; hr_p=$hr_lc_out
    hr_lc "$hr_h"; hr_h=$hr_lc_out
    hr_lc "$hr_hp"; hr_hp=$hr_lc_out
    hr_lc "$hr_cs"; hr_cs=$hr_lc_out
    hr_lc "$hr_md"; hr_md=$hr_lc_out
  fi
  case "$hr_p" in
    "$hr_h/$hr_cs"?*|"$hr_h/$hr_md"?*) return 0 ;;
  esac
  if [ -n "$hr_hp" ]; then
    case "$hr_p" in
      "$hr_hp/$hr_cs"?*|"$hr_hp/$hr_md"?*) return 0 ;;
    esac
  fi
  return 1
}

# One move or rename, judged by the existence of source and target (record 5.5
# "Move order, per system"): $1 the source, $2 the target's full name. Retried
# while the source still exists, 3 tries with `sleep 1` between (at least 2 s);
# a missing source, and a folder or a link standing at the target, fail at once
# (a state, not a passing hold: nothing is moved into or over them); so does any
# entry, a plain file included, at the target of a folder's move (a *.app;
# T7.2 fix round 1, Q1).
hr_move() {
  local hr_try=0
  while :; do
    if [ ! -e "$1" ] && [ ! -L "$1" ]; then return 1; fi
    if [ -L "$2" ] || [ -d "$2" ]; then return 1; fi
    if [ -d "$1" ] && [ -e "$2" ]; then return 1; fi
    command mv -f "$1" "$2" 2>/dev/null
    if [ ! -e "$1" ] && [ ! -L "$1" ] && { [ -e "$2" ] || [ -L "$2" ]; }; then return 0; fi
    hr_try=$((hr_try + 1))
    [ "$hr_try" -lt 3 ] || return 1
    command sleep 1
  done
}

# A folder of updates/ the apply writes into (previous, applied): made when it is
# missing (one mkdir judged by existence); a link at the name is a folder that
# cannot be made (the links rule).
hr_folder() {
  if [ -L "$1" ]; then return 1; fi
  if [ ! -d "$1" ]; then command mkdir "$1" 2>/dev/null; fi
  [ -d "$1" ] && [ ! -L "$1" ]
}

hr_previous() {
  hr_folder "$hr_u/previous"
}

# A Linux artifact ($2, a file about to move into the root) gets its execute bit
# before the move (bash rules; never set through a link).
hr_x_bit() {
  if [ "$1" = linux ] && [ ! -L "$2" ]; then command chmod +x "$2" 2>/dev/null; fi
}

# --- J3: the swap of one system (record 5.5 "Move order, per system") --------
# 0 done; 1 a step failed for good (hr_step prune, out or in).
hr_swap() {
  local hr_o=$1 hr_i hr_n hr_other=0 hr_has=0
  local -a hr_ln hr_lv
  hr_member_of "$hr_o"
  hr_arts "$hr_r" "$hr_o"
  hr_i=0
  while [ "$hr_i" -lt "${#HR_AN[@]}" ]; do
    if [ "${HR_AV[$hr_i]}" != "$hr_to" ]; then hr_other=1; fi
    hr_i=$((hr_i + 1))
  done
  # (a) forward, while the root still holds an artifact not at `to`: prune
  # previous/ of every artifact of the system, a stale copy of `to` included.
  # An entry that is a link goes as the link itself; nothing is pruned through a
  # previous/ that is a link (hr_arts lists none there; (b) then fails).
  if [ "$hr_mode" = forward ] && [ "$hr_other" = 1 ]; then
    hr_arts "$hr_u/previous" "$hr_o"
    hr_i=0
    while [ "$hr_i" -lt "${#HR_AN[@]}" ]; do
      hr_n=${HR_AN[$hr_i]}
      if [ -L "$hr_u/previous/$hr_n" ] || [ ! -d "$hr_u/previous/$hr_n" ]; then
        command rm -f "$hr_u/previous/$hr_n" 2>/dev/null
      else
        command rm -rf "${hr_u:?}/previous/${hr_n:?}" 2>/dev/null
      fi
      hr_i=$((hr_i + 1))
    done
    hr_arts "$hr_u/previous" "$hr_o"
    if [ "${#HR_AN[@]}" -gt 0 ]; then hr_step=prune; return 1; fi
  fi
  # (b) out: every root artifact whose version is not `to` into previous/.
  hr_arts "$hr_r" "$hr_o"
  hr_ln=("${HR_AN[@]}")
  hr_lv=("${HR_AV[@]}")
  hr_i=0
  while [ "$hr_i" -lt "${#hr_ln[@]}" ]; do
    hr_n=${hr_ln[$hr_i]}
    if [ "${hr_lv[$hr_i]}" != "$hr_to" ]; then
      if ! hr_previous; then hr_step=out; return 1; fi
      if ! hr_move "$hr_r/$hr_n" "$hr_u/previous/$hr_n"; then hr_step=out; return 1; fi
      hr_log moved "os=$hr_o" dir=out "version=${hr_lv[$hr_i]}"
    fi
    hr_i=$((hr_i + 1))
  done
  # (c) in: when the root lacks `to`, from staging (forward) or previous/. A root
  # that already holds the Linux artifact of `to` (a resume after an earlier kill,
  # a chmod that failed) gives it its execute bit here, before the final step
  # (T7.0c STOP-1).
  hr_arts "$hr_r" "$hr_o"
  hr_i=0
  while [ "$hr_i" -lt "${#HR_AN[@]}" ]; do
    if [ "${HR_AV[$hr_i]}" = "$hr_to" ]; then
      hr_has=1
      hr_x_bit "$hr_o" "$hr_r/${HR_AN[$hr_i]}"
    fi
    hr_i=$((hr_i + 1))
  done
  # The Linux artifact gets its execute bit before its move in (bash rules: a kill
  # between the move and a later chmod would leave a 644 AppImage at the root).
  if [ "$hr_has" = 0 ]; then
    if [ "$hr_mode" = forward ]; then
      if ! hr_member_ok "$hr_member"; then hr_step=in; return 1; fi
      hr_n=$hr_member
      hr_x_bit "$hr_o" "$hr_u/staging/$hr_to/files/$hr_n"
      if ! hr_move "$hr_u/staging/$hr_to/files/$hr_n" "$hr_r/$hr_n"; then hr_step=in; return 1; fi
    else
      hr_arts "$hr_u/previous" "$hr_o"
      hr_n=''
      hr_i=0
      while [ "$hr_i" -lt "${#HR_AN[@]}" ]; do
        if [ "${HR_AV[$hr_i]}" = "$hr_to" ]; then hr_n=${HR_AN[$hr_i]}; break; fi
        hr_i=$((hr_i + 1))
      done
      if [ -z "$hr_n" ]; then hr_step=in; return 1; fi
      hr_x_bit "$hr_o" "$hr_u/previous/$hr_n"
      if ! hr_move "$hr_u/previous/$hr_n" "$hr_r/$hr_n"; then hr_step=in; return 1; fi
    fi
    hr_log moved "os=$hr_o" dir=in "version=$hr_to"
  fi
  command sync
  return 0
}

# --- T-io-error's rollback (record 5.5 B.5 "T-io-error") ----------------------
# Per system in the move order: (1) the root's `to` back to its source, only when
# the system's from-<os> is not `to` (a system already at `to` when the journal
# opened had nothing moved: T7.3 Q3) and the source no longer holds the system's
# `to` (forward: staging lacks the member; back, fallback: previous/ lacks the
# artifact of `to`; existence says which run moved it in: T7.3 review m-3);
# (2) then, only when the root holds no artifact of the system, previous/'s
# artifacts of from-<os> back in (unknown: every one but `to`). Every move is
# hr_move's (retried); one that fails leaves what it leaves.
hr_rollback() {
  local hr_o hr_i hr_n hr_x hr_src
  local -a hr_ln hr_lv
  for hr_o in win32 darwin linux; do
    hr_from_of "$hr_o"
    if [ "$hr_from_out" = none ]; then continue; fi
    hr_member_of "$hr_o"
    hr_src=lacks
    if [ "$hr_mode" = forward ]; then
      if [ -e "$hr_u/staging/$hr_to/files/$hr_member" ] || [ -L "$hr_u/staging/$hr_to/files/$hr_member" ]; then hr_src=holds; fi
    else
      hr_arts "$hr_u/previous" "$hr_o"
      hr_i=0
      while [ "$hr_i" -lt "${#HR_AN[@]}" ]; do
        if [ "${HR_AV[$hr_i]}" = "$hr_to" ]; then hr_src=holds; fi
        hr_i=$((hr_i + 1))
      done
    fi
    hr_arts "$hr_r" "$hr_o"
    hr_ln=("${HR_AN[@]}")
    hr_lv=("${HR_AV[@]}")
    hr_i=0
    while [ "$hr_i" -lt "${#hr_ln[@]}" ]; do
      hr_n=${hr_ln[$hr_i]}
      if [ "${hr_lv[$hr_i]}" = "$hr_to" ] && [ "$hr_from_out" != "$hr_to" ] && [ "$hr_src" = lacks ]; then
        if [ "$hr_mode" = forward ]; then
          hr_move "$hr_r/$hr_n" "$hr_u/staging/$hr_to/files/$hr_member" && hr_log moved "os=$hr_o" dir=out "version=$hr_to"
        else
          hr_previous && hr_move "$hr_r/$hr_n" "$hr_u/previous/$hr_n" && hr_log moved "os=$hr_o" dir=out "version=$hr_to"
        fi
        hr_src=holds
      fi
      hr_i=$((hr_i + 1))
    done
    hr_arts "$hr_r" "$hr_o"
    if [ "${#HR_AN[@]}" -gt 0 ]; then continue; fi
    hr_arts "$hr_u/previous" "$hr_o"
    hr_ln=("${HR_AN[@]}")
    hr_lv=("${HR_AV[@]}")
    hr_i=0
    while [ "$hr_i" -lt "${#hr_ln[@]}" ]; do
      hr_n=${hr_ln[$hr_i]}
      hr_x=${hr_lv[$hr_i]}
      if { [ "$hr_from_out" = unknown ] && [ "$hr_x" != "$hr_to" ]; } || [ "$hr_x" = "$hr_from_out" ]; then
        hr_x_bit "$hr_o" "$hr_u/previous/$hr_n"
        if hr_move "$hr_u/previous/$hr_n" "$hr_r/$hr_n"; then
          hr_log moved "os=$hr_o" dir=in "version=$hr_x"
        fi
      fi
      hr_i=$((hr_i + 1))
    done
  done
}

# --- The start files (record 5.5 "Start files") ------------------------------

# Start file $1 (1 to 4, START_FILE_NAMES order): hr_sf_m its member, hr_sf_n its root name.
hr_sf() {
  case "$1" in
    1) hr_sf_m=$HRA_START_win32; hr_sf_n=$HRA_ROOT_win32 ;;
    2) hr_sf_m=$HRA_START_darwin; hr_sf_n=$HRA_ROOT_darwin ;;
    3) hr_sf_m=$HRA_START_linux; hr_sf_n=$HRA_ROOT_linux ;;
    4) hr_sf_m=$HRA_DOC; hr_sf_n=$HRA_DOC_ROOT ;;
  esac
}

# Sub-steps (3) and (4) for one listed name: <name>.new deleted by name and
# written only when nothing stands there after (the links rule), the member
# copied to it (judged by existence and the listed size; the bash start files'
# .new given its execute bit), then renamed over <name> by hr_move (3 tries,
# `sleep 1` between: at least 2 s). 0: the member stands at the root; 1:
# deferred, no <name>.new of this run left.
hr_sf_install() {
  local hr_src="$hr_u/staging/$hr_to/files/$hr_sf_m" hr_new="$hr_r/$hr_sf_n.new"
  if ! hr_clear "$hr_new"; then return 1; fi
  if ! hr_size "$hr_src" || [ "$hr_size_out" != "$hr_listed" ]; then return 1; fi
  command cp -f "$hr_src" "$hr_new" 2>/dev/null
  if ! hr_size "$hr_new" || [ "$hr_size_out" != "$hr_listed" ]; then
    command rm -f "$hr_new" 2>/dev/null
    return 1
  fi
  case "$hr_sf_n" in
    "$HRA_ROOT_darwin"|"$HRA_ROOT_linux") command chmod +x "$hr_new" 2>/dev/null ;;
  esac
  if hr_move "$hr_new" "$hr_r/$hr_sf_n"; then return 0; fi
  command rm -f "$hr_new" 2>/dev/null
  return 1
}

# The start files of a forward apply: $1 j2 (a drive with none of the three:
# each listed name the root lacks installed, a READ ME FIRST.txt kept) or j4
# ((1) the listed names the root holds copied to previous/ unless step-saved,
# (2) step-saved, then (3) and (4) for every listed name). Then step-launchers
# and the `launchers` line.
hr_start_files() {
  local hr_i hr_rep=0 hr_def=0 hr_uns=0 hr_had
  if [ "$1" = j4 ] && [ ! -e "$hr_a/step-saved" ]; then
    for hr_i in 1 2 3 4; do
      hr_sf "$hr_i"
      hr_listed_size "$hr_sf_m" || continue
      [ -f "$hr_r/$hr_sf_n" ] || continue
      # the keep-safe copy: deleted by name first, written only when nothing stands there
      if hr_previous && hr_clear "$hr_u/previous/$hr_sf_n"; then
        command cp -f "$hr_r/$hr_sf_n" "$hr_u/previous/$hr_sf_n" 2>/dev/null
      fi
      if hr_size "$hr_r/$hr_sf_n"; then hr_had=$hr_size_out; else hr_had=x; fi
      if [ -L "$hr_u/previous/$hr_sf_n" ] || ! hr_size "$hr_u/previous/$hr_sf_n" || [ "$hr_size_out" != "$hr_had" ]; then hr_uns=$((hr_uns + 1)); fi
    done
    hr_touch "$hr_a/step-saved"
    command sync
  fi
  for hr_i in 1 2 3 4; do
    hr_sf "$hr_i"
    hr_listed_size "$hr_sf_m" || continue
    if [ "$1" = j2 ] && [ -e "$hr_r/$hr_sf_n" ]; then continue; fi
    if hr_sf_install; then hr_rep=$((hr_rep + 1)); else hr_def=$((hr_def + 1)); fi
  done
  hr_touch "$hr_a/step-launchers"
  command sync
  hr_log launchers "replaced=$hr_rep" "deferred=$hr_def" "unsaved=$hr_uns"
}

# --- J2's unconfirmed.txt and J5's records -------------------------------------

# unconfirmed.txt `<to> <token>` through unconfirmed.tmp (deleted by name first,
# written only when nothing stands there; a temp file of no bytes is no write),
# renamed by hr_move, then read back.
hr_unconfirmed() {
  local hr_tok=$RANDOM$RANDOM$RANDOM
  if hr_clear "$hr_u/unconfirmed.tmp"; then
    printf '%s %s\n' "$hr_to" "$hr_tok" 2>/dev/null > "$hr_u/unconfirmed.tmp"
    if [ -s "$hr_u/unconfirmed.tmp" ] && hr_move "$hr_u/unconfirmed.tmp" "$hr_u/unconfirmed.txt"; then
      command sync
      if hr_first "$hr_u/unconfirmed.txt" && [ "$hr_first_1" = "$hr_to" ] && [ "$hr_first_2" = "$hr_tok" ]; then return 0; fi
    fi
  fi
  command rm -f "$hr_u/unconfirmed.tmp" 2>/dev/null
  return 1
}

# One record through its .tmp name, judged by existence: written when its .tmp
# was written by this run (the caller deletes the name first and writes only
# when nothing stands there) and holds bytes (a full drive makes the name and
# refuses the data), and hr_move then leaves <name>.tmp gone and <name> there;
# else the .tmp is deleted and an older <name> stays as it is.
hr_record_move() {
  if [ -f "$1.tmp" ] && [ ! -L "$1.tmp" ] && [ -s "$1.tmp" ] && hr_move "$1.tmp" "$1"; then return 0; fi
  command rm -f "$1.tmp" 2>/dev/null
  return 1
}

# J5 (record 5.5 "J5's records", B.5 "J5 start files done"): a forward apply's
# records, then the result line; back and fallback their line and removals.
hr_j5() {
  local hr_d="$hr_u/applied" hr_src="$hr_u/staging/$hr_to/hilbertraum-release.dsse.json" hr_f hr_code
  if [ "$hr_mode" = forward ]; then
    hr_code=applied
    # applied/ made when missing; a link there is a folder that cannot be made.
    if ! hr_folder "$hr_d" || ! hr_clear "$hr_d/$hr_to.json.tmp"; then
      hr_log not-recorded what=applied-json reason=not-written
    else
      printf '%s\n' "{\"format\":1,\"version\":\"$hr_to\",\"from\":{\"win32\":\"$hr_fw\",\"darwin\":\"$hr_fd\",\"linux\":\"$hr_fl\"}}" 2>/dev/null > "$hr_d/$hr_to.json.tmp"
      if ! hr_record_move "$hr_d/$hr_to.json"; then hr_log not-recorded what=applied-json reason=not-written; fi
    fi
    if [ ! -f "$hr_src" ]; then
      hr_log not-recorded what=applied-dsse reason=missing
    elif ! hr_folder "$hr_d" || ! hr_clear "$hr_d/$hr_to.dsse.json.tmp"; then
      hr_log not-recorded what=applied-dsse reason=not-written
    else
      command cp -f "$hr_src" "$hr_d/$hr_to.dsse.json.tmp" 2>/dev/null
      hr_size "$hr_src"
      hr_f=$hr_size_out
      if ! hr_size "$hr_d/$hr_to.dsse.json.tmp" || [ "$hr_size_out" != "$hr_f" ]; then
        command rm -f "$hr_d/$hr_to.dsse.json.tmp" 2>/dev/null
      fi
      if ! hr_record_move "$hr_d/$hr_to.dsse.json"; then hr_log not-recorded what=applied-dsse reason=not-written; fi
    fi
  elif [ "$hr_mode" = back ]; then
    hr_code=went-back
  else
    hr_code=fallback
  fi
  if ! hr_result_line "$hr_code"; then hr_log not-recorded what=result-line reason=not-written; fi
  if [ "$hr_mode" != forward ]; then
    # Only regular files go: a folder or a link standing at one of these names is
    # left as it stands and J5 goes on (T7.0c review m-12); nothing is deleted
    # through a link at updates/confirmed.
    if [ ! -L "$hr_u/confirmed" ]; then
      for hr_f in "$hr_u/confirmed/$hr_v"_*; do
        if [ -f "$hr_f" ] && [ ! -L "$hr_f" ]; then command rm -f "$hr_f" 2>/dev/null; fi
      done
    fi
    if [ -f "$hr_u/unconfirmed.txt" ] && [ ! -L "$hr_u/unconfirmed.txt" ] && hr_first_names "$hr_u/unconfirmed.txt" "$hr_v"; then
      command rm -f "$hr_u/unconfirmed.txt" 2>/dev/null
    fi
    if [ -f "$hr_u/launch-count.txt" ] && [ ! -L "$hr_u/launch-count.txt" ]; then command rm -f "$hr_u/launch-count.txt" 2>/dev/null; fi
  fi
  hr_log result "code=$hr_code"
  hr_touch "$hr_a/step-result"
  command sync
}

# --- The ends ----------------------------------------------------------------

# The colon list $1 without the old image's $APPDIR entries (hr_strip_out).
hr_strip() {
  local hr_rest="$1:" hr_e
  hr_strip_out=''
  while [ -n "$hr_rest" ]; do
    hr_e=${hr_rest%%:*}
    hr_rest=${hr_rest#*:}
    case "$hr_e" in
      "$hr_appdir"|"$hr_appdir"/*) continue ;;
    esac
    hr_strip_out=$hr_strip_out${hr_strip_out:+:}$hr_e
  done
}

# The new app's start (record 5.5 "The new app's start", the CE-1 rule): the
# root's one artifact of this system (darwin: its Start HilbertRaum.command,
# only with exactly one darwin artifact), or nothing with none or two; the
# `start` line; then a fresh shell that holds no descriptor on this file removes
# updates/applying/ and only then starts it (Linux exec, macOS open).
hr_final() {
  local hr_art='' hr_ver=none
  hr_arts "$hr_r" "$hr_os"
  if [ "${#HR_AN[@]}" -eq 1 ]; then
    if [ "$hr_os" = darwin ]; then
      if [ -e "$hr_r/$HRA_ROOT_darwin" ]; then hr_art=$HRA_ROOT_darwin; hr_ver=${HR_AV[0]}; fi
    else
      hr_art=${HR_AN[0]}
      hr_ver=${HR_AV[0]}
    fi
  fi
  hr_log start "os=$hr_os" "version=$hr_ver"
  command cd "$hr_r" 2>/dev/null
  HILBERTRAUM_DRIVE_ROOT=$hr_r
  HILBERTRAUM_MANIFESTS_DIR=$hr_r/model-manifests
  export HILBERTRAUM_DRIVE_ROOT HILBERTRAUM_MANIFESTS_DIR
  if [ -n "$hr_appdir" ]; then
    if [ -n "${XDG_DATA_DIRS+x}" ]; then
      hr_strip "$XDG_DATA_DIRS"
      if [ -n "$hr_strip_out" ]; then XDG_DATA_DIRS=$hr_strip_out; export XDG_DATA_DIRS; else unset XDG_DATA_DIRS; fi
    fi
    if [ -n "${GSETTINGS_SCHEMA_DIR+x}" ]; then
      hr_strip "$GSETTINGS_SCHEMA_DIR"
      if [ -n "$hr_strip_out" ]; then GSETTINGS_SCHEMA_DIR=$hr_strip_out; export GSETTINGS_SCHEMA_DIR; else unset GSETTINGS_SCHEMA_DIR; fi
    fi
  fi
  unset APPIMAGE APPDIR OWD ARGV0
  if [ -z "$hr_art" ]; then
    exec "$BASH" -c 'command rm -rf "${1:?}"' apply-final "$hr_a"
  elif [ "$hr_os" = darwin ]; then
    exec "$BASH" -c 'command rm -rf "${1:?}"; command open "${2:?}"' apply-final "$hr_a" "$hr_r/$hr_art"
  else
    exec "$BASH" -c 'command rm -rf "${1:?}"; exec "${2:?}"' apply-final "$hr_a" "$hr_r/$hr_art"
  fi
  exit 0
}

# Every terminal state: `done`, then the final step.
hr_terminal() {
  hr_touch "$hr_a/done"
  command sync
  hr_final
}

# T-aborted: nothing moved by this run, no last-result.txt line (but for
# reason=synced); the staged update kept.
hr_aborted() {
  hr_log aborted "reason=$1"
  # reason=synced alone writes a line, synced-folder <v> <token> (record 5.8),
  # and logs result code=synced-folder (5.5 the result event; 91156c9d).
  if [ "$1" = synced ]; then
    hr_result_line synced-folder
    hr_log result code=synced-folder
  else
    hr_log result code=aborted
  fi
  hr_terminal
}

# T-io-error: the failed step, the rollback, unconfirmed.txt removed when it
# names `to`, the io-error line.
hr_io_error() {
  if [ -n "$1" ]; then hr_log io-error "step=$hr_step" "os=$1"; else hr_log io-error "step=$hr_step"; fi
  hr_rollback
  if hr_first_names "$hr_u/unconfirmed.txt" "$hr_to"; then command rm -f "$hr_u/unconfirmed.txt" 2>/dev/null; fi
  hr_result_line io-error
  hr_log result code=io-error
  hr_terminal
}

# --- J2 to J6 from an open journal (record 5.5 B.5 and the paragraph below it):
# the move order first, each move done or skipped by version; only then do the
# step files say which of J4, J4 saved, J5 and J6 follows. $1: 1 when this run
# opened the journal. A forward resume writes unconfirmed.txt again unless its
# first line is a valid `<version> <token>` line whose version is `to` (T7.3
# review M-1; T7.0c review m-11).
hr_resume() {
  local hr_o
  if [ "$hr_mode" = forward ] && ! hr_confirmed "$hr_to"; then
    if [ "$1" = 1 ] || ! hr_unconf_holds_to; then
      if ! hr_unconfirmed; then hr_step=unconfirmed; hr_io_error ''; fi
    fi
  fi
  if [ "$hr_mode" = forward ] && [ ! -e "$hr_a/step-launchers" ] && [ ! -e "$hr_r/$HRA_ROOT_win32" ] && [ ! -e "$hr_r/$HRA_ROOT_darwin" ] && [ ! -e "$hr_r/$HRA_ROOT_linux" ]; then
    hr_start_files j2
  fi
  for hr_o in win32 darwin linux; do
    hr_from_of "$hr_o"
    if [ "$hr_from_out" = none ]; then continue; fi
    if ! hr_swap "$hr_o"; then hr_io_error "$hr_o"; fi
  done
  if [ ! -e "$hr_a/step-launchers" ]; then
    if [ "$hr_mode" = forward ]; then
      hr_start_files j4
    else
      hr_touch "$hr_a/step-launchers"
      command sync
      hr_log launchers replaced=0 deferred=0 unsaved=0
    fi
  fi
  if [ ! -e "$hr_a/step-result" ]; then hr_j5; fi
  hr_touch "$hr_a/done"
  command sync
  # staging/<to>/ removed (never through a link at updates/staging)
  if [ "$hr_mode" = forward ] && [ ! -L "$hr_u/staging" ]; then command rm -rf "${hr_u:?}/staging/${hr_to:?}"; fi
  hr_final
}

# --- The body ----------------------------------------------------------------
hr_main() {
  set +o errexit +o nounset +o noglob +o noclobber +o allexport +o xtrace +o verbose +o pipefail +o keyword
  unset POSIXLY_CORRECT
  set +o posix
  shopt -u failglob nullglob dotglob nocaseglob nocasematch extglob
  unset CDPATH GLOBIGNORE
  IFS=$' \t\n'
  # Every descriptor above 2 closed (the old AppImage's mount is released).
  local hr_f hr_n hr_o
  for hr_f in /dev/fd/*; do
    hr_n=${hr_f##*/}
    case "$hr_n" in
      ''|*[!0123456789]*) continue ;;
    esac
    if [ "$hr_n" -gt 2 ]; then eval "exec $hr_n>&-" 2>/dev/null; fi
  done
  trap '' HUP

  hr_r=$hr_root
  hr_u=$hr_r/updates
  hr_a=$hr_u/applying
  hr_by=app
  if [ "$1" = resume ]; then hr_by=start-file; fi

  # The first action (record 5.5 "First action"): the start acknowledgement
  # (never written through a link: hr_touch).
  hr_touch "$hr_a/started"

  hr_cr=$'\r'
  hr_tab=$'\t'
  hr_lower=abcdefghijklmnopqrstuvwxyz
  hr_upper=ABCDEFGHIJKLMNOPQRSTUVWXYZ
  hr_fold "$HRA_APP_PRE"
  hr_fold_pre=$hr_fold_out
  hr_fold "$HRA_APP_SUF_win32"
  hr_fold_suf=$hr_fold_out
  hr_host_boot

  # The apply's own version (record 5.5 "The apply's own version"): journal.txt's
  # once the journal is open (none when it cannot be read), else handoff.txt's.
  hr_v=''
  hr_jstate=none
  if [ -e "$hr_a/journal.txt" ] || [ -L "$hr_a/journal.txt" ]; then
    if hr_read3 "$hr_a/journal.txt" j; then hr_jstate=usable; hr_v=$hr_jv; else hr_jstate=unusable; fi
  fi
  hr_s_hx=0
  if [ -e "$hr_a/handoff.txt" ] || [ -L "$hr_a/handoff.txt" ]; then hr_s_hx=1; fi
  if [ "$hr_jstate" = none ] && [ "$hr_s_hx" = 1 ]; then
    hr_read3 "$hr_a/handoff.txt" h
    hr_v=$hr_hv
  else
    hr_kv_read "$hr_a/handoff.txt"
    hr_handoff_values
  fi
  # The hand-off the start read, kept apart from the re-read after the lock (record
  # 5.5, the duty row "Every later apply script, for A3 and every step-(1)
  # removal"): whether handoff.txt stood (hr_s_hx), its version, pid, os and boot.
  hr_s_hv=$hr_hv
  hr_s_hpid=$hr_hpid
  hr_s_hos=$hr_hos
  hr_s_hboot=$hr_hboot
  hr_set_writer
  hr_log started "by=$hr_by"

  # A live holder: lock-busy. No lock can be taken: nothing more (not terminal).
  hr_lock
  case "$?" in
    1) hr_lock_busy ;;
    2) exit 0 ;;
  esac

  # Right after the lock, before any move or journal write, in the order of the
  # duty row. First a finished apply whose removal was cut short, whatever the
  # rest gives: the instance that takes the lock deletes every marker; no wait, the
  # removals `done` precedes, the final step (record 5.5 "The new app's start").
  if [ -e "$hr_a/done" ]; then
    hr_all_markers
    if [ "$hr_jstate" = usable ] && [ "$hr_jmode" = forward ] && [ -e "$hr_a/step-result" ] && [ ! -L "$hr_u/staging" ]; then
      command rm -rf "${hr_u:?}/staging/${hr_jto:?}"
    fi
    hr_final
  fi

  # Then its own apply.sh no longer in applying/ (a step-(1) removal's (iii) has
  # removed it): it moves nothing and ends at once.
  if [ ! -e "$hr_a/apply.sh" ] && [ ! -L "$hr_a/apply.sh" ]; then hr_end_now nothing-to-resume; fi

  # Then the re-read. A journal the start read decides, as today; one that
  # appeared since is read as the start reads one, the run goes on by it, and its
  # version sets the writer token (record 5.5 "The apply's own version").
  # With no journal, handoff.txt must still stand and name the hand-off the start
  # read, the same version, pid, os and boot (one that stands but cannot be read
  # gets the three spread reads first); the run then goes on by the re-read's
  # values, mode and to included. Gone: an end at once; one where none stood at
  # the start, or another hand-off: a yield. None at the start and none now: on
  # to J1, as today.
  if [ "$hr_jstate" = none ]; then
    if [ -e "$hr_a/journal.txt" ] || [ -L "$hr_a/journal.txt" ]; then
      if hr_read3 "$hr_a/journal.txt" j; then hr_jstate=usable; hr_v=$hr_jv; else hr_jstate=unusable; hr_v=''; fi
      hr_set_writer
    elif [ -e "$hr_a/handoff.txt" ] || [ -L "$hr_a/handoff.txt" ]; then
      if [ "$hr_s_hx" = 0 ]; then hr_end_now yielded; fi
      hr_read3 "$hr_a/handoff.txt" h
      if [ ! -e "$hr_a/handoff.txt" ] && [ ! -L "$hr_a/handoff.txt" ]; then hr_end_now nothing-to-resume; fi
      if [ "$hr_hv" != "$hr_s_hv" ] || [ "$hr_hpid" != "$hr_s_hpid" ] || [ "$hr_hos" != "$hr_s_hos" ] || [ "$hr_hboot" != "$hr_s_hboot" ]; then hr_end_now yielded; fi
      hr_v=$hr_hv
    elif [ "$hr_s_hx" = 1 ]; then
      hr_end_now nothing-to-resume
    fi
  fi

  # Going on: the instance that takes the lock deletes every marker, only after
  # the re-read (record 5.5 "Markers on the lock").
  hr_all_markers

  # J1's wait, before any move or start, whatever state the run finds.
  if hr_wait; then
    hr_log waited "s=$hr_s"
  else
    hr_log timeout "s=$hr_s"
    if [ -n "$hr_v" ]; then hr_result_line timeout; fi
    hr_unlock
    exit 0
  fi

  # A journal that appeared while this run waited is read now too: where two
  # instances both hold the lock (the residual of "Lock, bash"), the later one
  # goes on by the first one's journal and never writes its own over it.
  if [ "$hr_jstate" = none ] && { [ -e "$hr_a/journal.txt" ] || [ -L "$hr_a/journal.txt" ]; }; then
    if hr_read3 "$hr_a/journal.txt" j; then hr_jstate=usable; hr_v=$hr_jv; else hr_jstate=unusable; hr_v=''; fi
    hr_set_writer
  fi
  if [ "$hr_jstate" = unusable ]; then hr_aborted journal; fi
  if [ "$hr_jstate" = usable ]; then
    hr_mode=$hr_jmode
    hr_to=$hr_jto
    hr_fw=$hr_jfw
    hr_fd=$hr_jfd
    hr_fl=$hr_jfl
    hr_resume 0
  fi

  # J1 (record 5.5 B.5 "J1 acknowledged"), the first that applies.
  if [ -z "$hr_v" ]; then
    hr_log result code=nothing-to-resume
    hr_terminal
  fi
  if [ "$hr_hmode_ok" != 1 ]; then hr_aborted mode; fi
  hr_mode=$hr_hmode
  if [ "$hr_mode" = forward ]; then hr_to=$hr_v; else hr_to=$hr_hto; fi
  if [ -z "$hr_to" ]; then hr_aborted mode; fi
  if [ "$hr_mode" = fallback ] && hr_confirmed "$hr_v"; then hr_aborted confirmed; fi
  if hr_synced; then hr_aborted synced; fi
  hr_from_root win32
  hr_fw=$hr_from_out
  hr_from_root darwin
  hr_fd=$hr_from_out
  hr_from_root linux
  hr_fl=$hr_from_out
  if [ "$hr_mode" = forward ]; then
    for hr_o in win32 darwin linux; do
      hr_from_of "$hr_o"
      if [ "$hr_from_out" = none ]; then continue; fi
      hr_member_of "$hr_o"
      if ! hr_member_ok "$hr_member"; then
        hr_result_line incomplete
        hr_log result code=incomplete "os=$hr_o" "member=$hr_why"
        hr_terminal
      fi
    done
  fi

  # J2: journal.txt through journal.tmp, then `sync`, judged by existence as J5's
  # records are; a journal that cannot be written is T-io-error with nothing
  # moved, io-error step=journal (T7.3 Q4).
  # journal.tmp is deleted by name first and written only when nothing stands
  # there; renamed by hr_move; then read back through the reader before the first
  # move: its seven keys, each as written (a full drive makes the name and refuses
  # the data; T7.3 review m-1, m-2).
  hr_jok=0
  if hr_clear "$hr_a/journal.tmp"; then
    printf '%s\n' "journal 1" "version $hr_v" "mode $hr_mode" "to $hr_to" "from-win32 $hr_fw" "from-darwin $hr_fd" "from-linux $hr_fl" 2>/dev/null > "$hr_a/journal.tmp"
    if [ -f "$hr_a/journal.tmp" ] && [ ! -L "$hr_a/journal.tmp" ] && [ -s "$hr_a/journal.tmp" ] && hr_move "$hr_a/journal.tmp" "$hr_a/journal.txt"; then
      command sync
      if hr_kv_read "$hr_a/journal.txt" && hr_journal_values && [ "$hr_jv" = "$hr_v" ] && [ "$hr_jmode" = "$hr_mode" ] && [ "$hr_jto" = "$hr_to" ] && [ "$hr_jfw" = "$hr_fw" ] && [ "$hr_jfd" = "$hr_fd" ] && [ "$hr_jfl" = "$hr_fl" ]; then
        hr_jok=1
      fi
    fi
  fi
  if [ "$hr_jok" = 0 ]; then
    command rm -f "$hr_a/journal.tmp" 2>/dev/null
    hr_step=journal
    hr_io_error ''
  fi
  hr_log journal "mode=$hr_mode" "to=$hr_to"
  hr_resume 1
}

hr_main "$1"
