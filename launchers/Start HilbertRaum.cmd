@echo off
rem ============================================================================
rem  Start HilbertRaum (Windows launcher) -- Phase 13, spec section 6, with the
rem  update rules of docs/app-updates.md 5.6 (table B.6, F-7; frozen in release 1).
rem
rem  This file lives at the DRIVE ROOT. Double-clicking it starts the app.
rem  It derives the drive root from its OWN location every launch, so the
rem  same drive works on any laptop no matter which drive letter it is given
rem  (E:\ on one machine, F:\ on the next). NO path is hardcoded.
rem
rem  "Start HilbertRaum.cmd" /check  names the app it would start and starts
rem  nothing (a support tool -- see docs\troubleshooting.md). It also prints
rem  updates\update.log, and moves, writes and starts nothing.
rem
rem  The order (5.6): rule 1 resumes an update in progress, or falls through;
rem  the read of updates\unconfirmed.txt; the launch counter; rule 2 restores an
rem  app from updates\previous when the root has none; rule 3 refuses two apps;
rem  then the root's app starts. No label, and no goto or call that names a
rem  label or a file, stand in this file: it is read once, front to back.
rem  Every pause and every start stands inside one parenthesised block that
rem  ends in exit /b, so no line of this file is read after a moment in which
rem  an update may replace it (5.6 "Every path ends in one parsed block").
rem
rem  tests/integration/launcher-execution.test.ts and
rem  tests/integration/launcher-recovery.cmd*.test.ts run this file.
rem ============================================================================
setlocal enableextensions disabledelayedexpansion
set "COPYCMD="

set "CHECK="
if /i "%~1"=="/check" set "CHECK=1"

rem The drive root is this file's folder, with its trailing backslash.
set "HILBERTRAUM_DRIVE_ROOT=%~dp0"
rem The model list reads the SAME manifests the drive scripts verified. The AI-engine pins
rem always come from the app's own copy, never from this folder (#842).
set "HILBERTRAUM_MANIFESTS_DIR=%~dp0model-manifests"

rem Rule 1 (5.6): an update in progress, its script there and a launch marker
rem free: take the marker, start the script to resume, and end here.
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

rem The fall-through (5.6): no script, no marker made, or the three used.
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

rem The version an update installed that no start has confirmed yet (5.6, F-22).
set "UV="
set "HRSEEN="
if not defined CHECK if exist "%~dp0updates\unconfirmed.txt" 2>nul (for /f "usebackq tokens=1,2 eol= " %%a in ("%~dp0updates\unconfirmed.txt") do if not defined HRSEEN (
  set "HRSEEN=1"
  if not "%%b"=="" for /f "tokens=1,2 delims=0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz.+-" %%x in ("%%a?") do if "%%x"=="?" if "%%y"=="" set "UV=%%a"
))
set "UVX=-%UV%"
if not "%UVX:~65%"=="" set "UV="

rem Find the portable app (the version is part of its name) and count the matches.
set "APP="
set "APP_COUNT=0"
for %%f in ("%~dp0HilbertRaum-*-portable.exe") do (
  set /a APP_COUNT+=1
  if not defined APP set "APP=%%f"
)

rem The launch counter (5.6): the third start of an unconfirmed version that
rem did not open falls back to the one other version in updates\previous.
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

rem The same count again: the counter may have moved the apps.
set "APP="
set "APP_COUNT=0"
for %%f in ("%~dp0HilbertRaum-*-portable.exe") do (
  set /a APP_COUNT+=1
  if not defined APP set "APP=%%f"
)

rem Rule 2 (5.6): no app at the root and one or more in updates\previous:
rem restore one; when its move fails, start it where it lies.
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

rem The same count again: rule 2 may have restored an app.
set "APP="
set "APP_COUNT=0"
for %%f in ("%~dp0HilbertRaum-*-portable.exe") do (
  set /a APP_COUNT+=1
  if not defined APP set "APP=%%f"
)

if not defined APP (
  echo.
  echo   Could not find the HilbertRaum app on this drive.
  echo   Make sure HilbertRaum-...-portable.exe is in this folder.
  echo   See docs\troubleshooting.md for help.
  echo.
  if not defined CHECK pause
  exit /b 1
)

rem Two app versions on one drive must never run: an older build beside a newer
rem one can destroy the workspace (#235). Refuse, say what to delete, never delete.
rem Rule 3 (5.6) adds two lines and, without /check, its update.log line.
if %APP_COUNT% GTR 1 (
  echo.
  echo   More than one HilbertRaum app was found on this drive:
  for %%f in ("%~dp0HilbertRaum-*-portable.exe") do echo     %%~nxf
  echo.
  echo   Two versions must never run from one drive. Keep only the newest
  echo   HilbertRaum-...-portable.exe, delete the older one, then start again.
  echo   See docs\troubleshooting.md, "Two app versions on the drive".
  echo.
  echo   If this appeared after an update, do not delete anything yet.
  echo   See READ ME FIRST.txt on the drive.
  echo.
  if not defined CHECK 2>nul (>>"%~dp0updates\update.log" echo(
  )
  if not defined CHECK 2>nul (>>"%~dp0updates\update.log" echo r1-launcher win32 launcher-two-apps count=%APP_COUNT% d="%date:"=% %time:"=%")
  if not defined CHECK pause
  exit /b 1
)

rem /check: report and stop. Delayed expansion keeps a drive path with special
rem characters from being re-parsed; it is enabled only for these lines.
if defined CHECK setlocal enabledelayedexpansion
if defined CHECK echo.
if defined CHECK echo   HilbertRaum launcher check
if defined CHECK echo   Drive root : !HILBERTRAUM_DRIVE_ROOT!
if defined CHECK echo   Manifests  : !HILBERTRAUM_MANIFESTS_DIR!
if defined CHECK echo   App        : !APP!
if defined CHECK if exist "!HILBERTRAUM_DRIVE_ROOT!updates\update.log" echo   Update log :
if defined CHECK if exist "!HILBERTRAUM_DRIVE_ROOT!updates\update.log" type "!HILBERTRAUM_DRIVE_ROOT!updates\update.log"
if defined CHECK if not exist "!HILBERTRAUM_DRIVE_ROOT!updates\update.log" echo   Update log : none on this drive
if defined CHECK echo   Nothing was started.
if defined CHECK echo.
if defined CHECK exit /b 0

rem If Windows SmartScreen says "Windows protected your PC", click "More info"
rem then "Run anyway" (see READ ME FIRST.txt / docs\troubleshooting.md).
rem Step (5) of 5.6: the counter's message and its pause, if any, then the start.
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
