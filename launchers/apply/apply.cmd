@goto :whole
rem ============================================================================
rem  apply.cmd -- the Windows update script (docs/app-updates.md 5.5, table B.4).
rem
rem  Started by the app's hand-off as  cmd.exe /d /c .\apply.cmd PID  (detached, no
rem  console) or by a start file's rule 1 as  cmd.exe /d /c .\apply.cmd resume  (5.4,
rem  5.6). It finds the drive root from its own folder (updates\applying), waits
rem  until the old app has closed, swaps the apps by the journal (table B.5), writes
rem  its records and starts the root's app. Every step is judged by what is on the
rem  drive (if exist), never by an exit code, so a kill at any line leaves a state
rem  the next run resumes. Built-ins only: no console program, no PowerShell.
rem
rem  The first line jumps to the label at the end of the file, which jumps back to
rem  the real start: a copy cut short ends at the missing label before it runs a
rem  line (5.5 "A cut script does nothing").
rem
rem  No path or file name is expanded with percent signs inside the body of a for:
rem  cmd would then replace a percent sign and a letter of any active for variable,
rem  a calling label's loop included, in that text. A path stands only in a for
rem  set, and the body uses the for variable, whose value is never scanned again.
rem
rem  Tests: tests/integration/apply-script.cmd*.test.ts run this file against the
rem  goldens of tests/fixtures/updates/journal-states/.
rem ============================================================================
:begin
@echo off
rem 5.5 "cmd rules": the head. Every variable the script tests before it assigns it
rem is cleared, and RANDOM, DATE and TIME too, so cmd's own values come back; COPYCMD
rem and DIRCMD change copy's and dir's defaults.
setlocal enableextensions disabledelayedexpansion
set "COPYCMD="
set "DIRCMD="
set "RANDOM="
set "DATE="
set "TIME="
set "HRA_IN="
set "HRA_FINAL="
set "HRA_ART="
set "HRA_DOT="
set "HRA_DPAD="
set "HRA_CQ="
set "HRA_DT="
set "HRA_DF="
rem 5.5 "Name tables": the constants the script acts on (held equal to the release
rem tooling's data by a test row) and the three lines the draft check reads.
set "HRA_APP_PRE=HilbertRaum-"
set "HRA_APP_SUF_win32=-portable.exe"
set "HRA_APP_SUF_darwin=-mac-arm64.app.zip"
set "HRA_APP_SUF_linux=.AppImage"
set "HRA_START_win32=start-hilbertraum.cmd"
set "HRA_ROOT_win32=Start HilbertRaum.cmd"
set "HRA_START_darwin=start-hilbertraum.command"
set "HRA_ROOT_darwin=Start HilbertRaum.command"
set "HRA_START_linux=start-hilbertraum.sh"
set "HRA_ROOT_linux=start-hilbertraum.sh"
set "HRA_DOC=read-me-first.txt"
set "HRA_DOC_ROOT=READ ME FIRST.txt"
rem hilbertraum-name-table: read-me-first.txt=READ ME FIRST.txt
rem hilbertraum-name-table: start-hilbertraum.cmd=Start HilbertRaum.cmd
rem hilbertraum-name-table: start-hilbertraum.command=Start HilbertRaum.command

rem 5.5 "Arguments": exactly one argument, resume (a start file) or a PID of 1 to 10
rem digits (the app); the script's folder is ROOT\updates\applying (the two names
rem fold on Windows) and ROOT\config\drive.json is there; a link or junction at
rem updates or updates\applying is not that folder, a cloud-synced folder there is
rem (5.5 "Synced folders": judged by :judge, which J1 then ends). Anything else exits
rem 0 having written nothing.
if "%~1"=="" exit /b 0
if not "%~2"=="" exit /b 0
if "%~2"=="" if not "%2"=="" exit /b 0
set "HRA_BY="
if "%~1"=="resume" set "HRA_BY=start-file"
if not defined HRA_BY call :argpid %1
if not defined HRA_BY exit /b 0
for %%d in ("%~dp0.") do if /i not "%%~nxd"=="applying" exit /b 0
for %%d in ("%~dp0..") do if /i not "%%~nxd"=="updates" exit /b 0
if not exist "%~dp0..\..\config\drive.json" exit /b 0
rem The root is this folder's grandparent, as a full path with one trailing
rem backslash (also on a drive root such as E:\).
for %%d in ("%~dp0..\..\x") do set "HRA_R=%%~dpd"
set "HRA_U=%HRA_R%updates\"
set "HRA_A=%HRA_R%updates\applying\"
set "HRA_GL="
for %%d in ("%~dp0.") do for /f "tokens=1,2 delims=l" %%y in ("#%%~ad#") do if not "%%z"=="" set "HRA_GL=1"
for %%d in ("%~dp0..") do for /f "tokens=1,2 delims=l" %%y in ("#%%~ad#") do if not "%%z"=="" set "HRA_GL=1"
if defined HRA_GL call :gate
if defined HRA_GL exit /b 0

rem 5.5 "First action": the start acknowledgement, before the lock (never written
rem through a link: :touch).
call :touch started

rem The lengths of the name constants (the version part of a name lies between them).
set "HRA_S=%HRA_APP_PRE%"
call :len
set "HRA_LP=%HRA_L%"
set "HRA_S=%HRA_APP_SUF_win32%"
call :len
set "HRA_LSW=%HRA_L%"
set "HRA_S=%HRA_APP_SUF_darwin%"
call :len
set "HRA_LSD=%HRA_L%"
set "HRA_S=%HRA_APP_SUF_linux%"
call :len
set "HRA_LSL=%HRA_L%"

rem 5.3 "An open journal", 5.5 "Reading handoff.txt": the journal is open when its
rem name exists; a file that exists without a usable value is read three times over
rem 500 attempts of the delay before the apply concludes so. Both reads come before
rem the started line, whose writer token they decide (5.5 "The apply's own version").
set "HRA_JEX="
set "HRA_JOK="
if exist "%HRA_A%journal.txt" set "HRA_JEX=1"
if defined HRA_JEX call :jread
if defined HRA_JEX if not defined HRA_JOK call :spread journal.txt
if defined HRA_JEX if not defined HRA_JOK call :jread
if defined HRA_JEX if not defined HRA_JOK call :spread journal.txt
if defined HRA_JEX if not defined HRA_JOK call :jread
set "HRA_SHX="
if exist "%HRA_A%handoff.txt" set "HRA_SHX=1"
call :hread
if not defined HRA_JEX if not defined HRA_HV if exist "%HRA_A%handoff.txt" call :spread handoff.txt
if not defined HRA_JEX if not defined HRA_HV if exist "%HRA_A%handoff.txt" call :hread
if not defined HRA_JEX if not defined HRA_HV if exist "%HRA_A%handoff.txt" call :spread handoff.txt
if not defined HRA_JEX if not defined HRA_HV if exist "%HRA_A%handoff.txt" call :hread
rem The hand-off the start read, kept apart from the re-read after the lock (5.5, the
rem duty row "Every later apply script, for A3 and every step-(1) removal"): whether
rem handoff.txt stood, and its version, pid, os and boot as read.
set "HRA_SHV=%HRA_HV%"
set "HRA_SHP=%HRA_HP%"
set "HRA_SHO=%HRA_HO%"
set "HRA_SHT=%HRA_HT%"
set "HRA_V="
if defined HRA_JEX if defined HRA_JOK set "HRA_V=%HRA_JV%"
if not defined HRA_JEX set "HRA_V=%HRA_HV%"
call :writer
call :log started by=%HRA_BY%

rem 5.5 "Lock, cmd": a second instance finds the lock file held; the whole run is
rem inside the redirection of handle 9, which dies with the process.
2>nul (9>>"%~dp0apply.lock" (call )) || goto :busy
9>"%~dp0apply.lock" (call :main %*)
if not defined HRA_IN goto :busy
rem 5.5 "The new app's start": the final line, outside the lock block. A timeout
rem (not terminal) leaves before it. With no single root artifact the line removes
rem the folder and starts nothing.
if not defined HRA_FINAL exit /b 0
if not defined HRA_ART goto :finalnone
(goto) 2>nul & cd /d "%HRA_R%" & rmdir /s /q "%HRA_R%updates\applying" & set "HILBERTRAUM_DRIVE_ROOT=%HRA_R%" & set "HILBERTRAUM_MANIFESTS_DIR=%HRA_R%model-manifests" & start "" "%HRA_R%%HRA_ART%"
:finalnone
(goto) 2>nul & cd /d "%HRA_R%" & rmdir /s /q "%HRA_R%updates\applying"

rem 5.5 "Markers on the lock": a live holder was found. Delete the one marker this
rem start caused (:ownmark), log it and end, writing nothing else.
:busy
call :ownmark
call :log lock-busy marker=%HRA_MK%
exit /b 0

rem ============================================================================
rem  The run inside the lock (table B.5).
rem ============================================================================
:main
set "HRA_IN=1"
rem 5.5, the duty row "Every later apply script, for A3 and every step-(1) removal":
rem right after the lock, before any move or journal write, in this order. First a
rem done that stands, whatever the rest gives: the instance that takes the lock
rem deletes every marker, skips the wait and finishes the terminal removals.
if not exist "%HRA_A%done" goto :m_reread
call :marks
goto :m_done
rem Then the re-read (a cmd whose apply.cmd is gone needs no test of its own script:
rem it reads this file line by line and ends at its next line, writing nothing
rem more). A journal the start read decides, as today.
:m_reread
if defined HRA_JEX goto :m_go
rem A journal that appeared since the start is read as the start reads one, the run
rem goes on by it, and its version sets the writer token (5.5 "The apply's own
rem version").
if not exist "%HRA_A%journal.txt" goto :m_hreread
set "HRA_JEX=1"
call :jread
if not defined HRA_JOK call :spread journal.txt
if not defined HRA_JOK call :jread
if not defined HRA_JOK call :spread journal.txt
if not defined HRA_JOK call :jread
set "HRA_V="
if defined HRA_JOK set "HRA_V=%HRA_JV%"
call :writer
goto :m_go
rem No journal: handoff.txt must still stand and name the hand-off the start read,
rem the same version, pid, os and boot; the run then goes on by the re-read's
rem values, mode and to included. One that stands but cannot be read gets the three
rem spread reads first. Gone: an end at once; one where none stood at the start, or
rem another hand-off: a yield. None at the start and none now: on to J1, as today.
:m_hreread
if not defined HRA_SHX if not exist "%HRA_A%handoff.txt" goto :m_go
if not defined HRA_SHX goto :m_yield
if not exist "%HRA_A%handoff.txt" goto :m_gone
call :hread
if not defined HRA_HV if exist "%HRA_A%handoff.txt" call :spread handoff.txt
if not defined HRA_HV if exist "%HRA_A%handoff.txt" call :hread
if not defined HRA_HV if exist "%HRA_A%handoff.txt" call :spread handoff.txt
if not defined HRA_HV if exist "%HRA_A%handoff.txt" call :hread
if not exist "%HRA_A%handoff.txt" goto :m_gone
if not "%HRA_HV%"=="%HRA_SHV%" goto :m_yield
if not "%HRA_HP%"=="%HRA_SHP%" goto :m_yield
if not "%HRA_HO%"=="%HRA_SHO%" goto :m_yield
if not "%HRA_HT%"=="%HRA_SHT%" goto :m_yield
set "HRA_V=%HRA_HV%"
rem Going on: the instance that takes the lock deletes every launch and finish
rem marker, only after the re-read.
:m_go
call :marks
rem Below B.5: every run that holds the lock waits before its first move or start.
call :wait
if not defined HRA_FREE goto :m_timeout
call :log waited attempts=%HRA_N%
if defined HRA_JEX goto :m_journal

rem J1 acknowledged: the first of these that applies ends the run.
if not defined HRA_V goto :m_nothing
set "HRA_MODE=%HRA_HM%"
if not defined HRA_MODE set "HRA_MODE=forward"
if "%HRA_MODE%"=="bad" goto :m_mode
set "HRA_TO=%HRA_V%"
if not "%HRA_MODE%"=="forward" set "HRA_TO=%HRA_HTO%"
if not defined HRA_TO goto :m_mode
if "%HRA_MODE%"=="fallback" if exist "%HRA_U%confirmed\%HRA_V%_*" goto :m_confirmed
call :synced
if defined HRA_SY goto :m_synced
call :scanfrom
set "HRA_RF="
if "%HRA_MODE%"=="forward" call :checkstaged
if defined HRA_RF goto :m_refused
rem J1 then J2: journal.txt written and read back through the reader before any
rem move, with the reader's three reads over 500 attempts (5.3 "An open journal");
rem it must give the seven keys as written, else T-io-error step=journal.
call :writejournal
if not defined HRA_JW goto :m_jnotwritten
call :jread
if not defined HRA_JOK call :spread journal.txt
if not defined HRA_JOK call :jread
if not defined HRA_JOK call :spread journal.txt
if not defined HRA_JOK call :jread
if not defined HRA_JOK goto :m_jnotwritten
if not "%HRA_JV%"=="%HRA_V%" goto :m_jnotwritten
if not "%HRA_JM%"=="%HRA_MODE%" goto :m_jnotwritten
if not "%HRA_JTO%"=="%HRA_TO%" goto :m_jnotwritten
if not "%HRA_JFW%"=="%HRA_FW%" goto :m_jnotwritten
if not "%HRA_JFD%"=="%HRA_FD%" goto :m_jnotwritten
if not "%HRA_JFL%"=="%HRA_FL%" goto :m_jnotwritten
call :log journal mode=%HRA_MODE% to=%HRA_TO%

rem J2 journal open: unconfirmed.txt (forward), then the start files of a drive
rem that has none of the three at its root.
set "HRA_ERR="
if "%HRA_MODE%"=="forward" call :unconf
if defined HRA_ERR goto :m_ioerror
if "%HRA_MODE%"=="forward" if not exist "%HRA_R%%HRA_ROOT_win32%" if not exist "%HRA_R%%HRA_ROOT_darwin%" if not exist "%HRA_R%%HRA_ROOT_linux%" call :startfiles j2
goto :m_swap

rem A resume with journal.txt present: its values decide, never handoff.txt's. A
rem forward resume writes unconfirmed.txt again (unless a confirmed marker of to
rem exists) when it is missing or its first line is not a valid <version> <token>
rem line whose version is to byte for byte.
:m_journal
if not defined HRA_JOK goto :m_jbad
set "HRA_MODE=%HRA_JM%"
set "HRA_TO=%HRA_JTO%"
set "HRA_FW=%HRA_JFW%"
set "HRA_FD=%HRA_JFD%"
set "HRA_FL=%HRA_JFL%"
set "HRA_ERR="
set "HRA_X=%HRA_TO%"
set "HRA_UN="
if "%HRA_MODE%"=="forward" call :unconfread
if "%HRA_MODE%"=="forward" if not defined HRA_UV call :unconf
if defined HRA_ERR goto :m_ioerror
rem J2's start files on a resume (B.5 "J2 journal open": the resume's condition, as on
rem the way from J1): forward, no step-launchers yet, none of the three start files at
rem the root. A kill inside that install leaves some there, so the resume goes on to J3.
if "%HRA_MODE%"=="forward" if not exist "%HRA_A%step-launchers" if not exist "%HRA_R%%HRA_ROOT_win32%" if not exist "%HRA_R%%HRA_ROOT_darwin%" if not exist "%HRA_R%%HRA_ROOT_linux%" call :startfiles j2

rem J3 swapping: the move order for every system the journal names, each move done
rem or skipped by version; only then do the step files say which state follows.
:m_swap
call :swap
if defined HRA_ERR goto :m_ioerror
if exist "%HRA_A%step-result" goto :m_j6
if exist "%HRA_A%step-launchers" goto :m_j5
if "%HRA_MODE%"=="forward" goto :m_j4
rem J4, back and fallback: the start files stay as they are.
call :touch step-launchers
call :log launchers replaced=0 deferred=0 unsaved=0
goto :m_j5
rem J4 and J4 saved, forward: the start files.
:m_j4
call :startfiles j4

rem J5 start files done: the records (forward), the result line, then step-result.
:m_j5
if "%HRA_MODE%"=="forward" call :records
if "%HRA_MODE%"=="forward" call :lr applied
if "%HRA_MODE%"=="back" call :lr went-back
if "%HRA_MODE%"=="fallback" call :lr fallback
if defined HRA_LRF call :log not-recorded what=result-line reason=not-written
if "%HRA_MODE%"=="forward" call :log result code=applied
if "%HRA_MODE%"=="back" call :log result code=went-back
if "%HRA_MODE%"=="fallback" call :log result code=fallback
if not "%HRA_MODE%"=="forward" call :backclean
call :touch step-result

rem J6 recorded: done, then (forward) the staging folder of the version, then the start.
:m_j6
call :touch done
if "%HRA_MODE%"=="forward" if defined HRA_TO (set "HRA_RP=%HRA_U%staging\%HRA_TO%" & call :rmfolder)
goto :m_start

rem An instance that found done: the staging folder only when step-result shows a
rem forward T-done; the folder itself goes with the final line.
:m_done
if exist "%HRA_A%step-result" if defined HRA_JOK if "%HRA_JM%"=="forward" if defined HRA_JTO (set "HRA_RP=%HRA_U%staging\%HRA_JTO%" & call :rmfolder)
goto :m_start

rem timeout (not terminal): the state stays as found; nothing starts.
:m_timeout
call :log timeout attempts=%HRA_N%
if defined HRA_V call :lr timeout
exit /b 0

rem 5.5, the duty row: handoff.txt gone with no journal ends at once; another
rem hand-off, or one where none stood at the start, yields. Neither is terminal or
rem waits: no move, no done, no start, no last-result.txt line; only the one marker
rem this start caused goes (:ownmark); one line with the writer token the run started
rem with; the lock given back as at a timeout (HRA_FINAL stays unset).
:m_gone
call :ownmark
call :log result code=nothing-to-resume
exit /b 0
:m_yield
call :ownmark
call :log result code=yielded
exit /b 0

rem T-nothing (5.5 "Nothing to resume").
:m_nothing
call :log result code=nothing-to-resume
goto :m_term

rem T-aborted: a direction the apply cannot read, a confirmed fallback, a drive in a
rem cloud-synced folder, a journal that exists and is not usable.
:m_mode
call :log aborted reason=mode
call :log result code=aborted
goto :m_term
:m_confirmed
call :log aborted reason=confirmed
call :log result code=aborted
goto :m_term
rem T-aborted, reason=synced (5.5 "Synced folders"): nothing moved, the staged update
rem kept, synced-folder appended to last-result.txt.
:m_synced
call :log aborted reason=synced
call :lr synced-folder
call :log result code=synced-folder
goto :m_term
:m_jbad
call :log aborted reason=journal
call :log result code=aborted
goto :m_term

rem T-refused (5.5 "A staged member's size").
:m_refused
call :lr incomplete
call :log result code=incomplete os=%HRA_RF% member=%HRA_RM%
goto :m_term

rem B.5 J1: a journal that cannot be written or read back is T-io-error with nothing
rem moved.
:m_jnotwritten
set "HRA_ESTEP=journal"
set "HRA_EOS="
rem T-io-error: the step, the rollback, unconfirmed.txt when it names to, the line.
:m_ioerror
if defined HRA_EOS (call :log io-error step=%HRA_ESTEP% os=%HRA_EOS%) else call :log io-error step=%HRA_ESTEP%
call :rollback
set "HRA_X=%HRA_TO%"
call :unconfrm
call :lr io-error
call :log result code=io-error
goto :m_term

rem Every terminal state creates done before its start and removal (CE-1).
:m_term
call :touch done
:m_start
call :pickart
call :log start os=win32 version=%HRA_ARTV%
set "HRA_FINAL=1"
exit /b 0

rem ============================================================================
rem  5.5 "Markers on the lock" and the writer token.
rem ============================================================================
rem The instance that takes the lock and goes on deletes every launch and finish
rem marker (progress, W-7); a folder at such a name stays.
:marks
for %%q in ("%HRA_A%") do for %%m in (launch-1 launch-2 launch-3 finish-1 finish-2 finish-3) do if exist "%%~q%%m" if not exist "%%~q%%m\*" >nul 2>nul del /f /q "%%~q%%m"
exit /b 0

rem The one marker this start caused, deleted by an instance that finds a live holder,
rem yields or ends at once: resume, the highest launch marker; a PID, the highest
rem finish marker; none when no such marker exists. HRA_MK names it.
:ownmark
set "HRA_MK=none"
if "%HRA_BY%"=="start-file" (
  if exist "%HRA_A%launch-1" set "HRA_MK=launch-1"
  if exist "%HRA_A%launch-2" set "HRA_MK=launch-2"
  if exist "%HRA_A%launch-3" set "HRA_MK=launch-3"
) else (
  if exist "%HRA_A%finish-1" set "HRA_MK=finish-1"
  if exist "%HRA_A%finish-2" set "HRA_MK=finish-2"
  if exist "%HRA_A%finish-3" set "HRA_MK=finish-3"
)
if not "%HRA_MK%"=="none" if not exist "%HRA_A%%HRA_MK%\*" >nul 2>nul del /f /q "%HRA_A%%HRA_MK%"
exit /b 0

rem CF-43: the writer token of HRA_V, apply-VERSION when that fits 32 bytes, else apply.
:writer
set "HRA_W=apply"
set "HRA_X=-%HRA_V%"
if defined HRA_V if "%HRA_X:~27%"=="" set "HRA_W=apply-%HRA_V%"
exit /b 0

rem ============================================================================
rem  Reading handoff.txt and journal.txt (5.3, 5.5 "Reading handoff.txt"): each file
rem  read whole; the first line of a known key decides; a value is tested as a for
rem  variable (the two-token form, after it is seen non-empty) before it is assigned.
rem ============================================================================
:hread
set "HRA_HV="
set "HRA_HB="
set "HRA_HM="
set "HRA_HTO="
set "HRA_HP="
set "HRA_HO="
set "HRA_HT="
set "HRA_K1="
set "HRA_K2="
set "HRA_K3="
set "HRA_K4="
set "HRA_K5="
set "HRA_K6="
set "HRA_K7="
2>nul (for /f "usebackq tokens=1,2,3 eol= " %%a in ("%HRA_A%handoff.txt") do (
  if "%%a"=="version" if not defined HRA_K1 (
    set "HRA_K1=1"
    if "%%c"=="" if not "%%b"=="" for /f "tokens=1,2 delims=0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.+-" %%x in ("%%b?") do if "%%x"=="?" if "%%y"=="" set "HRA_HV=%%b"
  )
  if "%%a"=="budget" if not defined HRA_K2 (
    set "HRA_K2=1"
    if "%%c"=="" if not "%%b"=="" for /f "tokens=1,2 delims=0123456789" %%x in ("%%b?") do if "%%x"=="?" if "%%y"=="" set "HRA_HB=%%b"
  )
  if "%%a"=="mode" if not defined HRA_K3 (
    set "HRA_K3=1"
    set "HRA_HM=bad"
    if "%%c"=="" if "%%b"=="forward" set "HRA_HM=forward"
    if "%%c"=="" if "%%b"=="back" set "HRA_HM=back"
    if "%%c"=="" if "%%b"=="fallback" set "HRA_HM=fallback"
  )
  if "%%a"=="to" if not defined HRA_K4 (
    set "HRA_K4=1"
    if "%%c"=="" if not "%%b"=="" for /f "tokens=1,2 delims=0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.+-" %%x in ("%%b?") do if "%%x"=="?" if "%%y"=="" set "HRA_HTO=%%b"
  )
  if "%%a"=="pid" if not defined HRA_K5 (
    set "HRA_K5=1"
    if "%%c"=="" if not "%%b"=="" for /f "tokens=1,2 delims=0123456789" %%x in ("%%b?") do if "%%x"=="?" if "%%y"=="" set "HRA_HP=%%b"
  )
  if "%%a"=="os" if not defined HRA_K6 (
    set "HRA_K6=1"
    if "%%c"=="" if not "%%b"=="" for /f "tokens=1,2 delims=abcdefghijklmnopqrstuvwxyz0123456789" %%x in ("%%b?") do if "%%x"=="?" if "%%y"=="" set "HRA_HO=%%b"
  )
  if "%%a"=="boot" if not defined HRA_K7 (
    set "HRA_K7=1"
    if "%%c"=="" if not "%%b"=="" for /f "tokens=1,2 delims=0123456789" %%x in ("%%b?") do if "%%x"=="?" if "%%y"=="" set "HRA_HT=%%b"
  )
))
set "HRA_T=%HRA_HV%"
call :usable
set "HRA_HV=%HRA_T%"
set "HRA_T=%HRA_HTO%"
call :usable
set "HRA_HTO=%HRA_T%"
rem pid: 1 to 10 digits read as a decimal number (leading zeros dropped, never
rem octal), 0 reading as absent; os: 1 to 16 characters; boot: 1 to 12 digits,
rem leading zeros dropped. An unusable one reads as absent. Only the duty row's
rem re-read compares them with the start's.
set "HRA_X=-%HRA_HP%"
if not "%HRA_X:~11%"=="" set "HRA_HP="
set "HRA_T=%HRA_HP%"
call :lead0
set "HRA_HP=%HRA_T%"
if "%HRA_HP%"=="0" set "HRA_HP="
set "HRA_X=-%HRA_HO%"
if not "%HRA_X:~17%"=="" set "HRA_HO="
set "HRA_X=-%HRA_HT%"
if not "%HRA_X:~13%"=="" set "HRA_HT="
set "HRA_T=%HRA_HT%"
call :lead0
set "HRA_HT=%HRA_T%"
rem budget: 1 to 5 digits, no leading zero, at most 86400; else 30. set /a and the
rem numeric if see only a value so tested.
set "HRA_X=-%HRA_HB%"
if "%HRA_X%"=="-" set "HRA_X=-30"
if not "%HRA_X:~6%"=="" set "HRA_X=-30"
if "%HRA_X:~1,1%"=="0" set "HRA_X=-30"
set "HRA_B=%HRA_X:~1%"
if %HRA_B% GTR 86400 set "HRA_B=30"
exit /b 0

:jread
set "HRA_JOK="
set "HRA_J0="
set "HRA_JV="
set "HRA_JM="
set "HRA_JTO="
set "HRA_JFW="
set "HRA_JFD="
set "HRA_JFL="
set "HRA_K0="
set "HRA_K1="
set "HRA_K2="
set "HRA_K3="
set "HRA_K4="
set "HRA_K5="
set "HRA_K6="
2>nul (for /f "usebackq tokens=1,2,3 eol= " %%a in ("%HRA_A%journal.txt") do (
  if "%%a"=="journal" if not defined HRA_K0 (
    set "HRA_K0=1"
    if "%%c"=="" if "%%b"=="1" set "HRA_J0=1"
  )
  if "%%a"=="version" if not defined HRA_K1 (
    set "HRA_K1=1"
    if "%%c"=="" if not "%%b"=="" for /f "tokens=1,2 delims=0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.+-" %%x in ("%%b?") do if "%%x"=="?" if "%%y"=="" set "HRA_JV=%%b"
  )
  if "%%a"=="mode" if not defined HRA_K2 (
    set "HRA_K2=1"
    if "%%c"=="" if "%%b"=="forward" set "HRA_JM=forward"
    if "%%c"=="" if "%%b"=="back" set "HRA_JM=back"
    if "%%c"=="" if "%%b"=="fallback" set "HRA_JM=fallback"
  )
  if "%%a"=="to" if not defined HRA_K3 (
    set "HRA_K3=1"
    if "%%c"=="" if not "%%b"=="" for /f "tokens=1,2 delims=0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.+-" %%x in ("%%b?") do if "%%x"=="?" if "%%y"=="" set "HRA_JTO=%%b"
  )
  if "%%a"=="from-win32" if not defined HRA_K4 (
    set "HRA_K4=1"
    if "%%c"=="" if not "%%b"=="" for /f "tokens=1,2 delims=0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.+-" %%x in ("%%b?") do if "%%x"=="?" if "%%y"=="" set "HRA_JFW=%%b"
  )
  if "%%a"=="from-darwin" if not defined HRA_K5 (
    set "HRA_K5=1"
    if "%%c"=="" if not "%%b"=="" for /f "tokens=1,2 delims=0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.+-" %%x in ("%%b?") do if "%%x"=="?" if "%%y"=="" set "HRA_JFD=%%b"
  )
  if "%%a"=="from-linux" if not defined HRA_K6 (
    set "HRA_K6=1"
    if "%%c"=="" if not "%%b"=="" for /f "tokens=1,2 delims=0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.+-" %%x in ("%%b?") do if "%%x"=="?" if "%%y"=="" set "HRA_JFL=%%b"
  )
))
if not defined HRA_J0 exit /b 0
if not defined HRA_JM exit /b 0
set "HRA_T=%HRA_JV%"
call :usable
set "HRA_JV=%HRA_T%"
if not defined HRA_JV exit /b 0
set "HRA_T=%HRA_JTO%"
call :usable
set "HRA_JTO=%HRA_T%"
if not defined HRA_JTO exit /b 0
set "HRA_T=%HRA_JFW%"
call :usfrom
set "HRA_JFW=%HRA_T%"
if not defined HRA_JFW exit /b 0
set "HRA_T=%HRA_JFD%"
call :usfrom
set "HRA_JFD=%HRA_T%"
if not defined HRA_JFD exit /b 0
set "HRA_T=%HRA_JFL%"
call :usfrom
set "HRA_JFL=%HRA_T%"
if not defined HRA_JFL exit /b 0
set "HRA_JOK=1"
exit /b 0

rem A from value: none, unknown or a usable version.
:usfrom
if "%HRA_T%"=="none" exit /b 0
if "%HRA_T%"=="unknown" exit /b 0
goto :usable

rem A usable version (5.3): HRA_T passed the character test (or is empty); 1 to 64
rem characters, a digit first, no two dots together, no dot last. Else HRA_T is cleared.
:usable
if not defined HRA_T exit /b 0
set "HRA_X=-%HRA_T%"
if not "%HRA_X:~65%"=="" set "HRA_T="
if not defined HRA_T exit /b 0
set "HRA_X=%HRA_T:~0,1%"
set "HRA_D="
for %%d in (0 1 2 3 4 5 6 7 8 9) do if "%HRA_X%"=="%%d" set "HRA_D=1"
if not defined HRA_D set "HRA_T="
if not defined HRA_T exit /b 0
if not "%HRA_T:..=%"=="%HRA_T%" set "HRA_T="
if not defined HRA_T exit /b 0
if "%HRA_T:~-1%"=="." set "HRA_T="
exit /b 0

rem Digits in HRA_T (or nothing) with their leading zeros dropped; all zeros leave 0.
:lead0
if not defined HRA_T exit /b 0
if "%HRA_T%"=="0" exit /b 0
if not "%HRA_T:~0,1%"=="0" exit /b 0
set "HRA_T=%HRA_T:~1%"
goto :lead0

rem The spread between two reads of a file that exists: 250 attempts of the delay,
rem ended early when the file is gone.
:spread
set "HRA_GONE="
for %%q in ("%HRA_A%%~1") do for /l %%b in (1,1,250) do if not defined HRA_GONE (
  if not exist "%%~q" set "HRA_GONE=1"
  if not defined HRA_GONE for /l %%i in (1,1,27000) do rem
)
exit /b 0

rem ============================================================================
rem  J1's wait (5.5 "Wait, Windows", "The delay and its budgets (cmd)"): the
rem  write-open probe on every root artifact of win32, budget x 250 attempts. An
rem  artifact whose attributes hold r (read-only) is skipped: its write-open always
rem  fails; a holder of it is waited for by the first out-move's bounded retry.
rem ============================================================================
:wait
set "HRA_N=0"
set "HRA_FREE="
for /f "delims=" %%g in ("%HRA_R%%HRA_APP_PRE%*%HRA_APP_SUF_win32%") do for /l %%a in (1,1,%HRA_B%) do if not defined HRA_FREE for /l %%b in (1,1,250) do if not defined HRA_FREE (
  set "HRA_HELD="
  for %%f in ("%%~g") do if exist "%%~ff" for /f "tokens=1,2 delims=r" %%r in ("#%%~af#") do if "%%s"=="" (
    2>nul (>>"%%~ff" (call )) || set "HRA_HELD=1"
  )
  if defined HRA_HELD (
    set /a HRA_N+=1
    for /l %%i in (1,1,27000) do rem
  ) else set "HRA_FREE=1"
)
exit /b 0

rem ============================================================================
rem  J1's checks and the journal (5.3 "journal.txt"; 5.5 "A staged member's size").
rem ============================================================================
rem from-OS: the version of the system's one root artifact; none; unknown for two or
rem more, a root *.app, or a version part that is not usable.
:scanfrom
call :ctx win32
call :fromsys
set "HRA_FW=%HRA_F%"
call :ctx darwin
call :fromsys
set "HRA_FD=%HRA_F%"
call :ctx linux
call :fromsys
set "HRA_FL=%HRA_F%"
exit /b 0

:fromsys
set "HRA_C=0"
set "HRA_F=none"
for %%f in ("%HRA_R%%HRA_APP_PRE%*%HRA_SUF%") do (
  set "HRA_NM=%%~nxf"
  call :art
  if defined HRA_IS call :from1
)
if "%HRA_OS%"=="darwin" for /d %%f in ("%HRA_R%*.app") do (
  set "HRA_NM=%%~nxf"
  call :isapp
  if defined HRA_IS call :from2
)
if not "%HRA_C%"=="0" if not "%HRA_C%"=="1" set "HRA_F=unknown"
exit /b 0
:from1
set /a HRA_C+=1
set "HRA_F=%HRA_AVL%"
exit /b 0
:from2
set /a HRA_C+=1
set "HRA_F=unknown"
exit /b 0

rem Forward: every carried system's app member of to is listed, there, of its size.
rem The first failing system in the move order names the refusal.
:checkstaged
if not "%HRA_FW%"=="none" if not defined HRA_RF call :chk1 win32
if not "%HRA_FD%"=="none" if not defined HRA_RF call :chk1 darwin
if not "%HRA_FL%"=="none" if not defined HRA_RF call :chk1 linux
exit /b 0
:chk1
call :ctx %1
set "HRA_M=%HRA_APP_PRE%%HRA_TO%%HRA_SUF%"
call :member
if defined HRA_MOK exit /b 0
set "HRA_RF=%~1"
set "HRA_RM=%HRA_MWHY%"
exit /b 0

rem The staged member HRA_M of to: listed in staged.txt, a file in files\, its size
rem equal to the listed size as text. HRA_MOK, else HRA_MWHY is missing or size.
:member
set "HRA_MOK="
set "HRA_MWHY=missing"
call :staged
if not defined HRA_SL exit /b 0
set "HRA_P=%HRA_U%staging\%HRA_TO%\files\%HRA_M%"
set "HRA_FS="
if exist "%HRA_P%" if not exist "%HRA_P%\*" for %%f in ("%HRA_P%") do set "HRA_FS=%%~zf"
if not defined HRA_FS exit /b 0
set "HRA_MWHY=size"
if "%HRA_FS%"=="%HRA_SS%" set "HRA_MOK=1"
exit /b 0

rem staged.txt's line of member HRA_M: HRA_SL when listed, HRA_SS its size when that
rem is decimal digits.
:staged
set "HRA_SL="
set "HRA_SS="
2>nul (for /f "usebackq tokens=1,2,3 eol= " %%a in ("%HRA_U%staging\%HRA_TO%\staged.txt") do if "%%b"=="%HRA_M%" if not defined HRA_SL (
  set "HRA_SL=1"
  if "%%c"=="" if not "%%a"=="" for /f "tokens=1,2 delims=0123456789" %%x in ("%%a?") do if "%%x"=="?" if "%%y"=="" set "HRA_SS=%%a"
))
exit /b 0

rem J2: journal.txt through journal.tmp (deleted by name first; CR LF), renamed with
rem the move retry, judged by existence.
:writejournal
set "HRA_JW="
set "HRA_DP=%HRA_A%journal.tmp"
call :clear
if not defined HRA_DOK exit /b 0
2>nul (>"%HRA_A%journal.tmp" (
echo journal 1
echo version %HRA_V%
echo mode %HRA_MODE%
echo to %HRA_TO%
echo from-win32 %HRA_FW%
echo from-darwin %HRA_FD%
echo from-linux %HRA_FL%
))
if not exist "%HRA_A%journal.tmp" exit /b 0
set "HRA_MS=%HRA_A%journal.tmp"
set "HRA_MT=%HRA_A%journal.txt"
set "HRA_MO=2"
set "HRA_MD="
call :mvr
if defined HRA_OK set "HRA_JW=1"
if not defined HRA_JW if exist "%HRA_A%journal.tmp" if not exist "%HRA_A%journal.tmp\*" >nul 2>nul del /f /q "%HRA_A%journal.tmp"
exit /b 0

rem J2 (and a forward resume): unconfirmed.txt through unconfirmed.tmp (deleted by
rem name first), unless a confirmed marker of to exists; renamed with the move retry;
rem read back with three reads over 500 attempts, as journal.txt is.
:unconf
if exist "%HRA_U%confirmed\%HRA_TO%_*" exit /b 0
set "HRA_UOK="
set "HRA_DP=%HRA_U%unconfirmed.tmp"
call :clear
if not defined HRA_DOK goto :unconf2
set "HRA_TOK=%RANDOM%%RANDOM%%RANDOM%"
2>nul (>"%HRA_U%unconfirmed.tmp" echo %HRA_TO% %HRA_TOK%)
if not exist "%HRA_U%unconfirmed.tmp" goto :unconf2
set "HRA_MS=%HRA_U%unconfirmed.tmp"
set "HRA_MT=%HRA_U%unconfirmed.txt"
set "HRA_MO=2"
set "HRA_MD="
call :mvr
if not defined HRA_OK goto :unconf2
call :unconfback
if not defined HRA_UOK call :spread ..\unconfirmed.txt
if not defined HRA_UOK call :unconfback
if not defined HRA_UOK call :spread ..\unconfirmed.txt
if not defined HRA_UOK call :unconfback
:unconf2
if exist "%HRA_U%unconfirmed.tmp" if not exist "%HRA_U%unconfirmed.tmp\*" >nul 2>nul del /f /q "%HRA_U%unconfirmed.tmp"
if defined HRA_UOK exit /b 0
set "HRA_ERR=1"
set "HRA_ESTEP=unconfirmed"
set "HRA_EOS="
exit /b 0
rem One read of unconfirmed.txt: HRA_UOK when its first line is to and the token drawn.
:unconfback
set "HRA_UN="
2>nul (for /f "usebackq tokens=1,2,3 eol= " %%a in ("%HRA_U%unconfirmed.txt") do if not defined HRA_UN (
  set "HRA_UN=1"
  if "%%a"=="%HRA_TO%" if "%%b"=="%HRA_TOK%" if "%%c"=="" set "HRA_UOK=1"
))
exit /b 0

rem HRA_UN is 1 when the first field of unconfirmed.txt's first line is HRA_X; HRA_UV
rem when that line is also a valid <version> <token> line (a second field there).
:unconfread
set "HRA_UN="
set "HRA_UV="
2>nul (for /f "usebackq tokens=1,2 eol= " %%a in ("%HRA_U%unconfirmed.txt") do if not defined HRA_UN (
  set "HRA_UN=-"
  if "%%a"=="%HRA_X%" set "HRA_UN=1"
  if "%%a"=="%HRA_X%" if not "%%b"=="" set "HRA_UV=1"
))
exit /b 0

rem unconfirmed.txt is removed when its first field names HRA_X.
:unconfrm
call :unconfread
if "%HRA_UN%"=="1" if not exist "%HRA_U%unconfirmed.txt\*" >nul 2>nul del /f /q "%HRA_U%unconfirmed.txt"
exit /b 0

rem ============================================================================
rem  J3 swapping (5.5 "Systems an apply moves", "Move order, per system").
rem ============================================================================
:swap
set "HRA_ERR="
set "HRA_MV1="
call :ctx win32
set "HRA_FROM=%HRA_FW%"
call :swapsys
if defined HRA_ERR exit /b 0
call :ctx darwin
set "HRA_FROM=%HRA_FD%"
call :swapsys
if defined HRA_ERR exit /b 0
call :ctx linux
set "HRA_FROM=%HRA_FL%"
call :swapsys
exit /b 0

rem One system: (a) forward, while the root holds an artifact not at to, prune
rem previous\; (b) out every root artifact not at to; (c) in to when the root lacks it.
rem previous\ as a link or junction is a folder that cannot be made (io-error step=out).
:swapsys
if "%HRA_FROM%"=="none" exit /b 0
call :rootscan
call :prevlink
if defined HRA_RNT if defined HRA_PL goto :outfail
if "%HRA_MODE%"=="forward" if defined HRA_RNT call :prune
if defined HRA_ERR exit /b 0
call :outall
if defined HRA_ERR exit /b 0
call :rootto
if defined HRA_HAS exit /b 0
call :movein
exit /b 0

rem HRA_PL when updates\previous is a link or junction (a reparse point that dir
rem does not call a cloud folder: a cloud folder is a plain folder here).
:prevlink
set "HRA_PL="
set "HRA_CK=plain"
for %%w in ("%HRA_U%previous") do for /f "tokens=1,2 delims=l" %%t in ("#%%~aw#") do if not "%%u"=="" set "HRA_CK=l"
if not "%HRA_CK%"=="l" exit /b 0
set "HRA_CP=%HRA_U%"
set "HRA_CN=previous"
set "HRA_CF="
call :judge
if "%HRA_CK%"=="link" set "HRA_PL=1"
exit /b 0

rem The root's artifacts of the system: HRA_RANY when it holds any, HRA_RNT when it
rem holds one whose version is not to (a *.app always).
:rootscan
set "HRA_RNT="
set "HRA_RANY="
for %%f in ("%HRA_R%%HRA_APP_PRE%*%HRA_SUF%") do (
  set "HRA_NM=%%~nxf"
  call :art
  if defined HRA_IS call :rootscan1
)
if "%HRA_OS%"=="darwin" for /d %%f in ("%HRA_R%*.app") do (
  set "HRA_NM=%%~nxf"
  call :isapp
  if defined HRA_IS set "HRA_RANY=1"
  if defined HRA_IS set "HRA_RNT=1"
)
exit /b 0
:rootscan1
set "HRA_RANY=1"
if not "%HRA_AV%"=="%HRA_TO%" set "HRA_RNT=1"
exit /b 0

rem HRA_HAS: the name of the root artifact of the system that carries to.
:rootto
set "HRA_HAS="
for %%f in ("%HRA_R%%HRA_APP_PRE%*%HRA_SUF%") do (
  set "HRA_NM=%%~nxf"
  call :art
  if defined HRA_IS call :rootto1
)
exit /b 0
:rootto1
if "%HRA_AV%"=="%HRA_TO%" set "HRA_HAS=%HRA_NM%"
exit /b 0

rem (a) Delete every artifact of the system from previous\, judged by existence; a
rem link there is removed as the link itself (del of a file link; rmdir without /s
rem of a folder link).
:prune
for %%f in ("%HRA_U%previous\%HRA_APP_PRE%*%HRA_SUF%") do (
  set "HRA_NM=%%~nxf"
  call :art
  if defined HRA_IS >nul 2>nul del /f /q "%%~ff"
)
if "%HRA_OS%"=="darwin" for /d %%f in ("%HRA_U%previous\*.app") do (
  set "HRA_NM=%%~nxf"
  call :isapp
  if defined HRA_IS call :prune1
)
set "HRA_PANY="
for %%f in ("%HRA_U%previous\%HRA_APP_PRE%*%HRA_SUF%") do (
  set "HRA_NM=%%~nxf"
  call :art
  if defined HRA_IS set "HRA_PANY=1"
)
if "%HRA_OS%"=="darwin" for /d %%f in ("%HRA_U%previous\*.app") do (
  set "HRA_NM=%%~nxf"
  call :isapp
  if defined HRA_IS set "HRA_PANY=1"
)
if not defined HRA_PANY exit /b 0
set "HRA_ERR=1"
set "HRA_ESTEP=prune"
set "HRA_EOS=%HRA_OS%"
exit /b 0
rem A *.app of previous\ (HRA_NM): a link removed as the link (rmdir without /s), a
rem folder (a cloud folder included) whole.
:prune1
set "HRA_CP=%HRA_U%previous\"
set "HRA_CN=%HRA_NM%"
set "HRA_CF="
call :judge
if "%HRA_CK%"=="link" (>nul 2>nul rmdir "%HRA_U%previous\%HRA_NM%") else >nul 2>nul rmdir /s /q "%HRA_U%previous\%HRA_NM%"
exit /b 0

rem (b) Out: previous\ is made when missing (one mkdir judged by existence; a link
rem there is no folder of the apply's). The first move of a root artifact in this
rem run, a win32 out-move, retries budget x 250 attempts; every other move 500.
:outall
for %%f in ("%HRA_R%%HRA_APP_PRE%*%HRA_SUF%") do if not defined HRA_ERR (
  set "HRA_NM=%%~nxf"
  call :art
  if defined HRA_IS call :out1
)
if defined HRA_ERR exit /b 0
if not "%HRA_OS%"=="darwin" exit /b 0
for /d %%f in ("%HRA_R%*.app") do if not defined HRA_ERR (
  set "HRA_NM=%%~nxf"
  call :isapp
  if defined HRA_IS call :out2
)
exit /b 0
:out1
if "%HRA_AV%"=="%HRA_TO%" exit /b 0
set "HRA_MD="
goto :out3
:out2
set "HRA_AVL=unknown"
set "HRA_MD=1"
:out3
call :prevlink
if defined HRA_PL goto :outfail
if not exist "%HRA_U%previous\*" >nul 2>nul mkdir "%HRA_U%previous"
if not exist "%HRA_U%previous\*" goto :outfail
call :prevlink
if defined HRA_PL goto :outfail
set "HRA_MS=%HRA_R%%HRA_NM%"
set "HRA_MT=%HRA_U%previous\%HRA_NM%"
set "HRA_MO=2"
if not defined HRA_MV1 if "%HRA_OS%"=="win32" set "HRA_MO=%HRA_B%"
set "HRA_MV1=1"
call :mvr
if not defined HRA_OK goto :outfail
call :log moved os=%HRA_OS% dir=out version=%HRA_AVL%
exit /b 0
:outfail
set "HRA_ERR=1"
set "HRA_ESTEP=out"
set "HRA_EOS=%HRA_OS%"
exit /b 0

rem (c) In: forward from staging (the member checked against staged.txt right before
rem the move), back and fallback from previous\.
:movein
set "HRA_OK="
set "HRA_MV1=1"
set "HRA_MD="
if not "%HRA_MODE%"=="forward" goto :movein2
set "HRA_M=%HRA_APP_PRE%%HRA_TO%%HRA_SUF%"
call :member
if not defined HRA_MOK goto :infail
set "HRA_MS=%HRA_U%staging\%HRA_TO%\files\%HRA_M%"
set "HRA_MT=%HRA_R%%HRA_M%"
goto :movein3
:movein2
call :prevto
if not defined HRA_PN goto :infail
set "HRA_MS=%HRA_U%previous\%HRA_PN%"
set "HRA_MT=%HRA_R%%HRA_PN%"
:movein3
set "HRA_MO=2"
call :mvr
if not defined HRA_OK goto :infail
call :log moved os=%HRA_OS% dir=in version=%HRA_TO%
exit /b 0
:infail
set "HRA_ERR=1"
set "HRA_ESTEP=in"
set "HRA_EOS=%HRA_OS%"
exit /b 0

rem HRA_PN: the artifact of the system in previous\ that carries to (none when
rem previous\ is a link).
:prevto
set "HRA_PN="
call :prevlink
if defined HRA_PL exit /b 0
for %%f in ("%HRA_U%previous\%HRA_APP_PRE%*%HRA_SUF%") do (
  set "HRA_NM=%%~nxf"
  call :art
  if defined HRA_IS call :prevto1
)
exit /b 0
:prevto1
if "%HRA_AV%"=="%HRA_TO%" set "HRA_PN=%HRA_NM%"
exit /b 0

rem ============================================================================
rem  Moves, renames and the files the apply writes (5.5 "Move order"): a move or a
rem  rename is retried while its source still exists, judged by existence; a file the
rem  apply writes is first deleted by name and written only when nothing stands there.
rem ============================================================================
rem Moves HRA_MS to HRA_MT, HRA_MO x 250 attempts (2: the start-file bound, 500; the
rem first out-move: budget), each a move, then the delay: done when the source is gone
rem and the target is there as a file (HRA_MD: as a folder). Only a passing hold is
rem retried: a missing source, a folder or a link at a file's target (move would
rem move into it or replace the link), and any entry at a folder's target fail at
rem once, with no move (HRA_NS); a cloud file at a file's target is a plain file
rem (HRA_MC, judged once before the attempts). HRA_OK when moved. Both paths reach
rem the body through one for set (split at a bar, which no path holds): a second
rem wrapper for would stand in the first one's body, where its path text is scanned
rem for for variables.
:mvr
set "HRA_OK="
set "HRA_NS="
set "HRA_MC="
if not defined HRA_MD for %%w in ("%HRA_MT%") do for /f "tokens=1,2 delims=l" %%t in ("#%%~aw#") do if not "%%u"=="" for /f "tokens=1,2 delims=d" %%x in ("#%%~aw#") do if "%%y"=="" call :mvrc
for /f "tokens=1,2 delims=|" %%j in ("%HRA_MS%|%HRA_MT%") do for /l %%a in (1,1,%HRA_MO%) do if not defined HRA_OK if not defined HRA_NS for /l %%b in (1,1,250) do if not defined HRA_OK if not defined HRA_NS (
  if not exist "%%~j" set "HRA_NS=1"
  for %%c in ("%%~k") do if defined HRA_MD if not "%%~ac"=="" set "HRA_NS=1"
  for %%c in ("%%~k") do for /f "tokens=1,2 delims=dl" %%y in ("#%%~ac#") do if not "%%z"=="" if not defined HRA_MC set "HRA_NS=1"
  if not defined HRA_NS >nul 2>nul move /y "%%~j" "%%~k"
  if not exist "%%~j" if exist "%%~k" if not defined HRA_MD if not exist "%%~k\*" set "HRA_OK=1"
  if not exist "%%~j" if exist "%%~k" if defined HRA_MD if exist "%%~k\*" set "HRA_OK=1"
  if not defined HRA_OK if not defined HRA_NS for /l %%i in (1,1,27000) do rem
)
exit /b 0
rem HRA_MC: the target of a file's move is a cloud file (5.5 "Synced folders").
:mvrc
for %%p in ("%HRA_MT%") do set "HRA_CP=%%~dpp"
for %%p in ("%HRA_MT%") do set "HRA_CN=%%~nxp"
set "HRA_CF=1"
call :judge
if "%HRA_CK%"=="cloud" set "HRA_MC=1"
exit /b 0

rem HRA_DP, a file the apply is about to write: deleted by its name (retried while
rem it stands, 500 attempts), so HRA_DOK when nothing stands there. A link there, to
rem a file or a folder, is removed as the link itself (rmdir without /s for a folder
rem link or junction, del only for a file link); a real folder at the name (a cloud
rem folder included) is never deleted, and the step fails (HRA_DOK stays unset).
rem HRA_CQ: the dir listing's own clearing, which judges no folder (no recursion).
:clear
set "HRA_DOK="
set "HRA_CD="
set "HRA_CL="
for %%p in ("%HRA_DP%") do if "%%~ap"=="" set "HRA_DOK=1"
if defined HRA_DOK exit /b 0
for %%p in ("%HRA_DP%") do for /f "tokens=1,2 delims=d" %%y in ("#%%~ap#") do if not "%%z"=="" set "HRA_CD=1"
for %%p in ("%HRA_DP%") do for /f "tokens=1,2 delims=l" %%y in ("#%%~ap#") do if not "%%z"=="" set "HRA_CL=1"
if defined HRA_CD if not defined HRA_CL exit /b 0
if defined HRA_CD if not defined HRA_CQ call :clearj
if defined HRA_CD if not defined HRA_CL exit /b 0
for %%p in ("%HRA_DP%") do for /l %%b in (1,1,500) do if not defined HRA_DOK (
  if defined HRA_CD (>nul 2>nul rmdir "%%~p") else >nul 2>nul del /f /q "%%~p"
  for %%c in ("%%~p") do if "%%~ac"=="" set "HRA_DOK=1"
  if not defined HRA_DOK for /l %%i in (1,1,27000) do rem
)
exit /b 0
rem A folder with l at HRA_DP: a cloud folder is a real folder (HRA_CL cleared); the
rem judging's own listing clearing changes HRA_DP and the flags, so they are restored.
:clearj
set "HRA_DP0=%HRA_DP%"
for %%p in ("%HRA_DP%") do set "HRA_CP=%%~dpp"
for %%p in ("%HRA_DP%") do set "HRA_CN=%%~nxp"
set "HRA_CF="
call :judge
set "HRA_DP=%HRA_DP0%"
set "HRA_DOK="
set "HRA_CD=1"
set "HRA_CL=1"
if "%HRA_CK%"=="cloud" set "HRA_CL="
exit /b 0

rem An empty marker of updates\applying (started, done, the step files), never written
rem through a link (5.5 "Move order": links and junctions; apply.sh's hr_touch): where
rem nothing or a plain file stands it is written as it is; an entry holding l there (a
rem link to a file or a folder, a junction) is first cleared by its name (:clear, which
rem never deletes a real folder), and the marker is written only once nothing stands
rem at the name. A real folder at the name stays, and no marker is written.
:touch
set "HRA_DP=%HRA_A%%~1"
set "HRA_DOK=1"
for %%p in ("%HRA_DP%") do for /f "tokens=1,2 delims=l" %%y in ("#%%~ap#") do if not "%%z"=="" set "HRA_DOK="
if not defined HRA_DOK call :clear
if defined HRA_DOK 2>nul (>"%HRA_DP%" type nul)
exit /b 0

rem HRA_AOK when updates\NAME (update.log, last-result.txt) may be appended to: no link
rem stands there (5.5 "Move order": the apply never writes through a link; apply.sh's
rem hr_log and hr_result_line). An entry holding l is judged by dir: a cloud file is a
rem plain file and is appended to (5.5 "Synced folders"); a link, or an entry dir
rem cannot judge, is not, and stays as it stands. HRA_DP is kept (the judging's own
rem listing changes it).
:appok
set "HRA_AOK=1"
for %%p in ("%HRA_U%%~1") do for /f "tokens=1,2 delims=l" %%y in ("#%%~ap#") do if not "%%z"=="" set "HRA_AOK="
if defined HRA_AOK exit /b 0
set "HRA_AP=%HRA_DP%"
set "HRA_CP=%HRA_U%"
set "HRA_CN=%~1"
set "HRA_CF=1"
call :judge
set "HRA_DP=%HRA_AP%"
if "%HRA_CK%"=="cloud" set "HRA_AOK=1"
exit /b 0

rem Removes the staging folder HRA_RP (updates\staging\<to>) whole; a link or junction
rem at it is removed as the link itself, never what it points to. updates\staging as a
rem link (its reparse point) is read through but nothing is deleted there (91272031,
rem T7.2 re-check N-2).
:rmfolder
if not exist "%HRA_RP%\*" exit /b 0
set "HRA_CP=%HRA_U%"
set "HRA_CN=staging"
set "HRA_CF="
call :judge
if "%HRA_CK%"=="link" exit /b 0
for %%p in ("%HRA_RP%") do set "HRA_CP=%%~dpp"
for %%p in ("%HRA_RP%") do set "HRA_CN=%%~nxp"
call :judge
if "%HRA_CK%"=="link" >nul 2>nul rmdir "%HRA_RP%"
if not "%HRA_CK%"=="link" >nul 2>nul rmdir /s /q "%HRA_RP%"
exit /b 0

rem ============================================================================
rem  The start files (5.5 "Start files"): J2 installs them on a drive that has none
rem  of the three; J4 saves the root's ones to previous\ (step-saved), then replaces
rem  each listed name by copy to NAME.new and a rename retried 500 attempts.
rem ============================================================================
:startfiles
set "HRA_PH=%~1"
set /a HRA_REP=0
set /a HRA_DEF=0
set /a HRA_UNS=0
if "%HRA_PH%"=="j4" if not exist "%HRA_A%step-saved" call :sfsaveall
call :sfput "%HRA_START_win32%" "%HRA_ROOT_win32%"
call :sfput "%HRA_START_darwin%" "%HRA_ROOT_darwin%"
call :sfput "%HRA_START_linux%" "%HRA_ROOT_linux%"
call :sfput "%HRA_DOC%" "%HRA_DOC_ROOT%"
call :touch step-launchers
call :log launchers replaced=%HRA_REP% deferred=%HRA_DEF% unsaved=%HRA_UNS%
exit /b 0

:sfsaveall
call :sfsave "%HRA_START_win32%" "%HRA_ROOT_win32%"
call :sfsave "%HRA_START_darwin%" "%HRA_ROOT_darwin%"
call :sfsave "%HRA_START_linux%" "%HRA_ROOT_linux%"
call :sfsave "%HRA_DOC%" "%HRA_DOC_ROOT%"
call :touch step-saved
exit /b 0

rem (1) A listed name the root holds is copied to previous\ (the old copy deleted by
rem name first), judged by existence and size; a failed copy counts in unsaved and
rem defers nothing. previous\ as a link takes no copy.
:sfsave
set "HRA_M=%~1"
set "HRA_SN=%~2"
call :staged
if not defined HRA_SL exit /b 0
if not exist "%HRA_R%%HRA_SN%" exit /b 0
call :prevlink
if defined HRA_PL goto :sfunsaved
if not exist "%HRA_U%previous\*" >nul 2>nul mkdir "%HRA_U%previous"
if not exist "%HRA_U%previous\*" goto :sfunsaved
call :prevlink
if defined HRA_PL goto :sfunsaved
set "HRA_DP=%HRA_U%previous\%HRA_SN%"
call :clear
if not defined HRA_DOK goto :sfunsaved
>nul 2>nul copy /y "%HRA_R%%HRA_SN%" "%HRA_U%previous\%HRA_SN%"
set "HRA_S1=-"
set "HRA_S2=+"
for %%f in ("%HRA_R%%HRA_SN%") do set "HRA_S1=%%~zf"
if exist "%HRA_U%previous\%HRA_SN%" if not exist "%HRA_U%previous\%HRA_SN%\*" for %%f in ("%HRA_U%previous\%HRA_SN%") do set "HRA_S2=%%~zf"
if "%HRA_S1%"=="%HRA_S2%" exit /b 0
:sfunsaved
set /a HRA_UNS+=1
exit /b 0

rem (3) and (4) for one listed name: a member missing or of another size, a NAME.new
rem that cannot be cleared or copied, or a rename that fails (a hold past its bound, a
rem folder or a link at the name), is deferred and leaves no NAME.new. J2 keeps a READ ME FIRST.txt that is there (no field).
:sfput
set "HRA_M=%~1"
set "HRA_SN=%~2"
call :staged
if not defined HRA_SL exit /b 0
if "%HRA_PH%"=="j2" if "%HRA_M%"=="%HRA_DOC%" if exist "%HRA_R%%HRA_SN%" exit /b 0
set "HRA_P=%HRA_U%staging\%HRA_TO%\files\%HRA_M%"
set "HRA_FS="
if exist "%HRA_P%" if not exist "%HRA_P%\*" for %%f in ("%HRA_P%") do set "HRA_FS=%%~zf"
if not defined HRA_SS goto :sfdefer
if not "%HRA_FS%"=="%HRA_SS%" goto :sfdefer
set "HRA_DP=%HRA_R%%HRA_SN%.new"
call :clear
if not defined HRA_DOK goto :sfdefer
>nul 2>nul copy /y "%HRA_P%" "%HRA_R%%HRA_SN%.new"
set "HRA_FS="
if exist "%HRA_R%%HRA_SN%.new" if not exist "%HRA_R%%HRA_SN%.new\*" for %%f in ("%HRA_R%%HRA_SN%.new") do set "HRA_FS=%%~zf"
if not "%HRA_FS%"=="%HRA_SS%" goto :sfdefer
set "HRA_MS=%HRA_R%%HRA_SN%.new"
set "HRA_MT=%HRA_R%%HRA_SN%"
set "HRA_MO=2"
set "HRA_MD="
call :mvr
if not defined HRA_OK goto :sfdefer
set /a HRA_REP+=1
exit /b 0
:sfdefer
if exist "%HRA_R%%HRA_SN%.new" if not exist "%HRA_R%%HRA_SN%.new\*" >nul 2>nul del /f /q "%HRA_R%%HRA_SN%.new"
set /a HRA_DEF+=1
exit /b 0

rem ============================================================================
rem  J5's records (5.5 "J5's records"), forward only: each through its .tmp name (a
rem  leftover deleted by name first; one that stays, or a record of zero bytes, is
rem  not written) and a rename with the move retry, judged by existence; a record
rem  that cannot be written is logged and the apply goes on. updates\applied as a
rem  link or junction is a folder that cannot be made.
rem ============================================================================
:records
set "HRA_AL="
set "HRA_CP=%HRA_U%"
set "HRA_CN=applied"
set "HRA_CF="
call :judge
if "%HRA_CK%"=="link" set "HRA_AL=1"
if not defined HRA_AL if not exist "%HRA_U%applied\*" >nul 2>nul mkdir "%HRA_U%applied"
set "HRA_P=%HRA_U%applied\%HRA_TO%.json"
set "HRA_OK="
if defined HRA_AL goto :records1
if not exist "%HRA_U%applied\*" goto :records1
set "HRA_DP=%HRA_P%.tmp"
call :clear
if not defined HRA_DOK goto :records1
2>nul (>"%HRA_P%.tmp" echo {"format":1,"version":"%HRA_TO%","from":{"win32":"%HRA_FW%","darwin":"%HRA_FD%","linux":"%HRA_FL%"}})
set "HRA_ZS="
if exist "%HRA_P%.tmp" for %%f in ("%HRA_P%.tmp") do set "HRA_ZS=%%~zf"
if "%HRA_ZS%"=="" goto :records1
if "%HRA_ZS%"=="0" goto :records1
call :recmove
if defined HRA_OK goto :records2
:records1
if not defined HRA_AL if exist "%HRA_P%.tmp" if not exist "%HRA_P%.tmp\*" >nul 2>nul del /f /q "%HRA_P%.tmp"
call :log not-recorded what=applied-json reason=not-written
:records2
set "HRA_P=%HRA_U%applied\%HRA_TO%.dsse.json"
set "HRA_E=%HRA_U%staging\%HRA_TO%\hilbertraum-release.dsse.json"
if exist "%HRA_E%" if not exist "%HRA_E%\*" goto :records3
call :log not-recorded what=applied-dsse reason=missing
exit /b 0
:records3
set "HRA_OK="
if defined HRA_AL goto :records4
if not exist "%HRA_U%applied\*" goto :records4
set "HRA_DP=%HRA_P%.tmp"
call :clear
if not defined HRA_DOK goto :records4
>nul 2>nul copy /y "%HRA_E%" "%HRA_P%.tmp"
set "HRA_S1=-"
set "HRA_S2=+"
for %%f in ("%HRA_E%") do set "HRA_S1=%%~zf"
if exist "%HRA_P%.tmp" if not exist "%HRA_P%.tmp\*" for %%f in ("%HRA_P%.tmp") do set "HRA_S2=%%~zf"
if "%HRA_S2%"=="0" goto :records4
if "%HRA_S1%"=="%HRA_S2%" call :recmove
if defined HRA_OK exit /b 0
:records4
if not defined HRA_AL if exist "%HRA_P%.tmp" if not exist "%HRA_P%.tmp\*" >nul 2>nul del /f /q "%HRA_P%.tmp"
call :log not-recorded what=applied-dsse reason=not-written
exit /b 0

:recmove
set "HRA_MS=%HRA_P%.tmp"
set "HRA_MT=%HRA_P%"
set "HRA_MO=2"
set "HRA_MD="
call :mvr
exit /b 0

rem J5, back and fallback: the confirmed markers of the version, unconfirmed.txt when
rem it names the version, launch-count.txt. A folder or a link at one of these names
rem is left as it stands, never deleted through, and J5 goes on (a plain for lists
rem files only; a file link is skipped, a cloud file is a file, :isfile);
rem updates\confirmed as a link is not entered (the links rule).
:backclean
set "HRA_KL="
set "HRA_CP=%HRA_U%"
set "HRA_CN=confirmed"
set "HRA_CF="
call :judge
if "%HRA_CK%"=="link" set "HRA_KL=1"
if not defined HRA_KL for %%c in ("%HRA_U%confirmed\%HRA_V%_*") do (
  set "HRA_DP=%%~fc"
  call :bcone
)
set "HRA_DP=%HRA_U%unconfirmed.txt"
call :isfile
set "HRA_X=%HRA_V%"
if defined HRA_IF call :unconfrm
set "HRA_DP=%HRA_U%launch-count.txt"
call :isfile
if defined HRA_IF >nul 2>nul del /f /q "%HRA_U%launch-count.txt"
exit /b 0
rem One confirmed marker of the version (HRA_DP): deleted when it is a file.
:bcone
set "HRA_DP1=%HRA_DP%"
call :isfile
if defined HRA_IF >nul 2>nul del /f /q "%HRA_DP1%"
exit /b 0

rem HRA_IF when a file stands at HRA_DP: something there, no folder, and no link (a
rem cloud file is a plain file, 5.5 "Synced folders").
:isfile
set "HRA_IF="
set "HRA_CK=none"
for %%p in ("%HRA_DP%") do if not "%%~ap"=="" for /f "tokens=1,2 delims=d" %%y in ("#%%~ap#") do if "%%z"=="" set "HRA_CK=f"
if not "%HRA_CK%"=="f" exit /b 0
for %%p in ("%HRA_DP%") do set "HRA_CP=%%~dpp"
for %%p in ("%HRA_DP%") do set "HRA_CN=%%~nxp"
set "HRA_CF=1"
call :judge
if not "%HRA_CK%"=="link" set "HRA_IF=1"
exit /b 0

rem ============================================================================
rem  T-io-error's rollback (table B.5), per system in the move order: (1) the root's
rem  to back to its source, only when the system's from-OS is not to and the source no
rem  longer holds the system's to; (2) only into a root that holds no artifact of the
rem  system, every artifact in previous\ that carries from-OS (unknown: all but to).
rem  previous\ as a link is never moved into or out of.
rem ============================================================================
:rollback
call :ctx win32
set "HRA_FROM=%HRA_FW%"
call :rbsys
call :ctx darwin
set "HRA_FROM=%HRA_FD%"
call :rbsys
call :ctx linux
set "HRA_FROM=%HRA_FL%"
call :rbsys
exit /b 0

:rbsys
if "%HRA_FROM%"=="none" exit /b 0
call :rootto
if defined HRA_HAS if not "%HRA_FROM%"=="%HRA_TO%" call :rb1
call :rootscan
if defined HRA_RANY exit /b 0
call :prevlink
if defined HRA_PL exit /b 0
call :rb2
exit /b 0

:rb1
set "HRA_MD="
set "HRA_KEEP=%HRA_HAS%"
if not "%HRA_MODE%"=="forward" goto :rb1b
set "HRA_MT=%HRA_U%staging\%HRA_TO%\files\%HRA_APP_PRE%%HRA_TO%%HRA_SUF%"
if exist "%HRA_MT%" exit /b 0
goto :rb1c
:rb1b
call :prevto
if defined HRA_PL exit /b 0
if defined HRA_PN exit /b 0
set "HRA_MT=%HRA_U%previous\%HRA_KEEP%"
:rb1c
set "HRA_MS=%HRA_R%%HRA_KEEP%"
set "HRA_MO=2"
call :mvr
if defined HRA_OK call :log moved os=%HRA_OS% dir=out version=%HRA_TO%
exit /b 0

:rb2
for %%f in ("%HRA_U%previous\%HRA_APP_PRE%*%HRA_SUF%") do (
  set "HRA_NM=%%~nxf"
  call :art
  if defined HRA_IS call :rb2a
)
if not "%HRA_OS%"=="darwin" exit /b 0
if not "%HRA_FROM%"=="unknown" exit /b 0
for /d %%f in ("%HRA_U%previous\*.app") do (
  set "HRA_NM=%%~nxf"
  call :isapp
  if defined HRA_IS call :rb2b
)
exit /b 0
:rb2a
if "%HRA_FROM%"=="unknown" if "%HRA_AV%"=="%HRA_TO%" exit /b 0
if not "%HRA_FROM%"=="unknown" if not "%HRA_AV%"=="%HRA_FROM%" exit /b 0
set "HRA_MD="
goto :rb2c
:rb2b
set "HRA_AVL=unknown"
set "HRA_MD=1"
:rb2c
set "HRA_MS=%HRA_U%previous\%HRA_NM%"
set "HRA_MT=%HRA_R%%HRA_NM%"
set "HRA_MO=2"
call :mvr
if defined HRA_OK call :log moved os=%HRA_OS% dir=in version=%HRA_AVL%
exit /b 0

rem ============================================================================
rem  Synced folders (5.5 "Synced folders"): an entry whose attributes hold l (a
rem  reparse point) is a link or a cloud placeholder; dir tells them apart. Its
rem  listing goes outside the drive, to %TEMP%\hilbertraum-dir-<token>.tmp (deleted by
rem  name before and after each read; T7.2 QA, QB), and is read with for /f; when TEMP
rem  is unset or no listing is written, the entry counts as a link. No fixed word is
rem  compared: a folder is a cloud folder when its type word is the one dir prints
rem  for "." in the listing of updates\applying\ itself, a file is a cloud file when
rem  its line shows a size (no type word). Names and paths reach the for bodies only
rem  through for sets.
rem ============================================================================
rem The gate: updates and updates\applying, either holding l. HRA_GL stays set (the
rem exit) unless each such entry is a cloud folder.
:gate
set "HRA_CF="
set "HRA_CP=%HRA_R%"
set "HRA_CN=updates"
call :judge
if "%HRA_CK%"=="link" exit /b 0
set "HRA_CP=%HRA_U%"
set "HRA_CN=applying"
call :judge
if "%HRA_CK%"=="link" exit /b 0
set "HRA_GL="
exit /b 0

rem J1: the root (judged in its parent's listing; never a drive root), updates,
rem updates\applying, previous, applied, staging and the root's artifacts. HRA_SY at
rem the first cloud entry; a link here is left to the links rule.
:synced
set "HRA_SY="
set "HRA_CF="
set "HRA_CN="
for %%d in ("%HRA_R%.") do set "HRA_CN=%%~nxd"
set "HRA_CP=%HRA_R%..\"
if defined HRA_CN call :synj
set "HRA_CP=%HRA_R%"
set "HRA_CN=updates"
call :synj
set "HRA_CP=%HRA_U%"
for %%t in (applying previous applied staging) do if not defined HRA_SY (
  set "HRA_CN=%%t"
  call :synj
)
for %%t in (win32 darwin linux) do if not defined HRA_SY call :synart %%t
exit /b 0
:synj
if defined HRA_SY exit /b 0
call :judge
if "%HRA_CK%"=="cloud" set "HRA_SY=1"
exit /b 0
:synart
call :ctx %1
for %%f in ("%HRA_R%%HRA_APP_PRE%*%HRA_SUF%") do if not defined HRA_SY (
  set "HRA_NM=%%~nxf"
  call :art
  if defined HRA_IS call :synart1 f
)
if "%HRA_OS%"=="darwin" for /d %%f in ("%HRA_R%*.app") do if not defined HRA_SY (
  set "HRA_NM=%%~nxf"
  call :isapp
  if defined HRA_IS call :synart1 d
)
exit /b 0
:synart1
set "HRA_CP=%HRA_R%"
set "HRA_CN=%HRA_NM%"
set "HRA_CF="
if "%~1"=="f" set "HRA_CF=1"
call :synj
exit /b 0

rem HRA_CK for the entry HRA_CN in the folder HRA_CP (a path with a trailing
rem backslash; HRA_CF: a file): none (nothing there), plain (no l), cloud, or link
rem (any other type word, or no judgement possible). A folder: the listing is of
rem <parent>\<name>*, the entry's line the one whose text after the type word is the
rem "." line's padding (HRA_DPAD) and the name, nothing trimmed, so a sibling that only
rem prints alike never stands in (T7.2 synced review M-1, m-1); a line with another
rem word that reads the name and " [" (a link's own line) makes it a link (HRA_JK). The
rem reference word HRA_DOT reaches the loop only through its for set (%%o).
:judge
set "HRA_CK=none"
set "HRA_JL="
for %%p in ("%HRA_CP%%HRA_CN%") do if not "%%~ap"=="" set "HRA_CK=plain"
if "%HRA_CK%"=="none" exit /b 0
for %%p in ("%HRA_CP%%HRA_CN%") do for /f "tokens=1,2 delims=l" %%y in ("#%%~ap#") do if not "%%z"=="" set "HRA_JL=1"
if not defined HRA_JL exit /b 0
set "HRA_CK=link"
if not defined HRA_DOT call :dirdot
if not defined HRA_DOT exit /b 0
set "HRA_CW="
if defined HRA_CF goto :judgef
set "HRA_DLP=%HRA_CP%%HRA_CN%*"
call :dirlist
if not defined HRA_DL exit /b 0
set "HRA_JK="
for /f "tokens=1,2,3 delims=|" %%m in ("%HRA_DF%|%HRA_CN%|%HRA_DOT%") do for /f "usebackq tokens=1* delims=<" %%a in ("%%~m") do for /f "tokens=1* delims=>" %%c in ("%%b") do (
  if /i "%%d"=="%HRA_DPAD%%%n" (if "%%c"=="%%o" (set "HRA_CW=1") else set "HRA_CW=")
  if not "%%c"=="%%o" (set "HRA_JZ=%%d"& set "HRA_JT=%%c"& call :judgek)
)
call :dirdel
if defined HRA_JK set "HRA_CW="
if defined HRA_CW set "HRA_CK=cloud"
exit /b 0
rem HRA_JK when HRA_JZ, a listed line's text after its type word HRA_JT, reads the name
rem HRA_CN followed by " [" (a link's own line) where dir puts names: after that word's
rem own padding (each word's field is as wide as the "." line's, HRA_DLEN). Listed text
rem is drive data: every double quote is dropped before any other expansion or CALL, so
rem no listed text ever leaves the quotes of a set or an if (T7.2 synced re-check N-1).
:judgek
if not defined HRA_JT exit /b 0
set "HRA_S=%HRA_JT:"=%"
call :len
set /a HRA_JP=HRA_DLEN-HRA_L
if %HRA_JP% LSS 1 set "HRA_JP=1"
set "HRA_S=%HRA_CN% ["
call :len
set "HRA_JZ=%HRA_JZ:"=%"
call set "HRA_JZ=%%HRA_JZ:~%HRA_JP%,%HRA_L%%%"
if /i "%HRA_JZ%"=="%HRA_CN% [" set "HRA_JK=1"
exit /b 0
rem A file: the listing of the file alone; a type word (<SYMLINK>) is a link.
:judgef
set "HRA_DLP=%HRA_CP%%HRA_CN%"
call :dirlist
if not defined HRA_DL exit /b 0
for %%m in ("%HRA_DF%") do for /f "usebackq tokens=1* delims=<" %%a in ("%%~m") do for /f "tokens=1* delims=>" %%c in ("%%b") do set "HRA_CW=1"
call :dirdel
if not defined HRA_CW set "HRA_CK=cloud"
exit /b 0

rem HRA_DOT: the type word dir prints for "." in the listing of updates\applying\,
rem HRA_DPAD the spaces between that word and the ".", HRA_DLEN the two lengths summed.
rem Every "." line of the listing must agree (the same word, the same padding), else
rem there is no reference and every entry holding l is a link: dir's own "." line
rem cannot be removed, so a forged one (a volume label above it, a junction's target
rem below it) agrees with it or voids the reference (T7.2 fix round 4's STOP). The word
rem is listed text: every double quote is dropped before any other expansion, and a for
rem body reads it only through its for set (%%n); the padding's own test leaves blanks
rem and "." only.
:dirdot
set "HRA_DLP=%HRA_A%"
call :dirlist
if not defined HRA_DL exit /b 0
for %%m in ("%HRA_DF%") do for /f "usebackq tokens=1* delims=<" %%a in ("%%~m") do for /f "tokens=1* delims=>" %%c in ("%%b") do for /f "tokens=*" %%e in ("%%d") do if "%%e"=="." if not defined HRA_DOT (set "HRA_DOT=%%c"& set "HRA_DPAD=%%d")
if defined HRA_DOT set "HRA_DOT=%HRA_DOT:"=%"
set "HRA_DDX="
if defined HRA_DOT for /f "tokens=1,2,3 delims=|" %%m in ("%HRA_DF%|%HRA_DOT%|%HRA_DPAD%") do for /f "usebackq tokens=1* delims=<" %%a in ("%%~m") do for /f "tokens=1* delims=>" %%c in ("%%b") do for /f "tokens=*" %%e in ("%%d") do if "%%e"=="." (if not "%%c"=="%%n" (set "HRA_DDX=1") else if not "%%d"=="%%o" set "HRA_DDX=1")
call :dirdel
if defined HRA_DDX (set "HRA_DOT="& set "HRA_DPAD=")
if not defined HRA_DOT exit /b 0
if defined HRA_DPAD set "HRA_DPAD=%HRA_DPAD:~0,-1%"
set "HRA_S=%HRA_DOT%%HRA_DPAD%"
call :len
set "HRA_DLEN=%HRA_L%"
exit /b 0

rem dir /a /-c of HRA_DLP into HRA_DF, %TEMP%\hilbertraum-dir-<token>.tmp (deleted by
rem name first), the name reserved first by an mkdir of %TEMP%\hilbertraum-dir-<token>:
rem two instances started in the same second draw the same token (5.1), so a token
rem another instance holds is drawn again. HRA_DL when the listing is there to read;
rem TEMP unset or no folder, no reservation, or no listing: no HRA_DL (a link).
:dirlist
set "HRA_DL="
set "HRA_DR="
if not defined TEMP exit /b 0
if not exist "%TEMP%\*" exit /b 0
if not defined HRA_DT set "HRA_DT=%RANDOM%%RANDOM%%RANDOM%"
for /l %%i in (1,1,20) do if not defined HRA_DR call :dirres
if not defined HRA_DR exit /b 0
set "HRA_DF=%TEMP%\hilbertraum-dir-%HRA_DT%.tmp"
set "HRA_DP=%HRA_DF%"
set "HRA_CQ=1"
call :clear
set "HRA_CQ="
if not defined HRA_DOK goto :dirfree
2>nul (>"%HRA_DF%" dir /a /-c "%HRA_DLP%")
if exist "%HRA_DF%" if not exist "%HRA_DF%\*" set "HRA_DL=1"
if not defined HRA_DL goto :dirdel
exit /b 0
:dirres
2>nul mkdir "%TEMP%\hilbertraum-dir-%HRA_DT%" && set "HRA_DR=1"
if not defined HRA_DR set "HRA_DT=%RANDOM%%RANDOM%%RANDOM%"
exit /b 0
rem The listing deleted by name, its reservation removed.
:dirdel
if defined HRA_DF set "HRA_DP=%HRA_DF%"
if defined HRA_DF set "HRA_CQ=1"
if defined HRA_DF call :clear
set "HRA_CQ="
:dirfree
if defined HRA_DR 2>nul rmdir "%TEMP%\hilbertraum-dir-%HRA_DT%"
set "HRA_DR="
exit /b 0

rem ============================================================================
rem  Names (5.5 "Artifact versions from names", 4.4): each system's root glob, win32
rem  after an ASCII fold of the fixed parts (cmd's glob), darwin and linux byte for
rem  byte; the version part as written.
rem ============================================================================
:ctx
set "HRA_OS=%~1"
set "HRA_FOLD="
if "%~1"=="win32" set "HRA_SUF=%HRA_APP_SUF_win32%"
if "%~1"=="win32" set "HRA_LS=%HRA_LSW%"
if "%~1"=="win32" set "HRA_FOLD=1"
if "%~1"=="darwin" set "HRA_SUF=%HRA_APP_SUF_darwin%"
if "%~1"=="darwin" set "HRA_LS=%HRA_LSD%"
if "%~1"=="linux" set "HRA_SUF=%HRA_APP_SUF_linux%"
if "%~1"=="linux" set "HRA_LS=%HRA_LSL%"
exit /b 0

rem HRA_NM, a name the system's glob matched: HRA_IS when it is an artifact of the
rem system, HRA_AV its version part, HRA_AVL that part when usable, else unknown.
:art
set "HRA_IS="
set "HRA_AV="
set "HRA_AVL=unknown"
call set "HRA_AV=%%HRA_NM:~%HRA_LP%,-%HRA_LS%%%"
if defined HRA_FOLD set "HRA_IS=1"
if not defined HRA_FOLD if "%HRA_APP_PRE%%HRA_AV%%HRA_SUF%"=="%HRA_NM%" set "HRA_IS=1"
if not defined HRA_IS exit /b 0
set "HRA_T="
if defined HRA_AV for %%v in ("%HRA_AV%") do for /f "tokens=1,2 delims=0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.+-" %%x in ("%%~v?") do if "%%x"=="?" if "%%y"=="" set "HRA_T=%%~v"
call :usable
if defined HRA_T set "HRA_AVL=%HRA_T%"
exit /b 0

rem A darwin *.app folder (the .command's root glob): the name ends in .app, byte for
rem byte, and does not start with a dot.
:isapp
set "HRA_IS="
set "HRA_X=-%HRA_NM%"
if "%HRA_X:~-4%"==".app" if not "%HRA_X:~1,1%"=="." set "HRA_IS=1"
exit /b 0

rem The artifact the final line starts: the one root artifact of win32, or none.
:pickart
set "HRA_ART="
set "HRA_ARTV=none"
set "HRA_C=0"
call :ctx win32
for %%f in ("%HRA_R%%HRA_APP_PRE%*%HRA_SUF%") do (
  set /a HRA_C+=1
  set "HRA_ART=%%~nxf"
)
if not "%HRA_C%"=="1" set "HRA_ART="
if not defined HRA_ART exit /b 0
set "HRA_NM=%HRA_ART%"
call :art
set "HRA_ARTV=%HRA_AVL%"
exit /b 0

rem ============================================================================
rem  Small helpers.
rem ============================================================================
rem A PID argument: 1 to 10 decimal digits.
:argpid
set "HRA_X="
for /f "tokens=1,2 delims=0123456789" %%x in ("%~1?") do if "%%x"=="?" if "%%y"=="" set "HRA_X=%~1"
if not defined HRA_X exit /b 0
set "HRA_X=-%HRA_X%"
if not "%HRA_X:~11%"=="" exit /b 0
set "HRA_BY=app"
exit /b 0

rem HRA_L: the length of HRA_S (a name constant, or a judged name and " [", up to 300).
:len
set "HRA_L=0"
set "HRA_Z=%HRA_S%"
for /l %%i in (1,1,300) do if defined HRA_Z (
  set /a HRA_L+=1
  call set "HRA_Z=%%HRA_Z:~1%%"
)
exit /b 0

rem One update.log line (5.3 "update.log lines of table B's writers"): an empty line,
rem then WRITER win32 EVENT FIELDS d="DATE TIME", every double quote stripped from the
rem date and time; a failed write is ignored, and a link at update.log is never written
rem through (:appok): the line is dropped.
:log
call :appok update.log
if not defined HRA_AOK exit /b 0
2>nul (>>"%HRA_U%update.log" echo(
)
2>nul (>>"%HRA_U%update.log" echo %HRA_W% win32 %* d="%date:"=% %time:"=%")
exit /b 0

rem One last-result.txt line, CODE VERSION TOKEN, after an empty line; one draw of the
rem token per line. HRA_LRF when the line could not be appended (a link at the name is
rem never written through, :appok: the line is not appended).
:lr
set "HRA_TOK=%RANDOM%%RANDOM%%RANDOM%"
set "HRA_LRF=1"
call :appok last-result.txt
if not defined HRA_AOK exit /b 0
set "HRA_LRF="
2>nul (>>"%HRA_U%last-result.txt" echo(
)
2>nul (>>"%HRA_U%last-result.txt" echo %~1 %HRA_V% %HRA_TOK%) || set "HRA_LRF=1"
exit /b 0

:whole
@goto :begin
